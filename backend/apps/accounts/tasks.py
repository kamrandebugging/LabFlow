"""Accounts Celery tasks (LAB-49 fix-up: keep network I/O off the request path)."""

from __future__ import annotations

import logging
from datetime import timedelta
from typing import Any

from celery import shared_task

logger = logging.getLogger(__name__)


@shared_task(name="accounts.cleanup_expired_tokens")
def cleanup_expired_tokens_task() -> dict[str, Any]:
    """Purge password-reset tokens older than 30 days across tenant schemas."""
    from django.utils import timezone
    from django_tenants.utils import schema_context

    from apps.accounts.models import PasswordResetToken
    from apps.core.models import Tenant

    cutoff = timezone.now() - timedelta(days=30)
    total = 0
    for tenant in Tenant.objects.exclude(schema_name="public"):
        with schema_context(tenant.schema_name):
            deleted, _ = PasswordResetToken.objects.filter(
                created_at__lt=cutoff
            ).delete()
            logger.info(
                "accounts.cleanup_expired_tokens purged %s rows for %s",
                deleted,
                tenant.schema_name,
            )
            total += deleted
    return {"status": "success", "deleted": total}


@shared_task(name="accounts.send_password_reset_email", max_retries=3)
def send_password_reset_email_task(
    email: str, display_name: str, link: str, schema_name: str
) -> dict[str, Any]:
    """Deliver one password-reset link; retry transient SMTP failures.

    Connected Services gate (Admin Foundation, Screen 5): password-reset mail
    is ESSENTIAL mail, so Limited still sends and only Off blocks. When Off,
    the task returns an honest skip — it never pretends to have sent.
    """
    from django_tenants.utils import schema_context

    # The Connected Services rows live in the lab's schema, and a worker does
    # not start there.
    with schema_context(schema_name):
        return _deliver_password_reset(email, display_name, link)


def _deliver_password_reset(email: str, display_name: str, link: str) -> dict[str, Any]:
    from apps.accounts.emails import send_password_reset_email_to
    from apps.integrations.services import email_allows, get_row, log_usage

    if not email_allows(essential=True):
        logger.warning("password-reset mail skipped: Connected Services email is off")
        return {"sent": False, "skipped": "email_service_off"}

    import time as _time

    started = _time.monotonic()
    sent = send_password_reset_email_to(email, display_name, link)
    latency = int((_time.monotonic() - started) * 1000)
    row = get_row("email")
    if row is not None:
        log_usage(row, kind="email", latency_ms=latency, success=bool(sent))
    return {"sent": sent}


@shared_task(name="accounts.send_enrollment_link")
def send_enrollment_link_task(schema_name: str, credential_id: str) -> dict[str, bool]:
    """Mint a queued enrollment link's secret and email it.

    The arguments hold identifiers only: the secret is created here, so it
    never appears in the broker, task results or logs. No automatic retry; the
    issuer sends a new link if this one is recorded as failed.
    """
    from django_tenants.utils import schema_context

    from apps.accounts.emails import send_enrollment_link_email
    from apps.accounts.enrollment_service import EnrollmentService
    from apps.core.models import Tenant
    from apps.integrations.services import email_allows

    with schema_context(schema_name):
        armed = EnrollmentService.arm_link(credential_id)
        if armed is None:
            return {"sent": False}
        credential, token = armed
        sent = False
        if email_allows(essential=True):
            tenant = Tenant.objects.get(schema_name=schema_name)
            sent = send_enrollment_link_email(tenant, credential.staff_user, token)
        EnrollmentService.record_delivery(credential, sent=sent)
    return {"sent": sent}
