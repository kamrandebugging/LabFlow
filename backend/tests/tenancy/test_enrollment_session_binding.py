"""Enrollment session binding, second-factor safety and related account states."""

# mypy: disable-error-code="arg-type,no-untyped-def"
from __future__ import annotations

from typing import Any, cast

import pyotp
import pytest
from django.contrib.auth.hashers import check_password
from django.core import mail
from django.core.cache import cache
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django_tenants.utils import tenant_context
from rest_framework.test import APIClient

from apps.accounts.auth_service import AuthService
from apps.accounts.enrollment_service import (
    MAX_FAILED_ATTEMPTS,
    EnrollmentError,
    EnrollmentService,
)
from apps.accounts.models import (
    AuditLog,
    EnrollmentCredential,
    PasswordResetToken,
    Role,
    StaffUser,
)
from apps.accounts.token_service import TokenService
from tests.factories.staff_user import StaffUserFactory

CODE_URL = "/api/v1/auth/enroll/redeem-code"
LINK_URL = "/api/v1/auth/enroll/redeem-link"
SETPW_URL = "/api/v1/auth/enroll/set-password"
TOTP_URL = "/api/v1/auth/enroll/totp"
TOTP_CONFIRM_URL = "/api/v1/auth/enroll/totp/confirm"
COMPLETE_URL = "/api/v1/auth/enroll/complete"
LOGIN_URL = "/api/v1/auth/login"
VERIFY_URL = "/api/v1/auth/totp/verify"
RESET_URL = "/api/v1/auth/password-reset/request"
RESET_CONFIRM_URL = "/api/v1/auth/password-reset/confirm"
HOST = "tenant-a.localhost"
OLD_PASSWORD = "an-Old-Passphrase-9"
NEW_PASSWORD = "a-New-Passphrase-9"


@pytest.fixture(autouse=True)
def _clear_cache() -> Any:
    cache.clear()
    yield
    cache.clear()


def _user(tenant: Any, email: str, **kwargs: Any) -> StaffUser:
    options: dict[str, Any] = {"role": Role.RECEPTION, "totp_enabled": False}
    options.update(kwargs)
    with tenant_context(tenant):
        return cast(
            StaffUser,
            StaffUserFactory(email=email, password=OLD_PASSWORD, **options),
        )


def _issue(tenant: Any, user: StaffUser, kind: str = "code") -> str:
    with tenant_context(tenant):
        return EnrollmentService.issue(user, kind).secret


def _post(url: str, data: Any = None, session: str | None = None) -> Any:
    extra = {"HTTP_X_ENROLLMENT_SESSION": session} if session else {}
    return APIClient().post(url, data or {}, format="json", HTTP_HOST=HOST, **extra)


def _open_session(email: str, code: str) -> str:
    response = _post(CODE_URL, {"email": email, "code": code})
    assert response.status_code == 200, response.content
    return str(response.json()["enrollment_session"])


def _reload(tenant: Any, user: StaffUser) -> StaffUser:
    with tenant_context(tenant):
        return StaffUser.objects.get(id=user.id)


def _set_totp(tenant: Any, user: StaffUser) -> str:
    """Enrol a real authenticator on ``user`` and return its secret."""
    with tenant_context(tenant):
        secret, _uri = AuthService.enroll_totp(user)
        ok, _codes, err = AuthService.confirm_totp_enrollment(
            user, pyotp.TOTP(secret).now()
        )
        assert ok, err
    return secret


