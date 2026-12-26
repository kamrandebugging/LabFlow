"""What a lab owes LabFlow, and when: cycles, prices and due dates.

A plan row carries one price. For Starter, Growth and Scale it is the monthly
price; an annual contract costs ten months. For a lifetime plan it is paid once
and never counts as monthly income; from the second year a lifetime licence owes
a yearly maintenance fee, which is tracked here and never collected by itself.
"""

from __future__ import annotations

import calendar
from collections.abc import Iterable
from datetime import date
from decimal import ROUND_HALF_UP, Decimal

from django.db import transaction
from django.utils import timezone

from apps.core.models import (
    Plan,
    PlatformAudit,
    Subscription,
    SubscriptionPayment,
    Tenant,
)
from apps.platform.access import invalidate_access_mode_cache
from apps.platform.platform_settings import annual_maintenance_pct

Cycle = Subscription.BillingCycle

ANNUAL_PRICE_IN_MONTHS = 10
_CYCLE_MONTHS: dict[str, int] = {Cycle.MONTHLY: 1, Cycle.ANNUAL: 12}


class CycleError(ValueError):
    """The billing cycle is unknown, or does not fit the plan."""


def is_lifetime_plan(plan: Plan) -> bool:
    return "lifetime" in plan.name.lower()


def resolve_cycle(plan: Plan, requested: object, current: str | None = None) -> str:
    """The cycle this plan is billed on, or ``CycleError``.

    A lifetime plan is always ``lifetime``; other plans never are.
    """
    lifetime = is_lifetime_plan(plan)
    if requested in (None, ""):
        if lifetime:
            return Cycle.LIFETIME
        return Cycle.ANNUAL if current == Cycle.ANNUAL else Cycle.MONTHLY
    if requested not in Cycle.values:
        raise CycleError("billing_cycle must be monthly, annual or lifetime.")
    if (requested == Cycle.LIFETIME) != lifetime:
        raise CycleError(
            f"{plan.name} is paid once, so its cycle is lifetime."
            if lifetime
            else f"{plan.name} is billed monthly or annually, not for a lifetime."
        )
    return str(requested)


def price_for(plan: Plan, cycle: str) -> Decimal:
    """The amount of one payment on this cycle."""
    if cycle == Cycle.ANNUAL:
        return plan.price * ANNUAL_PRICE_IN_MONTHS
    return plan.price


def maintenance_fee(plan: Plan) -> Decimal:
    """What a lifetime licence owes per year after its first year."""
    fee = plan.price * annual_maintenance_pct() / 100
    return fee.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def monthly_income(subscriptions: Iterable[Subscription]) -> Decimal:
    """MRR: running monthly and annual contracts, annual as a twelfth."""
    total = Decimal("0")
    for sub in subscriptions:
        months = _CYCLE_MONTHS.get(sub.billing_cycle)
        if sub.status == Subscription.Status.ACTIVE and months:
            total += price_for(sub.plan, sub.billing_cycle) / months
    return total.quantize(Decimal("0.01"))


def _add_months(day: date, months: int) -> date:
    index = day.year * 12 + day.month - 1 + months
    year, month = index // 12, index % 12 + 1
    return date(year, month, min(day.day, calendar.monthrange(year, month)[1]))


def next_due_after_payment(sub: Subscription, paid_date: date) -> date | None:
    """One more period from the current due date; none after a one-time payment."""
    months = _CYCLE_MONTHS.get(sub.billing_cycle)
    return _add_months(sub.next_due or paid_date, months) if months else None


def maintenance_due_after_payment(
    sub: Subscription, kind: str, paid: date
) -> date | None:
    """When the next yearly fee is due once this payment is in.

    A year after the licence was first paid, then a year on from each due date.
    Paying the licence in parts, or a bigger licence later, never moves it.
    """
    if sub.billing_cycle != Cycle.LIFETIME:
        return None
    if kind == SubscriptionPayment.Kind.MAINTENANCE:
        return _add_months(sub.maintenance_due or paid, 12)
    return sub.maintenance_due or _add_months(paid, 12)


def first_due() -> date:
    """Labs pay at the start of a period, so the first payment is due at once."""
    return timezone.localdate()


def mark_overdue(today: date | None = None) -> int:
    """Move every unpaid subscription whose due date has passed to overdue."""
    today = today or timezone.localdate()
    due = Subscription.objects.filter(
        status=Subscription.Status.ACTIVE, next_due__lt=today
    ).exclude(tenant__status__in=(Tenant.Status.DELETED, Tenant.Status.PROVISIONING))
    marked = 0
    for pk in due.values_list("pk", flat=True):
        with transaction.atomic():
            # Asked again under the lock: a payment may have just come in.
            sub = due.select_for_update(of=("self",)).filter(pk=pk).first()
            if sub is None:
                continue
            sub.status = Subscription.Status.PAST_DUE
            sub.save(update_fields=["status", "updated_at"])
            PlatformAudit.objects.create(
                actor_id=None,
                action="subscription.past_due",
                entity_type="subscription",
                entity_id=sub.id,
                before_jsonb={"status": Subscription.Status.ACTIVE},
                after_jsonb={
                    "tenant_id": str(sub.tenant_id),
                    "status": sub.status,
                    "next_due": str(sub.next_due),
                },
            )
        invalidate_access_mode_cache(sub.tenant.slug)
        marked += 1
    return marked
