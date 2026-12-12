"""Single source of truth for an account's onboarding state (gap 8).

After the move off temporary passwords, onboarding means exactly one of:

- ``activation_pending`` — the account has not yet redeemed its enrollment
  credential and set its own password; it cannot log in.
- ``totp_enrollment_required`` — the account is active but a role that
  mandates TOTP has not enrolled one yet.

It never means "temporary password". Login, TOTP-verify, refresh, the
per-request gate and ``/auth/me`` all derive the state from live database
fields through this one function, so they can never drift apart.
"""

from __future__ import annotations

from apps.accounts.models import Role, StaffUser

# Roles for which TOTP enrolment is mandatory before any business route works.
# Owner and Manager were already enforced; Pathologist is added by gap 1 so
# this set matches ``auth_service.MANDATORY_TOTP_ROLES`` exactly.
MANDATORY_TOTP_ROLES = frozenset({Role.OWNER, Role.MANAGER, Role.PATHOLOGIST})

STATE_ACTIVATION_PENDING = "activation_pending"
STATE_TOTP_REQUIRED = "totp_enrollment_required"


def derive_onboarding_state(user: StaffUser) -> str | None:
    """Return the account's onboarding state, or None when fully onboarded."""
    if getattr(user, "activation_pending", False):
        return STATE_ACTIVATION_PENDING
    if user.role in MANDATORY_TOTP_ROLES and not user.totp_enabled:
        return STATE_TOTP_REQUIRED
    return None
