"""Views for LabFlow Auth Engine & Session Management (Doc 07 §5, Doc 08 §4)."""

import logging
import uuid
from typing import cast

from django.conf import settings
from django.contrib.auth.hashers import make_password
from django.db import transaction
from rest_framework import permissions, status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.auth_service import MANDATORY_TOTP_ROLES, AuthService
from apps.accounts.models import (
    AuditLog,
    LoginEvent,
    PasswordResetToken,
    Role,
    StaffUser,
)
from apps.accounts.password_policy import validate_password_policy
from apps.accounts.serializers_auth import (
    LoginRequestSerializer,
    PasswordChangeRequestSerializer,
    SessionItemSerializer,
    TotpDisableSerializer,
    TotpEnrollConfirmSerializer,
    TotpVerifySerializer,
)
from apps.accounts.throttling import (
    check_account_lockout,
    check_and_record_login_throttle,
    check_and_record_password_reset_throttle,
    check_and_record_staff_request_throttle,
    record_throttle_violation,
    reset_login_throttle,
)
from apps.accounts.token_service import InvalidResetTokenError, TokenService
from apps.core.throttling import RefreshThrottle, TotpVerifyThrottle
from apps.notifications.models import Notification

logger = logging.getLogger(__name__)

REFRESH_COOKIE_NAME = getattr(settings, "AUTH_COOKIE_NAME", "refresh_token")
CHALLENGE_COOKIE_NAME = getattr(
    settings, "AUTH_CHALLENGE_COOKIE_NAME", "auth_challenge"
)
COOKIE_PATH = "/api/v1/auth/"
SEVEN_DAYS_SECONDS = 7 * 86400
FIVE_MINUTES_SECONDS = 300


def _get_client_ip(request: Request) -> str:
    from apps.core.ip import get_client_ip

    return get_client_ip(request)


def _get_tenant_id(request: Request) -> str:
    tenant = getattr(request, "tenant", None)
    if tenant and hasattr(tenant, "schema_name"):
        return str(tenant.schema_name)
    return "tenant"


class TenantContextView(APIView):
    """GET /api/v1/auth/tenant — Resolve tenant branding and node identity."""

    permission_classes = [permissions.AllowAny]

    def get(self, request: Request) -> Response:
        tenant = getattr(request, "tenant", None)
        if not tenant or getattr(tenant, "schema_name", "public") == "public":
            return Response({"tenant": None}, status=status.HTTP_200_OK)

        city = getattr(tenant, "city", "") or ""
        city_lower = city.lower()
        slug = getattr(tenant, "slug", "") or ""

        city_code_map = {
            "islamabad": "PK-ISB-01",
            "lahore": "PK-LHE-01",
            "karachi": "PK-KHI-01",
            "rawalpindi": "PK-RWP-01",
            "peshawar": "PK-PEW-01",
            "multan": "PK-MUX-01",
            "faisalabad": "PK-FSD-01",
            "gujranwala": "PK-GUJ-01",
            "quetta": "PK-UET-01",
        }
        if city_lower in city_code_map:
            node_id = city_code_map[city_lower]
        elif "isb" in slug:
            node_id = "PK-ISB-01"
        elif "lhr" in slug or "lhe" in slug:
            node_id = "PK-LHE-01"
        elif "khi" in slug:
            node_id = "PK-KHI-01"
        elif slug:
            node_id = f"PK-{slug[:3].upper()}-01"
        else:
            node_id = "PK-ISB-01"

        terminal_id = node_id.replace("-01", "-04")

        return Response(
            {
                "tenant": {
                    "id": str(getattr(tenant, "id", "")),
                    "name": tenant.name,
                    "slug": tenant.slug,
                    "city": city,
                    "node_id": node_id,
                    "terminal_id": terminal_id,
                }
            },
            status=status.HTTP_200_OK,
        )


