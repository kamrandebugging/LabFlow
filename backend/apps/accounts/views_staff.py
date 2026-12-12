"""Staff branch assignments and Owner-only Staff CRUD.

GET /api/v1/staff/{id}/branches — roles O; a Manager may read the roster of
their own branches (SB-5).
PUT /api/v1/staff/{id}/branches — roles O ONLY (SB-5); the body REPLACES the
whole assignment set atomically (SB-4, SB-6).

Staff CRUD (D4, FR-2, S2/S3/S4/S14):
GET/POST /api/v1/staff
GET/PATCH /api/v1/staff/{id}
POST /api/v1/staff/{id}/deactivate
POST /api/v1/staff/{id}/reactivate
POST /api/v1/staff/{id}/reset-password

Thin views: role checks, strict serialization, error mapping. All business
logic lives in StaffBranchService / StaffService.
"""

from __future__ import annotations

import uuid
from typing import Any, cast

from rest_framework import permissions, status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.throttling import SimpleRateThrottle
from rest_framework.views import APIView

from apps.accounts.models import Role, StaffUser
from apps.accounts.role_config import normalize_role, role_label
from apps.accounts.services import StaffBranchError, StaffBranchService
from apps.accounts.staff_service import (
    StaffError,
    StaffService,
    compute_today_stats,
)
from apps.accounts.step_up import enforce_step_up

# Issuing an enrollment credential for a privileged account (Manager or
# Pathologist) requires fresh step-up TOTP where the framework is enabled
# (prod). In dev/test STEP_UP_ENABLED is off and this is a no-op — a flagged
# trade-off: the control only bites in production.
_STEP_UP_ISSUE_ROLES = frozenset({Role.MANAGER, Role.PATHOLOGIST})


def _require_step_up_for_issue(request: Request, role: str | None) -> None:
    if role in _STEP_UP_ISSUE_ROLES:
        enforce_step_up(
            request.user, request, action="issuing an enrollment credential"
        )


class StaffWriteThrottle(SimpleRateThrottle):
    """S8: rate-limit high-value staff mutations per acting session/user."""

    scope = "staff_write"

    def get_rate(self) -> str:
        return "60/hour"

    def get_cache_key(self, request: Request, view: Any) -> str | None:
        user = getattr(request, "user", None)
        if not user or not getattr(user, "is_authenticated", False):
            return None
        return f"staff_write:{user.id}"


class StaffWriteThrottleMixin:
    """Throttle only unsafe staff methods; list/detail reads stay unlimited."""

    def get_throttles(self) -> list[Any]:
        request = getattr(self, "request", None)
        if getattr(request, "method", "") in ("POST", "PUT", "PATCH", "DELETE"):
            return [StaffWriteThrottle()]
        return []


def _get_client_ip(request: Request) -> str:
    """Return a validated IP, never an attacker-chosen XFF string."""
    import ipaddress

    candidates = [
        request.META.get("HTTP_X_FORWARDED_FOR", "").split(",")[0].strip(),
        request.META.get("REMOTE_ADDR", ""),
    ]
    for candidate in candidates:
        try:
            return str(ipaddress.ip_address(candidate))
        except ValueError:
            continue
    return ""


def _error(exc: StaffBranchError) -> Response:
    body: dict[str, Any] = {
        "error": {
            "code": exc.error_code,
            "message": str(exc) or exc.error_code,
        }
    }
    if exc.details is not None:
        body["error"]["details"] = exc.details
    return Response(body, status=exc.status_code)


def _staff_error(exc: StaffError) -> Response:
    body: dict[str, Any] = {
        "error": {
            "code": exc.error_code,
            "message": str(exc) or exc.error_code,
        }
    }
    if exc.details is not None:
        body["error"]["details"] = exc.details
    return Response(body, status=exc.status_code)


def _user_agent(request: Request) -> str:
    return request.META.get("HTTP_USER_AGENT", "")


class StaffBranchesView(APIView):
    """GET + PUT /api/v1/staff/{id}/branches."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request: Request, staff_id: uuid.UUID) -> Response:
        user = cast(StaffUser, request.user)
        try:
            rows = StaffBranchService.list_assignments(actor=user, staff_id=staff_id)
        except StaffBranchError as exc:
            return _error(exc)
        return Response(rows, status=status.HTTP_200_OK)

    def put(self, request: Request, staff_id: uuid.UUID) -> Response:
        user = cast(StaffUser, request.user)
        try:
            rows = StaffBranchService.replace_assignments(
                actor=user,
                staff_id=staff_id,
                items=request.data,
                ip=_get_client_ip(request),
                user_agent=_user_agent(request),
            )
        except StaffBranchError as exc:
            return _error(exc)
        return Response(rows, status=status.HTTP_200_OK)


class StaffCollectionView(StaffWriteThrottleMixin, APIView):
    """GET /api/v1/staff — paginated list; POST /api/v1/staff — create."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request: Request) -> Response:
        actor = cast(StaffUser, request.user)
        try:
            payload = StaffService.list_staff(
                actor,
                limit=int(request.query_params.get("limit", 50) or 50),
                cursor=request.query_params.get("cursor"),
                status_filter=request.query_params.get("status"),
                role_filter=request.query_params.get("role"),
                q=request.query_params.get("q"),
            )
        except (TypeError, ValueError):
            return _staff_error(
                StaffError("limit must be an integer.", details={"limit": "invalid"})
            )
        except StaffError as exc:
            return _staff_error(exc)
        return Response(payload, status=status.HTTP_200_OK)

    def post(self, request: Request) -> Response:
        actor = cast(StaffUser, request.user)
        data = request.data if isinstance(request.data, dict) else {}
        _require_step_up_for_issue(request, normalize_role(data.get("role")))
        try:
            payload = StaffService.create_staff(
                actor,
                request.data,
                ip=_get_client_ip(request),
                user_agent=_user_agent(request),
            )
        except StaffError as exc:
            return _staff_error(exc)
        return Response(payload, status=status.HTTP_201_CREATED)


