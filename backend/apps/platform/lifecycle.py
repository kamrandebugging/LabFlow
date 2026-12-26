"""Suspending, offboarding and deleting a lab (Doc 04 §4.2, §4.3).

Every state change takes the tenant row lock first, so two operators (or a
double click) cannot act on the same lab at once.
"""

from __future__ import annotations

import hashlib
import json
import logging
import re
import uuid
from collections.abc import Iterable
from contextlib import suppress
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any, Final

from django.conf import settings
from django.core.cache import cache
from django.core.files.storage import default_storage
from django.core.mail import send_mail
from django.db import connection, transaction
from django.utils import timezone
from django_tenants.utils import schema_context, schema_exists

from apps.accounts.auth_service import AuthService
from apps.accounts.models import DataExport, Role, StaffUser
from apps.core.models import (
    Domain,
    PlatformAudit,
    Subscription,
    Tenant,
    WhatsAppNumber,
)
from apps.core.tenant_files import lab_folder, stored_files
from apps.platform import backups
from apps.platform.access import invalidate_access_mode_cache

logger = logging.getLogger(__name__)

GRACE_DAYS: Final[int] = 30
#: A dropped lab's export bundle is kept this long, then destroyed (Doc 08 §13).
EXPORT_KEEP_DAYS: Final[int] = 90
#: An export still pending after this is treated as lost and started again.
EXPORT_STALE_AFTER: Final[timedelta] = timedelta(minutes=15)

_TENANT_SCHEMA = re.compile(r"^tenant_[a-z0-9_]+$")


class LifecycleError(Exception):
    """A refused or failed lifecycle step, ready to be shown to the operator."""

    def __init__(self, code: str, title: str, detail: str, status_code: int) -> None:
        super().__init__(detail)
        self.code = code
        self.title = title
        self.detail = detail
        self.status_code = status_code


def _wrong_state(detail: str) -> LifecycleError:
    return LifecycleError(
        "invalid_state_transition", "Invalid state transition", detail, 409
    )


@dataclass(frozen=True)
class Actor:
    """Who is doing it, for the audit trail."""

    id: uuid.UUID
    ip: str | None
    user_agent: str

    def audit(
        self,
        tenant: Tenant,
        action: str,
        before: dict[str, Any] | None,
        after: dict[str, Any],
    ) -> PlatformAudit:
        return PlatformAudit.objects.create(
            actor_id=self.id,
            action=action,
            entity_type="tenant",
            entity_id=tenant.id,
            before_jsonb=before,
            after_jsonb=after,
            ip=self.ip or None,
            user_agent=self.user_agent,
        )


def _lock(tenant_id: uuid.UUID) -> Tenant:
    tenant = Tenant.objects.select_for_update().get(id=tenant_id)
    # A status change must never build a schema (django-tenants does on save).
    tenant.auto_create_schema = False
    return tenant


def _sign_out_everyone(tenant: Tenant, reason: str, actor: Actor) -> None:
    """End every staff session of the lab, the Owner's included.

    The status gate already refuses them; this makes sure an old token stays
    dead after the lab is reactivated.
    """
    if not schema_exists(tenant.schema_name):
        return
    with schema_context(tenant.schema_name):
        staff_ids = list(StaffUser.objects.values_list("id", flat=True))
    for staff_id in staff_ids:
        AuthService.revoke_all_sessions(
            staff_user_id=staff_id,
            tenant_id=tenant.schema_name,
            reason=reason,
            ip=actor.ip,
            user_agent=actor.user_agent,
        )


# ---------------------------------------------------------------------------
# Suspend / reactivate
# ---------------------------------------------------------------------------