class LoginView(APIView):
    """POST /api/v1/auth/login."""

    permission_classes = [permissions.AllowAny]

    def post(self, request: Request) -> Response:
        serializer = LoginRequestSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(
                {
                    "error": {
                        "code": "invalid_credentials",
                        "message": "Email, password or code is not correct",
                    }
                },
                status=status.HTTP_401_UNAUTHORIZED,
            )

        email = serializer.validated_data["email"]
        password = serializer.validated_data["password"]
        ip = _get_client_ip(request)
        user_agent = request.META.get("HTTP_USER_AGENT", "")
        tenant_id = _get_tenant_id(request)

        # 1. Throttling Check (Doc 08 §10.1 & §10.3 fail-closed)
        locked, lock_retry = check_account_lockout(tenant_id, email, ip)
        if locked:
            response = Response(
                {
                    "error": {
                        "code": "account_locked",
                        "message": (
                            "This account is temporarily locked after repeated "
                            "failed attempts. Ask the Owner to unlock it."
                        ),
                    }
                },
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )
            response["Retry-After"] = str(lock_retry)
            return response
        try:
            is_throttled, retry_after = check_and_record_login_throttle(
                tenant_id=tenant_id,
                email=email,
                ip=ip,
            )
        except Exception as exc:
            logger.error("Login throttle failed closed: %s", exc)
            return Response(
                {
                    "error": {
                        "code": "service_unavailable",
                        "message": "Authentication service temporarily unavailable",
                    }
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        if is_throttled:
            # Subtask 2: Throttled attempt still writes login_event (marked failure)
            LoginEvent.objects.create(
                staff_user=None,
                email_attempted=email,
                success=False,
                ip=ip,
                user_agent=user_agent,
            )
            just_locked = record_throttle_violation(tenant_id, email, ip)
            response = Response(
                {
                    "error": {
                        "code": "account_locked" if just_locked else "rate_limited",
                        "message": (
                            "Too many failed login attempts. Please try again later."
                        ),
                    }
                },
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )
            response["Retry-After"] = str(retry_after)
            return response

        # 2. Authenticate Staff User
        success, payload, err_code = AuthService.login(
            email=email,
            password=password,
            ip=ip,
            user_agent=user_agent,
            tenant_id=tenant_id,
        )

        if not success or payload is None:
            return Response(
                {
                    "error": {
                        "code": "invalid_credentials",
                        "message": "Email, password or code is not correct",
                    }
                },
                status=status.HTTP_401_UNAUTHORIZED,
            )

        # Password verified: clear the failed-attempt window so legitimate
        # repeat sign-ins cannot trip the 15-minute lock.
        reset_login_throttle(tenant_id=tenant_id, email=email, ip=ip)

        # 3. TOTP Challenge required?
        if payload.get("totp_required"):
            challenge_token = AuthService.create_totp_challenge(
                payload["user_id"], tenant_id=tenant_id
            )
            clean_email = email.strip().lower()
            AuthService.store_challenge_for_email(
                clean_email,
                challenge_token,
                tenant_id=tenant_id,
            )
            response = Response(
                {
                    "totp_required": True,
                    "challenge_token": challenge_token,
                    "email": clean_email,
                },
                status=status.HTTP_200_OK,
            )
            is_secure = request.is_secure() or getattr(
                settings, "SESSION_COOKIE_SECURE", False
            )
            response.set_cookie(
                key=CHALLENGE_COOKIE_NAME,
                value=challenge_token,
                max_age=FIVE_MINUTES_SECONDS,
                httponly=True,
                secure=is_secure,
                samesite="Lax",
                path="/",
            )
            return response

        # 4. Success: Set httpOnly refresh cookie, return access token in body
        refresh_token = payload["refresh_token"]
        body_data = {
            "access": payload["access"],
            "expires_in": payload["expires_in"],
            "user": payload["user"],
        }
        if payload.get("totp_enrollment_required"):
            body_data["totp_enrollment_required"] = True

        response = Response(body_data, status=status.HTTP_200_OK)
        response.set_cookie(
            key=REFRESH_COOKIE_NAME,
            value=refresh_token,
            max_age=SEVEN_DAYS_SECONDS,
            httponly=True,
            secure=getattr(settings, "SESSION_COOKIE_SECURE", False),
            samesite="Lax",
            path=COOKIE_PATH,
        )
        return response


class RefreshView(APIView):
    """POST /api/v1/auth/refresh."""

    permission_classes = [permissions.AllowAny]
    throttle_classes = [RefreshThrottle]

    def post(self, request: Request) -> Response:
        refresh_token = request.COOKIES.get(REFRESH_COOKIE_NAME)
        if not refresh_token:
            return Response(
                {
                    "error": {
                        "code": "invalid_refresh_token",
                        "message": "Missing refresh token",
                    }
                },
                status=status.HTTP_401_UNAUTHORIZED,
            )

        ip = _get_client_ip(request)
        user_agent = request.META.get("HTTP_USER_AGENT", "")

        success, data, err_code = AuthService.refresh_tokens(
            raw_refresh_token=refresh_token,
            ip=ip,
            user_agent=user_agent,
        )

        if not success or data is None:
            if err_code == "refresh_unavailable":
                return Response(
                    {
                        "error": {
                            "code": "service_unavailable",
                            "message": "Authentication service temporarily unavailable",
                        }
                    },
                    status=status.HTTP_503_SERVICE_UNAVAILABLE,
                )
            if err_code == "refresh_reuse_detected":
                return Response(
                    {
                        "error": {
                            "code": "refresh_reuse_detected",
                            "message": "Token reuse detected; all sessions revoked",
                        }
                    },
                    status=status.HTTP_401_UNAUTHORIZED,
                )
            return Response(
                {
                    "error": {
                        "code": "invalid_refresh_token",
                        "message": "Invalid or expired refresh token",
                    }
                },
                status=status.HTTP_401_UNAUTHORIZED,
            )

        # Set new rotated refresh cookie
        new_refresh_token = data["refresh_token"]
        response = Response(
            {
                "access": data["access"],
                "expires_in": data["expires_in"],
                "user": data.get("user"),
            },
            status=status.HTTP_200_OK,
        )
        response.set_cookie(
            key=REFRESH_COOKIE_NAME,
            value=new_refresh_token,
            max_age=SEVEN_DAYS_SECONDS,
            httponly=True,
            secure=getattr(settings, "SESSION_COOKIE_SECURE", False),
            samesite="Lax",
            path=COOKIE_PATH,
        )
        return response


class LogoutView(APIView):
    """POST /api/v1/auth/logout."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request: Request) -> Response:
        auth_header = request.META.get("HTTP_AUTHORIZATION", "")
        access_token = auth_header.split()[1] if len(auth_header.split()) == 2 else None
        refresh_token = request.COOKIES.get(REFRESH_COOKIE_NAME)
        user = getattr(request, "user", None)
        tenant_id = _get_tenant_id(request)

        AuthService.logout(
            access_token=access_token,
            refresh_token=refresh_token,
            staff_user_id=user.id if user else None,
            tenant_id=tenant_id,
        )

        response = Response(status=status.HTTP_204_NO_CONTENT)
        response.delete_cookie(key=REFRESH_COOKIE_NAME, path=COOKIE_PATH)
        return response


class SessionListView(APIView):
    """GET /api/v1/auth/sessions."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request: Request) -> Response:
        user = cast(StaffUser, request.user)
        tenant_id = _get_tenant_id(request)

        auth_payload = getattr(request, "auth", {}) or {}
        caller_sid = auth_payload.get("sid") if isinstance(auth_payload, dict) else None
        sessions = AuthService.list_active_sessions(
            staff_user_id=user.id,
            current_session_id=caller_sid,
            tenant_id=tenant_id,
        )

        # Fallback to IP/UA matching if caller_sid not matched
        if sessions and not any(s.get("current") for s in sessions):
            req_ua = request.META.get("HTTP_USER_AGENT", "")
            req_ip = _get_client_ip(request)
            for s in sessions:
                if s["user_agent"] == req_ua and s["ip"] == req_ip:
                    s["current"] = True
                    break

        serializer = SessionItemSerializer(sessions, many=True)
        return Response(serializer.data, status=status.HTTP_200_OK)


class SessionDetailView(APIView):
    """DELETE /api/v1/auth/sessions/<uuid:session_id>."""

    permission_classes = [permissions.IsAuthenticated]

    def delete(self, request: Request, session_id: uuid.UUID) -> Response:
        user = cast(StaffUser, request.user)
        tenant_id = _get_tenant_id(request)
        ip = _get_client_ip(request)
        user_agent = request.META.get("HTTP_USER_AGENT", "")

        success = AuthService.revoke_remote_session(
            caller_user_id=user.id,
            session_id=session_id,
            tenant_id=tenant_id,
            ip=ip,
            user_agent=user_agent,
        )

        if not success:
            return Response(
                {
                    "error": {
                        "code": "session_not_found",
                        "message": "Session not found",
                    }
                },
                status=status.HTTP_404_NOT_FOUND,
            )

        return Response(status=status.HTTP_204_NO_CONTENT)


class RevokeAllSessionsView(APIView):
    """POST /api/v1/auth/sessions/revoke-all."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request: Request) -> Response:
        user = cast(StaffUser, request.user)
        tenant_id = _get_tenant_id(request)
        ip = _get_client_ip(request)
        user_agent = request.META.get("HTTP_USER_AGENT", "")

        AuthService.revoke_all_sessions(
            staff_user_id=user.id,
            tenant_id=tenant_id,
            except_session_id=None,
            reason="user_revoke_all",
            ip=ip,
            user_agent=user_agent,
        )
        return Response(status=status.HTTP_204_NO_CONTENT)


class PasswordChangeView(APIView):
    """POST /api/v1/auth/password/change."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request: Request) -> Response:
        serializer = PasswordChangeRequestSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(
                {
                    "error": {
                        "code": "validation_error",
                        "message": "Invalid password data",
                    }
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        user = cast(StaffUser, request.user)
        current_password = serializer.validated_data["current_password"]
        new_password = serializer.validated_data["new_password"]

        # Password policy check against staff user email (Doc 08 §4.5)
        is_valid, err_code, err_msg = validate_password_policy(
            password=new_password,
            user_email=user.email,
        )
        if not is_valid:
            return Response(
                {
                    "error": {
                        "code": err_code,
                        "message": err_msg,
                    }
                },
                status=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )

        tenant_id = _get_tenant_id(request)
        ip = _get_client_ip(request)
        user_agent = request.META.get("HTTP_USER_AGENT", "")

        # Find current session to preserve
        auth_payload = getattr(request, "auth", {}) or {}
        current_sid = (
            auth_payload.get("sid") if isinstance(auth_payload, dict) else None
        )
        if not current_sid:
            sessions = AuthService.list_active_sessions(user.id, tenant_id=tenant_id)
            for s in sessions:
                if s["user_agent"] == user_agent and s["ip"] == ip:
                    current_sid = s["id"]
                    break

        success, err = AuthService.change_password(
            staff_user=user,
            current_password=current_password,
            new_password=new_password,
            current_session_id=current_sid,
            ip=ip,
            user_agent=user_agent,
            tenant_id=tenant_id,
        )

        if not success:
            return Response(
                {
                    "error": {
                        "code": "invalid_credentials",
                        "message": "Current password is not correct",
                    }
                },
                status=status.HTTP_401_UNAUTHORIZED,
            )

        return Response(
            {"status": "ok", "message": "Password changed successfully"},
            status=status.HTTP_200_OK,
        )


class TotpEnrollView(APIView):
    """POST /api/v1/auth/totp/enroll (Doc 08 §4.4, §17 A-25).

    Returns the pending secret plus a rendered QR PNG (G-41): the UI must
    never print the otpauth URI — with a live secret — as readable text.
    """

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request: Request) -> Response:
        import base64
        import io

        import qrcode  # type: ignore[import-untyped]

        user = cast(StaffUser, request.user)
        secret, otpauth_uri = AuthService.enroll_totp(user)
        buf = io.BytesIO()
        qr = qrcode.QRCode(box_size=8, border=2)
        qr.add_data(otpauth_uri)
        qr.make(fit=True)
        qr.make_image(fill_color="black", back_color="white").save(buf, format="PNG")
        return Response(
            {
                "secret": secret,
                "otpauth_uri": otpauth_uri,
                "qr_png_base64": "data:image/png;base64,"
                + base64.b64encode(buf.getvalue()).decode("ascii"),
            },
            status=status.HTTP_200_OK,
        )


class TotpEnrollConfirmView(APIView):
    """POST /api/v1/auth/totp/enroll/confirm (Doc 08 §4.4, §17 A-25)."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request: Request) -> Response:
        serializer = TotpEnrollConfirmSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(
                {
                    "error": {
                        "code": "invalid_code",
                        "message": "Invalid code format",
                    }
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        code = serializer.validated_data["code"]
        user = cast(StaffUser, request.user)
        ip = _get_client_ip(request)
        user_agent = request.META.get("HTTP_USER_AGENT", "")

        success, backup_codes, err_code = AuthService.confirm_totp_enrollment(
            user=user,
            code=code,
            ip=ip,
            user_agent=user_agent,
        )

        if not success or backup_codes is None:
            if err_code == "enrolment_expired":
                return Response(
                    {
                        "error": {
                            "code": "enrolment_expired",
                            "message": "Enrolment session expired. Please start again.",
                        }
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )
            return Response(
                {
                    "error": {
                        "code": "invalid_code",
                        "message": "Code does not match pending secret",
                    }
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        return Response(
            {"backup_codes": backup_codes},
            status=status.HTTP_200_OK,
        )


class TotpDisableView(APIView):
    """POST /api/v1/auth/totp/disable — self-service two-factor disable.

    Requires the current password so a stolen session alone cannot strip TOTP.
    """

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request: Request) -> Response:
        serializer = TotpDisableSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(
                {
                    "error": {
                        "code": "validation_error",
                        "message": "Invalid password data",
                    }
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        user = cast(StaffUser, request.user)
        current_password = serializer.validated_data["current_password"]
        ip = _get_client_ip(request)
        user_agent = request.META.get("HTTP_USER_AGENT", "")

        success, err = AuthService.disable_totp(
            user=user,
            current_password=current_password,
            ip=ip,
            user_agent=user_agent,
        )

        if not success:
            return Response(
                {
                    "error": {
                        "code": "invalid_credentials",
                        "message": "Current password is not correct",
                    }
                },
                status=status.HTTP_401_UNAUTHORIZED,
            )

        # FR-8/S6: a mandatory-TOTP role cannot keep a full session after
        # disabling 2FA. Kill every session so the next login forces
        # re-enrolment before any business endpoint is reachable.
        from apps.accounts.auth_service import MANDATORY_TOTP_ROLES

        re_enrol_required = user.role in MANDATORY_TOTP_ROLES
        if re_enrol_required:
            AuthService.revoke_all_sessions(
                staff_user_id=user.id,
                tenant_id=_get_tenant_id(request),
                reason="totp_disabled",
                ip=ip,
                user_agent=user_agent,
            )

        return Response(
            {
                "status": "ok",
                "message": "Two-factor authentication disabled",
                "re_enrol_required": re_enrol_required,
            },
            status=status.HTTP_200_OK,
        )


class TotpVerifyView(APIView):
    """POST /api/v1/auth/totp/verify (Doc 08 §4.4)."""

    permission_classes = [permissions.AllowAny]
    throttle_classes = [TotpVerifyThrottle]

    def post(self, request: Request) -> Response:
        data = request.data if isinstance(request.data, dict) else {}
        tenant_id = _get_tenant_id(request)
        challenge_token = request.COOKIES.get(CHALLENGE_COOKIE_NAME) or data.get(
            "challenge_token"
        )
        if not challenge_token:
            email_param = data.get("email") or request.query_params.get("email")
            if email_param:
                challenge_token = AuthService.get_challenge_for_email(
                    str(email_param),
                    tenant_id=tenant_id,
                )

        if not challenge_token:
            return Response(
                {
                    "error": {
                        "code": "totp_challenge_expired",
                        "message": "Challenge missing or expired. Please login again.",
                    }
                },
                status=status.HTTP_401_UNAUTHORIZED,
            )

        serializer = TotpVerifySerializer(data=request.data)
        if not serializer.is_valid():
            return Response(
                {
                    "error": {
                        "code": "invalid_credentials",
                        "message": "Email, password or code is not correct",
                    }
                },
                status=status.HTTP_401_UNAUTHORIZED,
            )

        code = serializer.validated_data["code"]
        ip = _get_client_ip(request)
        user_agent = request.META.get("HTTP_USER_AGENT", "")

        success, payload, err_code = AuthService.verify_totp_challenge(
            challenge_token=challenge_token,
            code=code,
            ip=ip,
            user_agent=user_agent,
            tenant_id=tenant_id,
        )

        if not success or payload is None:
            if err_code == "totp_challenge_expired":
                res = Response(
                    {
                        "error": {
                            "code": "totp_challenge_expired",
                            "message": (
                                "Verification challenge expired "
                                "or max attempts reached."
                            ),
                        }
                    },
                    status=status.HTTP_401_UNAUTHORIZED,
                )
                res.delete_cookie(CHALLENGE_COOKIE_NAME, path="/")
                res.delete_cookie(CHALLENGE_COOKIE_NAME, path=COOKIE_PATH)
                return res

            return Response(
                {
                    "error": {
                        "code": "invalid_credentials",
                        "message": "Email, password or code is not correct",
                    }
                },
                status=status.HTTP_401_UNAUTHORIZED,
            )

        # Success: Set httpOnly refresh cookie and clear challenge cookie
        refresh_token = payload["refresh_token"]
        body_data = {
            "access": payload["access"],
            "expires_in": payload["expires_in"],
            "user": payload["user"],
        }

        response = Response(body_data, status=status.HTTP_200_OK)
        response.set_cookie(
            key=REFRESH_COOKIE_NAME,
            value=refresh_token,
            max_age=SEVEN_DAYS_SECONDS,
            httponly=True,
            secure=getattr(settings, "SESSION_COOKIE_SECURE", False),
            samesite="Lax",
            path=COOKIE_PATH,
        )
        response.delete_cookie(CHALLENGE_COOKIE_NAME, path="/")
        response.delete_cookie(CHALLENGE_COOKIE_NAME, path=COOKIE_PATH)
        return response


class StaffTotpResetView(APIView):
    """POST /api/v1/staff/<uuid:user_id>/reset-totp (Doc 08 §4.4, LAB-52)."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request: Request, user_id: uuid.UUID) -> Response:
        actor = cast(StaffUser, request.user)
        target_user = StaffUser.objects.filter(id=user_id).first()
        if not target_user:
            return Response(
                {"error": {"code": "not_found", "message": "Staff user not found"}},
                status=status.HTTP_404_NOT_FOUND,
            )

        ip = _get_client_ip(request)
        user_agent = request.META.get("HTTP_USER_AGENT", "")

        success, err = AuthService.reset_staff_totp(
            actor=actor,
            target_user=target_user,
            ip=ip,
            user_agent=user_agent,
        )

        if not success:
            return Response(
                {
                    "error": {
                        "code": "forbidden",
                        "message": "Only the Lab Owner may reset another "
                        "staff member's TOTP; the Owner account is excluded.",
                    }
                },
                status=status.HTTP_403_FORBIDDEN,
            )

        if target_user.role in MANDATORY_TOTP_ROLES:
            AuthService.revoke_all_sessions(
                staff_user_id=target_user.id,
                tenant_id=_get_tenant_id(request),
                reason="totp_reset",
                ip=ip,
                user_agent=user_agent,
            )

        return Response(
            {"status": "ok", "message": "Staff TOTP reset successfully"},
            status=status.HTTP_200_OK,
        )


class StaffPasswordRequestView(APIView):
    """POST /api/v1/auth/password-reset/staff-request.

    Records a staff "forgot password" request for the Lab Owner/Manager to
    review on the dashboard. Non-enumerating: a well-formed request always
    answers 202, whether or not the account exists. No credential is issued
    and no email is sent by this call.

    Rate limits (Doc 08 §10.1): 3/hour per (tenant, email) and 5/15 minutes
    per (tenant, IP). A limit hit answers 429 + ``Retry-After``; a Redis
    outage fails closed with the same 429 (never an open endpoint).
    """

    permission_classes = [permissions.AllowAny]

    def post(self, request: Request) -> Response:
        data = request.data if isinstance(request.data, dict) else {}
        accepted = Response({"accepted": True}, status=status.HTTP_202_ACCEPTED)

        email = str(data.get("email", "")).strip().lower()
        display_name = str(data.get("display_name", "")).strip()[:255]
        if not email or "@" not in email:
            return accepted

        tenant = getattr(request, "tenant", None)
        schema = getattr(tenant, "schema_name", "public")
        if not tenant or schema == "public":
            return accepted

        tenant_id = _get_tenant_id(request)
        ip = _get_client_ip(request)
        try:
            is_throttled, retry_after = check_and_record_staff_request_throttle(
                tenant_id=tenant_id,
                email=email,
                ip=ip,
            )
        except Exception:  # pragma: no cover - the helper already fails closed
            is_throttled, retry_after = True, 3600
        if is_throttled:
            limited = Response(
                {
                    "error": {
                        "code": "rate_limited",
                        "message": "Too many reset requests. Please try again later.",
                    }
                },
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )
            limited["Retry-After"] = str(retry_after)
            return limited

        try:
            from apps.accounts.staff_service import StaffService

            # The service writes a row only when a staff account with this
            # email exists; either way the public answer stays identical.
            StaffService.create_password_reset_request(email, display_name)
        except Exception as exc:  # pragma: no cover - fail closed silently
            logger.warning("Staff password request could not be stored: %s", exc)
        return accepted


class PasswordResetRequestView(APIView):
    """POST /api/v1/auth/password-reset/request (Doc 08 §4.5, §17 A-26).

    Always returns HTTP 202 {"accepted": true} (non-enumerating).
    Throttled: 3 / hour per (tenant, email), 10 / hour per (tenant, IP).
    Fails closed silently on Redis failure (returns 202 without minting token).
    """

    permission_classes = [permissions.AllowAny]

    def post(self, request: Request) -> Response:
        data = request.data if isinstance(request.data, dict) else {}
        raw_email = str(data.get("email", "")).strip().lower()

        accepted_response = Response(
            {"accepted": True},
            status=status.HTTP_202_ACCEPTED,
        )

        if not raw_email:
            return accepted_response

        tenant_id = _get_tenant_id(request)
        ip = _get_client_ip(request)

        # Check rate limits per Doc 08 §10.1 (fail-closed silently)
        is_throttled, _ = check_and_record_password_reset_throttle(
            tenant_id=tenant_id,
            email=raw_email,
            ip=ip,
        )
        if is_throttled:
            return accepted_response

        # Look up active staff user inside tenant schema
        user = StaffUser.objects.filter(email=raw_email, is_active=True).first()
        if not user:
            return accepted_response

        # Generate token (Doc 08 §4.5: supersedes prior live reset token)
        raw_token = TokenService.generate(
            user=user,
            purpose=PasswordResetToken.Purpose.PASSWORD_RESET,
        )

        # LAB-49 Phase 4.5 / API2 A2-7: deliver the single-use link. The raw
        # token goes only into the message; it is never stored or logged.
        # Delivery is queued so the request path never blocks on SMTP.
        from apps.accounts.emails import reset_link
        from apps.accounts.tasks import send_password_reset_email_task

        send_password_reset_email_task.delay(
            user.email, user.display_name or "", reset_link(request, raw_token)
        )

        # The notification row remains for audit continuity, but is SENT:
        # delivery already happened through the task, so the sweep must not
        # send a second, link-less email (django-reviewer 2026-11-12).
        Notification.objects.create(
            template_key="password_reset",
            recipient_type=Notification.RecipientType.STAFF,
            recipient_id=user.id,
            channel=Notification.Channel.EMAIL,
            status=Notification.Status.SENT,
        )

        return accepted_response


class PasswordResetConfirmView(APIView):
    """POST /api/v1/auth/password-reset/confirm (Doc 08 §4.5, §17 A-26).

    Verifies hash, purpose, unconsumed, unexpired status.
    One uniform error for all token failures: 400 invalid_reset_token.
    Validates password policy (12-128 chars, blocklist, != email).
    On policy failure: 422 WITHOUT consuming token!
    On success: rehashes password (Argon2id), marks used_at, revokes all user sessions,
    writes audit log auth.password_reset.
    """

    permission_classes = [permissions.AllowAny]

    def post(self, request: Request) -> Response:
        data = request.data if isinstance(request.data, dict) else {}
        token = str(data.get("token", "")).strip()
        new_password = str(data.get("new_password", ""))

        invalid_token_response = Response(
            {
                "error": {
                    "code": "invalid_reset_token",
                    "message": "Invalid or expired reset token",
                }
            },
            status=status.HTTP_400_BAD_REQUEST,
        )

        if not token:
            return invalid_token_response

        # Pre-lookup candidate token row
        candidate = TokenService.find_valid_token(
            token=token,
            purpose=PasswordResetToken.Purpose.PASSWORD_RESET,
        )
        if candidate is None:
            return invalid_token_response

        # Password policy check against candidate's staff user email (Doc 08 §4.5)
        # CRITICAL: Token must NOT be consumed if password policy fails!
        is_valid, err_code, err_msg = validate_password_policy(
            password=new_password,
            user_email=candidate.staff_user.email,
        )
        if not is_valid:
            return Response(
                {
                    "error": {
                        "code": err_code,
                        "message": err_msg,
                    }
                },
                status=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )

        # Atomically consume token and update password hash (Doc 08 §4.5)
        try:
            with transaction.atomic():
                user = TokenService.consume(
                    token=token,
                    purpose=PasswordResetToken.Purpose.PASSWORD_RESET,
                    candidate_id=candidate.id,
                )
                user.password_hash = make_password(new_password)
                # A completed reset ends any temporary-password state; the
                # platform registry mirror is cleared below in the same flow.
                user.password_is_temporary = False
                user.temp_password_expires_at = None
                user.save(
                    update_fields=[
                        "password_hash",
                        "password_is_temporary",
                        "temp_password_expires_at",
                        "updated_at",
                    ]
                )
        except InvalidResetTokenError:
            return invalid_token_response

        # Revoke all sessions for this user (Doc 08 §4.6)
        tenant_id = _get_tenant_id(request)
        ip = _get_client_ip(request)
        user_agent = request.META.get("HTTP_USER_AGENT", "")

        # Keep the platform registry mirror in lock-step only for the Owner:
        # the mirror is the Owner's provisioning credential, so a staff token
        # reset must not erase a still-live Owner one-time password.
        if user.role == "owner":
            AuthService._clear_tenant_temp_password(tenant_id)

        AuthService.revoke_all_sessions(
            staff_user_id=user.id,
            tenant_id=tenant_id,
            reason="password_reset",
            ip=ip,
            user_agent=user_agent,
        )

        # Audit log (account security change - audited; no token, no password material)
        valid_ip = (
            ip if ip and ip != "unknown_ip" and not ip.startswith("unknown") else None
        )
        AuditLog.objects.create(
            actor_id=user.id,
            action="auth.password_reset",
            entity_type="staff_user",
            entity_id=user.id,
            ip=valid_ip,
            user_agent=user_agent or None,
        )

        return Response(
            {
                "status": "success",
                "message": "Password reset successfully",
            },
            status=status.HTTP_200_OK,
        )


class ProfileSelfView(APIView):
    """GET / PATCH /api/v1/auth/me — Owner self-service profile update."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request: Request) -> Response:
        user = cast(StaffUser, request.user)
        return Response(
            {
                "id": str(user.id),
                "email": user.email,
                "display_name": user.display_name,
                "role": user.role,
            },
            status=status.HTTP_200_OK,
        )

    def patch(self, request: Request) -> Response:
        user = cast(StaffUser, request.user)
        if user.role != Role.OWNER:
            return Response(
                {
                    "error": {
                        "code": "forbidden",
                        "message": (
                            "Only the Lab Owner can edit their own profile here."
                        ),
                    }
                },
                status=status.HTTP_403_FORBIDDEN,
            )

        data = request.data if isinstance(request.data, dict) else {}
        display_name = str(data.get("display_name", user.display_name)).strip()
        email = str(data.get("email", user.email)).strip().lower()

        if not display_name or len(display_name) > 255:
            return Response(
                {
                    "error": {
                        "code": "validation_error",
                        "message": "Full name is required (1–255 characters).",
                    }
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        if not email or "@" not in email or len(email) > 255:
            return Response(
                {
                    "error": {
                        "code": "validation_error",
                        "message": "A valid email address is required.",
                    }
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        if StaffUser.objects.filter(email__iexact=email).exclude(id=user.id).exists():
            return Response(
                {
                    "error": {
                        "code": "email_exists",
                        "message": "That email address is already in use.",
                    }
                },
                status=status.HTTP_409_CONFLICT,
            )

        user.display_name = display_name
        user.email = email
        user.save(update_fields=["display_name", "email"])

        return Response(
            {
                "id": str(user.id),
                "email": user.email,
                "display_name": user.display_name,
                "role": user.role,
            },
            status=status.HTTP_200_OK,
        )
