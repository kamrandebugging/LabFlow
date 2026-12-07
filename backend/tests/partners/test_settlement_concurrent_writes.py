"""Task 3: concurrent settlement writes must serialize (RS-29 for real).

``approve``, ``cancel`` and ``mark_paid`` used to read the row and check
If-Match + state OUTSIDE the transaction, then write without a row lock.
Two requests holding the same version token could both pass the check and
both write: last write wins, two audit rows, and an approve that loses to a
cancel still queued the finalize task (PDF + partner webhook).

These tests open the race window on purpose: right after the first request
passes its If-Match check, a second request (own thread, own DB connection)
runs the competing action with the same token. Exactly one may succeed.
"""

from __future__ import annotations

import threading
from typing import Any
from unittest.mock import patch

import pytest
from django.db import connection
from django_tenants.utils import schema_context

from apps.accounts.models import AuditLog, Role
from apps.core.models import Tenant
from apps.partners import services_settlements
from apps.partners.models import Settlement
from apps.partners.services_settlements import SettlementError, SettlementService
from tests.factories import (
    ReferralPartnerFactory,
    SettlementFactory,
    StaffUserFactory,
)


def _run(action: str, actor: Any, tenant: Tenant, sid: Any, etag: str) -> None:
    if action == "approve":
        SettlementService.approve(actor, tenant, sid, etag)
    elif action == "cancel":
        SettlementService.cancel(actor, tenant, sid, etag, reason="race test")
    else:
        SettlementService.mark_paid(actor, tenant, sid, etag, reference="TRX-1")


STATUS_AFTER = {
    "approve": Settlement.Status.APPROVED,
    "cancel": Settlement.Status.CANCELLED,
    "mark_paid": Settlement.Status.PAID,
}
AUDIT_ACTION = {
    "approve": "settlement.approved",
    "cancel": "settlement.cancelled",
    "mark_paid": "settlement.mark_paid",
}


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize(
    ("first", "second", "start_status"),
    [
        ("approve", "cancel", Settlement.Status.DRAFT),
        ("cancel", "approve", Settlement.Status.DRAFT),
        ("approve", "approve", Settlement.Status.DRAFT),
        ("mark_paid", "mark_paid", Settlement.Status.SENT),
    ],
)
def test_only_one_concurrent_write_wins(
    tenant_a: Tenant,
    first: str,
    second: str,
    start_status: str,
) -> None:
    with schema_context(tenant_a.schema_name):
        owner = StaffUserFactory(tenant_wide=True, role=Role.OWNER)
        settlement = SettlementFactory(
            referral_partner=ReferralPartnerFactory(email="doc@example.com"),
            status=start_status,
        )
        sid = settlement.id
        etag = settlement.updated_at.isoformat()

    outcome: dict[str, Any] = {}

    def other_request() -> None:
        try:
            with schema_context(tenant_a.schema_name):
                _run(second, owner, tenant_a, sid, etag)
            outcome["second"] = "ok"
        except SettlementError as exc:
            outcome["second"] = exc.error_code
        finally:
            connection.close()

    real_check = services_settlements._check_if_match
    racer = threading.Thread(target=other_request)

    def check_then_let_other_request_in(s: Settlement, if_match: str | None) -> None:
        real_check(s, if_match)
        if not racer.is_alive() and "started" not in outcome:
            outcome["started"] = True
            racer.start()
            # Give the other request time to write if nothing stops it.
            # With a row lock it blocks here until we commit instead.
            racer.join(timeout=2)

    with (
        patch.object(
            services_settlements, "_check_if_match", check_then_let_other_request_in
        ),
        patch("apps.partners.tasks.finalize_settlement.delay") as finalize,
        schema_context(tenant_a.schema_name),
    ):
        try:
            _run(first, owner, tenant_a, sid, etag)
            outcome["first"] = "ok"
        except SettlementError as exc:
            outcome["first"] = exc.error_code
        racer.join(timeout=10)

    assert not racer.is_alive()
    wins = [k for k in ("first", "second") if outcome.get(k) == "ok"]
    assert len(wins) == 1, outcome
    winner = first if wins == ["first"] else second
    loser = "second" if wins == ["first"] else "first"
    assert outcome[loser] in (
        "version_conflict",
        "invalid_state_transition",
        "settlement_not_cancellable",
    ), outcome

    with schema_context(tenant_a.schema_name):
        stored = Settlement.objects.get(id=sid)
        assert stored.status == STATUS_AFTER[winner]
        state_changes = AuditLog.objects.filter(
            entity_id=str(sid),
            action__in=list(AUDIT_ACTION.values()),
        ).count()
        assert state_changes == 1
    # Finalize (PDF + partner webhook) is queued only when an approve won.
    assert finalize.call_count == (1 if winner == "approve" else 0)