class StaffDetailView(StaffWriteThrottleMixin, APIView):
    """GET / PATCH /api/v1/staff/{id}."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request: Request, staff_id: uuid.UUID) -> Response:
        actor = cast(StaffUser, request.user)
        try:
            payload = StaffService.get_staff(actor, staff_id)
        except StaffError as exc:
            return _staff_error(exc)
        return Response(payload, status=status.HTTP_200_OK)

    def patch(self, request: Request, staff_id: uuid.UUID) -> Response:
        actor = cast(StaffUser, request.user)
        try:
            payload = StaffService.update_staff(
                actor,
                staff_id,
                request.data,
                ip=_get_client_ip(request),
                user_agent=_user_agent(request),
            )
        except StaffError as exc:
            return _staff_error(exc)
        return Response(payload, status=status.HTTP_200_OK)


class StaffDeactivateView(StaffWriteThrottleMixin, APIView):
    """POST /api/v1/staff/{id}/deactivate — deactivate-only, never delete."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request: Request, staff_id: uuid.UUID) -> Response:
        actor = cast(StaffUser, request.user)
        try:
            payload = StaffService.deactivate_staff(
                actor,
                staff_id,
                ip=_get_client_ip(request),
                user_agent=_user_agent(request),
            )
        except StaffError as exc:
            return _staff_error(exc)
        return Response(payload, status=status.HTTP_200_OK)


class StaffReactivateView(StaffWriteThrottleMixin, APIView):
    """POST /api/v1/staff/{id}/reactivate."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request: Request, staff_id: uuid.UUID) -> Response:
        actor = cast(StaffUser, request.user)
        try:
            payload = StaffService.reactivate_staff(
                actor,
                staff_id,
                ip=_get_client_ip(request),
                user_agent=_user_agent(request),
            )
        except StaffError as exc:
            return _staff_error(exc)
        return Response(payload, status=status.HTTP_200_OK)


class StaffResetPasswordView(StaffWriteThrottleMixin, APIView):
    """POST /api/v1/staff/{id}/reset-password — issue a one-time enrollment code."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request: Request, staff_id: uuid.UUID) -> Response:
        actor = cast(StaffUser, request.user)
        target = StaffUser.objects.filter(id=staff_id).first()
        if target is not None:
            _require_step_up_for_issue(request, target.role)
        try:
            payload = StaffService.reset_password(
                actor,
                staff_id,
                ip=_get_client_ip(request),
                user_agent=_user_agent(request),
            )
        except StaffError as exc:
            return _staff_error(exc)
        return Response(payload, status=status.HTTP_200_OK)


class StaffRevokeEnrollmentView(StaffWriteThrottleMixin, APIView):
    """POST /api/v1/staff/{id}/enrollment/revoke — supersede the live code."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request: Request, staff_id: uuid.UUID) -> Response:
        actor = cast(StaffUser, request.user)
        try:
            payload = StaffService.revoke_enrollment(
                actor,
                staff_id,
                ip=_get_client_ip(request),
                user_agent=_user_agent(request),
            )
        except StaffError as exc:
            return _staff_error(exc)
        return Response(payload, status=status.HTTP_200_OK)


class StaffPendingEnrollmentsView(APIView):
    """GET /api/v1/staff/enrollment/pending — issuer view (status + expiry only)."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request: Request) -> Response:
        actor = cast(StaffUser, request.user)
        try:
            rows = StaffService.list_pending_enrollments(actor)
        except StaffError as exc:
            return _staff_error(exc)
        return Response({"pending": rows}, status=status.HTTP_200_OK)


class StaffResetTotpView(StaffWriteThrottleMixin, APIView):
    """POST /api/v1/staff/{id}/reset-totp — clear 2FA, re-enrolment optional."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request: Request, staff_id: uuid.UUID) -> Response:
        actor = cast(StaffUser, request.user)
        try:
            payload = StaffService.reset_totp(
                actor,
                staff_id,
                ip=_get_client_ip(request),
                user_agent=_user_agent(request),
            )
        except StaffError as exc:
            return _staff_error(exc)
        return Response(payload, status=status.HTTP_200_OK)


class StaffPasswordRequestListView(APIView):
    """GET /api/v1/staff/password-requests — pending staff reset requests."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request: Request) -> Response:
        actor = cast(StaffUser, request.user)
        try:
            rows = StaffService.list_password_reset_requests(actor)
        except StaffError as exc:
            return _staff_error(exc)
        return Response({"requests": rows}, status=status.HTTP_200_OK)


