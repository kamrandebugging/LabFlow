"""Phase 2 Platform Users view (Doc 09).

Hard rules:
- Lab owner accounts are read from public-schema Tenant records ONLY (Doc 08 R13).
  One fact comes from the lab itself: when its Owner last signed in.
- Platform must NEVER return tenant staff members or internal tenant tables.
- Platform team accounts come from PlatformUser.
- Invitations for platform operators.
"""

import contextlib
import logging
import secrets
import uuid
from datetime import timedelta
from typing import Any

from django.conf import settings
from django.contrib.auth.hashers import is_password_usable, make_password
from django.core.mail import send_mail
from django.db import transaction
from django.db.models import Max
from django.utils import timezone
from rest_framework import permissions, status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.enrollment_service import compute_verifier
from apps.core.ip import client_ip_or_blank
from apps.core.models import (
    PlatformAudit,
    PlatformUser,
    PlatformUserInvitation,
    Tenant,
)
from apps.platform.auth_service import PlatformAuthService, validate_platform_password
from apps.platform.emails import platform_base_url
from apps.platform.step_up import require_step_up
from apps.platform.usage import owner_last_logins
from apps.platform.views import (
    IsAuthenticatedPlatformUser,
    PlatformJWTAuthentication,
    problem_response,
)
from apps.platform.views_admin import (
    _get_platform_user,
    _unauthorized,
    _write_platform_audit,
)

logger = logging.getLogger(__name__)

# Gap 4: an emailed operator enrollment link is valid for 24 hours.
OPERATOR_INVITE_TTL_HOURS = 24


def _never_activated(operator: PlatformUser) -> bool:
    """True only for an invited account that has never had a password."""
    return not operator.is_active and not is_password_usable(operator.password_hash)


def _send_operator_invite_email(email: str, token: str) -> bool:
    """Email the operator enrollment link. Returns whether it was sent.

    Failure is swallowed: the invitation and pending account still stand, and
    the link can be reissued. The raw secret is never logged.
    """
    link = f"{platform_base_url()}/platform-enroll#{token}"
    try:
        send_mail(
            subject="Your LabFlow operator enrollment link",
            message=(
                "You have been invited as a LabFlow platform operator. "
                "Open the link below to set your password and finish setup. "
                "It expires in 24 hours.\n\n"
                f"{link}\n"
            ),
            from_email=getattr(settings, "DEFAULT_FROM_EMAIL", None),
            recipient_list=[email],
            fail_silently=False,
        )
        return True
    except Exception as exc:  # pragma: no cover - transport errors
        # Transport errors can echo message content: log the type only.
        logger.warning("Operator invite email failed: %s", type(exc).__name__)
        return False


class PlatformUsersListView(APIView):
    """GET /api/v1/platform/users — laboratory owner metadata & platform team."""

    authentication_classes = [PlatformJWTAuthentication]
    permission_classes = [IsAuthenticatedPlatformUser]

    def get(self, request: Request) -> Response:
        user = _get_platform_user(request)
        if not user:
            return _unauthorized()

        q = request.query_params.get("q", "").strip().lower()

        # 1. Lab Owners from public Tenant records only
        tenants_qs = Tenant.objects.exclude(schema_name="public").order_by(
            "-created_at"
        )
        if q:
            tenants_qs = (
                tenants_qs.filter(name__icontains=q)
                | tenants_qs.filter(owner_name__icontains=q)
                | tenants_qs.filter(owner_email__icontains=q)
                | tenants_qs.filter(owner_phone__icontains=q)
            )

        labs = list(tenants_qs)
        last_logins = owner_last_logins(labs)
        lab_owners: list[dict[str, Any]] = []
        for t in labs:
            last_login = last_logins.get(t.id)
            lab_owners.append(
                {
                    "id": str(t.id),
                    "owner_name": t.owner_name,
                    "owner_email": t.owner_email,
                    "owner_phone": t.owner_phone,
                    "lab_name": t.name,
                    "lab_slug": t.slug,
                    "city": t.city,
                    "status": t.status,
                    "created_at": t.created_at.isoformat(),
                    "last_login": last_login.isoformat() if last_login else None,
                    # False: the lab has no sign-in records (being created, or
                    # deleted), which is not the same as "never signed in".
                    "last_login_known": t.id in last_logins,
                }
            )

        # 2. Platform Team
        team_qs = PlatformUser.objects.all().order_by("-created_at")
        # A right password without the code is not a sign-in.
        signed_in = dict(
            PlatformAudit.objects.filter(action="auth.login_succeeded")
            .exclude(after_jsonb__stage="password_ok_totp_required")
            .order_by()
            .values_list("actor_id")
            .annotate(at=Max("at"))
        )
        platform_team: list[dict[str, Any]] = []
        for u in team_qs:
            platform_team.append(
                {
                    "id": str(u.id),
                    "email": u.email,
                    "role": u.role,
                    "totp_enabled": u.totp_enabled,
                    "is_active": u.is_active,
                    "created_at": u.created_at.isoformat(),
                    "last_login": (
                        signed_in[u.id].isoformat() if u.id in signed_in else None
                    ),
                }
            )

        # 3. Pending Invitations
        inv_qs = PlatformUserInvitation.objects.filter(
            status="pending", expires_at__gt=timezone.now()
        ).order_by("-created_at")
        invitations: list[dict[str, Any]] = []
        for inv in inv_qs:
            invitations.append(
                {
                    "id": str(inv.id),
                    "email": inv.email,
                    "role": inv.role,
                    "status": inv.status,
                    "created_at": inv.created_at.isoformat(),
                    "expires_at": (
                        inv.expires_at.isoformat() if inv.expires_at else None
                    ),
                }
            )

        return Response(
            {
                "lab_owners": lab_owners,
                "platform_team": platform_team,
                "invitations": invitations,
            },
            status=status.HTTP_200_OK,
        )


