"""Integration gate + usage measurement + real test connections.

Status semantics (locked design 5.2) — these change what the calling code
actually does; they are not labels:

- ``on``      — the service is called normally.
- ``limited`` — called ONLY when needed. For n8n: delivery-critical events
  (``report.ready``, ``settlement.approved``) still go out; the rest of the
  events stay PENDING in ``WebhookDelivery`` and flow out automatically once
  the service returns to ``on`` (the existing retry sweep drains them —
  that IS the queue fallback). For email: essential mail (password reset)
  still sends; digests and non-essential mail are skipped and recorded.
- ``off``     — not called at all. n8n events remain PENDING (queued, never
  silently dropped); email sends fail visibly (the Notification row is marked
  FAILED with ``email_service_off`` — an honest error, not a silent failure).

A service that was never connected has NO Integration row and behaves
exactly as before this feature (env-driven), preserving current behaviour.
"""

from __future__ import annotations

import json
import smtplib
import statistics
import time
from datetime import datetime
from decimal import Decimal
from typing import Any

from django.utils import timezone

from apps.core import safe_fetch
from apps.integrations import crypto
from apps.integrations.catalog import SERVICE_CATALOG
from apps.integrations.models import Integration, IntegrationUsage

#: n8n events that still fire when the service is Limited (patient-facing
#: report delivery + money delivery). Everything else queues.
N8N_ESSENTIAL_EVENTS = frozenset({"report.ready", "settlement.approved"})


def get_row(service_key: str) -> Integration | None:
    return Integration.objects.filter(service_key=service_key).first()


def gate_status(service_key: str) -> str | None:
    """Current gate: 'on'|'limited'|'off', or None when never connected."""
    row = get_row(service_key)
    if row is None or not row.is_connected:
        return None
    return row.status


def n8n_allows_event(event: str) -> bool:
    status = gate_status("n8n")
    if status is None or status == Integration.Status.ON:
        return True
    if status == Integration.Status.LIMITED:
        return event in N8N_ESSENTIAL_EVENTS
    return False


def email_allows(essential: bool) -> bool:
    status = gate_status("email")
    if status is None or status == Integration.Status.ON:
        return True
    if status == Integration.Status.LIMITED:
        return essential
    return False


def log_usage(
    row: Integration,
    *,
    kind: str,
    latency_ms: int | None,
    success: bool,
    cost_pkr: Decimal | None = None,
) -> None:
    """One measured call. Cost is only recorded when the service has a
    configured per-unit price; otherwise it stays NULL (never dressed up)."""
    if cost_pkr is None and row.cost_per_unit_pkr is not None:
        cost_pkr = row.cost_per_unit_pkr
    IntegrationUsage.objects.create(
        integration=row,
        kind=kind,
        latency_ms=latency_ms,
        success=success,
        cost_pkr=cost_pkr,
    )
    if latency_ms is not None:
        row.last_latency_ms = latency_ms
        row.last_health_check_at = timezone.now()
        row.save(update_fields=["last_latency_ms", "last_health_check_at"])


def today_metrics(rows: list[Integration]) -> dict[str, dict[str, Any]]:
    """Per-integration today aggregates — the ONLY source for the KPI strip.

    Unmeasured metrics come back as None so the UI shows '—' / 'No data yet'.
    """
    metrics: dict[str, dict[str, Any]] = {}
    if not rows:
        return metrics
    start = timezone.localdate()
    day_start = timezone.make_aware(datetime(start.year, start.month, start.day))
    ids = [row.id for row in rows]
    per_row: dict[Any, list[IntegrationUsage]] = {row.id: [] for row in rows}
    for usage in IntegrationUsage.objects.filter(
        integration_id__in=ids, occurred_at__gte=day_start
    ):
        per_row.setdefault(usage.integration_id, []).append(usage)
    for row in rows:
        uses = per_row.get(row.id, [])
        total_calls = len(uses)
        latencies = [u.latency_ms for u in uses if u.latency_ms is not None]
        costs = [u.cost_pkr for u in uses if u.cost_pkr is not None]
        metrics[row.service_key] = {
            "calls_today": total_calls,
            "cost_today": sum(costs, Decimal("0.00")) if costs else None,
            "median_latency_ms": (
                int(statistics.median(latencies)) if latencies else None
            ),
            # Uptime is not tracked by any backend surface today (reported gap).
            "uptime": None,
        }
    return metrics


def _email_credentials(row: Integration) -> dict[str, str]:
    creds = crypto.decrypt_credentials(row.credentials_encrypted)
    return creds


def test_connection_email(creds: dict[str, str]) -> tuple[bool, int | None, str | None]:
    """REAL SMTP probe: TCP connect + HELO + (STARTTLS when asked) + LOGIN.

    Nothing is sent and nothing is saved until this returns ok."""
    host = (creds.get("host") or "").strip()
    port_raw = (creds.get("port") or "").strip()
    user = (creds.get("username") or "").strip()
    password = creds.get("password") or ""
    if not host or not port_raw:
        return False, None, "SMTP host and port are required."
    try:
        port = int(port_raw)
    except ValueError:
        return False, None, "SMTP port must be a number."
    try:
        safe_fetch.validate_host(host, port)
    except safe_fetch.UnsafeURLError:
        return False, None, "SMTP host is not allowed (private/invalid address)."
    started = time.monotonic()
    try:
        with smtplib.SMTP(host, port, timeout=10) as smtp:
            smtp.ehlo()
            if port == 587:
                smtp.starttls()
                smtp.ehlo()
            if user:
                smtp.login(user, password)
        latency = int((time.monotonic() - started) * 1000)
        return True, latency, None
    except smtplib.SMTPAuthenticationError:
        return False, None, "SMTP rejected the username or password."
    except (smtplib.SMTPException, OSError) as exc:
        return False, None, f"SMTP connection failed: {type(exc).__name__}."


def test_connection_n8n(creds: dict[str, str]) -> tuple[bool, int | None, str | None]:
    """REAL signed POST of a connection-test envelope to the webhook URL."""
    url = (creds.get("webhook_url") or "").strip()
    secret = creds.get("secret") or ""
    if not url or not secret:
        return False, None, "Webhook URL and signing secret are required."
    from apps.automation import signing

    body = json.dumps(
        {
            "event": "connection.test",
            "timestamp": int(time.time()),
            "data": {"source": "labflow-integrations-wizard"},
        },
        sort_keys=True,
        separators=(",", ":"),
    ).encode()
    headers = {"X-LabFlow-Signature": signing.sign_payload(body, secret)}
    started = time.monotonic()
    try:
        response = safe_fetch.post(url, data=body, headers=headers, timeout=10)
        latency = int((time.monotonic() - started) * 1000)
        if 200 <= response.status_code < 300:
            return True, latency, None
        return False, latency, f"n8n answered HTTP {response.status_code}."
    except safe_fetch.UnsafeURLError:
        return False, None, "Webhook URL is not allowed (private/invalid address)."
    except safe_fetch.SafeFetchError as exc:
        return False, None, f"n8n webhook failed: {exc}."


def run_test_connection(
    service_key: str, creds: dict[str, str]
) -> tuple[bool, int | None, str | None]:
    if service_key == "email":
        return test_connection_email(creds)
    if service_key == "n8n":
        return test_connection_n8n(creds)
    entry = SERVICE_CATALOG.get(service_key)
    if entry is None or not entry.available:
        return False, None, "This service cannot be connected yet (Coming soon)."
    return False, None, "No test connection implemented for this service."
