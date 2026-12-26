"""What a lab uses right now, counted in its own schema (Doc 04 §12.2).

Only totals and one sign-in time leave the lab, never a row. The counters kept
on the public ``tenant`` row are the fallback for a lab without a ready schema:
one being created, or one that was deleted.
"""

from __future__ import annotations

import uuid
from collections.abc import Iterable, Iterator
from dataclasses import dataclass
from datetime import datetime

from django.db import connection
from django.db.models import Count, Max, Q
from django.utils import timezone
from django_tenants.utils import schema_context

from apps.accounts.models import LoginEvent, Role, StaffUser
from apps.branches.models import Branch
from apps.core.models import Plan, Tenant


@dataclass(frozen=True)
class LabUsage:
    #: Open branches. Collection centres count (Doc 04 §11.3).
    branches: int
    active_staff: int
    #: Every account takes a seat, the Owner's and deactivated ones too.
    seats: int


def _ready(tenants: Iterable[Tenant], *tables: str) -> Iterator[Tenant]:
    """The labs whose schema has these tables, each with its schema active."""
    tenants = list(tenants)
    with connection.cursor() as cursor:
        cursor.execute(
            "SELECT table_schema FROM information_schema.tables "
            "WHERE table_schema = ANY(%s) AND table_name = ANY(%s) "
            "GROUP BY table_schema HAVING count(*) = %s",
            [[t.schema_name for t in tenants], list(tables), len(tables)],
        )
        ready = {row[0] for row in cursor.fetchall()}
    for tenant in tenants:
        if tenant.schema_name in ready:
            with schema_context(tenant.schema_name):
                yield tenant


def lab_usage(tenants: Iterable[Tenant]) -> dict[uuid.UUID, LabUsage]:
    tenants = list(tenants)
    usage = {
        t.id: LabUsage(t.branch_count, t.staff_count, t.staff_count) for t in tenants
    }
    for tenant in _ready(tenants, "branch", "staff_user"):
        staff = StaffUser.objects.aggregate(
            seats=Count("id"), active=Count("id", filter=Q(is_active=True))
        )
        usage[tenant.id] = LabUsage(
            branches=Branch.objects.filter(deleted_at__isnull=True).count(),
            active_staff=staff["active"],
            seats=staff["seats"],
        )
    return usage


def owner_last_logins(tenants: Iterable[Tenant]) -> dict[uuid.UUID, datetime | None]:
    """When each lab's Owner last gave the right password.

    A lab without a ready schema is left out: it has no sign-in records.
    """
    return {
        tenant.id: LoginEvent.objects.filter(
            staff_user__role=Role.OWNER, success=True
        ).aggregate(at=Max("created_at"))["at"]
        for tenant in _ready(tenants, "login_event", "staff_user")
    }


def _plural(count: int, one: str, many: str) -> str:
    return f"{count} {one if count == 1 else many}"


def plan_too_small(tenant: Tenant, plan: Plan) -> str | None:
    """Why this lab does not fit on ``plan``, or None when it does."""
    use = lab_usage([tenant])[tenant.id]
    problems = [
        f"it has {_plural(count, *noun)} and the plan allows {limit}"
        for count, limit, noun in (
            (use.branches, plan.max_branches, ("open branch", "open branches")),
            (use.seats, plan.max_staff, ("staff account", "staff accounts")),
        )
        if limit is not None and count > limit
    ]
    if not problems:
        return None
    return f"{tenant.name} does not fit on {plan.name}: {', and '.join(problems)}."


def lower_seat_cap(tenant: Tenant, plan: Plan) -> None:
    """A lab's own seat limit above its plan's would refuse every Access save."""
    if plan.max_staff is not None:
        Tenant.objects.filter(
            pk=tenant.pk, staff_seats_limit__gt=plan.max_staff
        ).update(staff_seats_limit=plan.max_staff, updated_at=timezone.now())
