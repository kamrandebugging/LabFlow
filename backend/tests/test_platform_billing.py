"""What a lab owes, when, and how the console reports it (P1 of the audit)."""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal
from typing import Any

import pytest
from django.core.cache import cache
from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.core.models import (
    DemoRequest,
    PlatformAudit,
    PlatformSetting,
    Subscription,
    SubscriptionPayment,
    Tenant,
)
from apps.platform.access import tenant_access_mode
from apps.platform.billing import mark_overdue
from apps.platform.views_metrics import compute_overview
from tests.factories.core import (
    PlanFactory,
    PlatformUserFactory,
    SubscriptionFactory,
)
from tests.platform_client import OperatorClient

API = "/api/v1/platform"
STARTER = Decimal("2999.00")
LIFETIME_MULTI = Decimal("143999.00")

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def _clear_cache() -> Any:
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def client() -> Any:
    return OperatorClient(
        PlatformUserFactory(totp_enabled=True), raise_request_exception=False
    )


def _lab(slug: str = "billlab", status: str = Tenant.Status.ACTIVE) -> Tenant:
    lab = Tenant(slug=slug, schema_name=f"tenant_{slug}", name=f"Lab {slug}")
    lab.status = status
    lab.auto_create_schema = False
    lab.save()
    return lab


def _sub(lab: Tenant, **fields: Any) -> Subscription:
    fields.setdefault("plan", PlanFactory(name="Starter", price=STARTER))
    fields.setdefault("status", "active")
    sub = SubscriptionFactory(tenant=lab, **fields)
    assert isinstance(sub, Subscription)
    return sub


def _post(client: Any, url: str, body: dict[str, Any]) -> Any:
    return client.post(f"{API}/{url}", body, format="json", HTTP_HOST="localhost")


def _pay(client: Any, sub: Subscription, reference: str, amount: str) -> Any:
    return _post(
        client,
        f"subscriptions/{sub.id}/mark-paid",
        {"method": "Bank Transfer", "reference": reference, "amount": amount},
    )


# ---------------------------------------------------------------- payments


def test_one_reference_pays_once_per_lab(client: Any) -> None:
    sub = _sub(_lab())
    other = _sub(_lab("otherlab"), plan=sub.plan)

    assert _pay(client, sub, "TXN-9", "2999.00").status_code == 200
    due = Subscription.objects.get(pk=sub.pk).next_due
    for again in ("TXN-9", "txn-9", "  TXN-9 "):
        refused = _pay(client, sub, again, "2999.00")
        assert refused.status_code == 409
        assert refused.json()["code"] == "duplicate_reference"

    assert SubscriptionPayment.objects.filter(tenant=sub.tenant).count() == 1
    assert compute_overview()["lifetime_revenue_pkr"] == "2999.00"
    assert Subscription.objects.get(pk=sub.pk).next_due == due
    assert _pay(client, other, "TXN-9", "2999.00").status_code == 200


def test_the_database_itself_refuses_a_second_reference() -> None:
    sub = _sub(_lab())
    row = {
        "tenant": sub.tenant,
        "subscription": sub,
        "amount": STARTER,
        "method": "Bank Transfer",
    }
    SubscriptionPayment.objects.create(reference="TXN-1", **row)
    with pytest.raises(IntegrityError), transaction.atomic():
        SubscriptionPayment.objects.create(reference="txn-1", **row)


@pytest.mark.parametrize(
    ("cycle", "amount", "due", "expected"),
    [
        ("monthly", "2999.00", date(2027, 1, 31), date(2027, 2, 28)),
        ("annual", "29990.00", date(2027, 1, 10), date(2028, 1, 10)),
        ("annual", "29990.00", date(2028, 2, 29), date(2029, 2, 28)),
    ],
)
def test_a_payment_extends_the_current_due_date(
    client: Any, cycle: str, amount: str, due: date, expected: date
) -> None:
    sub = _sub(_lab(), billing_cycle=cycle, next_due=due)

    assert _pay(client, sub, "TXN-1", amount).status_code == 200

    sub.refresh_from_db()
    assert sub.next_due == expected


def test_a_lifetime_licence_has_no_next_payment(client: Any) -> None:
    plan = PlanFactory(name="Lifetime (Multi-Branch)", price=LIFETIME_MULTI)
    sub = _sub(
        _lab(), plan=plan, billing_cycle="lifetime", next_due=timezone.localdate()
    )

    assert _pay(client, sub, "TXN-1", "143999.00").status_code == 200

    sub.refresh_from_db()
    assert sub.next_due is None
    assert mark_overdue(timezone.localdate() + timedelta(days=4000)) == 0


# ------------------------------------------------------------------ cycles


