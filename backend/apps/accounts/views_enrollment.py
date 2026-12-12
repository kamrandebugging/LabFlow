"""Enrollment endpoints (replaces temporary-password onboarding).

Two public redemption entry points (typed code, emailed link) and a public
"request a new link" endpoint, plus four endpoints gated by the restricted
enrollment session: set password, TOTP enroll, TOTP confirm, and complete.

The session-gated endpoints override ``authentication_classes`` so a normal
access bearer is never read — an enrolling person on a shared PC cannot touch
or inherit a logged-in Owner's session. None of these endpoints sets the
refresh cookie, and completion returns no tokens (a normal login is required).
"""

from __future__ import annotations

import logging
from typing import Any, cast

from django.contrib.auth.hashers import make_password
from django.db import transaction
from rest_framework import permissions, status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.auth_service import MANDATORY_TOTP_ROLES, AuthService
from apps.accounts.enrollment_auth import (
    ENROLLMENT_SESSION_HEADER,
    EnrollmentActor,
    EnrollmentSessionAuthentication,
    IsEnrollmentSession,
)
from apps.accounts.enrollment_service import (
    EnrollmentError,
    EnrollmentService,
    create_enrollment_session,
    end_enrollment_session,
    resolve_enrollment_session,
    update_enrollment_session,
)
from apps.accounts.models import AuditLog, StaffUser
from apps.accounts.password_policy import validate_password_policy
from apps.accounts.throttling import check_and_record_generic_throttle

logger = logging.getLogger(__name__)

ENROLL_IP_MAX_ATTEMPTS = 20
ENROLL_IP_WINDOW_SECONDS = 900  # 15 minutes


def _client_ip(request: Request) -> str:
    from apps.core.ip import get_client_ip

    return get_client_ip(request) or "unknown_ip"


def _tenant_schema(request: Request) -> str:
    return getattr(getattr(request, "tenant", None), "schema_name", "public")


_GENERIC_ERROR = {
    "error": {
        "code": EnrollmentError.code,
        "message": "That enrollment credential is not valid. Ask for a new one.",
    }
}


def _session_body(session: Any) -> dict[str, Any]:
    return {
        "enrollment_session": session.token,
        "header": ENROLLMENT_SESSION_HEADER,
        "next": ["set-password", "totp", "complete"],
        "expires_at": session.absolute_expiry,
    }


class _PublicEnrollmentView(APIView):
    """Shared base for the unauthenticated redemption endpoints."""

    authentication_classes: list[Any] = []
    permission_classes = [permissions.AllowAny]
    throttle_classes: list[Any] = []

    def _throttled(self, request: Request) -> Response | None:
        ip = _client_ip(request)
        is_throttled, retry_after = check_and_record_generic_throttle(
            "auth:enroll:ip",
            ip,
            ENROLL_IP_MAX_ATTEMPTS,
            ENROLL_IP_WINDOW_SECONDS,
        )
        if is_throttled:
            resp = Response(
                {
                    "error": {
                        "code": "rate_limited",
                        "message": "Too many attempts. Please try again later.",
                    }
                },
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )
            resp["Retry-After"] = str(retry_after)
            return resp
        return None


class EnrollmentRedeemCodeView(_PublicEnrollmentView):
    """POST /api/v1/auth/enroll/redeem-code — typed code + login identifier."""

    def post(self, request: Request) -> Response:
        throttled = self._throttled(request)
        if throttled is not None:
            return throttled
        data = request.data if isinstance(request.data, dict) else {}
        email = str(data.get("email", ""))
        code = str(data.get("code", ""))
        try:
            user = EnrollmentService.redeem_code(email, code)
        except EnrollmentError:
            return Response(_GENERIC_ERROR, status=status.HTTP_400_BAD_REQUEST)
        session = create_enrollment_session(user, _tenant_schema(request))
        return Response(_session_body(session), status=status.HTTP_200_OK)


class EnrollmentRedeemLinkView(_PublicEnrollmentView):
    """POST /api/v1/auth/enroll/redeem-link — emailed-link token.

    POST-only; a GET is never routed here, so a GET can never consume a token.
    """

    def post(self, request: Request) -> Response:
        throttled = self._throttled(request)
        if throttled is not None:
            return throttled
        data = request.data if isinstance(request.data, dict) else {}
        token = str(data.get("token", ""))
        try:
            user = EnrollmentService.redeem_link(token)
        except EnrollmentError:
            return Response(_GENERIC_ERROR, status=status.HTTP_400_BAD_REQUEST)
        session = create_enrollment_session(user, _tenant_schema(request))
        return Response(_session_body(session), status=status.HTTP_200_OK)


class EnrollmentRequestNewView(_PublicEnrollmentView):
    """POST /api/v1/auth/enroll/request-new — always 202 (non-enumerating).

    Reuses the staff-to-Owner reset queue so the Owner/Manager can issue a new
    credential. No credential is minted here and no email is sent.
    """

    def post(self, request: Request) -> Response:
        accepted = Response({"accepted": True}, status=status.HTTP_202_ACCEPTED)
        throttled = self._throttled(request)
        if throttled is not None:
            return throttled
        data = request.data if isinstance(request.data, dict) else {}
        email = str(data.get("email", "")).strip().lower()
        display_name = str(data.get("display_name", "")).strip()[:255]
        if not email or "@" not in email:
            return accepted
        schema = _tenant_schema(request)
        if schema == "public":
            return accepted
        try:
            from apps.accounts.staff_service import StaffService

            StaffService.create_password_reset_request(email, display_name)
        except Exception as exc:  # pragma: no cover - fail closed silently
            logger.warning("Enrollment request-new could not be stored: %s", exc)
        return accepted


