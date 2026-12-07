"""Task 5: cancelling a settlement must record why.

On main, POST /settlements/{id}/cancel accepted an empty body: money owed
to a partner could be cancelled with no reason, and the audit row only held
{"status": "CANCELLED"}.
"""

from __future__ import annotations

import pytest
from django_tenants.utils import schema_context
from rest_framework.test import APIClient

from apps.accounts.models import AuditLog
from apps.core.models import Subscription, Tenant
from apps.partners.models import Settlement
from tests.partners import test_lab42_settlement_workflow as _lab42
from tests.partners.test_lab42_settlement_workflow import (
    _auth,
    _draft_settlement,
    _etag,
    _make_owner,
)

# Reuse the lab42 fixtures (full-access subscription, tenant-host client).
active_subscription = _lab42.active_subscription
api_client = _lab42.api_client


def _cancel(api_client: APIClient, settlement: Settlement, body: object) -> object:
    return api_client.post(
        f"/api/v1/settlements/{settlement.id}/cancel",
        body,
        format="json",
        HTTP_IF_MATCH=_etag(settlement),
    )


@pytest.mark.django_db
@pytest.mark.parametrize(
    "body", [{}, {"reason": ""}, {"reason": "   "}, {"reason": "x"}]
)
def test_cancel_without_reason_is_rejected(
    tenant_a: Tenant,
    api_client: APIClient,
    active_subscription: Subscription,
    body: object,
) -> None:
    owner = _make_owner(tenant_a)
    settlement = _draft_settlement(tenant_a)
    _auth(api_client, owner, tenant_a)

    resp = _cancel(api_client, settlement, body)

    assert resp.status_code == 422, resp.content[:300]
    assert resp.json()["error"]["code"] == "cancel_reason_required"
    with schema_context(tenant_a.schema_name):
        settlement.refresh_from_db()
        assert settlement.status == Settlement.Status.DRAFT


@pytest.mark.django_db
def test_cancel_reason_is_kept_in_audit(
    tenant_a: Tenant, api_client: APIClient, active_subscription: Subscription
) -> None:
    owner = _make_owner(tenant_a)
    settlement = _draft_settlement(tenant_a)
    _auth(api_client, owner, tenant_a)

    resp = _cancel(
        api_client, settlement, {"reason": "  Drafted for the   wrong month "}
    )

    assert resp.status_code == 200, resp.content[:300]
    with schema_context(tenant_a.schema_name):
        row = AuditLog.objects.get(
            action="settlement.cancelled", entity_id=settlement.id
        )
        assert (row.after_jsonb or {}).get("reason") == "Drafted for the wrong month"