class PlatformUserInviteView(APIView):
    """POST /api/v1/platform/users/invite — invite a platform operator."""

    authentication_classes = [PlatformJWTAuthentication]
    permission_classes = [IsAuthenticatedPlatformUser]

    def post(self, request: Request) -> Response:
        user = _get_platform_user(request)
        if not user:
            return _unauthorized()

        totp_err = require_step_up(request, user)
        if totp_err:
            return totp_err

        data = request.data if isinstance(request.data, dict) else {}
        email = str(data.get("email", "")).strip().lower()
        role = str(data.get("role", "support")).strip().lower()

        if role not in PlatformUser.Role.values:
            return problem_response(
                code="validation_error",
                title="Validation error",
                detail="Unknown operator role.",
                status_code=422,
            )

        if not email or "@" not in email:
            return problem_response(
                code="validation_error",
                title="Validation error",
                detail="A valid email address is required.",
                status_code=422,
            )

        # Gap 4: create a real PENDING operator (inactive, unusable password)
        # and an invitation carrying only an HMAC verifier of the emailed link
        # secret, with a 24h expiry. The operator cannot sign in until the link
        # is redeemed, which sets their password and activates the account.
        operator, _ = PlatformUser.objects.get_or_create(
            email=email,
            defaults={
                "is_active": False,
                "password_hash": make_password(None),
            },
        )
        if not _never_activated(operator):
            # An invite must not become a way to reset or re-enable an account.
            return problem_response(
                code="account_exists",
                title="Account already exists",
                detail="A platform account with this email already exists.",
                status_code=409,
            )

        operator.role = role
        operator.save(update_fields=["role", "updated_at"])

        link_secret = secrets.token_urlsafe(32)
        expires_at = timezone.now() + timedelta(hours=OPERATOR_INVITE_TTL_HOURS)
        invitation, _ = PlatformUserInvitation.objects.update_or_create(
            email=email,
            defaults={
                "role": role,
                "invited_by": user,
                "status": "pending",
                "verifier_hash": compute_verifier(link_secret),
                "expires_at": expires_at,
            },
        )
        token = f"{invitation.id}.{link_secret}"
        email_sent = _send_operator_invite_email(email, token)

        _write_platform_audit(
            actor_id=user.id,
            action="user.invited",
            entity_type="platform_user_invitation",
            entity_id=invitation.id,
            after={"email": email, "role": role, "invite_link_issued": True},
            ip=client_ip_or_blank(request),
            user_agent=request.META.get("HTTP_USER_AGENT"),
        )

        return Response(
            {
                "ok": True,
                "email": email,
                "role": role,
                "invitation_id": str(invitation.id),
                "activation_pending": True,
                "expires_at": expires_at.isoformat(),
                "email_sent": email_sent,
            },
            status=status.HTTP_200_OK,
        )