def test_a_lifetime_plan_is_not_monthly_income(client: Any) -> None:
    sub = _sub(_lab())
    before = Decimal(compute_overview()["mrr_pkr"])
    plan = PlanFactory(name="Lifetime (Multi-Branch)", price=LIFETIME_MULTI)

    changed = _post(
        client, f"subscriptions/{sub.id}/change-plan", {"plan_id": str(plan.id)}
    )

    assert changed.status_code == 200, changed.content
    assert changed.json()["billing_cycle"] == "lifetime"
    assert Decimal(compute_overview()["mrr_pkr"]) == before - STARTER
    listed = client.get(f"{API}/subscriptions", HTTP_HOST="localhost").json()
    assert Decimal(listed["summary"]["mrr"]) == before - STARTER
    labs = client.get(f"{API}/tenants?q=billlab", HTTP_HOST="localhost").json()
    assert labs["tenants"][0]["mrr_contribution"] == "0.00"
    assert labs["tenants"][0]["plan_price"] == "143999.00"


def test_an_annual_plan_is_ten_months_and_a_twelfth_of_it_per_month(
    client: Any,
) -> None:
    sub = _sub(_lab(), next_due=date(2027, 1, 10))
    before = Decimal(compute_overview()["mrr_pkr"])

    changed = _post(
        client,
        f"subscriptions/{sub.id}/change-plan",
        {"plan_id": str(sub.plan_id), "billing_cycle": "annual"},
    )

    assert changed.json()["amount"] == "29990.00"
    # What is already paid for is kept.
    assert changed.json()["next_due"] == "2027-01-10"
    assert Decimal(compute_overview()["mrr_pkr"]) == before - STARTER + Decimal(
        "2499.17"
    )


@pytest.mark.parametrize("cycle", ["every-full-moon", "lifetime", "MONTHLY", 12])
def test_a_cycle_that_does_not_fit_the_plan_changes_nothing(
    client: Any, cycle: object
) -> None:
    sub = _sub(_lab())
    body = {"plan_id": str(sub.plan_id), "billing_cycle": cycle}

    refused = _post(client, f"subscriptions/{sub.id}/change-plan", body)
    assert refused.status_code == 422
    assert refused.json()["code"] == "invalid_billing_cycle"
    refused = _post(
        client, f"tenants/{sub.tenant_id}/subscription", {**body, "status": "active"}
    )
    assert refused.status_code == 422

    assert Subscription.objects.get(tenant=sub.tenant).billing_cycle == "monthly"
    assert not PlatformAudit.objects.filter(action="plan.changed").exists()


# ----------------------------------------------------------------- overdue


def test_only_unpaid_labs_past_their_date_become_overdue() -> None:
    today = timezone.localdate()
    late = _sub(_lab("latelab"), next_due=today - timedelta(days=1))
    kept = [
        _sub(_lab("duetoday"), plan=late.plan, next_due=today),
        _sub(_lab("nodate"), plan=late.plan, next_due=None),
        _sub(
            _lab("gone", Tenant.Status.DELETED),
            plan=late.plan,
            next_due=today - timedelta(days=9),
        ),
    ]

    assert mark_overdue() == 1
    assert mark_overdue() == 0

    late.refresh_from_db()
    assert late.status == "past_due"
    for sub in kept:
        sub.refresh_from_db()
        assert sub.status == "active"
    audit = PlatformAudit.objects.get(action="subscription.past_due")
    assert audit.entity_id == late.id


def test_overdue_runs_through_grace_to_read_only_and_back(client: Any) -> None:
    lab = _lab()
    sub = _sub(lab, next_due=timezone.localdate() - timedelta(days=1))

    mark_overdue()
    assert tenant_access_mode(lab) == "full"
    # A plan change is not a payment: it must not start the 14 days again.
    Subscription.objects.filter(pk=sub.pk).update(
        updated_at=timezone.now() - timedelta(days=15)
    )
    growth = PlanFactory(name="Growth", price=Decimal("5999.00"))
    _post(client, f"subscriptions/{sub.id}/change-plan", {"plan_id": str(growth.id)})
    assert tenant_access_mode(lab) == "read_only"

    assert _pay(client, sub, "TXN-1", "5999.00").status_code == 200
    assert tenant_access_mode(lab) == "full"


# ---------------------------------------------------------------- overview


def _titles() -> list[str]:
    return [item["title"] for item in compute_overview()["needs_attention"]]


def test_overview_asks_about_every_lab_that_has_not_paid(client: Any) -> None:
    sub = _sub(_lab(), next_due=None)
    assert "No payment recorded — Lab billlab" in _titles()

    _pay(client, sub, "TXN-1", "2999.00")
    assert not [title for title in _titles() if "billlab" in title]

    Subscription.objects.filter(pk=sub.pk).update(next_due=date(2026, 1, 1))
    mark_overdue()
    assert "Payment overdue — Lab billlab" in _titles()
    assert compute_overview()["overdue_count"] == 1


