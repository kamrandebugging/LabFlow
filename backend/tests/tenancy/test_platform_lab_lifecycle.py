"""Suspending a lab closes it; deleting a lab deletes it (Doc 04 §4.2, §4.3)."""

from __future__ import annotations

import json
import zipfile
from datetime import timedelta
from pathlib import Path
from typing import Any
from unittest.mock import patch

import pytest
from django.contrib.auth.hashers import make_password
from django.core import mail
from django.core.cache import cache
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.core.management import call_command
from django.db import connection
from django.test import Client
from django_tenants.utils import schema_exists, tenant_context

from apps.accounts.auth_service import AuthService
from apps.accounts.models import DataExport, Role, StaffUser
from apps.core.models import Domain, PlatformAudit, Subscription, Tenant
from apps.core.tenant_files import lab_folder
from apps.platform import lifecycle
from apps.platform.backups import BackupNotConfigured
from apps.reports.models import Report, ReportVersion
from tests.factories import PlatformUserFactory
from tests.factories.branch import BranchFactory
from tests.factories.reports import ReportFactory, ReportVersionFactory
from tests.factories.samples import SampleFactory
from tests.factories.staff_user import StaffUserFactory
from tests.platform_client import OperatorClient

PASSWORD = "Correct-Horse-Battery-91"
HOST = "tenant-a.localhost"
STAFF = {
    Role.OWNER: "owner@closing.test",
    Role.MANAGER: "manager@closing.test",
    Role.RECEPTION: "reception@closing.test",
}
WAIVED = {
    "confirm_schema_drop": True,
    "waive_grace": True,
    "waive_reason": "Automated test",
}

pytestmark = [pytest.mark.django_db, pytest.mark.tenancy]


@pytest.fixture(autouse=True)
def _clear_cache() -> Any:
    cache.clear()
    yield
    cache.clear()


@pytest.fixture(autouse=True)
def _own_file_storage(settings: Any, tmp_path: Path) -> None:
    settings.MEDIA_ROOT = str(tmp_path / "media")


@pytest.fixture
def lab(tenant_a: Tenant) -> Tenant:
    with tenant_context(tenant_a):
        branch = BranchFactory(code="CLS", name="Closing Branch")
        for role, email in STAFF.items():
            StaffUserFactory(
                role=role,
                branch=None if role == Role.OWNER else branch,
                email=email,
                password_hash=make_password(PASSWORD),
                totp_enabled=role != Role.RECEPTION,
            )
        report = ReportFactory(
            sample=SampleFactory(branch=branch),
            status=Report.Status.FINAL,
            current_version=1,
        )
        version: Any = ReportVersionFactory(report=report, version=1)
        default_storage.save(version.pdf_key, ContentFile(b"%PDF-1.4 lab report"))
    default_storage.save("reports/someone-else/1.pdf", ContentFile(b"%PDF other lab"))
    return tenant_a


@pytest.fixture
def console() -> Any:
    class Console:
        def __init__(self) -> None:
            self.client = OperatorClient(PlatformUserFactory(totp_enabled=True))

        def __call__(self, lab: Tenant, action: str, **body: Any) -> Any:
            return self.client.post(
                f"/api/v1/platform/tenants/{lab.id}/{action}",
                body,
                format="json",
                HTTP_HOST="localhost",
            )

    return Console()


def _login(email: str) -> Any:
    return Client(HTTP_HOST=HOST).post(
        "/api/v1/auth/login",
        {"email": email, "password": PASSWORD},
        content_type="application/json",
    )


def _register_patient(access: str) -> Any:
    return Client(HTTP_HOST=HOST).post(
        "/api/v1/patients",
        {"full_name": "After Suspension", "sex": "female", "age_years": 30},
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {access}",
    )


def _code(response: Any) -> str:
    body = response.json()
    return str(body.get("code") or body.get("error", {}).get("code"))


def _start_offboarding(
    console: Any, lab: Tenant, on_commit: Any, *, run_export: bool = True
) -> None:
    with on_commit(execute=run_export):
        assert console(lab, "offboard").status_code == 202


