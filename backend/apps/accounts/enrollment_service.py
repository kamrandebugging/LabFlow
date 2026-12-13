"""Enrollment credential service (replaces temporary passwords).

A one-time enrollment credential is either a typed code (primary, PC/laptop
flow) or an emailed link. The holder redeems it to open a short-lived,
server-side enrollment session, then sets their own password (plus TOTP where
the role requires it) and completes activation.

Security properties:
- Only a keyed HMAC-SHA256 verifier is stored. The raw code/token is returned
  to the caller once and never written to the database, logs, or the broker.
- The verifier key is derived from the existing ``SECRET_KEY`` via a purpose
  label (no new committed key).
- Lookups are indexed (``token_id`` for links; the account's login identifier
  for codes), never an Argon2 scan over live rows.
- Single-use consumption is one conditional ``UPDATE`` inside a transaction.
- At most one live credential per account; reissue supersedes atomically
  (partial unique constraint + per-account row lock).
- Wrong, expired, used, superseded and unknown-account all raise the same
  generic error with an equalised-cost HMAC compare.
- A per-account failed-attempt counter is NOT reset by reissue.
- An enrollment session is bound to the credential that opened it and dies
  with it (reissue, revoke, completion, deactivation or expiry).
"""

from __future__ import annotations

import contextlib
import hashlib
import hmac
import logging
import secrets
import uuid
from dataclasses import dataclass
from datetime import timedelta
from typing import Any, Final

from django.conf import settings
from django.core.cache import cache
from django.db import transaction
from django.utils import timezone

from apps.accounts.models import AuditLog, EnrollmentCredential, StaffUser

logger = logging.getLogger(__name__)

# Crockford base32 excludes I, L, O, U to avoid ambiguity. 10 symbols give
# 50 bits of entropy (> the 40-bit floor).
_CROCKFORD_ALPHABET: Final[str] = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
CODE_LENGTH: Final[int] = 10
CODE_TTL_SECONDS: Final[int] = 600  # 10 minutes (typed code)
LINK_TTL_SECONDS: Final[int] = 86400  # 24 hours (emailed link)

MAX_FAILED_ATTEMPTS: Final[int] = 5

ENROLL_SESSION_IDLE_SECONDS: Final[int] = 900  # 15 min sliding
ENROLL_SESSION_ABSOLUTE_SECONDS: Final[int] = 1800  # 30 min hard cap
_ENROLL_SESSION_PREFIX: Final[str] = "enroll:session:"

# A fixed dummy verifier so the unknown-account / no-credential path pays the
# same HMAC cost as a real comparison (timing equalisation).
_DUMMY_SECRET: Final[str] = "0" * 43

# Crockford input leniency: map visually ambiguous characters.
_CODE_INPUT_MAP = str.maketrans({"I": "1", "L": "1", "O": "0", "-": "", " ": ""})


class EnrollmentError(Exception):
    """Single generic failure for every invalid-credential path.

    The ``code`` is always the same value so wrong/expired/used/superseded/
    unknown-account are indistinguishable to the caller.
    """

    code = "invalid_or_expired"

    def __init__(self, message: str = "Invalid or expired enrollment credential"):
        super().__init__(message)


@dataclass(frozen=True)
class IssuedCredential:
    """Result of issuing a credential. ``secret`` is shown to the issuer once."""

    credential: EnrollmentCredential
    secret: str  # grouped code (CODE) or ``token_id.token`` (LINK)
    kind: str


def _verifier_key() -> bytes:
    """Derive the HMAC key from SECRET_KEY via a purpose label (no new key)."""
    raw = settings.SECRET_KEY
    key_bytes = raw.encode() if isinstance(raw, str) else bytes(raw)
    return hmac.new(
        key_bytes, b"labflow.enrollment-credential.v1", hashlib.sha256
    ).digest()


def compute_verifier(secret: str) -> str:
    """HMAC-SHA256(secret) hex, keyed from SECRET_KEY."""
    return hmac.new(_verifier_key(), secret.encode(), hashlib.sha256).hexdigest()


def _verify(secret: str, stored_hash: str) -> bool:
    """Constant-time verifier comparison."""
    return hmac.compare_digest(compute_verifier(secret), stored_hash)