class PlatformUserEnrollView(APIView):
    """POST /api/v1/platform/users/enroll — redeem an operator invite link.

    Gap 4: public (apex host). The holder presents the emailed token and a new
    password; a valid, unexpired, pending invite activates the operator account
    and is marked accepted (single use). TOTP enrolment then follows the normal
    platform operator flow on first sign-in.
    """

    authentication_classes: list = []
    permission_classes = [permissions.AllowAny]

    def post(self, request: Request) -> Response:
        data = request.data if isinstance(request.data, dict) else {}
        token = str(data.get("token", "")).strip()
        password = str(data.get("password", ""))

        invalid = problem_response(
            code="invalid_credential",
            title="Invalid or expired link",
            detail="This enrollment link is invalid or has expired.",
            status_code=400,
        )
        raw_id, _, secret = token.partition(".")
        try:
            invitation_id = uuid.UUID(raw_id)
        except (ValueError, AttributeError, TypeError):
            return invalid
        if not secret:
            return invalid

        # The policy may call the breach service, so it runs before any row
        # lock; the link itself is verified under the lock below.
        pending = PlatformUserInvitation.objects.filter(
            id=invitation_id, status="pending"
        ).first()
        if pending is None or not secrets.compare_digest(
            compute_verifier(secret), pending.verifier_hash or ""
        ):
            return invalid
        ok, code, message = validate_platform_password(password, pending.email)
        if not ok:
            return problem_response(
                code=code or "validation_error",
                title="Password rejected",
                detail=message or "Password does not meet the policy.",
                status_code=422,
            )

        with transaction.atomic():
            # The row lock makes redemption single-use under concurrency.
            invitation = (
                PlatformUserInvitation.objects.select_for_update()
                .filter(id=invitation_id)
                .first()
            )
            if (
                invitation is None
                or invitation.status != "pending"
                or not invitation.verifier_hash
                or invitation.expires_at is None
                or invitation.expires_at < timezone.now()
                or not secrets.compare_digest(
                    compute_verifier(secret), invitation.verifier_hash
                )
            ):
                return invalid

            operator = (
                PlatformUser.objects.select_for_update()
                .filter(email=invitation.email)
                .first()
            )
            if operator is None or not _never_activated(operator):
                return invalid

            operator.password_hash = make_password(password)
            operator.is_active = True
            operator.save(update_fields=["password_hash", "is_active", "updated_at"])

            invitation.status = "accepted"
            invitation.verifier_hash = None
            invitation.save(update_fields=["status", "verifier_hash"])

        with contextlib.suppress(Exception):
            _write_platform_audit(
                actor_id=operator.id,
                action="user.enrollment_completed",
                entity_type="platform_user",
                entity_id=operator.id,
                after={"is_active": True, "password_usable": True},
                ip=client_ip_or_blank(request),
                user_agent=request.META.get("HTTP_USER_AGENT"),
            )

        return Response(
            {"ok": True, "email": invitation.email, "activated": True},
            status=status.HTTP_200_OK,
        )


class PlatformUserDisableView(APIView):
    """POST /api/v1/platform/users/<id>/disable — deactivate a platform user."""

    authentication_classes = [PlatformJWTAuthentication]
    permission_classes = [IsAuthenticatedPlatformUser]

    def post(self, request: Request, user_id: uuid.UUID) -> Response:
        user = _get_platform_user(request)
        if not user:
            return _unauthorized()

        totp_err = require_step_up(request, user)
        if totp_err:
            return totp_err

        target = PlatformUser.objects.filter(id=user_id).first()
        if not target:
            return problem_response(
                code="not_found",
                title="Not found",
                detail="Platform user not found.",
                status_code=404,
            )

        if target.id == user.id:
            return problem_response(
                code="cannot_disable_self",
                title="Action not permitted",
                detail="You cannot disable your own active account.",
                status_code=422,
            )

        with transaction.atomic():
            # Invitation before account: the lock order redemption uses.
            # A pending link must not bring a disabled account back.
            PlatformUserInvitation.objects.filter(
                email=target.email, status="pending"
            ).update(status="revoked", verifier_hash=None)
            target = PlatformUser.objects.select_for_update().get(id=target.id)
            target.is_active = False
            target.save(update_fields=["is_active", "updated_at"])

        PlatformAuthService.revoke_all_sessions(
            platform_user_id=target.id,
            reason="disabled",
            write_audit=False,
        )

        _write_platform_audit(
            actor_id=user.id,
            action="user.disabled",
            entity_type="platform_user",
            entity_id=target.id,
            after={"email": target.email, "is_active": False},
            ip=client_ip_or_blank(request),
            user_agent=request.META.get("HTTP_USER_AGENT"),
        )

        return Response(
            {"ok": True, "user_id": str(target.id)}, status=status.HTTP_200_OK
        )
