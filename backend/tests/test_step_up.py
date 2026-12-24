"""Task 11 (10 Dec 2026 audit): step-up auth for money actions must have no
bypass path, must reject a replayed code, and must lock out after repeated
failures."""

from __future__ import annotations

from types import SimpleNamespace
from typing import Any

import pyotp
import pytest
from django.core.cache import cache
from django.test import override_settings

from apps.accounts.auth_service import AuthService
from apps.accounts.step_up import enforce_step_up
from apps.core.exceptions import (
    RoleDenied,
    StepUpRequired,
    problem_json_exception_handler,
)


def _request(code: str | None) -> Any:
    return SimpleNamespace(headers={"X-StepUp-Token": code} if code else {})


@pytest.fixture
def totp_user() -> Any:
    secret = pyotp.random_base32()
    encrypted = AuthService._get_fernet().encrypt(secret.encode()).decode()
    cache.clear()
    return SimpleNamespace(
        id="su-1", totp_enabled=True, totp_secret_encrypted=encrypted
    ), secret


@override_settings(STEP_UP_ENABLED=True)
def test_step_up_has_no_bypass_rejects_replay_and_locks_out(totp_user: Any) -> None:
    user, secret = totp_user
    code = pyotp.TOTP(secret).now()

    # No TOTP enrolled: fail closed, not waved through (the old bug returned
    # silently here, skipping the challenge entirely).
    no_totp_user = SimpleNamespace(id="su-2", totp_enabled=False)
    with pytest.raises(RoleDenied):
        enforce_step_up(no_totp_user, _request(code), action="a refund")

    # First use of a valid code succeeds.
    enforce_step_up(user, _request(code), action="a refund")

    # Replaying the exact same code is rejected even though it's still
    # within its TOTP validity window.
    cache.delete(f"auth:stepup:{user.id}")
    with pytest.raises(RoleDenied):
        enforce_step_up(user, _request(code), action="a refund")

    # Repeated bad codes lock the user out.
    cache.delete(f"auth:stepup:usedcode:{user.id}")
    for _ in range(5):
        with pytest.raises(RoleDenied):
            enforce_step_up(user, _request("000000"), action="a refund")
    fresh_code = pyotp.TOTP(secret).now()
    with pytest.raises(RoleDenied):
        enforce_step_up(user, _request(fresh_code), action="a refund")


@override_settings(STEP_UP_ENABLED=True)
def test_asking_for_a_code_is_not_a_failed_attempt(totp_user: Any) -> None:
    """The web app's first request has no code. It must get its own error code,
    and asking many times must not lock out a user who then types a good one."""
    user, secret = totp_user
    for _ in range(10):
        with pytest.raises(StepUpRequired) as refused:
            enforce_step_up(user, _request(""), action="a refund")
    response = problem_json_exception_handler(refused.value, {})
    assert response.status_code == 403
    assert response.data["error"]["code"] == "step_up_required"

    enforce_step_up(user, _request(pyotp.TOTP(secret).now()), action="a refund")