def suspend(tenant_id: uuid.UUID, reason: str, actor: Actor) -> Tenant:
    with transaction.atomic():
        tenant = _lock(tenant_id)
        if tenant.status != Tenant.Status.ACTIVE:
            raise _wrong_state(
                f"Only active tenants can be suspended (current: {tenant.status})."
            )
        before = {"status": tenant.status}
        tenant.status = Tenant.Status.SUSPENDED
        tenant.save(update_fields=["status", "updated_at"])
        actor.audit(
            tenant,
            "tenant.suspended",
            before,
            {"status": tenant.status, "reason": reason},
        )
    _sign_out_everyone(tenant, "tenant_suspended", actor)
    return tenant


def reactivate(tenant_id: uuid.UUID, actor: Actor) -> Tenant:
    """Open the lab again. This also cancels an offboarding in progress."""
    with transaction.atomic():
        tenant = _lock(tenant_id)
        if tenant.status != Tenant.Status.SUSPENDED:
            raise _wrong_state(
                f"Only suspended tenants can be reactivated (current: {tenant.status})."
            )
        # Again, in case the sign-out at suspension did not finish: no session
        # from before the suspension may come back to life.
        _sign_out_everyone(tenant, "tenant_reactivated", actor)
        before = {"status": tenant.status}
        tenant.status = Tenant.Status.ACTIVE
        tenant.save(update_fields=["status", "updated_at"])
        actor.audit(tenant, "tenant.reactivated", before, {"status": tenant.status})
    return tenant


# ---------------------------------------------------------------------------
# Offboarding: start and export
# ---------------------------------------------------------------------------


def offboarding_start(tenant: Tenant) -> PlatformAudit | None:
    """The audit row of the offboarding now in progress, if there is one.

    A reactivation cancels it: a lab offboarded, reopened and later suspended
    for another reason must go through a new export and a new grace period.
    """
    latest = (
        PlatformAudit.objects.filter(
            entity_type="tenant",
            entity_id=tenant.id,
            action__in=("tenant.offboarding_started", "tenant.reactivated"),
        )
        .order_by("-at")
        .first()
    )
    if latest is None or latest.action != "tenant.offboarding_started":
        return None
    return latest


def offboarding_state(tenant: Tenant) -> dict[str, Any] | None:
    """What the console shows, from public-schema rows only (Doc 04 §12.2)."""
    started = offboarding_start(tenant)
    if started is None or tenant.status != Tenant.Status.SUSPENDED:
        return None
    grace_ends = started.at + timedelta(days=GRACE_DAYS)
    return {
        "started_at": started.at.isoformat(),
        "grace_ends_at": grace_ends.isoformat(),
        "grace_elapsed": timezone.now() >= grace_ends,
        "export_ready": PlatformAudit.objects.filter(
            entity_type="tenant",
            entity_id=tenant.id,
            action="tenant.export_generated",
            at__gte=started.at,
        ).exists(),
    }


def _request_owner_export(tenant: Tenant) -> None:
    """Queue the Owner's copy of everything. Call inside a transaction."""
    from apps.platform.tasks import offboarding_export_task

    with schema_context(tenant.schema_name):
        owner = StaffUser.objects.filter(role=Role.OWNER).order_by("created_at").first()
        if owner is None:
            raise LifecycleError(
                "owner_not_found",
                "Owner account not found",
                "This lab has no Owner account to receive its data export.",
                409,
            )
        export = DataExport.objects.create(requested_by=owner)
    tenant_id, export_id = str(tenant.id), str(export.id)
    transaction.on_commit(lambda: offboarding_export_task.delay(tenant_id, export_id))


def start_offboarding(tenant_id: uuid.UUID, actor: Actor) -> Tenant:
    """Doc 04 §4.3 steps 1 and 2: close the lab and produce the Owner's export."""
    with transaction.atomic():
        tenant = _lock(tenant_id)
        if tenant.status == Tenant.Status.DELETED:
            raise _wrong_state("Tenant is already deleted.")
        if tenant.status not in (Tenant.Status.ACTIVE, Tenant.Status.SUSPENDED):
            raise _wrong_state(
                "Only active or suspended tenants can be offboarded "
                f"(current: {tenant.status})."
            )
        if offboarding_start(tenant) is not None:
            raise _wrong_state("Offboarding has already started for this tenant.")
        before = {"status": tenant.status}
        tenant.status = Tenant.Status.SUSPENDED
        tenant.save(update_fields=["status", "updated_at"])
        actor.audit(
            tenant,
            "tenant.offboarding_started",
            before,
            {
                "status": tenant.status,
                "offboarding_started_at": timezone.now().isoformat(),
            },
        )
        _request_owner_export(tenant)
    _sign_out_everyone(tenant, "tenant_offboarding", actor)
    return tenant


