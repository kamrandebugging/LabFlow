"""What the console's lists show, and what the plan limits refuse (P2 of the audit)."""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta
from decimal import Decimal
from typing import Any

import pytest
from django.core.cache import cache
from django.utils import timezone
from django_tenants.utils import tenant_context
from rest_framework.test import APIClient

from apps.accounts.models import LoginEvent, Role
from apps.core.models import (
    PlatformAudit,
    PlatformUserInvitation,
    Subscription,
    Tenant,
)
from apps.platform.views_admin import AUDIT_PAGE_SIZE
from tests.factories.branch import BranchFactory
from tests.factories.core import (
    PlanFactory,
    PlatformUserFactory,
    SubscriptionFactory,
    TenantFactory,
)
from tests.factories.staff_user import StaffUserFactory
from tests.platform_client import OperatorClient

API = "/api/v1/platform"

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def _clear_cache() -> Any:
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def client() -> Any:
    return OperatorClient(
        PlatformUserFactory(totp_enabled=True, email="desk@operators.test"),
        HTTP_HOST="localhost",
    )


# ------------------------------------------------------------------- audit


def _audit(at: str, **fields: Any) -> PlatformAudit:
    row = PlatformAudit.objects.create(
        **{
            "action": "tenant.suspended",
            "entity_type": "tenant",
            "entity_id": uuid.uuid4(),
            **fields,
        }
    )
    PlatformAudit.objects.filter(pk=row.pk).update(at=datetime.fromisoformat(at))
    return row


def _ids(answer: Any) -> list[str]:
    assert answer.status_code == 200, answer.content
    return [row["id"] for row in answer.json()["audits"]]


def test_one_day_of_the_audit_is_that_whole_day_in_pakistan(client: Any) -> None:
    _audit("2026-03-04T23:59:59+05:00")
    first = _audit("2026-03-05T00:00:00+05:00")
    last = _audit("2026-03-05T23:59:59.900000+05:00")
    _audit("2026-03-06T00:00:00+05:00")

    day = client.get(f"{API}/audit?start_date=2026-03-05&end_date=2026-03-05")

    assert _ids(day) == [str(last.id), str(first.id)]
    moment = client.get(
        f"{API}/audit",
        {"start_date": "2026-03-05T19:00:00Z", "end_date": "2026-03-05T20:00:00Z"},
    )
    assert len(_ids(moment)) == 1
    assert client.get(f"{API}/audit?end_date=2026-02-31").status_code == 422


def test_audit_names_the_operator_and_leaves_refreshes_out(client: Any) -> None:
    mine = _audit("2026-03-05T10:00:00+05:00", actor_id=client.operator.id)
    removed = _audit("2026-03-05T09:00:00+05:00", actor_id=uuid.uuid4())
    refresh = _audit("2026-03-05T11:00:00+05:00", action="auth.session_refreshed")

    listed = client.get(f"{API}/audit").json()["audits"]

    assert [row["id"] for row in listed] == [str(mine.id), str(removed.id)]
    assert [row["actor_email"] for row in listed] == ["desk@operators.test", None]
    asked = client.get(f"{API}/audit?action=auth.session_refreshed")
    assert _ids(asked) == [str(refresh.id)]
    overview = client.get(f"{API}/metrics/overview").json()["recent_audits"]
    assert overview[0]["actor_email"] == "desk@operators.test"
    assert str(refresh.id) not in {row["id"] for row in overview}


def test_audit_pages_reach_every_row_once(client: Any) -> None:
    total = AUDIT_PAGE_SIZE * 2 + 1
    # The same moment for all: paging must not depend on distinct times.
    for _ in range(total):
        _audit("2026-03-05T10:00:00+05:00", action="plan.changed")

    seen: list[str] = []
    cursor: str | None = None
    for _ in range(3):
        params = {"action": "plan.changed", **({"cursor": cursor} if cursor else {})}
        page = client.get(f"{API}/audit", params)
        seen += _ids(page)
        cursor = page.json()["next_cursor"]

    assert cursor is None
    assert len(seen) == len(set(seen)) == total
    assert client.get(f"{API}/audit?cursor=nonsense").status_code == 422


