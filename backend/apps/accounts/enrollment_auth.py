"""Authentication for the restricted enrollment session.

The enrollment endpoints (set password, TOTP enroll/confirm, complete) are
authenticated ONLY by a dedicated ``X-Enrollment-Session`` header resolved
server-side. They deliberately do not list :class:`JWTAuthentication`, so a
normal access bearer — e.g. a logged-in Owner's token on a shared reception PC
— is never read or inherited. The session is bound to one account in one
tenant schema; a tenant mismatch fails closed.
"""

from __future__ import annotations

from typing import Any

from rest_framework import authentication, permissions

from apps.accounts.enrollment_service import resolve_enrollment_session

ENROLLMENT_SESSION_HEADER = "X-Enrollment-Session"
_META_KEY = "HTTP_X_ENROLLMENT_SESSION"


class EnrollmentActor:
    """A minimal principal for an enrollment session.

    Not a ``StaffUser``: it cannot be mistaken for a normal authenticated staff
    user by shared permission/role code. The views resolve the real account
    from ``staff_user_id`` inside the tenant schema themselves.
    """

    def __init__(self, staff_user_id: str, tenant: str, token: str) -> None:
        self.staff_user_id = staff_user_id
        self.tenant = tenant
        self.token = token

    @property
    def is_authenticated(self) -> bool:
        return True

    @property
    def is_anonymous(self) -> bool:
        return False


class EnrollmentSessionAuthentication(authentication.BaseAuthentication):
    """Resolve the enrollment session header into an :class:`EnrollmentActor`."""

    def authenticate(self, request: Any) -> tuple[EnrollmentActor, Any] | None:
        token = request.META.get(_META_KEY) or ""
        token = token.strip()
        if not token:
            return None
        data = resolve_enrollment_session(token)
        if not data:
            return None
        # Tenant isolation: the session's schema must match the request's.
        req_schema = getattr(getattr(request, "tenant", None), "schema_name", None)
        if req_schema and data.get("tenant") and data["tenant"] != req_schema:
            return None
        actor = EnrollmentActor(
            staff_user_id=str(data["staff_user_id"]),
            tenant=str(data.get("tenant") or ""),
            token=token,
        )
        return actor, actor


class IsEnrollmentSession(permissions.BasePermission):
    """Allow only principals carrying a resolved enrollment session."""

    message = "A valid enrollment session is required."

    def has_permission(self, request: Any, view: Any) -> bool:
        return isinstance(getattr(request, "user", None), EnrollmentActor)