# ---------------------------------------------------------------------------
# Suspension
# ---------------------------------------------------------------------------


def test_suspension_locks_out_everyone_until_reactivation(
    lab: Tenant, console: Any
) -> None:
    signed_in = Client(HTTP_HOST=HOST)
    session = signed_in.post(
        "/api/v1/auth/login",
        {"email": STAFF[Role.RECEPTION], "password": PASSWORD},
        content_type="application/json",
    ).json()["access"]
    assert _code(_register_patient(session)) != "tenant_suspended"

    assert console(lab, "suspend", reason="Unpaid").status_code == 200

    # Nobody can sign in, and an open session stops on its next request.
    for email in STAFF.values():
        refused = _login(email)
        assert (refused.status_code, _code(refused)) == (403, "tenant_suspended")
    for blocked in (
        _register_patient(session),
        signed_in.get("/api/v1/auth/me", HTTP_AUTHORIZATION=f"Bearer {session}"),
        signed_in.post("/api/v1/auth/refresh"),
    ):
        assert (blocked.status_code, _code(blocked)) == (403, "tenant_suspended")
    # The sign-in page can still show the lab's name.
    assert Client(HTTP_HOST=HOST).get("/api/v1/auth/tenant").status_code == 200

    assert console(lab, "reactivate").status_code == 200

    # The lab opens again, but no session from before comes back to life.
    assert _login(STAFF[Role.RECEPTION]).status_code == 200
    assert _register_patient(session).status_code == 401
    assert signed_in.post("/api/v1/auth/refresh").status_code == 401


def test_an_issued_patient_link_survives_suspension(lab: Tenant, console: Any) -> None:
    with tenant_context(lab):
        owner = StaffUser.objects.get(role=Role.OWNER, email=STAFF[Role.OWNER])
        access = AuthService.create_session(user=owner, tenant_id="tenant_a")["access"]
        report = Report.objects.get()
    issued = Client(HTTP_HOST=HOST).post(
        f"/api/v1/reports/{report.id}/access-token",
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {access}",
    )
    assert issued.status_code == 201, issued.content
    token = issued.json()["link"].rsplit("/", 1)[-1]

    assert console(lab, "suspend", reason="Unpaid").status_code == 200

    opened = Client(HTTP_HOST=HOST).get(f"/api/v1/report-access/{token}")
    assert opened.status_code == 302, opened.content
    pdf = Client(HTTP_HOST=HOST).get(opened["Location"])
    assert pdf.status_code == 200
    assert b"".join(pdf).startswith(b"%PDF")


# ---------------------------------------------------------------------------
# Deletion
# ---------------------------------------------------------------------------