# -------------------------------------------------------------------- labs


def test_labs_are_found_by_name_short_name_and_city(client: Any) -> None:
    lab = TenantFactory(slug="cityfinder", name="Rahat Diagnostics", city="Sialkot")
    TenantFactory(slug="elsewhere", name="Other", city="Multan")
    for query in ("sialk", "RAHAT", "cityfind"):
        found = client.get(f"{API}/tenants?q={query}").json()["tenants"]
        assert [row["id"] for row in found] == [str(lab.id)], query


@pytest.fixture
def lab(tenant_a: Tenant) -> Tenant:
    """Two open branches and one closed; three active staff and one who left."""
    with tenant_context(tenant_a):
        branch = BranchFactory(code="AAA")
        BranchFactory(code="BBB")
        BranchFactory(code="CCC", deleted_at=timezone.now())
        StaffUserFactory(role=Role.OWNER, branch=None, email="owner@lab.test")
        StaffUserFactory.create_batch(2, role=Role.TECHNICIAN, branch=branch)
        StaffUserFactory(role=Role.RECEPTION, branch=branch, is_active=False)
    Tenant.objects.filter(pk=tenant_a.pk).update(staff_count=1, branch_count=9)
    return tenant_a


@pytest.mark.tenancy
def test_counts_come_from_the_lab_not_from_the_saved_counters(
    client: Any, lab: Tenant
) -> None:
    [row] = client.get(f"{API}/tenants?q={lab.slug}").json()["tenants"]
    assert (row["staff_count"], row["branch_count"]) == (3, 2)
    detail = client.get(f"{API}/tenants/{lab.id}").json()
    assert (detail["staff_count"], detail["branches_used"]) == (3, 2)


@pytest.mark.tenancy
def test_last_login_is_the_owners_and_never_somebody_elses(
    client: Any, lab: Tenant
) -> None:
    def row() -> Any:
        owners = client.get(f"{API}/users").json()["lab_owners"]
        return next(item for item in owners if item["id"] == str(lab.id))

    with tenant_context(lab):
        technician = StaffUserFactory(role=Role.TECHNICIAN, email="tech@lab.test")
        LoginEvent.objects.create(
            staff_user=technician, email_attempted="tech@lab.test", success=True
        )
    assert (row()["last_login"], row()["last_login_known"]) == (None, True)
    with tenant_context(lab):
        owner = technician.__class__.objects.get(role=Role.OWNER)
        event = {"staff_user": owner, "email_attempted": owner.email}
        signed_in = LoginEvent.objects.create(success=True, **event)
        LoginEvent.objects.create(success=False, **event)
    assert row()["last_login"] == signed_in.created_at.isoformat()


def test_only_open_invitations_and_finished_sign_ins_are_shown(client: Any) -> None:
    soon, past = (timezone.now() + timedelta(hours=h) for h in (2, -2))
    for email, state, expires in (
        ("open@x.test", "pending", soon),
        ("late@x.test", "pending", past),
        ("used@x.test", "accepted", soon),
        ("stopped@x.test", "revoked", soon),
    ):
        PlatformUserInvitation.objects.create(
            email=email, status=state, expires_at=expires, role="support"
        )
    me = client.operator

    def answer() -> Any:
        return client.get(f"{API}/users").json()

    assert [i["email"] for i in answer()["invitations"]] == ["open@x.test"]

    def mine() -> Any:
        return next(u for u in answer()["platform_team"] if u["id"] == str(me.id))

    _audit(
        "2026-03-05T10:00:00+05:00",
        action="auth.login_succeeded",
        actor_id=me.id,
        after_jsonb={"stage": "password_ok_totp_required"},
    )
    assert mine()["last_login"] is None
    _audit(
        "2026-03-04T10:00:00+05:00",
        action="auth.login_succeeded",
        actor_id=me.id,
        after_jsonb={"stage": "totp_verified"},
    )
    assert mine()["last_login"].startswith("2026-03-04")


# ------------------------------------------------------------- plan limits


def _plan(name: str, branches: int | None, staff: int | None) -> Any:
    return PlanFactory(
        name=name, price=Decimal("2999.00"), max_branches=branches, max_staff=staff
    )


