"""Gap 8 — one function decides onboarding state, used everywhere.

``derive_onboarding_state`` reads only live model fields and needs no database,
so these are pure unit tests. Login, refresh, /auth/me and the per-request gate
all route through this one function, so locking its truth table here pins the
behaviour they share.
"""

from __future__ import annotations

from apps.accounts.models import Role, StaffUser
from apps.accounts.onboarding import (
    STATE_ACTIVATION_PENDING,
    STATE_TOTP_REQUIRED,
    derive_onboarding_state,
)


def _user(role: str, *, pending: bool, totp: bool) -> StaffUser:
    # Unsaved instance: derive_onboarding_state only reads attributes.
    return StaffUser(role=role, activation_pending=pending, totp_enabled=totp)


def test_pending_account_is_activation_pending_regardless_of_role() -> None:
    for role in (Role.OWNER, Role.MANAGER, Role.PATHOLOGIST, Role.RECEPTION):
        user = _user(role, pending=True, totp=False)
        assert derive_onboarding_state(user) == STATE_ACTIVATION_PENDING


def test_mandatory_totp_roles_require_totp_when_not_enrolled() -> None:
    for role in (Role.OWNER, Role.MANAGER, Role.PATHOLOGIST):
        user = _user(role, pending=False, totp=False)
        assert derive_onboarding_state(user) == STATE_TOTP_REQUIRED


def test_non_mandatory_roles_do_not_require_totp() -> None:
    for role in (Role.RECEPTION, Role.TECHNICIAN):
        user = _user(role, pending=False, totp=False)
        assert derive_onboarding_state(user) is None


def test_fully_onboarded_account_has_no_state() -> None:
    for role in (Role.OWNER, Role.MANAGER, Role.PATHOLOGIST):
        user = _user(role, pending=False, totp=True)
        assert derive_onboarding_state(user) is None


def test_pending_takes_precedence_over_totp() -> None:
    # A pending mandatory-TOTP role reports pending, not totp_required: it
    # cannot log in at all yet, so the TOTP gate never applies.
    user = _user(Role.OWNER, pending=True, totp=False)
    assert derive_onboarding_state(user) == STATE_ACTIVATION_PENDING
