"""Operator invitations, disabling, Owner recovery mail and export secrets."""

from typing import Any, cast
from unittest.mock import patch

import pytest
from django.core import mail
from django.core.cache import cache
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django_tenants.utils import tenant_context
from rest_framework.test import APIClient

from apps.accounts.models import EnrollmentCredential, Role, StaffUser
from apps.core.models import PlatformAudit, PlatformUser, PlatformUserInvitation
from apps.platform.platform_jwt import platform_mint_access_token
from apps.platform.provisioning import create_tenant_owner_activation
from apps.platform.tasks import _is_secret_column
from tests.factories.core import PlatformUserFactory
from tests.factories.staff_user import StaffUserFactory

HOST = "localhost"
INVITE_URL = "/api/v1/platform/users/invite"
ENROLL_URL = "/api/v1/platform/users/enroll"
STRONG = "N3wOperator!passphrase"


@pytest.fixture(autouse=True)
def _clear_cache() -> Any:
    cache.clear()
    yield
    cache.clear()


def _admin() -> APIClient:
    user = PlatformUserFactory(totp_enabled=True)
    token, _jti, _exp = platform_mint_access_token(user.id, "super_admin")
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
    return client


def _invite(client: APIClient, email: str) -> Any:
    return client.post(
        INVITE_URL,
        data={"email": email, "role": "super_admin"},
        format="json",
        HTTP_HOST=HOST,
    )


def _token() -> str:
    return str(mail.outbox[-1].body).split("#", 1)[1].split()[0]


def _enroll(token: str, password: str = STRONG) -> Any:
    return APIClient().post(
        ENROLL_URL,
        data={"token": token, "password": password},
        format="json",
        HTTP_HOST=HOST,
    )


def _disable(client: APIClient, user_id: Any) -> Any:
    return client.post(
        f"/api/v1/platform/users/{user_id}/disable",
        data={},
        format="json",
        HTTP_HOST=HOST,
    )


@pytest.mark.django_db
def test_disabling_a_pending_operator_cancels_the_invitation() -> None:
    admin = _admin()
    _invite(admin, "wrong.address@labflow.app")
    token = _token()
    operator = PlatformUser.objects.get(email="wrong.address@labflow.app")

    assert _disable(admin, operator.id).status_code == 200

    assert _enroll(token).status_code == 400
    operator.refresh_from_db()
    assert operator.is_active is False
    assert PlatformUserInvitation.objects.get(email=operator.email).status == "revoked"


@pytest.mark.django_db
@pytest.mark.parametrize("is_active", [True, False])
def test_an_activated_operator_cannot_be_reinvited(is_active: bool) -> None:
    existing = PlatformUserFactory(totp_enabled=False, is_active=is_active)

    response = _invite(_admin(), str(existing.email))

    assert response.status_code == 409
    assert response.json()["code"] == "account_exists"
    assert mail.outbox == []


@pytest.mark.django_db
def test_invite_redemption_enforces_the_password_policy() -> None:
    email = "policy.operator@labflow.app"
    _invite(_admin(), email)

    weak = _enroll(_token(), password=email)

    assert weak.status_code == 422
    assert PlatformUser.objects.get(email=email).is_active is False
    assert _enroll(_token()).status_code == 200


@pytest.mark.django_db
def test_invite_link_has_a_host_without_a_frontend_url(settings: Any) -> None:
    settings.FRONTEND_BASE_URL = ""
    settings.PLATFORM_BASE_DOMAIN = "labflow.example"

    _invite(_admin(), "host.operator@labflow.app")

    assert "https://labflow.example/platform-enroll#" in str(mail.outbox[-1].body)


@pytest.mark.django_db
@pytest.mark.tenancy
@pytest.mark.parametrize("delivers", [True, False])
def test_owner_recovery_reports_whether_the_mail_was_sent(
    tenant_a: Any, delivers: bool
) -> None:
    with tenant_context(tenant_a):
        cast(
            StaffUser,
            StaffUserFactory(
                role=Role.OWNER, branch=None, email="boss@a.test", totp_enabled=True
            ),
        )
    url = f"/api/v1/platform/tenants/{tenant_a.id}/owner/temp-password"
    client = _admin()

    def _send(*args: Any, **kwargs: Any) -> int:
        if not delivers:
            raise OSError("relay down")
        return 1

    with (
        patch("apps.platform.provisioning.send_mail", side_effect=_send),
        patch("apps.platform.views_admin._require_totp", return_value=None),
    ):
        response = client.post(url, data={}, format="json", HTTP_HOST=HOST)

    assert response.status_code == 200, response.content
    assert response.json()["email_sent"] is delivers


def test_enrollment_verifier_is_never_exported() -> None:
    assert _is_secret_column("verifier_hash")


@pytest.mark.django_db
def test_disable_locks_invitation_first_and_leaves_the_password_alone() -> None:
    admin = _admin()
    _invite(admin, "order.operator@labflow.app")
    operator = PlatformUser.objects.get(email="order.operator@labflow.app")

    with CaptureQueriesContext(connection) as queries:
        assert _disable(admin, operator.id).status_code == 200

    updates = [q["sql"] for q in queries if q["sql"].startswith("UPDATE")]
    invitation = next(i for i, s in enumerate(updates) if "invitation" in s)
    account = next(
        i for i, s in enumerate(updates) if s.startswith('UPDATE "platform_user" ')
    )
    assert invitation < account
    assert "password_hash" not in updates[account]


@pytest.mark.django_db
def test_password_policy_runs_before_any_row_lock() -> None:
    _invite(_admin(), "slowpolicy.operator@labflow.app")
    token = _token()

    with (
        CaptureQueriesContext(connection) as queries,
        patch(
            "apps.platform.views_users.validate_platform_password",
            side_effect=lambda *a: (
                not any("FOR UPDATE" in q["sql"] for q in queries),
                "locked",
                "policy ran under a row lock",
            ),
        ),
    ):
        response = _enroll(token)

    assert response.status_code == 200, response.content


@pytest.mark.django_db
@pytest.mark.tenancy
def test_failed_provisioning_mail_retires_the_link_and_is_recorded(
    tenant_a: Any,
) -> None:
    with patch("apps.platform.provisioning.send_mail", side_effect=OSError("down")):
        owner, _secret = create_tenant_owner_activation(
            tenant_a, owner_email="unsent@a.test"
        )

    with tenant_context(tenant_a):
        assert not EnrollmentCredential.objects.filter(
            staff_user=owner, used_at__isnull=True, superseded_at__isnull=True
        ).exists()
    assert PlatformAudit.objects.filter(
        action="tenant.owner_activation_email_failed", entity_id=tenant_a.id
    ).exists()


@pytest.mark.django_db
@pytest.mark.tenancy
def test_owner_two_factor_reset_ends_sessions_and_half_logins(tenant_a: Any) -> None:
    with tenant_context(tenant_a):
        owner = cast(
            StaffUser,
            StaffUserFactory(
                role=Role.OWNER, branch=None, email="mfa@a.test", totp_enabled=True
            ),
        )
    url = f"/api/v1/platform/tenants/{tenant_a.id}/owner/reset-2fa"

    with (
        patch("apps.platform.views_admin._require_totp", return_value=None),
        patch("apps.accounts.auth_service.AuthService.revoke_all_sessions") as revoke,
    ):
        response = _admin().post(url, data={}, format="json", HTTP_HOST=HOST)

    assert response.status_code == 200, response.content
    assert revoke.call_args.kwargs["staff_user_id"] == owner.id
    assert revoke.call_args.kwargs["tenant_id"] == tenant_a.schema_name
