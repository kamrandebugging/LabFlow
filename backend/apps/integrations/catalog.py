"""Static catalog of connectable services (Admin Foundation, Screen 5).

Honesty rule for the whole module: a service is ``available`` ONLY when the
backend can actually call it and run a REAL test connection. Availability was
verified against the code at 2026-12-01:

- email  — Django ``MAILERS`` SMTP plumbing exists (config/settings/base.py)
  and ``smtplib`` is stdlib → connectable + testable.
- n8n    — signed webhook POSTs exist (apps/automation) → connectable +
  testable.
- whatsapp — v1 sends are click-to-send ``wa.me`` URLs handed to staff/n8n
  (apps/reports/tasks.py). There is no Meta Cloud API client and no SDK in
  requirements, so a real API test cannot be run → Coming soon.
- sms / openai / payment — no integration exists anywhere in the repo →
  Coming soon.
- storage — R2/MinIO is provisioned by infrastructure (env/terraform), the
  Django layer has no storage SDK dependency to test with → Coming soon.

``cost_per_unit_pkr`` is set ONLY where the price is genuinely known: self-
hosted n8n and configured SMTP have no per-unit metering, so they are 0 with
unit ``message``; unknown prices stay ``None`` and the UI must render
"Price not set". Never invent a price.
"""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal


@dataclass(frozen=True)
class CatalogEntry:
    service_key: str
    available: bool
    region: str
    cost_per_unit_pkr: Decimal | None
    cost_unit: str
    # Credential fields the Connect wizard collects, in order.
    # (field_key, required, secret)
    credential_fields: tuple[tuple[str, bool, bool], ...]
    # Whether the calling code checks this service's status (5.2 gating).
    gated_by_status: bool


SERVICE_CATALOG: dict[str, CatalogEntry] = {
    "email": CatalogEntry(
        service_key="email",
        available=True,
        region="Global",
        cost_per_unit_pkr=Decimal("0.00"),
        cost_unit="message",
        credential_fields=(
            ("host", True, False),
            ("port", True, False),
            ("username", True, False),
            ("password", True, True),
        ),
        gated_by_status=True,
    ),
    "n8n": CatalogEntry(
        service_key="n8n",
        available=True,
        region="Global",
        cost_per_unit_pkr=Decimal("0.00"),
        cost_unit="call",
        credential_fields=(("webhook_url", True, False), ("secret", True, True)),
        gated_by_status=True,
    ),
    "whatsapp": CatalogEntry(
        service_key="whatsapp",
        available=False,
        region="Global",
        cost_per_unit_pkr=None,
        cost_unit="message",
        credential_fields=(
            ("business_phone_number", True, False),
            ("access_token", True, True),
        ),
        gated_by_status=False,
    ),
    "sms": CatalogEntry(
        service_key="sms",
        available=False,
        region="PK",
        cost_per_unit_pkr=None,
        cost_unit="message",
        credential_fields=(("api_key", True, True), ("sender_id", True, False)),
        gated_by_status=False,
    ),
    "storage": CatalogEntry(
        service_key="storage",
        available=False,
        region="Global",
        cost_per_unit_pkr=None,
        cost_unit="call",
        credential_fields=(("endpoint_url", True, False), ("token", True, True)),
        gated_by_status=False,
    ),
    "openai": CatalogEntry(
        service_key="openai",
        available=False,
        region="Global",
        cost_per_unit_pkr=None,
        cost_unit="call",
        credential_fields=(("api_key", True, True),),
        gated_by_status=False,
    ),
    "payment": CatalogEntry(
        service_key="payment",
        available=False,
        region="PK",
        cost_per_unit_pkr=None,
        cost_unit="call",
        credential_fields=(("public_key", True, False), ("secret_key", True, True)),
        gated_by_status=False,
    ),
}
