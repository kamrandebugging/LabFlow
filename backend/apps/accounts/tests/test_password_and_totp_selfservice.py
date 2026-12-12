"""Tests for self-service password change and TOTP disable.

Temporary passwords have been removed; onboarding now uses one-time enrollment
credentials (covered by the enrollment suite). What remains here:
1. A signed-in user can change their own password; the new password works and
   ``must_change_password`` is never set (the flag is always false now).
2. Self-service TOTP disable requires the current password and clears the
   enrolled secret / backup codes.
"""

from typing import Any

import pytest
from django.contrib.auth.hashers import check_password, make_password
from django.test import Client
from django_tenants.utils import schema_context

from apps.accounts.models import Role, StaffUser


@pytest.fixture
def client_tenant_a(tenant_a: Any) -> Client:
    """HTTP client bound to tenant_a host."""
    return Client(HTTP_HOST="tenant-a.localhost")


@pytest.mark.django_db
@pytest.mark.tenancy
class TestPathologistMandatoryTotpGate:
    """Gap 1: Pathologist is a mandatory-TOTP role. Until TOTP is enrolled the
    per-request gate confines the session to onboarding/baseline routes."""

    def test_pathologist_without_totp_is_gated_off_business_routes(
        self, client_tenant_a: Client, tenant_a: Any
    ) -> None:
        from apps.accounts.auth_service import AuthService

        with schema_context(tenant_a.schema_name):
            patho = StaffUser.objects.create(
                email="patho_gate@labflow.local",
                password_hash=make_password("PathoPass123!"),
                role=Role.PATHOLOGIST,
                is_active=True,
                activation_pending=False,
                totp_enabled=False,
            )
            session = AuthService.create_session(
                user=patho, tenant_id=tenant_a.schema_name
            )
        access_token = session["access"]
        bearer = f"Bearer {access_token}"

        # A business route is refused with the onboarding code.
        blocked = client_tenant_a.get(
            "/api/v1/auth/sessions", HTTP_AUTHORIZATION=bearer
        )
        assert blocked.status_code == 403
        assert "totp" in str(blocked.json()).lower()

        # A baseline route (/auth/me) is still reachable so the client can
        # discover it must enrol TOTP.
        baseline = client_tenant_a.get("/api/v1/auth/me", HTTP_AUTHORIZATION=bearer)
        assert baseline.status_code == 200


@pytest.mark.django_db
@pytest.mark.tenancy
class TestPasswordChange:
    def test_signed_in_user_can_change_own_password(
        self,
        client_tenant_a: Client,
        tenant_a: Any,
    ) -> None:
        """A signed-in account changes its own password; the new one works."""
        with schema_context(tenant_a.schema_name):
            owner = StaffUser.objects.create(
                email="owner_change@labflow.local",
                password_hash=make_password("CurrentPass123!"),
                role=Role.OWNER,
                is_active=True,
                activation_pending=False,
                totp_enabled=True,
            )

        # Owner has TOTP enabled -> login returns a challenge, not a session.
        # Password change is reachable with a session, so mint one directly.
        from apps.accounts.auth_service import AuthService

        with schema_context(tenant_a.schema_name):
            session = AuthService.create_session(
                user=owner, tenant_id=tenant_a.schema_name
            )
        access_token = session["access"]
        assert session["user"]["must_change_password"] is False

        change_res = client_tenant_a.post(
            "/api/v1/auth/password/change",
            data={
                "current_password": "CurrentPass123!",
                "new_password": "BrandNewPassword456!",
            },
            content_type="application/json",
            HTTP_AUTHORIZATION=f"Bearer {access_token}",
        )
        assert change_res.status_code == 200

        with schema_context(tenant_a.schema_name):
            updated = StaffUser.objects.get(id=owner.id)
            assert check_password("BrandNewPassword456!", updated.password_hash)
            assert not check_password("CurrentPass123!", updated.password_hash)


@pytest.mark.django_db
@pytest.mark.tenancy
class TestTotpDisable:
    def test_disable_totp_requires_password_and_clears_secret(
        self,
        client_tenant_a: Client,
        tenant_a: Any,
    ) -> None:
        """Disable requires the correct password and strips TOTP material."""
        import pyotp
        from cryptography.fernet import Fernet
        from django.conf import settings

        raw_secret = pyotp.random_base32()
        fernet = Fernet(settings.LABFLOW_TOTP_ENCRYPTION_KEY.encode())
        encrypted_secret = fernet.encrypt(raw_secret.encode()).decode()

        with schema_context(tenant_a.schema_name):
            user = StaffUser.objects.create(
                email="selfserve@labflow.local",
                password_hash=make_password("SelfServePass123!"),
                role=Role.OWNER,
                is_active=True,
                totp_enabled=True,
                totp_secret_encrypted=encrypted_secret,
                totp_backup_codes_hash=[make_password("BACKUP-01")],
            )

        # Login -> TOTP challenge -> verify to obtain an access token.
        login_res = client_tenant_a.post(
            "/api/v1/auth/login",
            data={"email": user.email, "password": "SelfServePass123!"},
            content_type="application/json",
        )
        # Gap 9: the challenge token comes from the httpOnly cookie, never JSON.
        challenge_token = login_res.cookies["auth_challenge"].value

        client_tenant_a.cookies["auth_challenge"] = challenge_token
        verify_res = client_tenant_a.post(
            "/api/v1/auth/totp/verify",
            data={"code": pyotp.TOTP(raw_secret).now()},
            content_type="application/json",
        )
        access_token = verify_res.json()["access"]

        # Wrong password rejected.
        bad_res = client_tenant_a.post(
            "/api/v1/auth/totp/disable",
            data={"current_password": "WrongPassword123!"},
            content_type="application/json",
            HTTP_AUTHORIZATION=f"Bearer {access_token}",
        )
        assert bad_res.status_code == 401
        assert bad_res.json()["error"]["code"] == "invalid_credentials"

        # Correct password disables TOTP.
        ok_res = client_tenant_a.post(
            "/api/v1/auth/totp/disable",
            data={"current_password": "SelfServePass123!"},
            content_type="application/json",
            HTTP_AUTHORIZATION=f"Bearer {access_token}",
        )
        assert ok_res.status_code == 200

        with schema_context(tenant_a.schema_name):
            updated = StaffUser.objects.get(id=user.id)
            assert updated.totp_enabled is False
            assert updated.totp_secret_encrypted is None
            assert updated.totp_backup_codes_hash is None