@pytest.mark.django_db
@pytest.mark.tenancy
class TestSecondFactor:
    def test_code_holder_cannot_replace_an_existing_authenticator(
        self, tenant_a: Any
    ) -> None:
        user = _user(tenant_a, "has2fa@a.test", role=Role.PATHOLOGIST)
        _set_totp(tenant_a, user)
        before = _reload(tenant_a, user).totp_secret_encrypted
        code = _issue(tenant_a, user)

        opened = _post(CODE_URL, {"email": user.email, "code": code})
        assert "totp" not in opened.json()["next"]
        session = opened.json()["enrollment_session"]

        enroll = _post(TOTP_URL, session=session)
        confirm = _post(TOTP_CONFIRM_URL, {"code": "000000"}, session)

        assert enroll.status_code == confirm.status_code == 409
        assert enroll.json()["error"]["code"] == "totp_already_enabled"
        assert _reload(tenant_a, user).totp_secret_encrypted == before

    def test_new_authenticator_is_saved_only_when_enrollment_completes(
        self, tenant_a: Any
    ) -> None:
        user = _user(
            tenant_a, "new2fa@a.test", role=Role.MANAGER, activation_pending=True
        )
        session = _open_session(user.email, _issue(tenant_a, user))
        _post(SETPW_URL, {"password": NEW_PASSWORD}, session)

        secret = _post(TOTP_URL, session=session).json()["secret"]
        assert _post(TOTP_URL, session=session).json()["secret"] == secret
        confirm = _post(TOTP_CONFIRM_URL, {"code": pyotp.TOTP(secret).now()}, session)

        assert confirm.status_code == 200
        assert len(confirm.json()["recovery_codes"]) == 10
        stored = _reload(tenant_a, user)
        assert stored.totp_enabled is False
        assert not stored.totp_secret_encrypted

        assert _post(COMPLETE_URL, session=session).status_code == 200
        stored = _reload(tenant_a, user)
        assert stored.totp_enabled is True
        assert stored.totp_secret_encrypted
        with tenant_context(tenant_a):
            assert AuditLog.objects.filter(
                action="auth.totp_enrolled", entity_id=user.id
            ).exists()

    def test_mandatory_role_cannot_complete_without_confirming_totp(
        self, tenant_a: Any
    ) -> None:
        user = _user(
            tenant_a, "skip2fa@a.test", role=Role.PATHOLOGIST, activation_pending=True
        )
        session = _open_session(user.email, _issue(tenant_a, user))
        _post(SETPW_URL, {"password": NEW_PASSWORD}, session)
        _post(TOTP_URL, session=session)

        done = _post(COMPLETE_URL, session=session)

        assert done.status_code == 400
        assert done.json()["error"]["code"] == "totp_required"


@pytest.mark.django_db
@pytest.mark.tenancy
class TestSessionIsBoundToItsCredential:
    def _assert_session_dead(self, tenant: Any, user: StaffUser, session: str) -> None:
        set_password = _post(SETPW_URL, {"password": NEW_PASSWORD}, session)
        complete = _post(COMPLETE_URL, session=session)
        assert set_password.status_code in (401, 403)
        assert complete.status_code in (401, 403)
        assert check_password(OLD_PASSWORD, _reload(tenant, user).password_hash)

    def test_reissue_ends_the_older_session(self, tenant_a: Any) -> None:
        user = _user(tenant_a, "reissue2@a.test")
        session = _open_session(user.email, _issue(tenant_a, user))
        _post(SETPW_URL, {"password": NEW_PASSWORD}, session)

        fresh = _issue(tenant_a, user)

        self._assert_session_dead(tenant_a, user, session)
        # The newer code is still intact for its real holder.
        _open_session(user.email, fresh)

    def test_completion_ends_other_sessions_of_the_same_code(
        self, tenant_a: Any
    ) -> None:
        user = _user(tenant_a, "twice@a.test")
        code = _issue(tenant_a, user)
        first, second = _open_session(user.email, code), _open_session(user.email, code)
        _post(SETPW_URL, {"password": NEW_PASSWORD}, first)
        assert _post(COMPLETE_URL, session=first).status_code == 200

        assert _post(TOTP_URL, session=second).status_code in (401, 403)

    def test_deactivation_ends_the_session_and_blocks_redemption(
        self, tenant_a: Any
    ) -> None:
        user = _user(tenant_a, "gone@a.test")
        code = _issue(tenant_a, user)
        session = _open_session(user.email, code)

        with tenant_context(tenant_a):
            StaffUser.objects.filter(id=user.id).update(is_active=False)

        self._assert_session_dead(tenant_a, user, session)
        again = _post(CODE_URL, {"email": user.email, "code": code})
        assert again.status_code == 400

    def test_session_never_outlives_the_credential(self, tenant_a: Any) -> None:
        user = _user(tenant_a, "short@a.test")
        opened = _post(
            CODE_URL, {"email": user.email, "code": _issue(tenant_a, user)}
        ).json()
        with tenant_context(tenant_a):
            credential = EnrollmentCredential.objects.get(staff_user_id=user.id)
        assert opened["expires_at"] <= int(credential.expires_at.timestamp())

    def test_completion_voids_outstanding_password_reset_links(
        self, tenant_a: Any
    ) -> None:
        user = _user(tenant_a, "oldlink@a.test")
        with tenant_context(tenant_a):
            TokenService.generate(user=user, purpose="password_reset")
        session = _open_session(user.email, _issue(tenant_a, user))
        _post(SETPW_URL, {"password": NEW_PASSWORD}, session)

        assert _post(COMPLETE_URL, session=session).status_code == 200

        with tenant_context(tenant_a):
            assert not PasswordResetToken.objects.filter(
                staff_user_id=user.id, used_at__isnull=True
            ).exists()

    def test_session_steps_are_throttled(self, tenant_a: Any) -> None:
        user = _user(tenant_a, "loop@a.test")
        session = _open_session(user.email, _issue(tenant_a, user))

        codes = [
            _post(SETPW_URL, {"password": "x"}, session).status_code for _ in range(31)
        ]

        assert codes[0] == 422
        assert codes[-1] == 429


