"""Fresh-TOTP step-up for money movement (LAB-49 Phase 2.8, API6 A6-7).

A settlement approval / mark-paid / send, or a refund above the Manager
ceiling, requires either a freshly verified TOTP code (``X-StepUp-Token``) or a
step-up marker written when that code was verified within the last five
minutes. The marker is per user and shared across workers (Redis cache).

The control is a tripwire on top of the role gate: it does not replace it.
When ``STEP_UP_ENABLED`` is false (tests/local), it is a no-op; production
settings turn it on.
"""

from __future__ import annotations

import contextlib
import logging
from typing import Any

from django.conf import settings
from django.core.cache import cache

from apps.core.exceptions import RoleDenied, StepUpLocked, StepUpRequired

logger = logging.getLogger(__name__)

STEP_UP_WINDOW_SECONDS = 300
# Task 11 (10 Dec 2026 audit): a code's validity (valid_window=1) spans two
# adjacent 30s TOTP steps, so a used code must be rejected for a bit longer
# than that or it's trivially replayable within its own still-valid window.
CODE_REPLAY_TTL_SECONDS = 90
MAX_ATTEMPTS = 5
LOCKOUT_SECONDS = 300


def _marker_key(user_id: Any) -> str:
    return f"auth:stepup:{user_id}"


def _used_code_key(user_id: Any) -> str:
    return f"auth:stepup:usedcode:{user_id}"


def _attempts_key(user_id: Any) -> str:
    return f"auth:stepup:attempts:{user_id}"


def has_fresh_step_up(user_id: Any) -> bool:
    try:
        return cache.get(_marker_key(user_id)) is not None
    except Exception:
        return False


def _verify_totp(user: Any, code: str) -> bool:
    from apps.accounts.auth_service import AuthService

    secret = getattr(user, "totp_secret_encrypted", None)
    if not secret:
        return False
    try:
        import pyotp

        raw = AuthService._get_fernet().decrypt(secret.encode()).decode()
        return bool(pyotp.TOTP(raw).verify(code, valid_window=1))
    except Exception as exc:  # pragma: no cover - defensive
        logger.warning("Step-up TOTP verification failed: %s", exc)
        return False


def enforce_step_up(user: Any, request: Any, *, action: str) -> None:
    """Require fresh TOTP proof for a sensitive money action.

    Skipped entirely when disabled (tests/local — STEP_UP_ENABLED). Once
    enabled there is no bypass: an account with no TOTP enrolled is denied
    (Task 11, 10 Dec 2026 audit) rather than waved through, a used code is
    rejected on replay, and repeated failures lock the user out for a while.
    """
    if not getattr(settings, "STEP_UP_ENABLED", False):
        return
    user_id = getattr(user, "id", None)
    if user_id and has_fresh_step_up(user_id):
        return
    if not getattr(user, "totp_enabled", False):
        raise RoleDenied(f"Fresh TOTP required before {action}.")

    if user_id:
        try:
            attempts = cache.get(_attempts_key(user_id)) or 0
        except Exception:
            attempts = 0
        if attempts >= MAX_ATTEMPTS:
            raise StepUpLocked(
                f"Too many failed step-up attempts; try again shortly before {action}."
            )

    code = ""
    headers = getattr(request, "headers", None)
    if headers is not None:
        code = headers.get("X-StepUp-Token", "") or ""
    code = code.strip()

    def _fail() -> None:
        if user_id:
            with contextlib.suppress(Exception):
                cache.set(
                    _attempts_key(user_id),
                    (cache.get(_attempts_key(user_id)) or 0) + 1,
                    timeout=LOCKOUT_SECONDS,
                )
        raise StepUpRequired(f"Fresh TOTP required before {action}.")

    if not code:
        # The web app's first request never has a code; that is the question,
        # not a wrong guess, so it must not count towards the lockout.
        raise StepUpRequired(f"Fresh TOTP required before {action}.")
    if user_id:
        used_code = None
        with contextlib.suppress(Exception):
            used_code = cache.get(_used_code_key(user_id))
        if used_code == code:
            _fail()
    if not _verify_totp(user, code):
        _fail()
    if user_id:
        cache.set(_marker_key(user_id), "1", timeout=STEP_UP_WINDOW_SECONDS)
        cache.set(_used_code_key(user_id), code, timeout=CODE_REPLAY_TTL_SECONDS)
        cache.delete(_attempts_key(user_id))


def clear_step_up(user_id: Any) -> None:
    """Drop the marker (called after a sensitive action completes)."""
    try:
        cache.delete(_marker_key(user_id))
    except Exception:
        logger.warning("Failed to clear step-up marker for %s", user_id)