def finish_owner_export(tenant_id: str, export_id: str) -> dict[str, Any]:
    """Build the export, record it on the platform and send the Owner the link."""
    from apps.platform.tasks import export_tenant_task

    tenant = Tenant.objects.get(id=tenant_id)
    result = export_tenant_task(tenant.schema_name, export_id)
    manifest = result.get("manifest")
    if result.get("status") != "ok" or manifest is None:
        return {"status": result.get("status"), "export_id": export_id}

    files = manifest["files"]
    PlatformAudit.objects.create(
        actor_id=None,
        action="tenant.export_generated",
        entity_type="tenant",
        entity_id=tenant.id,
        after_jsonb={
            "export_id": export_id,
            "file_count": len(files),
            "total_bytes": result["bundle_size"],
            "manifest_sha256": manifest_sha256(manifest),
        },
    )
    started = offboarding_start(tenant)
    with schema_context(tenant.schema_name):
        export = DataExport.objects.select_related("requested_by").get(id=export_id)
        owner_email, link = export.requested_by.email, export.download_url
    if started is not None:
        drop_date = timezone.localtime(started.at + timedelta(days=GRACE_DAYS))
        _mail_owner(
            tenant,
            owner_email,
            f"Your {tenant.name} data export is ready",
            f"{tenant.name} is being closed on LabFlow.\n\n"
            "Download a full copy of your lab's data here. The link works for "
            f"7 days:\n\nhttps://{_primary_domain(tenant)}{link}\n\n"
            f"On or after {drop_date:%d %B %Y} the lab and all its data will be "
            "permanently deleted. Patient report links stop working that day.\n\n"
            "If this is a mistake, contact LabFlow support before that date.\n",
        )
    return {"status": "ok", "export_id": export_id, "files": len(files)}


def manifest_sha256(manifest: dict[str, Any]) -> str:
    """Hash of manifest.json exactly as it is written into the bundle."""
    return hashlib.sha256(json.dumps(manifest, indent=2).encode()).hexdigest()


def _primary_domain(tenant: Tenant) -> str:
    row = Domain.objects.filter(tenant=tenant, is_primary=True).first()
    return row.domain if row else f"{tenant.slug}.{settings.PLATFORM_BASE_DOMAIN}"


def _mail_owner(tenant: Tenant, to: str, subject: str, message: str) -> None:
    try:
        send_mail(
            subject=subject,
            message=message,
            from_email=settings.DEFAULT_FROM_EMAIL,
            recipient_list=[to],
            fail_silently=False,
        )
    except Exception as exc:
        # Transport errors can echo message content: log the type only.
        logger.error(
            "Offboarding email for %s not sent: %s", tenant.slug, type(exc).__name__
        )


# ---------------------------------------------------------------------------
# Offboarding: complete
# ---------------------------------------------------------------------------


def _require_offboarding(tenant: Tenant) -> PlatformAudit:
    if tenant.status == Tenant.Status.DELETED:
        raise _wrong_state("Tenant schema is already dropped.")
    started = offboarding_start(tenant)
    if started is None or tenant.status != Tenant.Status.SUSPENDED:
        raise _wrong_state(
            "Offboarding must be started (tenant suspended via offboard) before "
            "the schema can be dropped."
        )
    return started