def test_offboarding_really_deletes_the_lab(
    lab: Tenant, console: Any, django_capture_on_commit_callbacks: Any
) -> None:
    _start_offboarding(console, lab, django_capture_on_commit_callbacks)

    with tenant_context(lab):
        export = DataExport.objects.get()
        pdf_key = ReportVersion.objects.get().pdf_key
    # The recorded report has an old path. The lab's folder also holds a file
    # that no row knows, and another lab's folder has a similar name.
    unrecorded = f"{lab_folder(lab.schema_name)}reports/unfinished/2.pdf"
    neighbour = f"{lab_folder(lab.schema_name).rstrip('/')}2/reports/a/1.pdf"
    for key in (unrecorded, neighbour):
        default_storage.save(key, ContentFile(b"%PDF"))
    assert export.status == DataExport.Status.COMPLETE and export.bundle_key
    with (
        default_storage.open(export.bundle_key, "rb") as bundle,
        zipfile.ZipFile(bundle) as archive,
    ):
        names = archive.namelist()
        assert json.loads(archive.read("manifest.json"))["missing_files"] == []
    assert f"reports/{pdf_key}" in names
    assert mail.outbox[-1].to == [STAFF[Role.OWNER]]
    assert str(export.download_url) in str(mail.outbox[-1].body)
    assert _code(_login(STAFF[Role.OWNER])) == "tenant_suspended"

    no_waiver = console(lab, "complete-offboarding", confirm_schema_drop=True)
    assert (no_waiver.status_code, _code(no_waiver)) == (409, "grace_not_elapsed")
    assert schema_exists(lab.schema_name)

    with patch.object(
        lifecycle.backups, "store_final_dump", return_value="backups/offboarding/x"
    ) as dump:
        done = console(lab, "complete-offboarding", **WAIVED)

    assert done.status_code == 200, done.content
    dump.assert_called_once_with(lab.schema_name)
    assert not schema_exists(lab.schema_name)
    assert not Domain.objects.filter(tenant=lab).exists()
    assert not default_storage.exists(pdf_key)
    assert not default_storage.exists(unrecorded)
    assert default_storage.exists(neighbour)
    assert default_storage.exists("reports/someone-else/1.pdf")
    assert default_storage.exists(export.bundle_key)
    assert set(
        Subscription.objects.filter(tenant=lab).values_list("status", flat=True)
    ) == {"cancelled"}
    assert Tenant.objects.get(pk=lab.pk).status == Tenant.Status.DELETED
    audit = PlatformAudit.objects.get(action="tenant.schema_dropped", entity_id=lab.id)
    assert (audit.after_jsonb or {})["grace_waived"] is True
    assert (audit.after_jsonb or {})["export_manifest_sha256"]
    assert _login(STAFF[Role.OWNER]).status_code == 404

    # Saving the row again must not bring an empty schema back.
    Tenant.objects.get(pk=lab.pk).save()
    assert not schema_exists(lab.schema_name)

    # Nothing left to do a second time, or to act on.
    for action, body in (
        ("complete-offboarding", WAIVED),
        ("offboard", {}),
        ("reactivate", {}),
        ("suspend", {"reason": "x"}),
        ("owner/enrollment-link", {}),
        ("owner/reset-2fa", {}),
    ):
        again = console(lab, action, **body)
        assert again.status_code == 409, (action, again.content)
    assert (
        PlatformAudit.objects.filter(
            action="tenant.schema_dropped", entity_id=lab.id
        ).count()
        == 1
    )


@pytest.mark.parametrize("broken", ["_drop_schema", "_delete_files", "final_dump"])
def test_a_failed_step_never_reports_deleted(
    lab: Tenant,
    console: Any,
    django_capture_on_commit_callbacks: Any,
    broken: str,
) -> None:
    _start_offboarding(console, lab, django_capture_on_commit_callbacks)
    with tenant_context(lab):
        staff_before = StaffUser.objects.count()
    dump: dict[str, Any] = {"return_value": "backups/offboarding/x"}
    extra = patch.object(lifecycle, "logger")  # keeps the expected error quiet
    if broken == "final_dump":
        dump = {"side_effect": RuntimeError("bucket down")}
    else:
        extra = patch.object(lifecycle, broken, side_effect=RuntimeError("boom"))

    with patch.object(lifecycle.backups, "store_final_dump", **dump), extra:
        failed = console(lab, "complete-offboarding", **WAIVED)

    assert (failed.status_code, _code(failed)) == (500, "offboarding_failed")
    connection.set_schema_to_public()
    assert Tenant.objects.get(pk=lab.pk).status == Tenant.Status.SUSPENDED
    assert Domain.objects.filter(tenant=lab).exists()
    with tenant_context(lab):
        assert StaffUser.objects.count() == staff_before
        assert ReportVersion.objects.count() == 1
    actions = PlatformAudit.objects.filter(entity_id=lab.id).values_list(
        "action", flat=True
    )
    assert "tenant.offboarding_failed" in actions
    assert "tenant.schema_dropped" not in actions


def test_no_backup_setup_means_no_deletion(
    lab: Tenant, console: Any, django_capture_on_commit_callbacks: Any
) -> None:
    _start_offboarding(console, lab, django_capture_on_commit_callbacks)

    with patch.object(
        lifecycle.backups,
        "store_final_dump",
        side_effect=BackupNotConfigured("AGE_RECIPIENT_BACKUP is not set."),
    ):
        refused = console(lab, "complete-offboarding", **WAIVED)

    assert (refused.status_code, _code(refused)) == (503, "backup_not_configured")
    assert schema_exists(lab.schema_name)


