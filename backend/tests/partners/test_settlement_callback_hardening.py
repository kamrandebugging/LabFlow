"""Task 4: settlement delivery callback must not be forgeable or replayable.

Root cause on main:
- ``POST /api/v1/settlements/delivery-callback`` verified callbacks with the
  OUTBOUND webhook secret over the same body Django sends to n8n. The
  ``signature`` Django stores and sends with the outbound request was
  therefore already a valid callback signature: replaying the outbound
  payload marked the settlement SENT although no email went out. No
  timestamp window, no nonce, no callback key, and the body's status was
  ignored.
- Dispatch told n8n to call that weak route instead of the hardened
  ``/api/v1/webhooks/n8n/settlement-delivery`` (Doc 06 §10).
- The payload's ``tenant_slug`` was the schema name; the hardened route
  compares it with ``tenant.slug`` (``demo-isb`` vs ``tenant_demo_isb``), so a
  real tenant's callback could never succeed there.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import time
from typing import Any, cast

import pytest
from django.test import Client, override_settings
from django_tenants.utils import schema_context

from apps.accounts.models import Role, StaffUser
from apps.automation.models import WebhookDelivery
from apps.core.models import Tenant
from apps.partners.delivery import dispatch_settlement_delivery
from apps.partners.models import Settlement
from tests.factories.accounts import StaffUserFactory
from tests.factories.branches import BranchFactory
from tests.factories.partners import ReferralPartnerFactory, SettlementFactory

HOST = "tenant-a.localhost"
LEGACY_URL = "/api/v1/settlements/delivery-callback"
HARDENED_URL = "/api/v1/webhooks/n8n/settlement-delivery"
CALLBACK_KEY = "k" * 40
HMAC_SECRET = "s" * 40


def _dispatch(tenant: Tenant) -> tuple[Settlement, dict[str, Any], str]:
    """Approved settlement + the exact payload/signature sent to n8n."""
    with schema_context(tenant.schema_name):
        owner = cast(
            StaffUser, StaffUserFactory(branch=BranchFactory(), role=Role.OWNER)
        )
        partner = ReferralPartnerFactory(email="doc@example.com")
        settlement = cast(
            Settlement,
            SettlementFactory(
                referral_partner=partner, status=Settlement.Status.APPROVED
            ),
        )
        with pytest.MonkeyPatch.context() as mp:
            mp.setattr(
                "apps.partners.tasks.deliver_settlement_task.delay",
                lambda *a, **k: None,
            )
            notif = dispatch_settlement_delivery(settlement, actor=owner)
        hook = WebhookDelivery.objects.get(idempotency_key=notif.idempotency_key)
        payload = dict(hook.payload_jsonb)
        signature = str(payload.pop("signature"))
    return settlement, payload, signature


def _status(tenant: Tenant, settlement: Settlement) -> str:
    with schema_context(tenant.schema_name):
        return str(Settlement.objects.get(id=settlement.id).status)


@pytest.mark.django_db(transaction=True)
def test_replayed_outbound_payload_cannot_mark_settlement_sent(
    tenant_a: Tenant,
) -> None:
    settlement, payload, outbound_sig = _dispatch(tenant_a)

    resp = Client().post(
        LEGACY_URL,
        data=json.dumps(payload),
        content_type="application/json",
        HTTP_HOST=HOST,
        HTTP_X_LABFLOW_SIGNATURE=outbound_sig,
    )

    assert resp.status_code == 410, resp.content
    assert _status(tenant_a, settlement) == Settlement.Status.APPROVED


@pytest.mark.django_db(transaction=True)
def test_dispatch_points_n8n_at_hardened_callback_with_public_slug(
    tenant_a: Tenant,
) -> None:
    Tenant.objects.filter(id=tenant_a.id).update(slug="lab-a")
    try:
        _, payload, _ = _dispatch(tenant_a)
    finally:
        Tenant.objects.filter(id=tenant_a.id).update(slug="tenant_a")

    assert payload["callback_url"].endswith(HARDENED_URL)
    assert payload["tenant_slug"] == "lab-a"


def _signed(raw: bytes, ts: int) -> str:
    return hmac.new(
        HMAC_SECRET.encode(), str(ts).encode() + b"." + raw, hashlib.sha256
    ).hexdigest()


@pytest.mark.django_db(transaction=True)
@override_settings(
    N8N_CALLBACK_KEY=CALLBACK_KEY,
    N8N_CALLBACK_HMAC_SECRET=HMAC_SECRET,
    N8N_CALLBACK_REQUIRE_SIGNATURE=True,
)
def test_hardened_callback_end_to_end_rejects_stale_and_replay(
    tenant_a: Tenant,
) -> None:
    settlement, payload, outbound_sig = _dispatch(tenant_a)
    body = {
        "tenant_slug": payload["tenant_slug"],
        "idempotency_key": payload["idempotency_key"],
        "settlement_id": payload["data"]["settlement_id"],
        "status": "SENT",
    }
    raw = json.dumps(body).encode()

    def post(sig: str, ts: int) -> Any:
        return Client().post(
            HARDENED_URL,
            data=raw,
            content_type="application/json",
            HTTP_HOST=HOST,
            HTTP_X_LABFLOW_CALLBACK_KEY=CALLBACK_KEY,
            HTTP_X_LABFLOW_SIGNATURE=sig,
            HTTP_X_LABFLOW_TIMESTAMP=str(ts),
        )

    now = int(time.time())
    # The outbound signature is worthless here.
    assert post(outbound_sig, now).status_code == 401
    # Correctly signed but 10 minutes old.
    assert post(_signed(raw, now - 600), now - 600).status_code == 401
    assert _status(tenant_a, settlement) == Settlement.Status.APPROVED

    good = _signed(raw, now)
    first = post(good, now)
    assert first.status_code == 200, first.content
    assert _status(tenant_a, settlement) == Settlement.Status.SENT
    # Same signed callback again: refused as a replay.
    assert post(good, now).status_code == 409