def _final_export(tenant: Tenant, since: datetime) -> DataExport:
    """The Owner's finished export, or a refusal that gets one under way."""
    with schema_context(tenant.schema_name):
        latest = (
            DataExport.objects.filter(created_at__gte=since)
            .order_by("-created_at")
            .first()
        )
    if (
        latest is not None
        and latest.status == DataExport.Status.COMPLETE
        and latest.bundle_key
        and default_storage.exists(latest.bundle_key)
    ):
        return latest
    busy = (DataExport.Status.PENDING, DataExport.Status.RUNNING)
    if (
        latest is None
        or latest.status not in busy
        or latest.updated_at < timezone.now() - EXPORT_STALE_AFTER
    ):
        with transaction.atomic():
            _request_owner_export(tenant)
    raise LifecycleError(
        "export_not_ready",
        "Owner export not ready",
        "The Owner's data export is still being prepared. Nothing was deleted. "
        "Try again in a few minutes.",
        409,
    )


def _drop_schema(schema: str) -> None:
    if not _TENANT_SCHEMA.match(schema):
        raise ValueError(f"Unsafe schema name {schema!r}")
    with connection.cursor() as cursor:
        cursor.execute("SET LOCAL lock_timeout = '10s'")
        # Check foreign keys now, not at commit, when the files are already gone.
        cursor.execute("SET CONSTRAINTS ALL IMMEDIATE")
        cursor.execute(f"DROP SCHEMA {connection.ops.quote_name(schema)} CASCADE")
    if schema_exists(schema):
        raise RuntimeError(f"Schema {schema} is still there after the drop")


def _delete_files(keys: Iterable[str]) -> int:
    """Delete stored files and confirm each is gone. Missing ones are fine."""
    deleted = 0
    for key in keys:
        if default_storage.exists(key):
            default_storage.delete(key)
            deleted += 1
        if default_storage.exists(key):
            raise RuntimeError("A stored report file could not be deleted")
    return deleted