def generate_code() -> str:
    """CSPRNG Crockford-base32 code, returned grouped ``XXXXX-XXXXX``."""
    raw = "".join(secrets.choice(_CROCKFORD_ALPHABET) for _ in range(CODE_LENGTH))
    return f"{raw[:5]}-{raw[5:]}"


def normalize_code(value: str | None) -> str | None:
    """Canonicalise a typed code; return None when it is not a valid shape.

    Case-insensitive, separators stripped, ambiguous characters mapped. The
    verifier is always computed over this canonical form.
    """
    if not value:
        return None
    cleaned = value.strip().upper().translate(_CODE_INPUT_MAP)
    if len(cleaned) != CODE_LENGTH:
        return None
    if any(ch not in _CROCKFORD_ALPHABET for ch in cleaned):
        return None
    return cleaned


def _canonical_code(grouped: str) -> str:
    """The canonical (ungrouped) form the verifier is stored for."""
    normalized = normalize_code(grouped)
    assert normalized is not None  # generated codes are always valid
    return normalized


def _new_token_id() -> str:
    return secrets.token_urlsafe(9)


class EnrollmentService:
    """Issue, redeem, consume, supersede and revoke enrollment credentials."""

    # -- issuance ---------------------------------------------------------

    @classmethod
    def issue(
        cls,
        user: StaffUser,
        kind: str,
        *,
        created_by: StaffUser | None = None,
    ) -> IssuedCredential:
        """Atomically supersede any live credential and mint a new one.

        Returns the raw secret once (grouped code, or ``token_id.token`` for a
        link). The row stores only the HMAC verifier.
        """
        now = timezone.now()
        if kind == EnrollmentCredential.Kind.CODE:
            grouped = generate_code()
            secret_for_verifier = _canonical_code(grouped)
            raw_secret = grouped
            ttl = CODE_TTL_SECONDS
            token_id = _new_token_id()
        elif kind == EnrollmentCredential.Kind.LINK:
            token_id = _new_token_id()
            link_secret = secrets.token_urlsafe(32)
            secret_for_verifier = link_secret
            raw_secret = f"{token_id}.{link_secret}"
            ttl = LINK_TTL_SECONDS
        else:  # pragma: no cover - guarded by callers
            raise ValueError(f"Unknown enrollment kind: {kind}")

        verifier = compute_verifier(secret_for_verifier)
        expires_at = now + timedelta(seconds=ttl)

        with transaction.atomic():
            # Serialise issuance for this account so the supersede+create pair
            # cannot race another issuer (and the partial unique constraint is
            # never tripped under contention).
            StaffUser.objects.select_for_update().get(pk=user.id)
            EnrollmentCredential.objects.filter(
                staff_user=user,
                used_at__isnull=True,
                superseded_at__isnull=True,
            ).update(superseded_at=now, updated_at=now)
            credential = EnrollmentCredential.objects.create(
                staff_user=user,
                kind=kind,
                token_id=token_id,
                verifier_hash=verifier,
                expires_at=expires_at,
                created_by=created_by,
            )
        return IssuedCredential(credential=credential, secret=raw_secret, kind=kind)

    # -- emailed links ----------------------------------------------------

    @classmethod
    def reserve_link(
        cls, user: StaffUser, *, created_by: StaffUser | None = None
    ) -> EnrollmentCredential:
        """Supersede the live credential with a link that is not yet usable.

        The secret made here is discarded, so nothing can redeem the row until
        the delivery task replaces its verifier with ``arm_link``.
        """
        with transaction.atomic():
            credential = cls.issue(
                user, EnrollmentCredential.Kind.LINK, created_by=created_by
            ).credential
            credential.delivery_status = EnrollmentCredential.Delivery.QUEUED
            credential.save(update_fields=["delivery_status", "updated_at"])
        return credential

    @classmethod
    def arm_link(cls, credential_id: str) -> tuple[EnrollmentCredential, str] | None:
        """Give a queued link its secret, for the delivery task only.

        Returns None when the row was superseded, used or already handled.
        """
        with transaction.atomic():
            row = EnrollmentCredential.objects.filter(id=credential_id).first()
            if row is None:
                return None
            user = StaffUser.objects.select_for_update().get(pk=row.staff_user_id)
            row.refresh_from_db()
            if (
                not user.is_active
                or row.used_at is not None
                or row.superseded_at is not None
                or row.delivery_status != EnrollmentCredential.Delivery.QUEUED
            ):
                return None
            link_secret = secrets.token_urlsafe(32)
            row.verifier_hash = compute_verifier(link_secret)
            row.expires_at = timezone.now() + timedelta(seconds=LINK_TTL_SECONDS)
            row.save(update_fields=["verifier_hash", "expires_at", "updated_at"])
            row.staff_user = user
        return row, f"{row.token_id}.{link_secret}"

    @classmethod
    def record_delivery(cls, credential: EnrollmentCredential, *, sent: bool) -> None:
        """Store and audit whether the link reached the mail transport.

        A link that did not is made unusable; the issuer can send a new one.
        """
        changes: dict[str, Any] = {
            "delivery_status": EnrollmentCredential.Delivery.SENT,
            "updated_at": timezone.now(),
        }
        if not sent:
            changes["delivery_status"] = EnrollmentCredential.Delivery.FAILED
            changes["verifier_hash"] = compute_verifier(secrets.token_urlsafe(32))
        EnrollmentCredential.objects.filter(
            id=credential.id, used_at__isnull=True
        ).update(**changes)
        AuditLog.objects.create(
            actor_id=credential.created_by_id,
            action="staff.enrollment_link_sent"
            if sent
            else "staff.enrollment_link_failed",
            entity_type="staff_user",
            entity_id=credential.staff_user_id,
            after_jsonb={"delivery_status": changes["delivery_status"]},
        )

    @classmethod
    def revoke(cls, user: StaffUser) -> int:
        """Supersede all live credentials and reset the attempt budget.

        Revoke is an explicit issuer action (distinct from reissue), so it is
        the one path that clears ``enrollment_failed_attempts``.
        """
        with transaction.atomic():
            count = cls.supersede(user)
            StaffUser.objects.filter(pk=user.id).update(
                enrollment_failed_attempts=0, updated_at=timezone.now()
            )
            user.enrollment_failed_attempts = 0
        return count

    @classmethod
    def supersede(cls, user: StaffUser) -> int:
        """Retire live credentials, keeping the attempt budget.

        Used when what the credential would unlock changes (deactivation, role
        change), so an earlier code or link cannot activate the new state.
        """
        now = timezone.now()
        with transaction.atomic():
            StaffUser.objects.select_for_update().get(pk=user.id)
            return EnrollmentCredential.objects.filter(
                staff_user=user,
                used_at__isnull=True,
                superseded_at__isnull=True,
            ).update(superseded_at=now, updated_at=now)

    @classmethod
    def is_live(cls, staff_user_id: str, credential_id: str) -> bool:
        """True while a session's credential can still complete enrollment."""
        return EnrollmentCredential.objects.filter(
            id=credential_id,
            staff_user__id=staff_user_id,
            staff_user__is_active=True,
            used_at__isnull=True,
            superseded_at__isnull=True,
            expires_at__gt=timezone.now(),
        ).exists()

    @staticmethod
    def is_locked(user: StaffUser) -> bool:
        """True once the attempt budget is spent; only revoke clears it."""
        return user.enrollment_failed_attempts >= MAX_FAILED_ATTEMPTS

    @classmethod
    def list_pending(cls, users: Any) -> list[dict[str, Any]]:
        """Status + expiry only for the issuer. Never the secret."""
        now = timezone.now()
        rows = (
            EnrollmentCredential.objects.filter(
                staff_user__in=users,
                used_at__isnull=True,
                superseded_at__isnull=True,
            )
            .select_related("staff_user")
            .order_by("-created_at")
        )
        out: list[dict[str, Any]] = []
        for row in rows:
            out.append(
                {
                    "staff_user_id": str(row.staff_user_id),
                    "kind": row.kind,
                    "delivery_status": row.delivery_status,
                    "expires_at": row.expires_at.isoformat(),
                    "expired": row.expires_at <= now,
                    "locked": cls.is_locked(row.staff_user),
                    "created_at": row.created_at.isoformat(),
                }
            )
        return out

    # -- redemption -------------------------------------------------------

    @classmethod
    def _live_for_account(cls, user: StaffUser) -> EnrollmentCredential | None:
        now = timezone.now()
        return (
            EnrollmentCredential.objects.filter(
                staff_user=user,
                used_at__isnull=True,
                superseded_at__isnull=True,
                expires_at__gt=now,
            )
            .order_by("-created_at")
            .first()
        )

    @classmethod
    def redeem_code(
        cls,
        email: str,
        code: str,
        *,
        ip: str | None = None,
        user_agent: str | None = None,
    ) -> EnrollmentCredential:
        """Validate ``email`` + typed code. Raise the generic error otherwise.

        Does not consume the credential (completion burns it); it proves the
        caller holds the code so an enrollment session can be opened.
        """
        normalized = normalize_code(code)
        clean_email = (email or "").strip().lower()
        user = StaffUser.objects.filter(email__iexact=clean_email).first()

        if user is None or normalized is None:
            # Equalise cost even when there is nothing to compare against.
            with transaction.atomic():
                StaffUser.objects.select_for_update().filter(pk=uuid.uuid4()).first()
            _verify(_DUMMY_SECRET, compute_verifier(_DUMMY_SECRET))
            raise EnrollmentError()

        return cls._redeem_against_account(
            user,
            normalized,
            kind=EnrollmentCredential.Kind.CODE,
            ip=ip,
            user_agent=user_agent,
        )

    @classmethod
    def redeem_link(
        cls,
        token: str,
        *,
        ip: str | None = None,
        user_agent: str | None = None,
    ) -> EnrollmentCredential:
        """Validate an emailed-link token (``token_id.secret``)."""
        token_id, _, link_secret = (token or "").partition(".")
        credential = None
        if token_id and link_secret:
            credential = EnrollmentCredential.objects.filter(
                token_id=token_id,
                kind=EnrollmentCredential.Kind.LINK,
            ).first()
        if credential is None:
            _verify(_DUMMY_SECRET, compute_verifier(_DUMMY_SECRET))
            raise EnrollmentError()

        return cls._redeem_against_account(
            credential.staff_user,
            link_secret,
            kind=EnrollmentCredential.Kind.LINK,
            credential_id=credential.id,
            ip=ip,
            user_agent=user_agent,
        )

    @classmethod
    def _redeem_against_account(
        cls,
        user: StaffUser,
        secret: str,
        *,
        kind: str,
        credential_id: Any = None,
        ip: str | None = None,
        user_agent: str | None = None,
    ) -> EnrollmentCredential:
        """Check ``secret`` against the account's live credential of ``kind``.

        A failure is counted only when the attempt could have succeeded (a
        live credential of that kind, and for links the very one named), so
        stale links or guesses with nothing to guess cannot lock an account.
        The account row is locked so parallel guesses share one budget.
        """
        matched: EnrollmentCredential | None = None
        with transaction.atomic():
            account = StaffUser.objects.select_for_update().get(pk=user.pk)
            live = None
            if account.is_active and not cls.is_locked(account):
                live = cls._live_for_account(account)
            if live is not None and (
                live.kind != kind
                or (credential_id is not None and live.id != credential_id)
            ):
                live = None

            if live is None:
                _verify(_DUMMY_SECRET, compute_verifier(_DUMMY_SECRET))
            elif _verify(secret, live.verifier_hash):
                matched = live
                cls._audit_redemption(
                    "auth.enrollment_redeemed", account, live, ip, user_agent
                )
            else:
                cls._register_failure(account)
                cls._audit_redemption(
                    "auth.enrollment_failed", account, live, ip, user_agent
                )
        # Raised outside the block so the counted failure is committed.
        if matched is None:
            raise EnrollmentError()
        return matched

    @classmethod
    def _audit_redemption(
        cls,
        action: str,
        user: StaffUser,
        credential: EnrollmentCredential,
        ip: str | None,
        user_agent: str | None,
    ) -> None:
        AuditLog.objects.create(
            actor_id=None,
            action=action,
            entity_type="staff_user",
            entity_id=user.id,
            after_jsonb={
                "credential_id": str(credential.id),
                "kind": credential.kind,
                "issued_by": str(credential.created_by_id or ""),
            },
            ip=ip,
            user_agent=user_agent,
        )

    @classmethod
    def _register_failure(cls, user: StaffUser) -> None:
        """Count a failed attempt against the account (survives reissue)."""
        from django.db.models import F

        StaffUser.objects.filter(pk=user.id).update(
            enrollment_failed_attempts=F("enrollment_failed_attempts") + 1,
            updated_at=timezone.now(),
        )

    @classmethod
    def consume(cls, user: StaffUser, credential_id: Any) -> EnrollmentCredential:
        """Atomically burn one credential (single-use).

        One conditional UPDATE: exactly one concurrent completion wins. The
        account row is locked first, the same order issuance uses.
        """
        now = timezone.now()
        with transaction.atomic():
            account = StaffUser.objects.select_for_update().get(pk=user.id)
            if not account.is_active:
                raise EnrollmentError()
            burned = EnrollmentCredential.objects.filter(
                id=credential_id,
                staff_user=account,
                used_at__isnull=True,
                superseded_at__isnull=True,
                expires_at__gt=now,
            ).update(used_at=now, updated_at=now)
            if burned != 1:
                raise EnrollmentError()
            return EnrollmentCredential.objects.get(id=credential_id)


