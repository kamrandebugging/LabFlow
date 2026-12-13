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
from django_tenants.utils import schema_context

from apps.accounts.jwt_engine import (
    ACCESS_TOKEN_LIFETIME_SECONDS,
    REFRESH_TOKEN_LIFETIME_SECONDS,
    decode_jwt,
    mint_access_token,
    mint_refresh_token,
)
from apps.accounts.models import AuditLog, LoginEvent, Role, StaffUser
from apps.accounts.onboarding import (
    STATE_ACTIVATION_PENDING,
    STATE_TOTP_REQUIRED,
    derive_onboarding_state,
)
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
    token_predates_marker,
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
    """Branch ids a session carries.

    Gap 6: this delegates to ``effective_branch_ids`` — the single canonical
    branch-scope function also used by ``in_branch_scope`` — so the JWT claim
    can never advertise a branch the enforcement layer would refuse. The old
    inline logic listed every ``staff_branch`` row (a CLOSED branch included)
    plus the home branch unconditionally, which over-granted scope in the
    token relative to ``assigned_branch_ids``/``effective_branch_ids``.

    Runs in the tenant schema the caller is already in.
    """
    from apps.branches.scoping import effective_branch_ids

    return sorted(str(bid) for bid in effective_branch_ids(user))


def _wire_onboarding(user: StaffUser) -> str | None:
    """Map the derived onboarding state to the value put on the wire / claim.

    A single source (``derive_onboarding_state``) decides the state; this only
    renames it for the API contract. ``totp_enroll`` is kept for backward
    compatibility with existing clients.
    """
    state = derive_onboarding_state(user)
    if state == STATE_TOTP_REQUIRED:
        return "totp_enroll"
    if state == STATE_ACTIVATION_PENDING:
        return "activation_pending"
    return None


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

        # A pending account has not yet redeemed its enrollment credential and
        # set its own password; it must not be able to sign in. Its stored hash
        # is unusable (make_password(None)) so the check above already fails,
        # but we refuse explicitly as defence in depth and to avoid leaking the
        # distinction through timing of later steps.
        if user.activation_pending:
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
        # Onboarding is always derived from current DB state (gap 8); the
        # caller-supplied value, if any, is ignored so the claim can never
        # disagree with the per-request gate.
        onboarding = _wire_onboarding(user)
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
                "must_change_password": False,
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
        if token_predates_marker(payload, revocation_marker):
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
        onboarding = _wire_onboarding(user)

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
                    "must_change_password": False,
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
        """Denylist tokens and remove session registry (Doc 08 §4.3, SE-07).

        Gap 2: logout is idempotent. The caller is NOT required to present a
        still-valid access token, so the session id and owner are recovered
        from whichever token decodes (the ``sub`` claim), letting the registry
        entry be cleared even when the view runs unauthenticated.
        """
        sid = None
        owner_id: uuid.UUID | None = staff_user_id

        def _coerce_owner(value: Any) -> uuid.UUID | None:
            if value in (None, ""):
                return None
            try:
                return value if isinstance(value, uuid.UUID) else uuid.UUID(str(value))
            except (ValueError, AttributeError, TypeError):
                return None

        if refresh_token:
            try:
                ref_payload = decode_jwt(refresh_token, expected_type="refresh")
                ref_jti = ref_payload["jti"]
                ttl = max(1, ref_payload["exp"] - int(time.time()))
                denylist_jti(ref_jti, ttl_seconds=ttl)
                sid = sid or ref_payload.get("sid")
                owner_id = owner_id or _coerce_owner(ref_payload.get("sub"))
            except Exception as exc:
                logger.warning("Logout error decoding refresh token: %s", exc)

        if access_token:
            try:
                acc_payload = decode_jwt(access_token, expected_type="access")
                acc_jti = acc_payload["jti"]
                ttl = max(1, acc_payload["exp"] - int(time.time()))
                denylist_access_jti(acc_jti, ttl_seconds=ttl)
                sid = sid or acc_payload.get("sid")
                owner_id = owner_id or _coerce_owner(acc_payload.get("sub"))
            except Exception as exc:
                logger.warning("Logout error decoding access token: %s", exc)

        if sid and owner_id:
            delete_session(tenant_id, owner_id, sid)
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
            staff_user.save(
                update_fields=[
                    "password_hash",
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
        data = {"user_id": user_id, "attempts": 0, "iat_ms": int(time.time() * 1000)}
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

    @classmethod
    def clear_pending_totp_challenges(
        cls, user: StaffUser, tenant_id: str | None = None
    ) -> None:
        """Drop a pending enrolment secret.

        Pending login challenges are cancelled by the revocation marker that
        ``revoke_all_sessions`` sets (see ``verify_totp_challenge``).

        Kept here so callers outside the auth module never import the raw
        cache client (Doc 04 §13.3 allow-list guard).
        """
        cache.delete(f"auth:totp_pending:{user.id}")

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
    def build_totp_factor(
        cls, secret: str, code: str
    ) -> tuple[str, list[str], list[str]] | None:
        """Check ``code`` against ``secret``; persist nothing.

        Returns ``(encrypted_secret, raw_backup_codes, hashed_backup_codes)``
        or ``None`` when the code does not match.
        """
        if not pyotp.TOTP(secret).verify(code, valid_window=1):
            return None
        encrypted_secret = cls._get_fernet().encrypt(secret.encode()).decode()
        # Generate 10 single-use alphanumeric backup codes (Doc 08 §4.4)
        raw_codes = [secrets.token_hex(4).upper() for _ in range(10)]
        return encrypted_secret, raw_codes, [make_password(c) for c in raw_codes]

    @classmethod
    def save_totp_factor(
        cls,
        user: StaffUser,
        encrypted_secret: str,
        hashed_codes: list[str],
        ip: str | None = None,
        user_agent: str | None = None,
    ) -> None:
        """Enable TOTP on ``user`` with a factor already proven by a code."""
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

        built = cls.build_totp_factor(pending_secret, code)
        if built is None:
            return False, None, "invalid_code"
        encrypted_secret, raw_codes, hashed_codes = built

        cls.save_totp_factor(
            user, encrypted_secret, hashed_codes, ip=ip, user_agent=user_agent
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

        # A revoke-all after the password step cancels this half-login.
        if token_predates_marker(challenge, get_user_revocation_marker(user_id)):
            cache.delete(cache_key)
            return False, None, "totp_challenge_expired"

        with schema_context(schema):
            user = StaffUser.objects.filter(
                id=user_id, is_active=True, activation_pending=False
            ).first()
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

            # Verification succeeded. Onboarding state (if any) is derived
            # inside create_session from current DB fields.
            cache.delete(cache_key)
            session_data = cls.create_session(
                user,
                ip=ip,
                user_agent=user_agent,
                tenant_id=schema,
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
