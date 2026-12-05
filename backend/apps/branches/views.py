"""DRF views for Branch operations (Doc 04 §8.2, §8.3, §11.3, KAN-158 / LAB-33).

GET  /api/v1/branches            — roles Owner, Manager, Receptionist,
                                   Technician, Pathologist.
POST /api/v1/branches            — role Owner only.
PATCH /api/v1/branches/{id}      — role Owner only.
POST /api/v1/branches/{id}/close — role Owner only.
POST /api/v1/branches/{id}/reopen — role Owner only.

Thin views: all business logic lives in BranchService. The branch list is a
bare array (not cursor-paginated): branch counts are bounded by the plan
limit, and Doc 04 §15 names the response "list of branches" — an
endpoint-level exception to Doc 03 §6.1's cursor-pagination convention,
which that section itself permits ("unless an endpoint says otherwise").
"""

import uuid
from datetime import datetime, time, timedelta
from typing import Any, cast

from django.db.models import Count
from django.utils import timezone
from rest_framework import permissions, status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import StaffUser
from apps.branches.models import Branch
from apps.branches.serializers import (
    BranchCreateSerializer,
    BranchSerializer,
    BranchUpdateSerializer,
)
from apps.branches.services import (
    BRANCH_READ_ROLES,
    BRANCH_WRITE_ROLES,
    BranchError,
    BranchService,
)


def _today_start() -> datetime:
    """Local midnight for the tenant timezone (Asia/Karachi)."""
    return timezone.make_aware(datetime.combine(timezone.localdate(), time.min))


def _attach_today_metrics(branches: list[Branch]) -> None:
    """Additive card/drawer metrics (Admin Foundation, Screen 4).

    ``list_branches`` returns a plain list (the response is a bare array by
    Doc 04 §15), so the counts come from two grouped queries over the loaded
    branch ids — never a per-branch query. Values are attached as attributes
    and picked up by the serializer's method fields.
    """
    if not branches:
        return
    from apps.samples.models import Sample

    branch_ids = [branch.id for branch in branches]
    start = _today_start()
    end = start + timedelta(days=1)

    samples_map = {
        row["branch_id"]: row["n"]
        for row in Sample.objects.filter(
            branch_id__in=branch_ids, collected_at__gte=start, collected_at__lt=end
        )
        .values("branch_id")
        .annotate(n=Count("id"))
    }
    staff_map: dict[Any, set[Any]] = {b.id: set() for b in branches}
    for su in StaffUser.objects.filter(is_active=True).prefetch_related(
        "staff_branches"
    ):
        assigned = {sb.branch_id for sb in su.staff_branches.all()}
        if su.branch_id:
            assigned.add(su.branch_id)
        if assigned:
            for bid in assigned:
                if bid in staff_map:
                    staff_map[bid].add(su.id)
        elif branches:
            # Tenant-wide staff (e.g. Owner with no home branch) count
            # on the primary/first branch.
            staff_map[branches[0].id].add(su.id)

    for branch in branches:
        # Dynamic annotation fields consumed by serializer method fields;
        # setattr keeps this off the model's declared surface (mypy-clean).
        setattr(branch, "samples_today", samples_map.get(branch.id, 0))  # noqa: B010
        setattr(branch, "staff_count", len(staff_map.get(branch.id, ())))  # noqa: B010


def _get_client_ip(request: Request) -> str:
    x_forwarded_for = request.META.get("HTTP_X_FORWARDED_FOR")
    if x_forwarded_for:
        return x_forwarded_for.split(",")[0].strip()
    return request.META.get("REMOTE_ADDR", "")


def _format_error(code: str, message: str, details: Any = None) -> dict[str, Any]:
    err: dict[str, Any] = {"code": code, "message": message}
    if details is not None:
        err["details"] = details
    return {"error": err}


def _branch_error_response(exc: BranchError) -> Response:
    return Response(
        _format_error(exc.error_code, str(exc) or exc.error_code, exc.details),
        status=exc.status_code,
    )


def _write_forbidden() -> Response:
    return Response(
        _format_error("forbidden", "Only the Lab Owner may manage branches."),
        status=status.HTTP_403_FORBIDDEN,
    )