# ---------------------------------------------------------------------------
# Server-side enrollment session (never a JWT, never the refresh cookie).
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class EnrollmentSession:
    token: str
    staff_user_id: str
    tenant: str
    absolute_expiry: int


def create_enrollment_session(
    credential: EnrollmentCredential, tenant: str
) -> EnrollmentSession:
    """Open a short-lived session bound to one credential, account and tenant.

    It never outlives the credential, so the reported expiry is the real
    deadline for completing enrollment.
    """
    token = secrets.token_urlsafe(32)
    now = int(timezone.now().timestamp())
    absolute_expiry = min(
        now + ENROLL_SESSION_ABSOLUTE_SECONDS,
        int(credential.expires_at.timestamp()),
    )
    data = {
        "staff_user_id": str(credential.staff_user_id),
        "credential_id": str(credential.id),
        "tenant": tenant,
        "absolute_expiry": absolute_expiry,
    }
    idle = max(1, min(ENROLL_SESSION_IDLE_SECONDS, absolute_expiry - now))
    cache.set(_ENROLL_SESSION_PREFIX + token, data, timeout=idle)
    return EnrollmentSession(
        token=token,
        staff_user_id=str(credential.staff_user_id),
        tenant=tenant,
        absolute_expiry=absolute_expiry,
    )