class StaffPasswordRequestResolveView(StaffWriteThrottleMixin, APIView):
    """POST /api/v1/staff/password-requests/{id}/resolve."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request: Request, request_id: uuid.UUID) -> Response:
        actor = cast(StaffUser, request.user)
        try:
            payload = StaffService.resolve_password_reset_request(
                actor,
                request_id,
                ip=_get_client_ip(request),
                user_agent=_user_agent(request),
            )
        except StaffError as exc:
            return _staff_error(exc)
        return Response(payload, status=status.HTTP_200_OK)


class StaffTodayStatsView(APIView):
    """GET /api/v1/staff/stats — per-staff TODAY counts for Team cards.

    Read-only aggregation over real rows (see compute_today_stats);
    Owner/Manager only, no side effects.

    ``presence`` (G-73) is derived from the real session registry:
    ``online`` when a staff member has an active session whose ``last_active``
    (refreshed on token rotation) is within the last 15 minutes, ``away``
    when an active session exists but is older, and absent (not faked) when
    the member has no live session at all.
    """

    permission_classes = [permissions.IsAuthenticated]

    PRESENCE_ONLINE_WINDOW_MINUTES = 15

    def get(self, request: Request) -> Response:
        from datetime import UTC, datetime, timedelta

        from apps.accounts.session_registry import get_active_sessions

        data = compute_today_stats()

        tenant = getattr(request, "tenant", None)
        presence: dict[str, str] = {}
        if tenant is not None:
            cutoff = datetime.now(UTC) - timedelta(
                minutes=self.PRESENCE_ONLINE_WINDOW_MINUTES
            )
            for staff_id in data["staff"].keys() | {
                str(uid)
                for uid in StaffUser.objects.filter(is_active=True).values_list(
                    "id", flat=True
                )
            }:
                best: datetime | None = None
                for session in get_active_sessions(tenant.slug, staff_id):
                    raw = session.get("last_active")
                    if not raw:
                        continue
                    try:
                        stamp = datetime.fromisoformat(raw)
                    except ValueError:
                        continue
                    if best is None or stamp > best:
                        best = stamp
                if best is not None:
                    presence[staff_id] = "online" if best >= cutoff else "away"
            if request.user and request.user.is_authenticated:
                presence[str(request.user.id)] = "online"
        data["presence"] = presence
        return Response(data, status=status.HTTP_200_OK)


#: Permission-matrix rows for /staff/role-matrix (Admin Foundation, Screen 3).
#: Each row names the REAL route+method that performs the capability; a role
#: is shown as allowed only when the central ROLE_POLICY truly allows it.
#: This keeps the display-only matrix in exact sync with backend gates —
#: never a hardcoded grid that could contradict enforcement.
MATRIX_ROWS: tuple[tuple[str, tuple[tuple[str, str], ...]], ...] = (
    ("approve_results", (("result-approve", "POST"),)),
    ("enter_results", (("result-entry", "POST"),)),
    ("collect_samples", (("sample-collection", "POST"),)),
    (
        "register_patient_create_invoice",
        (("patient-list-create", "POST"), ("invoice-collection", "POST")),
    ),
    ("refund_credit_note", (("invoice-credit-note", "POST"),)),
    ("day_close", (("day-close", "POST"),)),
    ("change_test_prices", (("test-prices", "POST"),)),
    ("change_reference_ranges", (("test-ranges", "POST"),)),
    ("manage_staff", (("staff-collection", "POST"),)),
    ("reply_critical_notifications", (("critical-notification", "POST"),)),
    ("read_reports", (("report-list", "GET"),)),
    ("export_data", (("export-request", "POST"),)),
)


class StaffRoleMatrixView(APIView):
    """GET /api/v1/staff/role-matrix — derived from the central ROLE_POLICY.

    Display-only (the matrix cannot change permissions); Owner/Manager read.
    """

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request: Request) -> Response:
        from apps.core.authorization import ROLE_POLICY

        roles = [choice for choice, _label in Role.choices]
        permissions_out = []
        for row_key, routes in MATRIX_ROWS:
            allowed: set[str] | None = None
            for url_name, method in routes:
                entry = ROLE_POLICY.get(url_name) or {}
                role_set = entry.get(method)
                if role_set is None:
                    allowed = set()
                    break
                allowed = set(role_set) if allowed is None else allowed & set(role_set)
            permissions_out.append(
                {
                    "key": row_key,
                    "roles": {role: role in (allowed or set()) for role in roles},
                }
            )
        return Response(
            {
                "roles": [{"key": role, "label": role_label(role)} for role in roles],
                "permissions": permissions_out,
            },
            status=status.HTTP_200_OK,
        )
