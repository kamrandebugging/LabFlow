"""Platform overview metrics — public-schema reads only (Doc 04 §12.2, TP-4).

Every figure is derived from public-schema rows plus PostgreSQL catalogues.
This module must never touch a tenant schema: the master dashboard reports on
the platform's own book of business, not on tenant content.
"""

import calendar
import uuid
from contextlib import suppress
from datetime import date
from decimal import Decimal
from typing import Any, Final

from django.core.cache import cache
from django.db.models import QuerySet, Sum
from django.utils import timezone
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.models import Subscription, SubscriptionPayment, Tenant
from apps.platform.access import (
    current_subscriptions,
    grace_ends_at,
    is_in_grace_period,
    tenant_access_mode,
)
from apps.platform.audit_rows import audit_rows, visible_audits
from apps.platform.billing import (
    is_lifetime_plan,
    maintenance_fee,
    monthly_income,
    price_for,
)
from apps.platform.platform_settings import founding_offer
from apps.platform.views import (
    IsAuthenticatedPlatformUser,
    PlatformJWTAuthentication,
)

METRICS_CACHE_KEY: Final[str] = "platform:metrics:overview"
METRICS_CACHE_TTL_SECONDS: Final[int] = 60


def forget_overview() -> None:
    """Drop the cached Overview, so a change shows there at once."""
    with suppress(Exception):
        cache.delete(METRICS_CACHE_KEY)


def _money(value: Decimal | None) -> str:
    """Money is always a 2-decimal string in PKR (never a JSON number)."""
    amount = value if value is not None else Decimal("0.00")
    return f"{amount.quantize(Decimal('0.01'))}"


def _pkr(value: Decimal) -> str:
    """Money inside a sentence, as the console writes it: ``PKR 5,999``."""
    return f"PKR {value:,.2f}".removesuffix(".00")


def lab_subscriptions() -> QuerySet[Subscription]:
    """The contract each existing lab is on: one row per lab, no old rows."""
    return current_subscriptions().exclude(tenant__status=Tenant.Status.DELETED)


def revenue_summary() -> dict[str, Any]:
    """Single source for revenue cards on Overview and Subscriptions (task 17).

    - ``lifetime_revenue``: money actually collected, i.e. the sum of every
      recorded SubscriptionPayment (not plan list prices).
    - ``lifetime_sold``: labs that are on a lifetime licence now.
    - Founding slots: what the operator set and what is taken, as in Settings.
    """
    collected = SubscriptionPayment.objects.aggregate(total=Sum("amount"))["total"]
    offer = founding_offer()
    return {
        "lifetime_revenue": _money(
            collected if isinstance(collected, Decimal) else Decimal("0.00")
        ),
        "lifetime_sold": lab_subscriptions()
        .filter(billing_cycle=Subscription.BillingCycle.LIFETIME)
        .count(),
        "founding_slots_used": offer["slots_used"],
        "founding_slots_total": offer["slots_total"],
    }


def _day(value: date) -> str:
    return f"{value.day} {value:%b %Y}"


def _attention(
    tenants: list[Tenant], current: dict[uuid.UUID, Subscription]
) -> list[dict[str, Any]]:
    """Every lab the operator has to act on, money first."""
    paid = set(
        SubscriptionPayment.objects.order_by().values_list("tenant_id", flat=True)
    )
    money: list[dict[str, Any]] = []
    frozen: list[dict[str, Any]] = []

    def item(
        lab: Tenant,
        kind: str,
        severity: str,
        title: str,
        detail: str,
        sub: Subscription | None = None,
    ) -> dict[str, Any]:
        return {
            "id": f"{kind}-{lab.id}",
            "type": kind,
            "severity": severity,
            "title": f"{title} — {lab.name}",
            "detail": detail,
            "tenant_id": str(lab.id),
            # Where the operator settles it: the lab's billing, or the lab.
            "subscription_id": str(sub.id) if sub else None,
            "action": "View Billing" if sub else "Review Lab",
        }

    for lab in tenants:
        if lab.status == Tenant.Status.SUSPENDED:
            frozen.append(
                item(lab, "suspended", "medium", "Suspended", "Nobody can sign in.")
            )
        sub = current.get(lab.id)
        if sub is None:
            money.append(
                item(lab, "no_plan", "high", "No plan", "The lab is read-only.")
            )
            continue
        amount = _pkr(price_for(sub.plan, sub.billing_cycle))
        due = f"Due {_day(sub.next_due)}." if sub.next_due else "No due date is set."
        if sub.status == Subscription.Status.PAST_DUE:
            ends = grace_ends_at(sub)
            turns = "Read-only from" if timezone.now() <= ends else "Read-only since"
            until = _day(timezone.localtime(ends).date())
            money.append(
                item(
                    lab,
                    "overdue",
                    "high",
                    "Payment overdue",
                    f"{amount}. {due} {turns} {until}.",
                    sub,
                )
            )
        elif sub.status != Subscription.Status.ACTIVE:
            money.append(
                item(
                    lab,
                    "ended",
                    "high",
                    f"Subscription {sub.status}",
                    "The lab is read-only.",
                    sub,
                )
            )
        elif lab.id not in paid:
            money.append(
                item(
                    lab,
                    "unpaid",
                    "medium",
                    "No payment recorded",
                    f"{sub.plan.name}, {amount}. {due}",
                    sub,
                )
            )
        # A yearly fee never closes the lab, so it is asked for on its own.
        if sub.maintenance_due and sub.maintenance_due < timezone.localdate():
            money.append(
                item(
                    lab,
                    "maintenance_overdue",
                    "medium",
                    "Yearly maintenance overdue",
                    f"{_pkr(maintenance_fee(sub.plan))}. "
                    f"Due {_day(sub.maintenance_due)}.",
                    sub,
                )
            )
    return money + frozen


