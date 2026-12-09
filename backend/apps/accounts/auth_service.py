"""High-level AuthService isolating business logic (Doc 08 §4.1, §4.3, §4.6).

Pure business logic:
- Argon2id password verification + dummy hash timing side-channel protection
- Refresh rotation-on-use + reuse detection (SE-05)
- Instant logout via paired access jti denylist (SE-07)
- Reusable revoke_all_sessions service
- Scoped session delete (404 on cross-user attempt)
- LoginEvent & AuditLog emission within same transaction
"""

import logging
import secrets
import time
import uuid
from datetime import UTC, datetime
from typing import Any, Final

import pyotp
from cryptography.fernet import Fernet
from django.conf import settings
from django.contrib.auth.hashers import check_password, make_password
from django.core.cache import cache
from django.db import transaction
from django.utils import timezone
from django_tenants.utils import schema_context

from apps.accounts.jwt_engine import (
    ACCESS_TOKEN_LIFETIME_SECONDS,
    REFRESH_TOKEN_LIFETIME_SECONDS,
    decode_jwt,
    mint_access_token,
    mint_refresh_token,
)
from apps.accounts.models import AuditLog, LoginEvent, Role, StaffUser
from apps.accounts.role_config import session_enabled_roles
from apps.accounts.session_registry import (
    SessionRegistryUnavailable,
    claim_jti_once,
    clear_all_user_sessions,
    delete_session,
    denylist_access_jti,
    denylist_jti,
    get_active_sessions,
    get_user_revocation_marker,
    is_jti_denylisted,
    is_session_revoked,
    mark_session_revoked,
    register_session,
    set_user_revocation_marker,
    update_session_refresh_jti,
)

logger = logging.getLogger(__name__)

# Precomputed dummy hash for constant-time failure path when email does not exist
DUMMY_PASSWORD_HASH: Final[str] = make_password("dummy-constant-time-protection-string")

MANDATORY_TOTP_ROLES: Final[set[str]] = {
    Role.OWNER,
    Role.MANAGER,
    Role.PATHOLOGIST,
}


def _ua_family(user_agent: str) -> str:
    """Coarse UA family for refresh binding (D6: UA only, not exact string).

    Version bumps and minor string churn must not log users out; a family
    change is the actionable tripwire (django-reviewer 2026-11-12).
    """
    value = (user_agent or "").lower()
    if not value:
        return ""
    for name in ("edg/", "chrome/", "firefox/", "safari/", "opr/", "curl/", "python"):
        if name in value:
            return name.rstrip("/")
    return "other"


def session_branch_ids(user: StaffUser) -> list[str]:
    """Branch ids a session carries: assigned branches plus the home branch.

    Runs in the tenant schema the caller is already in.
    """
    branch_ids = [str(sb.branch_id) for sb in user.staff_branches.all()]
    if user.branch_id and str(user.branch_id) not in branch_ids:
        branch_ids.append(str(user.branch_id))
    return branch_ids


