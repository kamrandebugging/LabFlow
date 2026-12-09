"""Settlement workflow endpoints (Doc 05 §7, §10; KAN-261 / LAB-42).

GET    /api/v1/settlements                 O, M — list (filters: partner_id,
                                           period, status)
GET    /api/v1/settlements/{id}            O, M — detail with lines
POST   /api/v1/settlements/{id}/approve    O — approve a DRAFT (If-Match)
POST   /api/v1/settlements/{id}/cancel     O — cancel a DRAFT (If-Match)
POST   /api/v1/settlements/{id}/mark-paid  O — confirm payment (If-Match)
POST   /api/v1/settlements/{id}/send       O — (re-)send the statement

Error shape: {"error": {"code", "message", "details?}} (Doc 03 §6.1).
"""

from __future__ import annotations

import uuid
from typing import Any, cast

from rest_framework import permissions, status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import Role, StaffUser
from apps.partners.services_settlements import (
    InvalidStateTransitionError,
    SettlementError,
    SettlementNotCancellableError,
    SettlementService,
    settlement_etag,
)


def _format_error(code: str, message: str, details: Any = None) -> dict[str, Any]:
    err: dict[str, Any] = {"code": code, "message": message}
    if details is not None:
        err["details"] = details
    return {"error": err}


def _get_client_ip(request: Request) -> str:
    forwarded = request.META.get("HTTP_X_FORWARDED_FOR")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.META.get("REMOTE_ADDR", "")


def _service_error_response(exc: SettlementError) -> Response:
    details: dict[str, Any] | None = None
    if getattr(exc, "error_code", "") == "version_conflict":
        details = getattr(exc, "current_state", None)
    return Response(
        _format_error(exc.error_code, str(exc) or exc.error_code, details),
        status=exc.status_code,
    )


def _require_roles(user: StaffUser, roles: tuple[Role, ...]) -> Response | None:
    if user.role not in roles:
        return Response(
            _format_error("forbidden", "You may not access settlements."),
            status=status.HTTP_403_FORBIDDEN,
        )
    return None


