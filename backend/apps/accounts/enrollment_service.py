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
"""

from __future__ import annotations

import contextlib
import hashlib
import hmac
import logging
import secrets
from dataclasses import dataclass
from datetime import timedelta
from typing import Any, Final

from django.conf import settings
from django.core.cache import cache
from django.db import transaction
from django.utils import timezone

from apps.accounts.models import EnrollmentCredential, StaffUser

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
    secret_key = settings.SECRET_KEY
    if isinstance(secret_key, str):
        secret_key = secret_key.encode()
    return hmac.new(
        secret_key, b"labflow.enrollment-credential.v1", hashlib.sha256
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

    @classmethod
    def revoke(cls, user: StaffUser) -> int:
        """Supersede all live credentials and reset the attempt budget.

        Revoke is an explicit issuer action (distinct from reissue), so it is
        the one path that clears ``enrollment_failed_attempts``.
        """
        now = timezone.now()
        with transaction.atomic():
            StaffUser.objects.select_for_update().get(pk=user.id)
            count = EnrollmentCredential.objects.filter(
                staff_user=user,
                used_at__isnull=True,
                superseded_at__isnull=True,
            ).update(superseded_at=now, updated_at=now)
            if user.enrollment_failed_attempts:
                user.enrollment_failed_attempts = 0
                user.save(update_fields=["enrollment_failed_attempts", "updated_at"])
        return count

    @classmethod
    def list_pending(cls, users: Any) -> list[dict[str, Any]]:
        """Status + expiry only for the issuer. Never the secret."""
        now = timezone.now()
        rows = EnrollmentCredential.objects.filter(
            staff_user__in=users,
            used_at__isnull=True,
            superseded_at__isnull=True,
        ).order_by("-created_at")
        out: list[dict[str, Any]] = []
        for row in rows:
            out.append(
                {
                    "staff_user_id": str(row.staff_user_id),
                    "kind": row.kind,
                    "expires_at": row.expires_at.isoformat(),
                    "expired": row.expires_at <= now,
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
    def _register_failure(cls, user: StaffUser) -> None:
        """Count a failed attempt against the account (survives reissue)."""
        from django.db.models import F

        StaffUser.objects.filter(pk=user.id).update(
            enrollment_failed_attempts=F("enrollment_failed_attempts") + 1,
            updated_at=timezone.now(),
        )

    @classmethod
    def redeem_code(cls, email: str, code: str) -> StaffUser:
        """Validate ``email`` + typed code. Raise the generic error otherwise.

        Does not consume the credential (completion burns it); it proves the
        caller holds the code so an enrollment session can be opened.
        """
        normalized = normalize_code(code)
        clean_email = (email or "").strip().lower()
        user = StaffUser.objects.filter(email__iexact=clean_email).first()

        if user is None or normalized is None:
            # Equalise cost even when there is nothing to compare against.
            _verify(_DUMMY_SECRET, compute_verifier(_DUMMY_SECRET))
            raise EnrollmentError()

        return cls._redeem_against_account(user, normalized)

    @classmethod
    def redeem_link(cls, token: str) -> StaffUser:
        """Validate an emailed-link token (``token_id.secret``)."""
        token_id, _, link_secret = (token or "").partition(".")
        credential = None
        if token_id and link_secret:
            credential = EnrollmentCredential.objects.filter(
                token_id=token_id,
                kind=EnrollmentCredential.Kind.LINK,
            ).first()
        if credential is None or not link_secret:
            _verify(_DUMMY_SECRET, compute_verifier(_DUMMY_SECRET))
            raise EnrollmentError()

        user = credential.staff_user
        return cls._redeem_against_account(user, link_secret, credential=credential)

    @classmethod
    def _redeem_against_account(
        cls,
        user: StaffUser,
        secret: str,
        *,
        credential: EnrollmentCredential | None = None,
    ) -> StaffUser:
        # Locked accounts fail generically without revealing the lock.
        if user.enrollment_failed_attempts >= MAX_FAILED_ATTEMPTS:
            _verify(_DUMMY_SECRET, compute_verifier(_DUMMY_SECRET))
            raise EnrollmentError()

        live = credential if credential is not None else cls._live_for_account(user)
        now = timezone.now()
        valid = (
            live is not None
            and live.used_at is None
            and live.superseded_at is None
            and live.expires_at > now
            and _verify(secret, live.verifier_hash)
        )
        if not valid:
            cls._register_failure(user)
            raise EnrollmentError()
        return user

    @classmethod
    def consume(cls, user: StaffUser) -> EnrollmentCredential:
        """Atomically burn the account's live credential (single-use).

        One conditional UPDATE: exactly one concurrent completion wins.
        """
        now = timezone.now()
        with transaction.atomic():
            live = (
                EnrollmentCredential.objects.select_for_update()
                .filter(
                    staff_user=user,
                    used_at__isnull=True,
                    superseded_at__isnull=True,
                    expires_at__gt=now,
                )
                .order_by("-created_at")
                .first()
            )
            if live is None:
                raise EnrollmentError()
            burned = EnrollmentCredential.objects.filter(
                id=live.id,
                used_at__isnull=True,
                superseded_at__isnull=True,
                expires_at__gt=now,
            ).update(used_at=now, updated_at=now)
            if burned != 1:
                raise EnrollmentError()
            live.refresh_from_db()
            return live


# ---------------------------------------------------------------------------
# Server-side enrollment session (never a JWT, never the refresh cookie).
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class EnrollmentSession:
    token: str
    staff_user_id: str
    tenant: str
    absolute_expiry: int


def create_enrollment_session(user: StaffUser, tenant: str) -> EnrollmentSession:
    """Open a short-lived enrollment session bound to one account + tenant."""
    token = secrets.token_urlsafe(32)
    now = int(timezone.now().timestamp())
    absolute_expiry = now + ENROLL_SESSION_ABSOLUTE_SECONDS
    data = {
        "staff_user_id": str(user.id),
        "tenant": tenant,
        "absolute_expiry": absolute_expiry,
    }
    cache.set(_ENROLL_SESSION_PREFIX + token, data, timeout=ENROLL_SESSION_IDLE_SECONDS)
    return EnrollmentSession(
        token=token,
        staff_user_id=str(user.id),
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