class AuthService:
    """Authentication, token rotation, and session management service."""

    @classmethod
    def login(
        cls,
        email: str,
        password: str,
        ip: str | None = None,
        user_agent: str | None = None,
        tenant_id: str | None = None,
    ) -> tuple[bool, dict[str, Any] | None, str | None]:
        """Authenticate staff user and return session data or TOTP challenge.

        Returns (success: bool, payload: dict | None, error_code: str | None).
        """
        clean_email = email.strip().lower()
        user = StaffUser.objects.filter(email=clean_email).first()

        if user is None:
            # Constant-time protection: execute hash check on dummy hash
            check_password(password, DUMMY_PASSWORD_HASH)
            LoginEvent.objects.create(
                staff_user=None,
                email_attempted=clean_email,
                success=False,
                ip=ip,
                user_agent=user_agent,
            )
            return False, None, "invalid_credentials"

        # Verify password and active status
        is_correct = check_password(password, user.password_hash)
        if not is_correct or not user.is_active:
            LoginEvent.objects.create(
                staff_user=user,
                email_attempted=clean_email,
                success=False,
                ip=ip,
                user_agent=user_agent,
            )
            return False, None, "invalid_credentials"

        # A one-time temporary password expires 24 hours after it is issued.
        if (
            user.password_is_temporary
            and user.temp_password_expires_at is not None
            and user.temp_password_expires_at <= timezone.now()
        ):
            LoginEvent.objects.create(
                staff_user=user,
                email_attempted=clean_email,
                success=False,
                ip=ip,
                user_agent=user_agent,
            )
            return False, None, "invalid_credentials"

        # Check TOTP requirements (Doc 01 §14, Doc 08 §4.1). An enrolled
        # account must present a code; enrolment itself is optional (D2).

        if user.totp_enabled:
            LoginEvent.objects.create(
                staff_user=user,
                email_attempted=clean_email,
                success=True,
                ip=ip,
                user_agent=user_agent,
            )
            return True, {"totp_required": True, "user_id": str(user.id)}, None

        # D1/D2 (2026-11-14): a temporary password and a missing TOTP
        # enrolment never limit the session. Both are surfaced as dismissible
        # post-login notices, so the dashboard always loads after sign-in.
        if user.password_is_temporary and user.role == Role.OWNER:
            # First successful owner login consumes the one-time provisioning
            # credential: remove both the (already empty) plaintext slot and
            # its hash from the platform registry. Staff temporary passwords
            # live on StaffUser only and must not clear the owner's record.
            cls._clear_tenant_temp_password(tenant_id)

        session_data = cls.create_session(
            user,
            ip=ip,
            user_agent=user_agent,
            tenant_id=tenant_id,
        )

        LoginEvent.objects.create(
            staff_user=user,
            email_attempted=clean_email,
            success=True,
            ip=ip,
            user_agent=user_agent,
        )
        return True, session_data, None

    @classmethod
    def create_session(
        cls,
        user: StaffUser,
        ip: str | None = None,
        user_agent: str | None = None,
        tenant_id: str | None = None,
        onboarding: str | None = None,
    ) -> dict[str, Any]:
        """Create a new session, mint JWTs, and register in Redis."""
        session_id = uuid.uuid4()
        family_id = uuid.uuid4()
        now_int = int(datetime.now(UTC).timestamp())
        family_expires_at = now_int + REFRESH_TOKEN_LIFETIME_SECONDS

        from django.db import connection

        target_schema = getattr(connection, "schema_name", None)
        if not target_schema or target_schema == "public":
            if tenant_id:
                from apps.core.models import Tenant

                t = (
                    Tenant.objects.filter(slug=tenant_id).first()
                    or Tenant.objects.filter(schema_name=tenant_id).first()
                )
                target_schema = t.schema_name if t else tenant_id
            else:
                target_schema = "public"

        tenant_slug = (
            tenant_id or getattr(connection, "schema_name", "tenant") or "tenant"
        )

        access_token, access_jti, _ = mint_access_token(
            staff_user_id=user.id,
            tenant_slug=tenant_slug,
            role=user.role,
            session_id=session_id,
            onboarding=onboarding,
        )

        refresh_token, refresh_jti, _ = mint_refresh_token(
            staff_user_id=user.id,
            tenant_slug=tenant_slug,
            family_id=family_id,
            family_expires_at=family_expires_at,
            session_id=session_id,
        )

        with schema_context(target_schema):
            branch_ids = session_branch_ids(user)
            enabled_roles = session_enabled_roles()

        register_session(
            tenant_id=tenant_slug,
            user_id=user.id,
            session_id=session_id,
            fid=family_id,
            refresh_jti=refresh_jti,
            ip=ip or "",
            user_agent=user_agent or "",
            family_expires_at=family_expires_at,
            onboarding=onboarding,
        )

        return {
            "session_id": str(session_id),
            "access": access_token,
            "expires_in": ACCESS_TOKEN_LIFETIME_SECONDS,
            "refresh_token": refresh_token,
            "user": {
                "id": str(user.id),
                "email": user.email,
                "display_name": user.display_name or "",
                "role": user.role,
                "branch_ids": branch_ids,
                **(
                    {"enabled_roles": enabled_roles}
                    if enabled_roles is not None
                    else {}
                ),
                "totp_enabled": bool(user.totp_enabled),
                "must_change_password": bool(user.password_is_temporary),
                "onboarding": onboarding,
            },
        }

    @classmethod
    def refresh_tokens(
        cls,
        raw_refresh_token: str,
        ip: str | None = None,
        user_agent: str | None = None,
    ) -> tuple[bool, dict[str, Any] | None, str | None]:
        """Rotate refresh token or detect token reuse theft (Doc 08 §4.3, SE-05)."""
        if not raw_refresh_token:
            return False, None, "invalid_refresh_token"

        try:
            payload = decode_jwt(raw_refresh_token, expected_type="refresh")
        except ValueError:
            return False, None, "invalid_refresh_token"

        user_id_str = payload["sub"]
        user_id = uuid.UUID(user_id_str)
        presented_jti = payload["jti"]
        family_id = uuid.UUID(payload["fid"])
        family_exp = payload["exp"]
        tenant_slug = payload.get("tenant", "tenant")

        # Reuse Detection: jti already used (atomic claim) or denylisted (SE-05)
        now_int = int(time.time())
        remaining_ttl = max(1, family_exp - now_int)
        if is_jti_denylisted(presented_jti):
            claimed = False
        else:
            try:
                claimed = claim_jti_once(presented_jti, remaining_ttl)
            except SessionRegistryUnavailable:
                # A cache outage must deny this refresh, not revoke every
                # session as if the token were stolen.
                return False, None, "refresh_unavailable"
        if not claimed:
            logger.warning(
                "se_05_refresh_reuse_detected: user %s, family %s",
                user_id,
                family_id,
            )
            cls.revoke_all_sessions(
                staff_user_id=user_id,
                tenant_id=tenant_slug,
                reason="refresh_reuse",
                ip=ip,
                user_agent=user_agent,
            )
            return False, None, "refresh_reuse_detected"

        # Revocation marker check
        revocation_marker = get_user_revocation_marker(user_id)
        if revocation_marker and payload["iat"] < revocation_marker:
            return False, None, "invalid_refresh_token"

        # Check per-session revocation marker
        sid = payload.get("sid")
        if sid and is_session_revoked(sid):
            return False, None, "invalid_refresh_token"

        # Check family lifetime cap
        if now_int >= family_exp:
            return False, None, "refresh_expired"

        # Find matching session
        active_sessions = get_active_sessions(tenant_slug, user_id)
        matching_session = None
        for s in active_sessions:
            if (
                s.get("fid") == str(family_id)
                or s.get("current_refresh_jti") == presented_jti
            ):
                matching_session = s
                break

        if not matching_session:
            return False, None, "invalid_refresh_token"

        # Fingerprint binding (A2-4): a stolen refresh token replayed from a
        # different user agent is refused and the session is revoked.
        stored_ua = str(matching_session.get("user_agent") or "")
        stored_family = _ua_family(stored_ua or "")
        presented_family = _ua_family(user_agent or "")
        if stored_family and (
            not presented_family or stored_family != presented_family
        ):
            logger.warning(
                "auth_refresh_fingerprint_mismatch: user %s session %s",
                user_id,
                matching_session.get("id"),
            )
            with schema_context(tenant_slug):
                AuditLog.objects.create(
                    actor_id=user_id,
                    action="auth.refresh_fingerprint_mismatch",
                    entity_type="session",
                    entity_id=str(matching_session.get("id") or user_id),
                    before_jsonb=None,
                    after_jsonb={
                        "stored_ua": stored_ua,
                        "presented_ua": user_agent,
                        "stored_family": stored_family,
                        "presented_family": presented_family,
                    },
                    ip=ip,
                    user_agent=user_agent,
                )
            if sid:
                mark_session_revoked(sid)
            return False, None, "refresh_fingerprint_mismatch"

        user = StaffUser.objects.filter(id=user_id, is_active=True).first()
        if not user:
            return False, None, "invalid_credentials"

        # Mint new tokens in same family. A session that was created limited
        # (temporary password / mandatory TOTP) stays limited until the flow
        # is actually completed; a test/API-created full session stays full.
        # Derive from current DB state, not from the stored claim: a role
        # change or TOTP reset must not be bypassable by refreshing an old
        # session that predates the restriction.
        onboarding: str | None = None
        if user.password_is_temporary:
            onboarding = "password_change"
        elif user.role in MANDATORY_TOTP_ROLES and not user.totp_enabled:
            onboarding = "totp_enroll"

        session_id = matching_session["id"]
        new_access_token, _, _ = mint_access_token(
            staff_user_id=user.id,
            tenant_slug=tenant_slug,
            role=user.role,
            session_id=session_id,
            onboarding=onboarding,
        )
        new_refresh_token, new_refresh_jti, _ = mint_refresh_token(
            staff_user_id=user.id,
            tenant_slug=tenant_slug,
            family_id=family_id,
            family_expires_at=family_exp,
            session_id=session_id,
        )

        update_session_refresh_jti(
            tenant_id=tenant_slug,
            user_id=user.id,
            session_id=matching_session["id"],
            new_refresh_jti=new_refresh_jti,
        )

        session_roles = session_enabled_roles()
        # Same schema the user row was just read from (the request's tenant).
        refreshed_branch_ids = session_branch_ids(user)
        return (
            True,
            {
                "access": new_access_token,
                "expires_in": ACCESS_TOKEN_LIFETIME_SECONDS,
                "refresh_token": new_refresh_token,
                # Returned so a page reload can rebuild the in-memory session
                # (role-gated screens need the user, not just the token).
                "user": {
                    "id": str(user.id),
                    "email": user.email,
                    "display_name": user.display_name or "",
                    "role": user.role,
                    # A reload rebuilds the session from this payload, so it
                    # must carry the same branch scope as login; without it
                    # every branch default (new invoice, Day Close) fell back
                    # to the first branch by code after a page refresh.
                    "branch_ids": refreshed_branch_ids,
                    **(
                        {"enabled_roles": session_roles}
                        if session_roles is not None
                        else {}
                    ),
                    "totp_enabled": bool(user.totp_enabled),
                    "must_change_password": bool(user.password_is_temporary),
                    "onboarding": onboarding,
                },
            },
            None,
        )

    @classmethod
    def logout(
        cls,
        access_token: str | None,
        refresh_token: str | None,
        staff_user_id: uuid.UUID | None = None,
        tenant_id: str = "tenant",
    ) -> None:
        """Denylist tokens and remove session registry (Doc 08 §4.3, SE-07)."""
        sid = None
        if refresh_token:
            try:
                ref_payload = decode_jwt(refresh_token, expected_type="refresh")
                ref_jti = ref_payload["jti"]
                ttl = max(1, ref_payload["exp"] - int(time.time()))
                denylist_jti(ref_jti, ttl_seconds=ttl)
                sid = sid or ref_payload.get("sid")
            except Exception as exc:
                logger.warning("Logout error decoding refresh token: %s", exc)

        if access_token:
            try:
                acc_payload = decode_jwt(access_token, expected_type="access")
                acc_jti = acc_payload["jti"]
                ttl = max(1, acc_payload["exp"] - int(time.time()))
                denylist_access_jti(acc_jti, ttl_seconds=ttl)
                sid = sid or acc_payload.get("sid")
            except Exception as exc:
                logger.warning("Logout error decoding access token: %s", exc)

        if sid and staff_user_id:
            delete_session(tenant_id, staff_user_id, sid)
            mark_session_revoked(sid)

    @classmethod
    def list_active_sessions(
        cls,
        staff_user_id: uuid.UUID,
        current_session_id: uuid.UUID | str | None = None,
        tenant_id: str = "tenant",
    ) -> list[dict[str, Any]]:
        """List caller's active sessions with current marker and zero secrets."""
        raw_sessions = get_active_sessions(tenant_id, staff_user_id)
        cur_sid = str(current_session_id) if current_session_id else None

        result: list[dict[str, Any]] = []
        for s in raw_sessions:
            result.append(
                {
                    "id": s["id"],
                    "ip": s.get("ip", ""),
                    "user_agent": s.get("user_agent", ""),
                    "created_at": s.get("created_at"),
                    "last_active": s.get("last_active"),
                    "current": bool(cur_sid and s["id"] == cur_sid),
                }
            )
        return result

    @classmethod
    def revoke_remote_session(
        cls,
        caller_user_id: uuid.UUID,
        session_id: uuid.UUID | str,
        tenant_id: str = "tenant",
        ip: str | None = None,
        user_agent: str | None = None,
    ) -> bool:
        """Scoped delete: WHERE user_id=:caller AND id=:sessionId (Doc 08 §4.6)."""
        deleted_session = delete_session(tenant_id, caller_user_id, session_id)
        if not deleted_session:
            return False

        # Denylist current refresh jti
        if "current_refresh_jti" in deleted_session:
            denylist_jti(deleted_session["current_refresh_jti"])

        # Write audit log row within tenant schema
        with schema_context(tenant_id), transaction.atomic():
            AuditLog.objects.create(
                actor_id=caller_user_id,
                action="auth.session_revoked",
                entity_type="session",
                entity_id=uuid.UUID(str(session_id)),
                before_jsonb={"session_id": str(session_id)},
                after_jsonb={"status": "revoked"},
                ip=ip,
                user_agent=user_agent,
            )
        return True

    @classmethod
    def revoke_all_sessions(
        cls,
        staff_user_id: uuid.UUID,
        tenant_id: str = "tenant",
        except_session_id: uuid.UUID | str | None = None,
        reason: str = "user_revoke",
        ip: str | None = None,
        user_agent: str | None = None,
        actor_id: uuid.UUID | None = None,
    ) -> None:
        """Reusable revoke-all method (theft detection, password change)."""
        if not except_session_id:
            set_user_revocation_marker(staff_user_id)
        clear_all_user_sessions(
            tenant_id, staff_user_id, except_session_id=except_session_id
        )

        try:
            with schema_context(tenant_id), transaction.atomic():
                AuditLog.objects.create(
                    actor_id=actor_id or staff_user_id,
                    action="auth.sessions_revoked",
                    entity_type="staff_user",
                    entity_id=staff_user_id,
                    after_jsonb={
                        "reason": reason,
                        "except_session_id": str(except_session_id)
                        if except_session_id
                        else None,
                    },
                    ip=ip,
                    user_agent=user_agent,
                )
        except Exception as exc:
            logger.warning("AuditLog creation in revoke_all_sessions failed: %s", exc)

    @classmethod
    def change_password(
        cls,
        staff_user: StaffUser,
        current_password: str,
        new_password: str,
        current_session_id: uuid.UUID | str | None = None,
        ip: str | None = None,
        user_agent: str | None = None,
        tenant_id: str = "tenant",
    ) -> tuple[bool, str | None]:
        """Update password hash and revoke all other sessions."""
        if not check_password(current_password, staff_user.password_hash):
            return False, "invalid_credentials"

        with transaction.atomic():
            staff_user.password_hash = make_password(new_password)
            staff_user.password_is_temporary = False
            staff_user.temp_password_expires_at = None
            staff_user.save(
                update_fields=[
                    "password_hash",
                    "password_is_temporary",
                    "temp_password_expires_at",
                    "updated_at",
                ]
            )

            AuditLog.objects.create(
                actor_id=staff_user.id,
                action="auth.password_changed",
                entity_type="staff_user",
                entity_id=staff_user.id,
                after_jsonb={"status": "password_updated"},
                ip=ip,
                user_agent=user_agent,
            )

        # Clear the provisioning-issued temporary master credential on the
        # platform registry row (public schema) so it disappears from the
        # master dashboard and can no longer be reused.
        cls._clear_tenant_temp_password(tenant_id)

        # Revoke all other sessions (current session stays active)
        cls.revoke_all_sessions(
            staff_user_id=staff_user.id,
            tenant_id=tenant_id,
            except_session_id=current_session_id,
            reason="password_change",
            ip=ip,
            user_agent=user_agent,
        )
        return True, None

    @staticmethod
    def _clear_tenant_temp_password(tenant_id: str | None) -> None:
        """Clear the temporary master credential on the platform Tenant row.

        Runs in the public schema (the ``Tenant`` registry lives there, not in
        the tenant schema). Best-effort: a failure here must never roll back a
        successful password change, so it only logs.
        """
        if not tenant_id or tenant_id == "tenant":
            return
        try:
            from apps.core.models import Tenant

            with schema_context("public"):
                Tenant.objects.filter(schema_name=tenant_id).update(
                    temp_password="",
                    temp_password_hash="",
                    temp_password_expires_at=None,
                )
        except Exception as exc:  # pragma: no cover - defensive
            logger.warning(
                "Failed to clear tenant temp_password for '%s': %s",
                tenant_id,
                exc,
            )

    # --------------------------------------------------------------------------
    # LAB-12: MFA TOTP Enrolment, Verification & Reset (Doc 08 §4.4)
    # --------------------------------------------------------------------------

    @classmethod
    def _get_fernet(cls) -> Fernet:
        key = getattr(settings, "LABFLOW_TOTP_ENCRYPTION_KEY", None)
        if not key:
            raise RuntimeError("LABFLOW_TOTP_ENCRYPTION_KEY is not configured")
        if isinstance(key, str):
            key = key.encode()
        return Fernet(key)

    @classmethod
    def create_totp_challenge(cls, user_id: str, tenant_id: str | None = None) -> str:
        """Create a 5-minute TOTP challenge in Redis tracking attempts (Doc 08 §4.4)."""
        challenge_token = str(uuid.uuid4())
        cache_key = f"auth:challenge:{challenge_token}"
        data = {"user_id": user_id, "attempts": 0}
        if tenant_id:
            data["tenant_id"] = tenant_id
        cache.set(cache_key, data, timeout=300)
        return challenge_token

    @classmethod
    def get_challenge_user_id(
        cls, challenge_token: str | None, tenant_id: str | None = None
    ) -> str | None:
        """Resolve the user behind a server-issued challenge (throttle keying).

        The TOTP verify throttle must bind to the account, not to an
        attacker-supplied ``email`` field. The challenge is server-issued and
        already carries the user id (security review 2026-11-12).
        """
        if not challenge_token:
            return None
        data = cache.get(f"auth:challenge:{challenge_token}")
        if not isinstance(data, dict):
            return None
        user_id = data.get("user_id")
        return str(user_id) if user_id else None

    @staticmethod
    def _challenge_email_key(email: str, tenant_id: str | None) -> str:
        """Cache key for the challenge issued to a (tenant, email) pair."""
        return f"auth:challenge_email:{tenant_id or 'public'}:{email.strip().lower()}"

    @classmethod
    def clear_pending_totp_challenges(
        cls, user: StaffUser, tenant_id: str | None = None
    ) -> None:
        """Drop a pending enrolment secret and any login challenge for a user.

        Kept here so callers outside the auth module never import the raw
        cache client (Doc 04 §13.3 allow-list guard).
        """
        cache.delete(f"auth:totp_pending:{user.id}")
        email_key = cls._challenge_email_key(user.email, tenant_id)
        token = cache.get(email_key)
        if token:
            cache.delete(f"auth:challenge:{token}")
        cache.delete(email_key)

    @classmethod
    def store_challenge_for_email(
        cls,
        email: str,
        challenge_token: str,
        tenant_id: str | None = None,
    ) -> None:
        """Remember the latest challenge for a (tenant, email) pair (Doc 08 §4.4)."""
        cache.set(
            cls._challenge_email_key(email, tenant_id),
            challenge_token,
            timeout=300,
        )

    @classmethod
    def get_challenge_for_email(
        cls,
        email: str,
        tenant_id: str | None = None,
    ) -> str | None:
        """Look up the challenge issued to a (tenant, email) pair, if any."""
        value = cache.get(cls._challenge_email_key(email, tenant_id))
        return value if isinstance(value, str) else None

    @classmethod
    def enroll_totp(cls, user: StaffUser) -> tuple[str, str]:
        """Generate or reuse pending secret and otpauth URI (Doc 08 §4.4, §17 A-25).

        Reuses any pending secret still active in Redis (under 15 min) so that a
        page refresh or reconnect does not invalidate the secret already added
        to the user's authenticator app.
        """
        pending_key = f"auth:totp_pending:{user.id}"
        existing_secret = cache.get(pending_key)
        if existing_secret and isinstance(existing_secret, str):
            secret = existing_secret
        else:
            secret = pyotp.random_base32()
            cache.set(pending_key, secret, timeout=900)

        otpauth_uri = pyotp.totp.TOTP(secret).provisioning_uri(
            name=user.email,
            issuer_name="LabFlow",
        )
        return secret, otpauth_uri

    @classmethod
    def confirm_totp_enrollment(
        cls,
        user: StaffUser,
        code: str,
        ip: str | None = None,
        user_agent: str | None = None,
    ) -> tuple[bool, list[str] | None, str | None]:
        """Confirm pending TOTP secret with code and issue 10 backup codes."""
        pending_secret = cache.get(f"auth:totp_pending:{user.id}")
        if not pending_secret:
            return False, None, "enrolment_expired"

        totp = pyotp.TOTP(pending_secret)
        if not totp.verify(code, valid_window=1):
            return False, None, "invalid_code"

        fernet = cls._get_fernet()
        encrypted_secret = fernet.encrypt(pending_secret.encode()).decode()

        # Generate 10 single-use alphanumeric backup codes (Doc 08 §4.4)
        raw_codes = [secrets.token_hex(4).upper() for _ in range(10)]
        hashed_codes = [make_password(c) for c in raw_codes]

        with transaction.atomic():
            user.totp_secret_encrypted = encrypted_secret
            user.totp_backup_codes_hash = hashed_codes
            user.totp_enabled = True
            user.save(
                update_fields=[
                    "totp_secret_encrypted",
                    "totp_backup_codes_hash",
                    "totp_enabled",
                    "updated_at",
                ]
            )

            AuditLog.objects.create(
                actor_id=user.id,
                action="auth.totp_enrolled",
                entity_type="staff_user",
                entity_id=user.id,
                after_jsonb={"totp_enabled": True},
                ip=ip,
                user_agent=user_agent,
            )

        cache.delete(f"auth:totp_pending:{user.id}")
        return True, raw_codes, None

    @classmethod
    def verify_totp_challenge(
        cls,
        challenge_token: str,
        code: str,
        ip: str | None = None,
        user_agent: str | None = None,
        tenant_id: str | None = None,
    ) -> tuple[bool, dict[str, Any] | None, str | None]:
        """Verify code against 5-min challenge.

        Supports ±1 window drift and single-use backup code fallback.
        """
        cache_key = f"auth:challenge:{challenge_token}"
        challenge = cache.get(cache_key)
        if not challenge:
            return False, None, "totp_challenge_expired"

        attempts = challenge.get("attempts", 0) + 1
        challenge["attempts"] = attempts

        if attempts > 5:
            cache.delete(cache_key)
            return False, None, "totp_challenge_expired"

        user_id = challenge.get("user_id")
        schema = tenant_id or challenge.get("tenant_id") or "public"

        with schema_context(schema):
            user = StaffUser.objects.filter(id=user_id, is_active=True).first()
            if not user:
                cache.delete(cache_key)
                return False, None, "invalid_credentials"

            is_matched = False

            # 1. Try TOTP secret match if enrolled
            if not is_matched and user.totp_secret_encrypted:
                try:
                    fernet = cls._get_fernet()
                    raw_secret = fernet.decrypt(
                        user.totp_secret_encrypted.encode()
                    ).decode()
                    totp = pyotp.TOTP(raw_secret)
                    if totp.verify(code, valid_window=1):
                        is_matched = True
                except Exception as exc:
                    logger.error("Failed decrypting TOTP secret: %s", exc)

            # 2. Try single-use backup code match if not matched by TOTP
            if not is_matched and user.totp_backup_codes_hash:
                matched_hash = None
                for h in user.totp_backup_codes_hash:
                    if check_password(code, h):
                        matched_hash = h
                        is_matched = True
                        break

                if matched_hash:
                    with transaction.atomic():
                        user.totp_backup_codes_hash.remove(matched_hash)
                        user.save(
                            update_fields=["totp_backup_codes_hash", "updated_at"]
                        )

            if not is_matched:
                if attempts >= 5:
                    cache.delete(cache_key)
                    return False, None, "totp_challenge_expired"
                cache.set(cache_key, challenge, timeout=300)
                return False, None, "invalid_credentials"

            # Verification succeeded. A temporary-password account still gets
            # a password-change-limited session even when TOTP is enrolled.
            cache.delete(cache_key)
            if user.password_is_temporary and user.role == Role.OWNER:
                cls._clear_tenant_temp_password(schema)
            onboarding = "password_change" if user.password_is_temporary else None
            session_data = cls.create_session(
                user,
                ip=ip,
                user_agent=user_agent,
                tenant_id=schema,
                onboarding=onboarding,
            )
            LoginEvent.objects.create(
                staff_user=user,
                email_attempted=user.email,
                success=True,
                ip=ip,
                user_agent=user_agent,
            )
            return True, session_data, None

    @classmethod
    def reset_staff_totp(
        cls,
        actor: StaffUser,
        target_user: StaffUser,
        ip: str | None = None,
        user_agent: str | None = None,
    ) -> tuple[bool, str | None]:
        """Owner resets staff TOTP (Doc 08 §4.4, LAB-52)."""
        if actor.role != Role.OWNER:
            return False, "forbidden"
        # S14: the Owner account is never edited through staff management, and
        # an Owner cannot strip their own 2FA from a stolen session alone.
        if target_user.role == Role.OWNER or target_user.id == actor.id:
            return False, "forbidden"

        with transaction.atomic():
            target_user.totp_secret_encrypted = None
            target_user.totp_backup_codes_hash = None
            target_user.totp_enabled = False
            target_user.save(
                update_fields=[
                    "totp_secret_encrypted",
                    "totp_backup_codes_hash",
                    "totp_enabled",
                    "updated_at",
                ]
            )

            AuditLog.objects.create(
                actor_id=actor.id,
                action="auth.totp_reset",
                entity_type="staff_user",
                entity_id=target_user.id,
                after_jsonb={"totp_enabled": False, "reset_by": str(actor.id)},
                ip=ip,
                user_agent=user_agent,
            )
        return True, None

    @classmethod
    def disable_totp(
        cls,
        user: StaffUser,
        current_password: str,
        ip: str | None = None,
        user_agent: str | None = None,
    ) -> tuple[bool, str | None]:
        """Self-service TOTP disable for the authenticated user.

        Requires the current password so a stolen session alone cannot strip
        two-factor protection. Returns (success, error_code).
        """
        if not check_password(current_password, user.password_hash):
            return False, "invalid_credentials"

        with transaction.atomic():
            user.totp_secret_encrypted = None
            user.totp_backup_codes_hash = None
            user.totp_enabled = False
            user.save(
                update_fields=[
                    "totp_secret_encrypted",
                    "totp_backup_codes_hash",
                    "totp_enabled",
                    "updated_at",
                ]
            )

            AuditLog.objects.create(
                actor_id=user.id,
                action="auth.totp_disabled",
                entity_type="staff_user",
                entity_id=user.id,
                after_jsonb={"totp_enabled": False},
                ip=ip,
                user_agent=user_agent,
            )
        return True, None
