"""Task 17: platform screens must not show invented numbers."""

from __future__ import annotations

from decimal import Decimal
from typing import cast

import pytest
from django.core.cache import cache
from rest_framework.test import APIClient

from apps.core.models import (
    Plan,
    PlatformSetting,
    PlatformUser,
    Subscription,
    SubscriptionPayment,
)
from tests.factories.core import (
    PlatformUserFactory,
    SubscriptionFactory,
    TenantFactory,
)
from tests.platform_client import OperatorClient


def _client() -> APIClient:
    user = cast(PlatformUser, PlatformUserFactory(totp_enabled=True))
    client = OperatorClient(user)
    return client


@pytest.mark.django_db
def test_health_has_no_made_up_failures_or_metrics() -> None:
    data = _client().get("/api/v1/platform/health", HTTP_HOST="localhost").json()
    assert data["failures"] == []
    assert data["report_generation"]["avg_render_ms"] is None
    assert data["celery_queue"]["active_workers"] is None
    assert data["storage_used_pct"] is None


@pytest.mark.django_db
def test_health_retry_does_not_pretend_to_queue() -> None:
    resp = _client().post(
        "/api/v1/platform/health/failures/fail-901/retry", HTTP_HOST="localhost"
    )
    assert resp.status_code == 501


@pytest.mark.django_db
def test_overview_and_subscriptions_agree_on_revenue_and_slots() -> None:
    cache.clear()
    plan, _ = Plan.objects.get_or_create(
        name="Growth", defaults={"price": Decimal("5999.00")}
    )
    tenant = TenantFactory()
    sub = SubscriptionFactory(
        tenant=tenant, plan=plan, status=Subscription.Status.CANCELLED
    )
    SubscriptionPayment.objects.create(
        tenant=tenant, subscription=sub, amount=Decimal("1500.00"), method="cash"
    )
    PlatformSetting.objects.update_or_create(
        key="founding_offer", defaults={"value": {"slots_total": 7}}
    )
    client = _client()
    overview = client.get(
        "/api/v1/platform/metrics/overview", HTTP_HOST="localhost"
    ).json()
    summary = client.get(
        "/api/v1/platform/subscriptions", HTTP_HOST="localhost"
    ).json()["summary"]

    assert summary["founding_slots_total"] == 7
    assert overview["founding_slots_total"] == 7
    # Revenue is money collected, not list prices of every subscription ever.
    assert Decimal(summary["lifetime_revenue"]) == Decimal("1500.00")
    assert Decimal(overview["lifetime_revenue_pkr"]) == Decimal("1500.00")
    assert summary["lifetime_sold_count"] == overview["lifetime_sold"] == 0