def test_deletion_waits_for_the_owner_export(
    lab: Tenant, console: Any, django_capture_on_commit_callbacks: Any
) -> None:
    _start_offboarding(
        console, lab, django_capture_on_commit_callbacks, run_export=False
    )

    refused = console(lab, "complete-offboarding", **WAIVED)

    assert (refused.status_code, _code(refused)) == (409, "export_not_ready")
    assert schema_exists(lab.schema_name)


def test_reactivating_cancels_the_offboarding(
    lab: Tenant, console: Any, django_capture_on_commit_callbacks: Any
) -> None:
    _start_offboarding(console, lab, django_capture_on_commit_callbacks)
    detail = f"/api/v1/platform/tenants/{lab.id}"
    shown = console.client.get(detail, HTTP_HOST="localhost").json()["offboarding"]
    assert shown["export_ready"] is True and shown["grace_elapsed"] is False

    assert console(lab, "reactivate").status_code == 200
    assert console(lab, "suspend", reason="Another reason").status_code == 200

    assert (
        console.client.get(detail, HTTP_HOST="localhost").json()["offboarding"] is None
    )
    refused = console(lab, "complete-offboarding", **WAIVED)
    assert (refused.status_code, _code(refused)) == (409, "invalid_state_transition")


def test_the_grace_period_ends_by_itself(
    lab: Tenant, console: Any, django_capture_on_commit_callbacks: Any
) -> None:
    long_ago = lifecycle.timezone.now() - timedelta(days=lifecycle.GRACE_DAYS, hours=1)
    PlatformAudit.objects.create(
        action="tenant.offboarding_started",
        entity_type="tenant",
        entity_id=lab.id,
    )
    with connection.cursor() as cursor:
        cursor.execute(
            "UPDATE platform_audit SET at = %s WHERE entity_id = %s", [long_ago, lab.id]
        )
    Tenant.objects.filter(pk=lab.pk).update(status=Tenant.Status.SUSPENDED)
    with django_capture_on_commit_callbacks(execute=True):
        first = console(lab, "complete-offboarding", confirm_schema_drop=True)
    assert _code(first) == "export_not_ready"

    with patch.object(lifecycle.backups, "store_final_dump", return_value="x"):
        done = console(lab, "complete-offboarding", confirm_schema_drop=True)

    assert done.status_code == 200, done.content
    assert not schema_exists(lab.schema_name)


def test_migrations_and_nightly_loops_skip_a_deleted_lab(tenant_a: Tenant) -> None:
    Tenant.objects.create(
        slug="gonelab",
        schema_name="tenant_gonelab",
        name="Gone Lab",
        status=Tenant.Status.DELETED,
    )
    assert not schema_exists("tenant_gonelab")

    call_command("migrate_schemas", tenant=True, verbosity=0)
    call_command("anomaly_sweep")
    from apps.accounts.tasks import cleanup_expired_tokens_task

    assert cleanup_expired_tokens_task()["status"] == "success"
    assert not schema_exists("tenant_gonelab")


def test_the_final_export_is_destroyed_after_ninety_days(lab: Tenant) -> None:
    key = f"exports/{lab.schema_name}/final/export.zip"
    default_storage.save(key, ContentFile(b"zip"))
    PlatformAudit.objects.create(
        action="tenant.schema_dropped",
        entity_type="tenant",
        entity_id=lab.id,
        after_jsonb={"export_bundle_key": key, "export_manifest_sha256": "abc"},
    )
    assert lifecycle.purge_expired_exports() == 0
    with connection.cursor() as cursor:
        cursor.execute(
            "UPDATE platform_audit SET at = now() - interval '91 days' "
            "WHERE entity_id = %s",
            [lab.id],
        )

    assert lifecycle.purge_expired_exports() == 1

    assert not default_storage.exists(key)
    assert lifecycle.purge_expired_exports() == 0
