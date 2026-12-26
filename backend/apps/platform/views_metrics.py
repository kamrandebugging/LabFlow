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

from django.conf import settings
from django.core.cache import cache
from django.db.models import Q, QuerySet, Sum
from django.utils import timezone
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.models import Subscription, SubscriptionPayment, Tenant
from apps.platform.access import (
    grace_ends_at,
    is_in_grace_period,
    tenant_access_mode,
)
from apps.platform.billing import is_lifetime_plan, monthly_income, price_for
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


def lab_subscriptions() -> QuerySet[Subscription]:
    """Subscriptions of every lab that still exists. Deleted labs do not count."""
    return Subscription.objects.exclude(tenant__status=Tenant.Status.DELETED)


def revenue_summary() -> dict[str, Any]:
    """Single source for revenue cards on Overview and Subscriptions (task 17).

    - ``lifetime_revenue``: money actually collected, i.e. the sum of every
      recorded SubscriptionPayment (not plan list prices).
    - ``lifetime_sold``: subscriptions on a lifetime billing cycle or plan.
    - Founding slots: ACTIVE subscriptions on the configured founding plan,
      out of the configured total. Nothing hard-coded.
    """
    collected = SubscriptionPayment.objects.aggregate(total=Sum("amount"))["total"]
    lifetime_sold = (
        lab_subscriptions()
        .filter(
            Q(billing_cycle__iexact="lifetime") | Q(plan__name__icontains="lifetime")
        )
        .count()
    )
    founding_plan_name = str(
        getattr(settings, "PLATFORM_FOUNDING_PLAN_NAME", "Founding")
    )
    founding_used = (
        lab_subscriptions()
        .filter(
            status=Subscription.Status.ACTIVE,
            plan__name__iexact=founding_plan_name,
        )
        .count()
    )
    return {
        "lifetime_revenue": _money(
            collected if isinstance(collected, Decimal) else Decimal("0.00")
        ),
        "lifetime_sold": lifetime_sold,
        "founding_slots_used": founding_used,
        "founding_slots_total": int(
            getattr(settings, "PLATFORM_FOUNDING_SLOTS_TOTAL", 0) or 0
        ),
    }


def _day(value: date) -> str:
    return f"{value.day} {value:%b %Y}"


def _latest_subscriptions() -> dict[uuid.UUID, Subscription]:
    """The contract each lab is on: its newest, as the access mode reads it."""
    rows = lab_subscriptions().select_related("tenant", "plan").order_by("created_at")
    return {sub.tenant_id: sub for sub in rows}


def _attention(
    tenants: list[Tenant], latest: dict[uuid.UUID, Subscription]
) -> list[dict[str, Any]]:
    """Every lab the operator has to act on, money first."""
    paid = set(
        SubscriptionPayment.objects.order_by().values_list("tenant_id", flat=True)
    )
    money: list[dict[str, Any]] = []
    frozen: list[dict[str, Any]] = []

    def item(
        lab: Tenant, kind: str, severity: str, title: str, detail: str
    ) -> dict[str, Any]:
        return {
            "id": f"{kind}-{lab.id}",
            "type": kind,
            "severity": severity,
            "title": f"{title} — {lab.name}",
            "detail": detail,
            "tenant_id": str(lab.id),
            "action": "Review Lab",
        }

    for lab in tenants:
        if lab.status == Tenant.Status.SUSPENDED:
            frozen.append(
                item(lab, "suspended", "medium", "Suspended", "Nobody can sign in.")
            )
        sub = latest.get(lab.id)
        if sub is None:
            money.append(
                item(lab, "no_plan", "high", "No plan", "The lab is read-only.")
            )
            continue
        amount = f"PKR {_money(price_for(sub.plan, sub.billing_cycle))}"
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
    tenants: list[Tenant], latest: dict[uuid.UUID, Subscription]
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
                counts[_tier(latest.get(lab.id))] += 1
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

    ``founding_slots_total`` comes from configuration and
    ``founding_slots_used`` counts active subscriptions on the plan named by
    ``PLATFORM_FOUNDING_PLAN_NAME``; nothing here is hard-coded or invented.
    """
    from apps.core.models import PlatformAudit

    tenants = list(Tenant.labs().order_by("name"))
    status_counts: dict[str, int] = {}
    for tenant in tenants:
        status_counts[tenant.status] = status_counts.get(tenant.status, 0) + 1

    latest = _latest_subscriptions()
    subscriptions = list(lab_subscriptions().select_related("tenant", "plan"))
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
            "tenant_id": str(s.tenant_id),
            "tenant_name": s.tenant.name,
            "tenant_slug": s.tenant.slug,
            "plan_name": s.plan.name,
            "amount_pkr": _money(price_for(s.plan, s.billing_cycle)),
            "overdue_since": (s.next_due or s.updated_at).isoformat(),
        }
        for s in overdue[:20]
    ]

    # Recent Audits
    recent_audits = [
        {
            "id": str(a.id),
            "action": a.action,
            "actor_id": str(a.actor_id) if a.actor_id else None,
            "entity_type": a.entity_type,
            "entity_id": str(a.entity_id) if a.entity_id else None,
            "at": a.at.isoformat() if a.at else None,
            "after": a.after_jsonb,
        }
        for a in PlatformAudit.objects.all().order_by("-at")[:15]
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
        "labs_growth_6months": _growth(tenants, latest),
        "needs_attention": _attention(tenants, latest),
        "recent_audits": recent_audits,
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