@pytest.mark.django_db
@pytest.mark.tenancy
class TestAttemptBudget:
    def test_guesses_with_no_live_code_do_not_lock_the_account(
        self, tenant_a: Any
    ) -> None:
        user = _user(tenant_a, "nolive@a.test", activation_pending=True)
        with tenant_context(tenant_a):
            for _ in range(MAX_FAILED_ATTEMPTS + 1):
                with pytest.raises(EnrollmentError):
                    EnrollmentService.redeem_code(user.email, "ABCDE-FGHJK")
        assert _reload(tenant_a, user).enrollment_failed_attempts == 0

    def test_code_guesses_cannot_disable_an_emailed_link(self, tenant_a: Any) -> None:
        user = _user(tenant_a, "linked@a.test", activation_pending=True)
        link = _issue(tenant_a, user, "link")
        for _ in range(MAX_FAILED_ATTEMPTS + 1):
            _post(CODE_URL, {"email": user.email, "code": "ABCDE-FGHJK"})

        assert _post(LINK_URL, {"token": link}).status_code == 200

    def test_a_superseded_link_does_not_spend_the_budget(self, tenant_a: Any) -> None:
        user = _user(tenant_a, "stale@a.test", activation_pending=True)
        old = _issue(tenant_a, user, "link")
        fresh = _issue(tenant_a, user, "link")
        for _ in range(MAX_FAILED_ATTEMPTS + 1):
            assert _post(LINK_URL, {"token": old}).status_code == 400

        assert _post(LINK_URL, {"token": fresh}).status_code == 200

    def test_budget_is_read_from_the_database_not_a_stale_row(
        self, tenant_a: Any
    ) -> None:
        user = _user(tenant_a, "race@a.test", activation_pending=True)
        code = _issue(tenant_a, user)
        with tenant_context(tenant_a):
            stale = StaffUser.objects.get(id=user.id)
            StaffUser.objects.filter(id=user.id).update(
                enrollment_failed_attempts=MAX_FAILED_ATTEMPTS
            )
            with pytest.raises(EnrollmentError):
                EnrollmentService._redeem_against_account(
                    stale, code.replace("-", ""), kind="code"
                )

    def test_issuer_sees_the_locked_state(self, tenant_a: Any) -> None:
        user = _user(tenant_a, "seen@a.test", activation_pending=True)
        _issue(tenant_a, user)
        with tenant_context(tenant_a):
            StaffUser.objects.filter(id=user.id).update(
                enrollment_failed_attempts=MAX_FAILED_ATTEMPTS
            )
            rows = EnrollmentService.list_pending(StaffUser.objects.filter(id=user.id))
        assert rows[0]["locked"] is True

    def test_redemption_and_failures_are_audited(self, tenant_a: Any) -> None:
        user = _user(tenant_a, "audited@a.test", activation_pending=True)
        code = _issue(tenant_a, user)
        _post(CODE_URL, {"email": user.email, "code": "ABCDE-FGHJK"})
        _post(CODE_URL, {"email": user.email, "code": code})
        with tenant_context(tenant_a):
            actions = set(
                AuditLog.objects.filter(entity_id=user.id).values_list(
                    "action", flat=True
                )
            )
        assert {"auth.enrollment_failed", "auth.enrollment_redeemed"} <= actions