class SettlementListView(APIView):
    """GET /api/v1/settlements — O, M (Doc 05 §10.2)."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request: Request) -> Response:
        user = cast(StaffUser, request.user)
        denied = _require_roles(user, (Role.OWNER, Role.MANAGER))
        if denied is not None:
            return denied
        params = request.query_params
        partner_id = params.get("partner_id")
        partner_uuid: uuid.UUID | None = None
        if partner_id:
            try:
                partner_uuid = uuid.UUID(partner_id)
            except ValueError:
                return Response(
                    _format_error("validation_error", "partner_id must be a UUID."),
                    status=status.HTTP_422_UNPROCESSABLE_ENTITY,
                )
        try:
            limit = int(params.get("limit", 50))
        except (TypeError, ValueError):
            limit = 50
        try:
            rows, next_cursor = SettlementService.list_settlements(
                partner_id=partner_uuid,
                period=params.get("period"),
                status=params.get("status"),
                limit=limit,
                cursor=params.get("cursor"),
            )
        except SettlementError as exc:
            return _service_error_response(exc)
        return Response(
            {
                "results": [SettlementService.to_dict(row) for row in rows],
                "next_cursor": next_cursor,
            },
            status=status.HTTP_200_OK,
        )


class SettlementDetailView(APIView):
    """GET /api/v1/settlements/{id-or-ref} — O, M, detail with lines.

    G-25: besides the UUID, the readable reference
    ``<partner-slug>-<YYYY-MM>`` resolves so app URLs stay human-readable.
    """

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request: Request, id: str) -> Response:
        user = cast(StaffUser, request.user)
        denied = _require_roles(user, (Role.OWNER, Role.MANAGER))
        if denied is not None:
            return denied
        settlement_id: Any = None
        try:
            settlement_id = uuid.UUID(str(id))
        except (ValueError, TypeError, AttributeError):
            import re

            from apps.partners.models import ReferralPartner, Settlement
            from apps.partners.serializers import partner_slug

            match = re.match(r"^(.*)-(\d{4}-\d{2})$", str(id))
            if match:
                slug_part, period = match.group(1), match.group(2)
                for p in ReferralPartner.objects.filter(
                    deleted_at__isnull=True
                ).order_by("name"):
                    if partner_slug(p.name) == slug_part:
                        row = (
                            Settlement.objects.filter(
                                referral_partner_id=p.id, period=period
                            )
                            .exclude(status=Settlement.Status.CANCELLED)
                            .first()
                        )
                        if row is not None:
                            settlement_id = row.id
                        break
            if settlement_id is None:
                return Response(
                    _format_error("not_found", "Settlement not found."),
                    status=status.HTTP_404_NOT_FOUND,
                )
        try:
            settlement = SettlementService.get_settlement(settlement_id)
        except SettlementError as exc:
            return _service_error_response(exc)
        return Response(
            SettlementService.to_dict(settlement, include_lines=True),
            status=status.HTTP_200_OK,
        )


def _mutate_view(
    request: Request,
    id: uuid.UUID,
    action: str,
) -> Response:
    """Shared handler for approve / cancel / mark-paid (AP-2: If-Match)."""
    user = cast(StaffUser, request.user)
    if user.role != Role.OWNER:
        return Response(
            _format_error("forbidden", "Only the Owner may do this."),
            status=status.HTTP_403_FORBIDDEN,
        )
    if action in {"approve", "mark-paid"}:
        from apps.accounts.step_up import enforce_step_up

        enforce_step_up(user, request, action=f"settlement {action}")
    tenant = getattr(request, "tenant", None)
    if_match = request.META.get("HTTP_IF_MATCH")
    ip = _get_client_ip(request)
    user_agent = request.META.get("HTTP_USER_AGENT", "")
    try:
        if action == "approve":
            settlement = SettlementService.approve(
                actor=user,
                tenant=tenant,
                settlement_id=id,
                if_match=if_match,
                ip=ip,
                user_agent=user_agent,
            )
        elif action == "cancel":
            reason = (
                request.data.get("reason") if isinstance(request.data, dict) else None
            )
            settlement = SettlementService.cancel(
                actor=user,
                tenant=tenant,
                settlement_id=id,
                if_match=if_match,
                ip=ip,
                user_agent=user_agent,
                reason=reason,
            )
        else:  # mark-paid
            reference = (
                request.data.get("reference")
                if isinstance(request.data, dict)
                else None
            )
            settlement = SettlementService.mark_paid(
                actor=user,
                tenant=tenant,
                settlement_id=id,
                if_match=if_match,
                reference=reference,
                ip=ip,
                user_agent=user_agent,
            )
    except SettlementError as exc:
        # §12.2: a stale token returns the settlement's current state.
        if getattr(exc, "error_code", "") == "version_conflict":
            try:
                current = SettlementService.get_settlement(id)
                exc.current_state = {  # type: ignore[attr-defined]
                    "id": str(current.id),
                    "status": current.status,
                    "version": settlement_etag(current),
                }
            except SettlementError:
                pass
        return _service_error_response(exc)
    return Response(
        SettlementService.to_dict(settlement, include_lines=True),
        status=status.HTTP_200_OK,
    )


class SettlementApproveView(APIView):
    """POST /api/v1/settlements/{id}/approve — O (ST-9, ST-10)."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request: Request, id: uuid.UUID) -> Response:
        return _mutate_view(request, id, "approve")


class SettlementCancelView(APIView):
    """POST /api/v1/settlements/{id}/cancel — O (ST-16..ST-19)."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request: Request, id: uuid.UUID) -> Response:
        return _mutate_view(request, id, "cancel")


class SettlementMarkPaidView(APIView):
    """POST /api/v1/settlements/{id}/mark-paid — O (ST-13..ST-15)."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request: Request, id: uuid.UUID) -> Response:
        return _mutate_view(request, id, "mark-paid")