def complete_offboarding(
    tenant_id: uuid.UUID, actor: Actor, *, waive_reason: str | None
) -> Tenant:
    """Doc 04 §4.3 steps 4 and 5: delete the lab, or change nothing.

    The drop, the domain, the subscription, the status and the audit row are
    one database transaction. Files go last inside it, so a storage failure
    also brings the schema back and the step can simply be run again.
    """
    from apps.platform.tasks import tenant_file_keys
    from apps.platform.views_metrics import METRICS_CACHE_KEY

    tenant = Tenant.objects.get(id=tenant_id)
    started = _require_offboarding(tenant)
    elapsed = (timezone.now() - started.at).days
    if elapsed < GRACE_DAYS and waive_reason is None:
        raise LifecycleError(
            "grace_not_elapsed",
            "Grace period not elapsed",
            f"Schema drop requires {GRACE_DAYS} days grace after offboarding "
            f"start ({elapsed} elapsed). Pass waive_grace=true with "
            "waive_reason to override.",
            409,
        )
    export = _final_export(tenant, started.at)
    generated = (
        PlatformAudit.objects.filter(
            entity_id=tenant.id,
            action="tenant.export_generated",
            after_jsonb__export_id=str(export.id),
        )
        .order_by("-at")
        .first()
    )

    step = "final_backup"
    try:
        final_dump = backups.store_final_dump(tenant.schema_name)
        with schema_context(tenant.schema_name):
            owner_email = (
                StaffUser.objects.filter(id=export.requested_by_id)
                .values_list("email", flat=True)
                .get()
            )

        step = "schema_drop"
        with transaction.atomic():
            tenant = _lock(tenant_id)
            if _require_offboarding(tenant).id != started.id:
                raise _wrong_state("Offboarding was restarted. Check the lab again.")
            with schema_context(tenant.schema_name):
                # Its folder, plus older files recorded outside it. An unfinished
                # PDF nobody was ever given is only in the folder.
                keys = {
                    *stored_files(lab_folder()),
                    *tenant_file_keys(include_exports=True),
                } - {export.bundle_key}
            _drop_schema(tenant.schema_name)
            domains, _ = Domain.objects.filter(tenant=tenant).delete()
            WhatsAppNumber.objects.filter(tenant=tenant).delete()
            now = timezone.now()
            Subscription.objects.filter(tenant=tenant).exclude(
                status__in=(
                    Subscription.Status.CANCELLED,
                    Subscription.Status.EXPIRED,
                )
            ).update(
                status=Subscription.Status.CANCELLED,
                ends_at=now,
                next_due=None,
                updated_at=now,
            )
            before = {"status": tenant.status}
            tenant.status = Tenant.Status.DELETED
            tenant.save(update_fields=["status", "updated_at"])
            after: dict[str, Any] = {
                "status": tenant.status,
                "schema_dropped_at": now.isoformat(),
                "domains_deleted": domains,
                "files_deleted": len(keys),
                "final_backup": final_dump,
                "export_bundle_key": export.bundle_key,
                "export_manifest_sha256": (
                    (generated.after_jsonb or {}).get("manifest_sha256")
                    if generated
                    else None
                ),
            }
            if waive_reason is not None:
                after |= {"grace_waived": True, "waive_reason": waive_reason}
            actor.audit(tenant, "tenant.schema_dropped", before, after)
            if schema_exists(tenant.schema_name):
                raise RuntimeError("The schema came back before the commit")
            step = "file_deletion"
            _delete_files(keys)
    except LifecycleError:
        raise
    except backups.BackupNotConfigured as exc:
        raise LifecycleError(
            "backup_not_configured",
            "Backups are not set up",
            f"A final encrypted backup is required before deletion. {exc} "
            "Nothing was deleted.",
            503,
        ) from exc
    except Exception as exc:
        logger.exception("Offboarding of %s failed at %s", tenant.slug, step)
        actor.audit(
            tenant,
            "tenant.offboarding_failed",
            None,
            {"step": step, "error": type(exc).__name__},
        )
        raise LifecycleError(
            "offboarding_failed",
            "Offboarding not completed",
            f"The lab was not deleted: the {step.replace('_', ' ')} step failed. "
            "It is still suspended and its records are intact."
            + (
                " Some report files may already be gone; the Owner's export and "
                "the last backup still have them."
                if step == "file_deletion"
                else ""
            )
            + " You can try again.",
            500,
        ) from exc

    invalidate_access_mode_cache(tenant.slug)
    with suppress(Exception):
        cache.delete(METRICS_CACHE_KEY)
    _mail_owner(
        tenant,
        owner_email,
        f"{tenant.name} has been deleted from LabFlow",
        f"{tenant.name} and its data were permanently deleted on "
        f"{timezone.localtime(now):%d %B %Y}.\n\n"
        f"Your data export was prepared on "
        f"{timezone.localtime(export.completed_at):%d %B %Y}. "
        f"We keep that file for {EXPORT_KEEP_DAYS} days in case you need it again.\n"
        "Encrypted backups expire within 35 days. A record that the lab existed, "
        "with these dates, is kept.\n",
    )
    return tenant


def purge_expired_exports() -> int:
    """Destroy export bundles of labs dropped over 90 days ago (Doc 08 §13.3)."""
    cutoff = timezone.now() - timedelta(days=EXPORT_KEEP_DAYS)
    done = set(
        PlatformAudit.objects.filter(action="tenant.retention_completed").values_list(
            "entity_id", flat=True
        )
    )
    purged = 0
    for drop in PlatformAudit.objects.filter(
        action="tenant.schema_dropped", at__lte=cutoff
    ).exclude(entity_id__in=done):
        details = drop.after_jsonb or {}
        key = details.get("export_bundle_key")
        if not key:
            continue
        _delete_files([key])
        PlatformAudit.objects.create(
            actor_id=None,
            action="tenant.retention_completed",
            entity_type="tenant",
            entity_id=drop.entity_id,
            after_jsonb={
                "export_bundle_key": key,
                "manifest_sha256": details.get("export_manifest_sha256"),
            },
        )
        purged += 1
    return purged
