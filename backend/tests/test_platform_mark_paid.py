"""A payment is recorded completely or not at all."""

from __future__ import annotations

from decimal import Decimal
from typing import Any
from unittest.mock import patch

import pytest
from django.core.cache import cache
from django.db import IntegrityError

from apps.core.models import (
    PlatformAudit,
    PlatformUser,
    Subscription,
    SubscriptionPayment,
    Tenant,
)
from apps.platform.views_metrics import compute_overview
from tests.factories.core import (
    PlanFactory,
    PlatformUserFactory,
    SubscriptionFactory,
)
from tests.platform_client import OperatorClient

HOST = "localhost"


@pytest.fixture(autouse=True)
def _clear_cache() -> Any:
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def operator() -> Any:
    return PlatformUserFactory(totp_enabled=True)


@pytest.fixture
def lab() -> Any:
    lab = Tenant(slug="paylab", schema_name="tenant_paylab", name="Pay Lab")
    lab.status = Tenant.Status.ACTIVE
    lab.auto_create_schema = False
    lab.save()
    return lab


def _subscription(lab: Tenant, status: str) -> Any:
    plan = PlanFactory(name="Pay Plan", price=Decimal("5999.00"))
    return SubscriptionFactory(tenant=lab, plan=plan, status=status)


def _pay(operator: PlatformUser, sub: Subscription, amount: str = "5999.00") -> Any:
    client = OperatorClient(operator, raise_request_exception=False)
    return client.post(
        f"/api/v1/platform/subscriptions/{sub.id}/mark-paid",
        {"method": "Bank Transfer", "reference": "TXN-9", "amount": amount},
        format="json",
        HTTP_HOST=HOST,
    )


def _nothing_saved(sub: Subscription, status: str) -> None:
    assert not SubscriptionPayment.objects.exists()
    assert compute_overview()["lifetime_revenue_pkr"] == "0.00"
    assert not PlatformAudit.objects.filter(action="payment.recorded").exists()
    assert Subscription.objects.get(pk=sub.pk).status == status


@pytest.mark.django_db
@pytest.mark.parametrize("status", ["cancelled", "expired"])
def test_a_closed_subscription_cannot_be_paid(
    operator: Any, lab: Any, status: str
) -> None:
    closed = _subscription(lab, status)
    # The shape that used to fail with 500 after storing the payment.
    _subscription(lab, "active")

    response = _pay(operator, closed)

    assert response.status_code == 409
    assert response.json()["code"] == "subscription_not_payable"
    _nothing_saved(closed, status)


@pytest.mark.django_db
def test_a_deleted_lab_cannot_be_paid_or_replanned(operator: Any, lab: Any) -> None:
    sub = _subscription(lab, "active")
    Tenant.objects.filter(pk=lab.pk).update(status=Tenant.Status.DELETED)

    assert _pay(operator, sub).status_code == 409
    _nothing_saved(sub, "active")

    client = OperatorClient(operator)
    for url, body in (
        (f"subscriptions/{sub.id}/change-plan", {"plan_id": str(sub.plan_id)}),
        (
            f"tenants/{lab.id}/subscription",
            {"plan_id": str(sub.plan_id), "status": "active"},
        ),
    ):
        response = client.post(
            f"/api/v1/platform/{url}", body, format="json", HTTP_HOST=HOST
        )
        assert response.status_code == 409, response.content


@pytest.mark.django_db
def test_a_deleted_lab_leaves_every_business_figure(operator: Any, lab: Any) -> None:
    before = compute_overview()
    _subscription(lab, "active")
    assert compute_overview()["mrr_pkr"] != before["mrr_pkr"]

    Tenant.objects.filter(pk=lab.pk).update(status=Tenant.Status.DELETED)

    after = compute_overview()
    assert after["total_labs"] == before["total_labs"] - 1
    assert after["active_labs"] == before["active_labs"] - 1
    assert after["mrr_pkr"] == before["mrr_pkr"]
    listed = OperatorClient(operator).get(
        "/api/v1/platform/subscriptions", HTTP_HOST=HOST
    )
    assert "paylab" not in listed.content.decode()


@pytest.mark.django_db
@pytest.mark.parametrize("target", ["_write_platform_audit", "Subscription.save"])
def test_a_failure_anywhere_saves_nothing(operator: Any, lab: Any, target: str) -> None:
    sub = _subscription(lab, "past_due")

    with patch(
        f"apps.platform.views_subscriptions.{target}", side_effect=RuntimeError("boom")
    ):
        response = _pay(operator, sub)

    assert response.status_code == 500
    _nothing_saved(sub, "past_due")


@pytest.mark.django_db
def test_a_second_active_subscription_is_a_clear_refusal(
    operator: Any, lab: Any
) -> None:
    sub = _subscription(lab, "past_due")

    with patch(
        "apps.platform.views_subscriptions.Subscription.save",
        side_effect=IntegrityError("uq_subscription_one_active_per_tenant"),
    ):
        response = _pay(operator, sub)

    assert response.status_code == 409
    _nothing_saved(sub, "past_due")


@pytest.mark.django_db
@pytest.mark.parametrize("amount", ["0", "-1", "NaN", "Infinity", "abc"])
def test_a_senseless_amount_is_refused(operator: Any, lab: Any, amount: str) -> None:
    sub = _subscription(lab, "active")

    assert _pay(operator, sub, amount).status_code == 422
    _nothing_saved(sub, "active")


@pytest.mark.django_db
def test_a_normal_payment_has_its_audit_record(operator: Any, lab: Any) -> None:
    sub = _subscription(lab, "past_due")

    response = _pay(operator, sub)

    assert response.status_code == 200, response.content
    payment = SubscriptionPayment.objects.get()
    assert payment.amount == Decimal("5999.00")
    audit = PlatformAudit.objects.get(action="payment.recorded")
    assert audit.entity_id == sub.id
    assert (audit.after_jsonb or {})["payment_id"] == str(payment.id)
    assert Subscription.objects.get(pk=sub.pk).status == "active"
    assert compute_overview()["lifetime_revenue_pkr"] == "5999.00"