class SettlementSendView(APIView):
    """POST /api/v1/settlements/{id}/send — O (DL-6)."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request: Request, id: uuid.UUID) -> Response:
        user = cast(StaffUser, request.user)
        if user.role != Role.OWNER:
            return Response(
                _format_error("forbidden", "Only the Owner may do this."),
                status=status.HTTP_403_FORBIDDEN,
            )
        from apps.accounts.step_up import enforce_step_up

        enforce_step_up(user, request, action="settlement send")
        tenant = getattr(request, "tenant", None)
        ip = _get_client_ip(request)
        user_agent = request.META.get("HTTP_USER_AGENT", "")
        try:
            notification = SettlementService.send(
                actor=user,
                tenant=tenant,
                settlement_id=id,
                ip=ip,
                user_agent=user_agent,
            )
        except SettlementError as exc:
            # A state error on send also carries the current settlement.
            if isinstance(exc, InvalidStateTransitionError):
                try:
                    current = SettlementService.get_settlement(id)
                    exc.current_state = {  # type: ignore[attr-defined]
                        "id": str(current.id),
                        "status": current.status,
                        "version": settlement_etag(current),
                    }
                except SettlementError:
                    pass
                details = getattr(exc, "current_state", None)
                return Response(
                    _format_error(exc.error_code, str(exc), details),
                    status=exc.status_code,
                )
            return _service_error_response(exc)
        return Response(
            {
                "notification_id": str(notification.id),
                "status": notification.status,
                "channel": notification.channel,
            },
            status=status.HTTP_200_OK,
        )


# Re-export for the version_conflict detail branch above.
_ = SettlementNotCancellableError


class SettlementAnalyticsView(APIView):
    """GET /api/v1/settlements/analytics — 6-month aggregates (O, M)."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request: Request) -> Response:
        from apps.partners.analytics import compute_settlements_analytics

        user = cast(StaffUser, request.user)
        denied = _require_roles(user, (Role.OWNER, Role.MANAGER))
        if denied is not None:
            return denied

        metric = str(request.query_params.get("metric") or "loaded")
        try:
            months = int(request.query_params.get("months", 6))
        except (TypeError, ValueError):
            months = 6
        compare = str(request.query_params.get("compare", "true")).lower() != "false"
        payload = compute_settlements_analytics(
            metric=metric, months=months, compare=compare
        )
        return Response(payload, status=status.HTTP_200_OK)


class SettlementDraftView(APIView):
    """POST /api/v1/settlements/draft — manual draft for current month (Owner only)."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request: Request) -> Response:
        import re

        from django.utils import timezone

        from apps.partners.models import ReferralPartner
        from apps.partners.settlement_service import draft_partner_settlement

        user = cast(StaffUser, request.user)
        denied = _require_roles(user, (Role.OWNER,))
        if denied is not None:
            return denied

        raw_period = (
            request.data.get("period") if isinstance(request.data, dict) else None
        )
        period = str(raw_period or timezone.localdate().strftime("%Y-%m"))
        if not re.match(r"^\d{4}-\d{2}$", period):
            return Response(
                _format_error("validation_error", "period must be YYYY-MM."),
                status=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )

        drafted = 0
        already_drafted = 0
        no_entries = 0
        settlement_ids: list[str] = []
        for partner_id in ReferralPartner.objects.all().values_list("id", flat=True):
            res = draft_partner_settlement(partner_id, period)
            if res["status"] == "drafted":
                drafted += 1
                settlement_ids.append(res["settlement_id"])
            elif res["status"] == "already_drafted":
                already_drafted += 1
            else:
                no_entries += 1

        return Response(
            {
                "period": period,
                "drafted": drafted,
                "already_drafted": already_drafted,
                "no_entries": no_entries,
                "settlement_ids": settlement_ids,
            },
            status=status.HTTP_201_CREATED if drafted > 0 else status.HTTP_200_OK,
        )