class _EnrollmentSessionView(APIView):
    """Base for session-gated steps: enrollment session only, no JWT bearer."""

    authentication_classes = [EnrollmentSessionAuthentication]
    permission_classes = [IsEnrollmentSession]
    throttle_classes: list[Any] = []

    def _actor(self, request: Request) -> EnrollmentActor:
        return cast(EnrollmentActor, request.user)

    def _user(self, request: Request) -> StaffUser | None:
        actor = self._actor(request)
        return StaffUser.objects.filter(id=actor.staff_user_id).first()


class EnrollmentSetPasswordView(_EnrollmentSessionView):
    """POST /api/v1/auth/enroll/set-password.

    Validates the password against the existing policy and stashes only its
    hash in the session until completion, so an active account's current
    password is never disabled before the credential is actually redeemed.
    """

    def post(self, request: Request) -> Response:
        user = self._user(request)
        if user is None:
            return Response(_GENERIC_ERROR, status=status.HTTP_400_BAD_REQUEST)
        data = request.data if isinstance(request.data, dict) else {}
        new_password = str(data.get("password", ""))
        is_valid, err_code, err_msg = validate_password_policy(
            password=new_password, user_email=user.email
        )
        if not is_valid:
            return Response(
                {"error": {"code": err_code, "message": err_msg}},
                status=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )
        actor = self._actor(request)
        updated = update_enrollment_session(
            actor.token,
            password_hash=make_password(new_password),
            password_set=True,
        )
        if updated is None:
            return Response(_GENERIC_ERROR, status=status.HTTP_400_BAD_REQUEST)
        return Response({"status": "ok"}, status=status.HTTP_200_OK)


class EnrollmentTotpEnrollView(_EnrollmentSessionView):
    """POST /api/v1/auth/enroll/totp — return the pending secret + otpauth URI."""

    def post(self, request: Request) -> Response:
        user = self._user(request)
        if user is None:
            return Response(_GENERIC_ERROR, status=status.HTTP_400_BAD_REQUEST)
        secret, otpauth_uri = AuthService.enroll_totp(user)
        return Response(
            {"secret": secret, "otpauth_uri": otpauth_uri},
            status=status.HTTP_200_OK,
        )


class EnrollmentTotpConfirmView(_EnrollmentSessionView):
    """POST /api/v1/auth/enroll/totp/confirm — enable TOTP, return recovery codes."""

    def post(self, request: Request) -> Response:
        user = self._user(request)
        if user is None:
            return Response(_GENERIC_ERROR, status=status.HTTP_400_BAD_REQUEST)
        data = request.data if isinstance(request.data, dict) else {}
        code = str(data.get("code", "")).strip()
        ip = _client_ip(request)
        user_agent = request.META.get("HTTP_USER_AGENT", "")
        success, recovery_codes, err = AuthService.confirm_totp_enrollment(
            user, code, ip=ip, user_agent=user_agent
        )
        if not success:
            return Response(
                {
                    "error": {
                        "code": err or "invalid_code",
                        "message": "That code did not match. Try again.",
                    }
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        return Response(
            {"status": "ok", "recovery_codes": recovery_codes},
            status=status.HTTP_200_OK,
        )


class EnrollmentCompleteView(_EnrollmentSessionView):
    """POST /api/v1/auth/enroll/complete — burn the credential and activate.

    Requires the password to have been set and (for TOTP-mandatory roles) TOTP
    to be enrolled. Burns the credential atomically, activates the account,
    revokes any pre-existing sessions, audits, and ends the enrollment session.
    Returns no tokens: a normal login is required.
    """

    def post(self, request: Request) -> Response:
        actor = self._actor(request)
        session = resolve_enrollment_session(actor.token)
        if session is None:
            return Response(_GENERIC_ERROR, status=status.HTTP_400_BAD_REQUEST)
        user = self._user(request)
        if user is None:
            return Response(_GENERIC_ERROR, status=status.HTTP_400_BAD_REQUEST)

        if not session.get("password_set") or not session.get("password_hash"):
            return Response(
                {
                    "error": {
                        "code": "password_required",
                        "message": "Set a password before completing enrollment.",
                    }
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        if user.role in MANDATORY_TOTP_ROLES and not user.totp_enabled:
            return Response(
                {
                    "error": {
                        "code": "totp_required",
                        "message": "Enable an authenticator app before completing.",
                    }
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        ip = _client_ip(request)
        user_agent = request.META.get("HTTP_USER_AGENT", "")
        tenant_id = _tenant_schema(request)

        try:
            with transaction.atomic():
                # Single-use burn (loses the race → generic error).
                EnrollmentService.consume(user)
                user.password_hash = session["password_hash"]
                user.activation_pending = False
                user.enrollment_failed_attempts = 0
                user.save(
                    update_fields=[
                        "password_hash",
                        "activation_pending",
                        "enrollment_failed_attempts",
                        "updated_at",
                    ]
                )
                AuditLog.objects.create(
                    actor_id=user.id,
                    action="auth.enrollment_completed",
                    entity_type="staff_user",
                    entity_id=user.id,
                    after_jsonb={"activation_pending": False},
                    ip=ip if ip != "unknown_ip" else None,
                    user_agent=user_agent or None,
                )
        except EnrollmentError:
            return Response(_GENERIC_ERROR, status=status.HTTP_400_BAD_REQUEST)

        # Revoke any pre-existing sessions of this account and end the
        # enrollment session. A normal login is then required (no tokens here).
        AuthService.revoke_all_sessions(
            staff_user_id=user.id,
            tenant_id=tenant_id,
            reason="enrollment_completed",
            ip=ip,
            user_agent=user_agent,
        )
        end_enrollment_session(actor.token)
        return Response(
            {"status": "activated", "login_required": True},
            status=status.HTTP_200_OK,
        )