@pytest.mark.tenancy
@pytest.mark.parametrize("route", ["subscription row", "new contract"])
def test_a_lab_cannot_move_to_a_plan_smaller_than_its_use(
    client: Any, lab: Tenant, route: str
) -> None:
    sub = Subscription.objects.get(tenant=lab)
    Tenant.objects.filter(pk=lab.pk).update(staff_seats_limit=10)

    def move(plan: Any) -> Any:
        if route == "subscription row":
            url = f"{API}/subscriptions/{sub.id}/change-plan"
            return client.post(url, {"plan_id": str(plan.id)}, format="json")
        url = f"{API}/tenants/{lab.id}/subscription"
        body = {"plan_id": str(plan.id), "status": "active"}
        return client.post(url, body, format="json")

    for plan, reason in (
        (_plan("One Branch", 1, None), "2 open branches and the plan allows 1"),
        # A deactivated account still takes a seat, as it does inside the lab.
        (_plan("Three Seats", None, 3), "4 staff accounts and the plan allows 3"),
    ):
        refused = move(plan)
        assert refused.status_code == 409
        assert refused.json()["code"] == "plan_below_current_use"
        assert reason in refused.json()["detail"]
    current = Subscription.objects.get(tenant=lab, status="active")
    assert current.plan_id == sub.plan_id

    fits = _plan("Just Fits", 2, 4)
    assert move(fits).status_code in (200, 201)
    lab.refresh_from_db()
    assert Subscription.objects.get(tenant=lab, status="active").plan_id == fits.id
    assert lab.staff_seats_limit == 4


@pytest.mark.parametrize(
    ("asked", "code"),
    [
        ({"staff_seats": 6}, "staff_limit_exceeded"),
        ({"staff_seats": 0}, "staff_limit_exceeded"),
        ({"branch_count": 2}, "branch_limit_exceeded"),
        ({"branches": [{"name": "Second"}]}, "branch_limit_exceeded"),
    ],
)
def test_a_lab_cannot_be_created_above_its_plan(
    client: Any, asked: dict[str, Any], code: str
) -> None:
    refused = client.post(
        f"{API}/tenants",
        {
            "name": "Too Big",
            "slug": "toobig",
            "plan_id": str(_plan("Starter", 1, 5).id),
            "owner_name": "Owner",
            "owner_email": "owner@toobig.test",
            **asked,
        },
        format="json",
    )
    assert refused.status_code == 422, refused.content
    assert refused.json()["code"] == code
    assert not Tenant.objects.filter(slug="toobig").exists()


# ------------------------------------------------------------------ access


def test_access_shows_the_real_plan_of_an_overdue_lab(client: Any) -> None:
    lab = TenantFactory(staff_seats_limit=4)
    SubscriptionFactory(tenant=lab, plan=_plan("Starter", 1, 5), status="past_due")
    with tenant_context(lab):
        BranchFactory()
    url = f"{API}/access/{lab.id}"

    saved = client.put(url, {"staff_limit": 5}, format="json")

    assert saved.status_code == 200, saved.content
    for answer in (saved.json(), client.get(url).json()):
        shown = [answer[k] for k in ("plan_name", "max_branches", "max_staff")]
        assert shown == ["Starter", 1, 5]
        assert (answer["staff_limit"], answer["branches_used"]) == (5, 1)
    too_many = client.put(url, {"staff_limit": 6}, format="json")
    assert too_many.json()["code"] == "staff_limit_exceeds_plan"
    # Emptying the field removes the lab's own limit; leaving it out does not.
    assert client.put(url, {}, format="json").json()["staff_limit"] == 5
    cleared = client.put(url, {"staff_limit": None}, format="json")
    assert cleared.json()["staff_limit"] is None


# ----------------------------------------------------------------- address


def test_the_platform_address_is_told_apart_from_one_nobody_has() -> None:
    """The app shows the public page on one and "Lab not found" on the other."""
    url = "/api/v1/auth/tenant"

    platform = APIClient(HTTP_HOST="localhost").get(url)

    assert (platform.status_code, platform.json()) == (200, {"tenant": None})
    assert APIClient(HTTP_HOST="nosuchlab.localhost").get(url).status_code == 404