def resolve_enrollment_session(token: str | None) -> dict[str, Any] | None:
    """Return the session payload, refreshing the idle window (sliding).

    Fails closed: any cache error, a missing key, or an account/tenant beyond
    the absolute cap resolves to None (the request is then unauthenticated).
    """
    if not token:
        return None
    key = _ENROLL_SESSION_PREFIX + token
    try:
        data = cache.get(key)
    except Exception as exc:  # pragma: no cover - defensive
        logger.warning("Enrollment session lookup failed: %s", exc)
        return None
    if not isinstance(data, dict):
        return None
    now = int(timezone.now().timestamp())
    absolute_expiry = int(data.get("absolute_expiry", 0))
    if now >= absolute_expiry:
        with contextlib.suppress(Exception):  # pragma: no cover - defensive
            cache.delete(key)
        return None
    # Slide the idle window but never past the absolute cap.
    remaining = min(ENROLL_SESSION_IDLE_SECONDS, absolute_expiry - now)
    with contextlib.suppress(Exception):  # pragma: no cover - defensive
        cache.set(key, data, timeout=remaining)
    return data


def update_enrollment_session(token: str, **fields: Any) -> dict[str, Any] | None:
    """Merge ``fields`` into a live session, preserving its idle window.

    Used to stash the chosen password HASH (never plaintext) and a
    ``password_set`` flag until completion, so an active account's current
    password is never disabled before the credential is actually redeemed.
    """
    data = resolve_enrollment_session(token)
    if data is None:
        return None
    data = {**data, **fields}
    now = int(timezone.now().timestamp())
    remaining = min(
        ENROLL_SESSION_IDLE_SECONDS, int(data.get("absolute_expiry", 0)) - now
    )
    if remaining <= 0:
        return None
    try:
        cache.set(_ENROLL_SESSION_PREFIX + token, data, timeout=remaining)
    except Exception:  # pragma: no cover - defensive
        return None
    return data


def end_enrollment_session(token: str | None) -> None:
    if not token:
        return
    with contextlib.suppress(Exception):  # pragma: no cover - defensive
        cache.delete(_ENROLL_SESSION_PREFIX + token)
