"""Fresh-code check for sensitive platform writes (Doc 04 §12.1).

The console sends the operator's current authenticator code in
``X-Platform-TOTP``. Every sensitive write verifies it here, on the server:

- only the code showing right now counts (no neighbouring 30 s windows);
- a code works once, including one already spent on signing in;
- five wrong codes lock the operator's step-up for the login window;
- if Redis cannot be reached the write is refused, never waved through.

This sits on top of the role check. It never grants a role anything.
"""

from __future__ import annotations

import logging
import time

from django.core.cache import cache
from rest_framework.request import Request
from rest_framework.response import Response

from apps.core.ip import client_ip_or_blank
from apps.core.models import PlatformUser
from apps.platform.auth_service import (
    LOGIN_WINDOW_SECONDS,
    MAX_LOGIN_ATTEMPTS_PER_EMAIL,
    PlatformAuthService,
    write_platform_audit,
)
from apps.platform.views import problem_response

logger = logging.getLogger(__name__)

STEP_UP_HEADER = "X-Platform-TOTP"


def _attempts_key(user: PlatformUser) -> str:
    return f"platform:stepup:attempts:{user.id}"


def _count_attempt(user: PlatformUser) -> tuple[int, int]:
    """Count this try before checking it, so parallel guesses cannot slip by.

    Returns the attempt number and the seconds left in the window.
    """
    key = _attempts_key(user)
    now = time.time()
    if cache.add(key, 0, timeout=LOGIN_WINDOW_SECONDS):
        cache.set(f"{key}:start", now, timeout=LOGIN_WINDOW_SECONDS)
    started = float(cache.get(f"{key}:start") or now)
    left = max(1, int(LOGIN_WINDOW_SECONDS - (now - started)))
    return int(cache.incr(key)), left


def _locked(seconds: int) -> Response:
    response = problem_response(
        code="rate_limited",
        title="Too many attempts",
        detail="Too many wrong security codes. Please try again later.",
        status_code=429,
    )
    response["Retry-After"] = str(seconds)
    return response


def require_step_up(request: Request, user: PlatformUser) -> Response | None:
    """Return a refusal, or None when this request carries a fresh valid code."""
    if not user.totp_enabled:
        return problem_response(
            code="totp_required",
            title="TOTP 2FA enrolment required",
            detail="Super Admin accounts must enable TOTP before writes.",
            status_code=403,
        )

    code = (request.headers.get(STEP_UP_HEADER) or "").strip()
    if not code:
        return problem_response(
            code="step_up_required",
            title="Security code required",
            detail="Enter the 6-digit code from your authenticator app.",
            status_code=403,
        )

    try:
        attempt, seconds_left = _count_attempt(user)
        if attempt > MAX_LOGIN_ATTEMPTS_PER_EMAIL:
            return _locked(seconds_left)
        step = PlatformAuthService.totp_step(user, code, window=0)
        fresh = step is not None and PlatformAuthService.claim_totp_step(user, step)
        if fresh:
            cache.delete(_attempts_key(user))
            return None
    except Exception as exc:
        logger.error("Platform step-up failed closed: %s", type(exc).__name__)
        return problem_response(
            code="service_unavailable",
            title="Security check unavailable",
            detail="The security code could not be checked. Please retry shortly.",
            status_code=503,
        )

    reason = "wrong_or_expired" if step is None else "already_used"
    write_platform_audit(
        action="auth.step_up_failed",
        actor_id=user.id,
        entity_id=user.id,
        after={"reason": reason, "attempt": attempt, "path": request.path},
        ip=client_ip_or_blank(request),
        user_agent=str(request.META.get("HTTP_USER_AGENT", "")),
    )
    if reason == "already_used":
        return problem_response(
            code="totp_code_used",
            title="Security code already used",
            detail="This code was already used. Wait for the next one.",
            status_code=403,
        )
    return problem_response(
        code="invalid_totp_code",
        title="Security code not accepted",
        detail="This code is wrong or has expired. Enter the code showing now.",
        status_code=403,
    )