def test_growth_counts_each_lab_on_its_real_plan() -> None:
    before = compute_overview()["labs_growth_6months"]
    starter = _sub(_lab("onea"))
    _sub(_lab("oneb"), plan=starter.plan)
    lifetime = PlanFactory(name="Lifetime (Single Branch)", price=Decimal("71999"))
    _sub(_lab("onec"), plan=lifetime, billing_cycle="lifetime")
    _sub(_lab("oned"), plan=PlanFactory(name="Founding", price=Decimal("1999")))
    Tenant.objects.filter(slug="onea").update(
        created_at=timezone.now() - timedelta(days=70)
    )

    after = compute_overview()["labs_growth_6months"]

    def added(month: int) -> dict[str, int]:
        return {
            key: after[month][key] - before[month][key]
            for key in ("starter", "growth", "scale", "lifetime", "other", "total")
        }

    assert added(-1) == {
        "starter": 2,
        "growth": 0,
        "scale": 0,
        "lifetime": 1,
        "other": 1,
        "total": 4,
    }
    assert added(-2)["total"] == 1
    assert added(0)["total"] == 0


# ---------------------------------------------------------------- settings


def _settings(client: Any) -> Any:
    return client.get(f"{API}/settings", HTTP_HOST="localhost").json()


def _save(client: Any, section: str, data: dict[str, Any]) -> Any:
    return client.put(
        f"{API}/settings",
        {"section": section, "data": data},
        format="json",
        HTTP_HOST="localhost",
    )


def test_settings_answer_with_what_is_saved(client: Any) -> None:
    PlanFactory(name="Starter", price=STARTER)

    saved = _save(client, "commercial_tiers", {"starter_price": "3100"})
    assert saved.status_code == 200, saved.content
    toggled = _save(client, "platform_toggles", {"maintenance_mode": True})
    offer = _save(client, "founding_offer", {"enabled": False, "slots_total": 12})

    for answer in (saved.json(), toggled.json(), offer.json()):
        assert {"commercial_tiers", "founding_offer", "platform_toggles"} <= set(answer)
    now = _settings(client)
    assert now["commercial_tiers"]["starter_price"] == "3100.00"
    assert now["platform_toggles"] == {
        "new_signups_enabled": True,
        "maintenance_mode": True,
    }
    assert now["founding_offer"]["enabled"] is False
    assert now["founding_offer"]["slots_total"] == 12


@pytest.mark.parametrize(
    ("section", "data"),
    [
        ("commercial_tiers", {"starter_price": "abc"}),
        ("commercial_tiers", {"starter_price": "-5"}),
        ("commercial_tiers", {"starter_price": "0"}),
        ("commercial_tiers", {"starter_price": "NaN"}),
        ("commercial_tiers", {"starter_price_pkr": "3000"}),
        ("commercial_tiers", {"annual_maintenance_pct": 101}),
        ("platform_toggles", {"maintenance_mode": "false"}),
        ("founding_offer", {"slots_used": 0}),
        ("nothing", {"a": 1}),
    ],
)
def test_settings_refuse_nonsense(
    client: Any, section: str, data: dict[str, Any]
) -> None:
    PlanFactory(name="Starter", price=STARTER)

    assert _save(client, section, data).status_code == 422
    assert _settings(client)["commercial_tiers"]["starter_price"] == "2999.00"
    assert not PlatformSetting.objects.filter(key=section, updated_by__isnull=False)


def test_no_lab_is_created_while_new_labs_are_off(client: Any) -> None:
    body = {
        "name": "Closed Door",
        "slug": "closeddoor",
        "plan_id": str(PlanFactory(name="Starter", price=STARTER).id),
        "owner_email": "owner@closeddoor.test",
        "owner_name": "Owner",
    }
    _save(client, "platform_toggles", {"new_signups_enabled": False})

    refused = _post(client, "tenants", body)

    assert refused.status_code == 409
    assert refused.json()["code"] == "new_labs_disabled"
    assert not Tenant.objects.filter(slug="closeddoor").exists()


# ----------------------------------------------------------- demo requests


@pytest.mark.parametrize("whatsapp", ["+923001234567", ""])
def test_saving_a_demo_request_answers_with_all_of_it(
    client: Any, whatsapp: str
) -> None:
    demo = DemoRequest.objects.create(
        lab_name="New Lab", contact_person="Dr. A", whatsapp=whatsapp
    )
    url = f"{API}/demo-requests/{demo.id}"

    saved = client.patch(
        url, {"status": "contacted"}, format="json", HTTP_HOST="localhost"
    )

    assert saved.status_code == 200
    read = client.get(url, HTTP_HOST="localhost").json()
    assert saved.json() == {"ok": True, **read}
    assert read["whatsapp"] == whatsapp
    listed = client.get(f"{API}/demo-requests", HTTP_HOST="localhost").json()
    assert read in listed["requests"]
    assert listed["summary"]["contacted_count"] == 1
    assert (
        client.patch(
            url, {"status": "maybe"}, format="json", HTTP_HOST="localhost"
        ).status_code
        == 422
    )


# ------------------------------------------------------------------ health


def test_health_never_claims_what_is_not_measured(client: Any) -> None:
    health = client.get(f"{API}/health", HTTP_HOST="localhost").json()

    for signal in ("report_generation", "deliveries", "webhooks"):
        assert health[signal]["status"] == "unknown"
    assert health["database"]["engine"].startswith("PostgreSQL ")
    assert isinstance(health["celery_queue"]["pending_count"], int)