_TIERS: Final = ("starter", "growth", "scale", "lifetime")


def _tier(sub: Subscription | None) -> str:
    """The chart's colour for a lab's plan; ``other`` for any further plan."""
    if sub is None:
        return "other"
    if is_lifetime_plan(sub.plan):
        return "lifetime"
    name = sub.plan.name.strip().lower()
    return name if name in _TIERS else "other"


def _growth(
    tenants: list[Tenant], current: dict[uuid.UUID, Subscription]
) -> list[dict[str, Any]]:
    """Labs that existed at the end of each of the last six months.

    Counted on the plan each lab is on today; earlier plans are not kept.
    """
    today = timezone.localdate()
    rows: list[dict[str, Any]] = []
    for back in range(5, -1, -1):
        index = today.year * 12 + today.month - 1 - back
        last_of_month = (index // 12, index % 12 + 1)
        counts = dict.fromkeys((*_TIERS, "other"), 0)
        for lab in tenants:
            created = timezone.localtime(lab.created_at)
            if (created.year, created.month) <= last_of_month:
                counts[_tier(current.get(lab.id))] += 1
        rows.append(
            {
                "month": calendar.month_abbr[last_of_month[1]],
                **counts,
                "total": sum(counts.values()),
            }
        )
    return rows


def compute_overview() -> dict[str, Any]:
    """Build the overview payload from public-schema data.

    Nothing here is hard-coded or invented.
    """
    tenants = list(Tenant.labs().order_by("name"))
    status_counts: dict[str, int] = {}
    for tenant in tenants:
        status_counts[tenant.status] = status_counts.get(tenant.status, 0) + 1

    subscriptions = list(lab_subscriptions())
    current = {sub.tenant_id: sub for sub in subscriptions}
    revenue = revenue_summary()

    census = {"full": 0, "read_only": 0, "grace": 0}
    for tenant in tenants:
        if tenant.status == Tenant.Status.PROVISIONING:
            continue
        if is_in_grace_period(tenant):
            census["grace"] += 1
        elif tenant_access_mode(tenant) == "full":
            census["full"] += 1
        else:
            census["read_only"] += 1

    overdue = [s for s in subscriptions if s.status == Subscription.Status.PAST_DUE]
    overdue_list = [
        {
            "subscription_id": str(s.id),
            "tenant_id": str(s.tenant_id),
            "tenant_name": s.tenant.name,
            "tenant_slug": s.tenant.slug,
            "plan_name": s.plan.name,
            "amount_pkr": _money(price_for(s.plan, s.billing_cycle)),
            "overdue_since": (s.next_due or s.updated_at).isoformat(),
        }
        for s in overdue[:20]
    ]

    return {
        "total_labs": len(tenants),
        "active_labs": status_counts.get(Tenant.Status.ACTIVE, 0),
        "suspended_labs": status_counts.get(Tenant.Status.SUSPENDED, 0),
        "provisioning_labs": status_counts.get(Tenant.Status.PROVISIONING, 0),
        "mrr_pkr": _money(monthly_income(subscriptions)),
        "lifetime_revenue_pkr": revenue["lifetime_revenue"],
        "overdue_count": len(overdue),
        "overdue_subscriptions": {
            "count": len(overdue),
            "list": overdue_list,
        },
        "labs_growth_6months": _growth(tenants, current),
        "needs_attention": _attention(tenants, current),
        "recent_audits": audit_rows(visible_audits()[:15]),
        "lifetime_sold": revenue["lifetime_sold"],
        "founding_slots_used": revenue["founding_slots_used"],
        "founding_slots_total": revenue["founding_slots_total"],
        "access_mode_census": census,
        "generated_at": timezone.now().isoformat(),
    }


class PlatformOverviewMetricsView(APIView):
    """GET /api/v1/platform/metrics/overview (60 s Redis cache)."""

    authentication_classes = [PlatformJWTAuthentication]
    permission_classes = [IsAuthenticatedPlatformUser]

    def get(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        try:
            cached = cache.get(METRICS_CACHE_KEY)
            if isinstance(cached, dict):
                return Response(cached, status=200)
        except Exception:
            cached = None

        payload = compute_overview()

        # A metrics cache write failure is not worth failing the dashboard over.
        with suppress(Exception):
            cache.set(METRICS_CACHE_KEY, payload, timeout=METRICS_CACHE_TTL_SECONDS)

        return Response(payload, status=200)
