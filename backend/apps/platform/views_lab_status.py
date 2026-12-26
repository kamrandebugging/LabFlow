"""What LabFlow allows this lab right now, for its own app (Doc 04 §11.2)."""

from __future__ import annotations

from typing import Any, cast

from django.utils import timezone
from rest_framework import permissions, status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import Role, StaffUser
from apps.core.models import Subscription, Tenant
from apps.platform.access import grace_ends_at, tenant_access_mode
from apps.platform.billing import price_for
from apps.platform.features import feature_flags
from apps.platform.platform_settings import maintenance_mode


def _payment_due(tenant: Tenant) -> dict[str, Any] | None:
    """What an overdue lab owes; None while its contract is in order."""
    sub = (
        Subscription.objects.select_related("plan")
        .filter(tenant=tenant)
        .order_by("-created_at")
        .first()
    )
    if sub is None or sub.status != Subscription.Status.PAST_DUE:
        return None
    return {
        "amount": f"{price_for(sub.plan, sub.billing_cycle):.2f}",
        "due_date": sub.next_due.isoformat() if sub.next_due else None,
        "read_only_from": timezone.localtime(grace_ends_at(sub)).date().isoformat(),
    }


class LabStatusView(APIView):
    """GET /api/v1/lab-status — switches, maintenance and the payment banner.

    What the lab owes LabFlow is the Owner's business only.
    """

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request: Request) -> Response:
        tenant: Tenant = cast(Any, request).tenant
        owner = cast(StaffUser, request.user).role == Role.OWNER
        return Response(
            {
                "features": feature_flags(tenant),
                "maintenance": maintenance_mode(),
                "read_only": tenant_access_mode(tenant) == "read_only",
                "payment_due": _payment_due(tenant) if owner else None,
            },
            status=status.HTTP_200_OK,
        )