@pytest.mark.django_db
@pytest.mark.tenancy
class TestPendingAccountPasswordReset:
    def test_pending_account_gets_no_reset_link(self, tenant_a: Any) -> None:
        user = _user(tenant_a, "pend@a.test", activation_pending=True)

        response = _post(RESET_URL, {"email": user.email})

        assert response.status_code == 202
        assert mail.outbox == []

    def test_older_reset_link_is_refused_once_pending(self, tenant_a: Any) -> None:
        user = _user(tenant_a, "pend2@a.test")
        with tenant_context(tenant_a):
            token = TokenService.generate(user=user, purpose="password_reset")
            StaffUser.objects.filter(id=user.id).update(activation_pending=True)

        response = _post(
            RESET_CONFIRM_URL, {"token": token, "new_password": NEW_PASSWORD}
        )

        assert response.status_code == 400
        assert response.json()["error"]["code"] == "invalid_reset_token"


@pytest.mark.django_db
@pytest.mark.tenancy
class TestLoginChallengeAfterRevoke:
    def _challenge(self, tenant: Any, email: str) -> tuple[APIClient, str, StaffUser]:
        user = _user(tenant, email, role=Role.PATHOLOGIST)
        secret = _set_totp(tenant, user)
        client = APIClient()
        login = client.post(
            LOGIN_URL,
            {"email": email, "password": OLD_PASSWORD},
            format="json",
            HTTP_HOST=HOST,
        )
        assert login.status_code == 200, login.content
        return client, secret, user

    def test_revoke_all_cancels_a_pending_challenge(self, tenant_a: Any) -> None:
        client, secret, user = self._challenge(tenant_a, "chal@a.test")
        with tenant_context(tenant_a):
            AuthService.revoke_all_sessions(
                staff_user_id=user.id, tenant_id=tenant_a.schema_name
            )

        verify = client.post(
            VERIFY_URL,
            {"code": pyotp.TOTP(secret).now()},
            format="json",
            HTTP_HOST=HOST,
        )

        assert verify.status_code != 200
        assert "access" not in verify.json()

    def test_challenge_is_refused_for_a_pending_account(self, tenant_a: Any) -> None:
        client, secret, user = self._challenge(tenant_a, "chal2@a.test")
        with tenant_context(tenant_a):
            StaffUser.objects.filter(id=user.id).update(activation_pending=True)

        verify = client.post(
            VERIFY_URL,
            {"code": pyotp.TOTP(secret).now()},
            format="json",
            HTTP_HOST=HOST,
        )

        assert verify.status_code != 200


@pytest.mark.django_db
@pytest.mark.tenancy
class TestLockOrder:
    def test_reset_confirm_locks_the_account_before_the_token(
        self, tenant_a: Any
    ) -> None:
        user = _user(tenant_a, "order@a.test")
        with tenant_context(tenant_a):
            token = TokenService.generate(user=user, purpose="password_reset")

        with CaptureQueriesContext(connection) as queries:
            response = _post(
                RESET_CONFIRM_URL, {"token": token, "new_password": NEW_PASSWORD}
            )

        assert response.status_code == 200, response.content
        locks = [q["sql"] for q in queries if "FOR UPDATE" in q["sql"]]
        assert 'FROM "staff_user"' in locks[0]

    def test_unknown_email_does_the_same_locked_lookup(self, tenant_a: Any) -> None:
        with CaptureQueriesContext(connection) as queries:
            _post(CODE_URL, {"email": "nobody@a.test", "code": "ABCDE-FGHJK"})

        assert any("FOR UPDATE" in q["sql"] for q in queries)