class BranchListCreateView(APIView):
    """GET /api/v1/branches — list; POST /api/v1/branches — create."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request: Request) -> Response:
        user = cast(StaffUser, request.user)
        if user.role not in BRANCH_READ_ROLES:
            return Response(
                _format_error("forbidden", "You may not list branches."),
                status=status.HTTP_403_FORBIDDEN,
            )
        include_closed = (
            request.query_params.get("include_closed", "").lower() == "true"
        )
        if include_closed and user.role not in BRANCH_WRITE_ROLES:
            # Doc 04 §15 marks include_closed "(O only)": explicit 403 rather
            # than silently ignoring the flag.
            return Response(
                _format_error(
                    "forbidden", "Only the Lab Owner may list closed branches."
                ),
                status=status.HTTP_403_FORBIDDEN,
            )
        branches = BranchService.list_branches(
            actor=user, include_closed=include_closed
        )
        _attach_today_metrics(branches)
        return Response(BranchSerializer(branches, many=True).data)

    def post(self, request: Request) -> Response:
        user = cast(StaffUser, request.user)
        if user.role not in BRANCH_WRITE_ROLES:
            return _write_forbidden()
        serializer = BranchCreateSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(
                _format_error(
                    "validation_error",
                    "Invalid branch data.",
                    serializer.errors,
                ),
                status=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )
        try:
            branch = BranchService.create_branch(
                actor=user,
                data=serializer.validated_data,
                ip=_get_client_ip(request),
                user_agent=request.META.get("HTTP_USER_AGENT", ""),
            )
        except BranchError as exc:
            return _branch_error_response(exc)
        return Response(BranchSerializer(branch).data, status=status.HTTP_201_CREATED)


class BranchDetailView(APIView):
    """PATCH /api/v1/branches/{id} — update (If-Match supported, Doc 03 §6.1)."""

    permission_classes = [permissions.IsAuthenticated]

    def patch(self, request: Request, branch_id: uuid.UUID) -> Response:
        user = cast(StaffUser, request.user)
        if user.role not in BRANCH_WRITE_ROLES:
            return _write_forbidden()
        serializer = BranchUpdateSerializer(data=request.data, partial=True)
        if not serializer.is_valid():
            return Response(
                _format_error(
                    "validation_error",
                    "Invalid branch update data.",
                    serializer.errors,
                ),
                status=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )
        if_match = request.META.get("HTTP_IF_MATCH")
        try:
            branch = BranchService.update_branch(
                actor=user,
                branch_id=branch_id,
                data=serializer.validated_data,
                if_match=if_match,
                ip=_get_client_ip(request),
                user_agent=request.META.get("HTTP_USER_AGENT", ""),
            )
        except BranchError as exc:
            return _branch_error_response(exc)
        return Response(BranchSerializer(branch).data)


class BranchCloseView(APIView):
    """POST /api/v1/branches/{id}/close — soft-delete (Doc 04 §8.3)."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request: Request, branch_id: uuid.UUID) -> Response:
        user = cast(StaffUser, request.user)
        if user.role not in BRANCH_WRITE_ROLES:
            return _write_forbidden()
        body = request.data if isinstance(request.data, dict) else {}
        reason = body.get("reason") if isinstance(body.get("reason"), str) else None
        try:
            branch = BranchService.close_branch(
                actor=user,
                branch_id=branch_id,
                ip=_get_client_ip(request),
                user_agent=request.META.get("HTTP_USER_AGENT", ""),
                reason=reason,
            )
        except BranchError as exc:
            return _branch_error_response(exc)
        return Response(BranchSerializer(branch).data)


class BranchReopenView(APIView):
    """POST /api/v1/branches/{id}/reopen — clear deleted_at (Doc 04 §8.3)."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request: Request, branch_id: uuid.UUID) -> Response:
        user = cast(StaffUser, request.user)
        if user.role not in BRANCH_WRITE_ROLES:
            return _write_forbidden()
        try:
            branch = BranchService.reopen_branch(
                actor=user,
                branch_id=branch_id,
                ip=_get_client_ip(request),
                user_agent=request.META.get("HTTP_USER_AGENT", ""),
            )
        except BranchError as exc:
            return _branch_error_response(exc)
        return Response(BranchSerializer(branch).data)
