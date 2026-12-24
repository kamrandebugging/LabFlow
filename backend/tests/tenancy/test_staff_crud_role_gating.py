"""Staff CRUD, role gating and onboarding-attack tests (D1–D5, S1–S16).

Covers the privilege boundary directly against the real tenant schemas:
- Owner-only staff CRUD (create/list/detail/edit/deactivate/reactivate/reset)
- Platform role enablement re-checked server-side on create AND edit
- Cross-tenant 404, cross-branch 404, branch-in-tenant validation
- Plan seat limits (D-E counts every StaffUser row including the Owner)
- Owner immutability (S14)
- Immediate session revocation on deactivate/reset (S12)
- Limited login sessions: temp password and TOTP enrolment cannot be skipped
  by calling a business endpoint with the issued token (S6/S7)
- Platform D-D: a role with active staff cannot be disabled
"""

# mypy: disable-error-code="arg-type"
from __future__ import annotations

import uuid
from typing import Any, cast

import pyotp
import pytest
from django.contrib.auth.hashers import is_password_usable, make_password
from django.core.cache import cache
from django_tenants.utils import tenant_context
from rest_framework.test import APIClient

from apps.accounts.auth_service import AuthService
from apps.accounts.models import (
    AuditLog,
    EnrollmentCredential,
    Role,
    StaffBranch,
    StaffUser,
)
from apps.core.models import PlatformAudit, Subscription
from apps.platform.platform_jwt import platform_mint_access_token
from tests.factories.branch import BranchFactory
from tests.factories.core import PlatformUserFactory
from tests.factories.staff_user import StaffUserFactory

STAFF_URL = "/api/v1/staff"


@pytest.fixture(autouse=True)
def _clear_cache() -> Any:
    cache.clear()
    yield
    cache.clear()


def _headers(user: StaffUser, tenant_id: str = "tenant_a") -> dict[str, str]:
    session = AuthService.create_session(user=user, tenant_id=tenant_id)
    return {"HTTP_AUTHORIZATION": f"Bearer {session['access']}"}


def _session(user: StaffUser, tenant_id: str = "tenant_a") -> str:
    return cast(
        str, AuthService.create_session(user=user, tenant_id=tenant_id)["access"]
    )


def _client() -> APIClient:
    return APIClient()


@pytest.fixture
def owner(tenant_a: Any) -> StaffUser:
    tenant_a.enabled_roles = ["owner", "reception", "technician"]
    tenant_a.save(update_fields=["enabled_roles", "updated_at"])
    with tenant_context(tenant_a):
        return cast(
            StaffUser,
            StaffUserFactory(
                role=Role.OWNER,
                branch=None,
                email="owner@staffcrud.test",
                display_name="Ayesha Owner",
                totp_enabled=True,
            ),
        )


@pytest.fixture
def branch(tenant_a: Any) -> Any:
    with tenant_context(tenant_a):
        return BranchFactory(code="SC1", name="Staff CRUD Branch")


@pytest.fixture
def reception(tenant_a: Any, branch: Any) -> StaffUser:
    with tenant_context(tenant_a):
        user = cast(
            StaffUser,
            StaffUserFactory(
                role=Role.RECEPTION,
                branch=branch,
                email="reception@staffcrud.test",
                display_name="Sana Reception",
            ),
        )
        StaffBranch.objects.create(staff_user=user, branch=branch, is_primary=True)
        return user


def _create_payload(branch_id: str | uuid.UUID, **overrides: Any) -> dict[str, Any]:
    data: dict[str, Any] = {
        "display_name": "Usman Technician",
        "email": "usman@staffcrud.test",
        "role": "technician",
        "branch_id": str(branch_id),
    }
    data.update(overrides)
    return data


def _activate(tenant: Any, email: str, password: str = "New-Passw0rd-9x") -> str:
    """Mark a pending account active with a known password, as a completed
    enrollment would. Used by tests whose subject is not the credential flow;
    the full redeem/set-password/complete API path is covered by the
    enrollment suite and by ``_enroll_code_via_api`` below."""
    with tenant_context(tenant):
        u = StaffUser.objects.get(email=email)
        u.password_hash = make_password(password)
        u.activation_pending = False
        u.enrollment_failed_attempts = 0
        u.save(
            update_fields=[
                "password_hash",
                "activation_pending",
                "enrollment_failed_attempts",
                "updated_at",
            ]
        )
    return password


def _enroll_code_via_api(
    client: APIClient,
    email: str,
    code: str,
    password: str = "New-Passw0rd-9x",
    host: str = "tenant-a.localhost",
) -> Any:
    """Redeem a typed enrollment code and set a password through the public
    enrollment API (non-mandatory-TOTP roles only). Returns the final
    completion response."""
    opened = client.post(
        "/api/v1/auth/enroll/redeem-code",
        {"email": email, "code": code},
        format="json",
        HTTP_HOST=host,
    )
    token = opened.json()["enrollment_session"]
    client.post(
        "/api/v1/auth/enroll/set-password",
        {"password": password},
        format="json",
        HTTP_HOST=host,
        HTTP_X_ENROLLMENT_SESSION=token,
    )
    return client.post(
        "/api/v1/auth/enroll/complete",
        {},
        format="json",
        HTTP_HOST=host,
        HTTP_X_ENROLLMENT_SESSION=token,
    )


@pytest.mark.django_db
@pytest.mark.tenancy
class TestStaffCrud:
    def test_owner_creates_staff_with_enrollment_code_and_audit(
        self, owner: StaffUser, branch: Any
    ) -> None:
        response = _client().post(
            STAFF_URL,
            data=_create_payload(branch.id),
            format="json",
            **{"HTTP_HOST": "tenant-a.localhost", **_headers(owner)},
        )

        assert response.status_code == 201
        body = response.json()
        # New account is pending and gets a one-time enrollment code (shown
        # once). There is no temporary password.
        assert body["enrollment_code"]
        assert body["enrollment_kind"] == "code"
        assert body["activation_pending"] is True
        assert "temp_password" not in body
        assert "password_is_temporary" not in body
        assert body["staff"]["display_name"] == "Usman Technician"
        assert body["staff"]["email"] == "usman@staffcrud.test"
        assert body["staff"]["role"] == "technician"
        assert body["staff"]["totp_status"] == "disabled"
        assert body["staff"]["branch"]["id"] == str(branch.id)

        staff = StaffUser.objects.get(email="usman@staffcrud.test")
        assert staff.activation_pending is True
        assert not is_password_usable(staff.password_hash)
        assert staff.created_by_id == owner.id
        assert staff.branch_id == branch.id
        assert StaffBranch.objects.filter(
            staff_user=staff, branch=branch, is_primary=True
        ).exists()
        assert AuditLog.objects.filter(
            action="staff.created", entity_id=staff.id
        ).exists()
        # S11: no credential material in the response.
        assert "password_hash" not in body["staff"]
        assert "totp_secret_encrypted" not in body["staff"]

    def test_non_owner_cannot_create_or_list(
        self, reception: StaffUser, branch: Any
    ) -> None:
        client = _client()
        create = client.post(
            STAFF_URL,
            data=_create_payload(branch.id),
            format="json",
            **{"HTTP_HOST": "tenant-a.localhost", **_headers(reception)},
        )
        assert create.status_code == 403

        listing = client.get(
            STAFF_URL,
            **{"HTTP_HOST": "tenant-a.localhost", **_headers(reception)},
        )
        assert listing.status_code == 403

    def test_anonymous_staff_route_is_401(self, tenant_a: Any) -> None:
        response = _client().get(STAFF_URL, HTTP_HOST="tenant-a.localhost")
        assert response.status_code == 401

    def test_disabled_role_is_rejected_even_with_forged_body(
        self, owner: StaffUser, branch: Any
    ) -> None:
        response = _client().post(
            STAFF_URL,
            data=_create_payload(branch.id, role="pathologist"),
            format="json",
            **{"HTTP_HOST": "tenant-a.localhost", **_headers(owner)},
        )
        assert response.status_code == 422
        assert response.json()["error"]["code"] == "role_not_enabled"

    def test_unknown_and_privileged_body_fields_are_rejected(
        self, owner: StaffUser, branch: Any
    ) -> None:
        client = _client()
        for extra in (
            {"tenant_id": str(uuid.uuid4())},
            {"is_owner": True},
            {"enabled_roles": ["pathologist"]},
        ):
            response = client.post(
                STAFF_URL,
                data=_create_payload(branch.id, **extra),
                format="json",
                **{"HTTP_HOST": "tenant-a.localhost", **_headers(owner)},
            )
            assert response.status_code == 422
            assert response.json()["error"]["code"] == "validation_error"
            assert response.json()["error"]["details"]["unknown_fields"]

    def test_cross_tenant_branch_is_rejected(
        self, owner: StaffUser, tenant_b: Any
    ) -> None:
        with tenant_context(tenant_b):
            foreign_branch = BranchFactory(code="FB1", name="Foreign")

        response = _client().post(
            STAFF_URL,
            data=_create_payload(foreign_branch.id),
            format="json",
            **{"HTTP_HOST": "tenant-a.localhost", **_headers(owner)},
        )
        assert response.status_code == 422
        assert response.json()["error"]["code"] == "branch_not_in_tenant"

    def test_case_insensitive_duplicate_email_is_409(
        self, owner: StaffUser, branch: Any
    ) -> None:
        client = _client()
        first = client.post(
            STAFF_URL,
            data=_create_payload(branch.id, email="dup@staffcrud.test"),
            format="json",
            **{"HTTP_HOST": "tenant-a.localhost", **_headers(owner)},
        )
        assert first.status_code == 201
        second = client.post(
            STAFF_URL,
            data=_create_payload(
                branch.id, email="DUP@staffcrud.test", display_name="Other"
            ),
            format="json",
            **{"HTTP_HOST": "tenant-a.localhost", **_headers(owner)},
        )
        assert second.status_code == 409
        assert second.json()["error"]["code"] == "email_exists"

    def test_list_excludes_owner_and_returns_enabled_roles(
        self, owner: StaffUser, reception: StaffUser
    ) -> None:
        response = _client().get(
            STAFF_URL,
            **{"HTTP_HOST": "tenant-a.localhost", **_headers(owner)},
        )
        assert response.status_code == 200
        body = response.json()
        assert body["owner"]["id"] == str(owner.id)
        assert all(row["role"] != "owner" for row in body["results"])
        roles = {row["role"] for row in body["enabled_roles"]}
        assert roles == {"reception", "technician"}
        assert all("password_hash" not in row for row in body["results"])

    def test_edit_to_disabled_role_rejected_then_enabled_role_allowed(
        self, owner: StaffUser, tenant_a: Any, branch: Any
    ) -> None:
        client = _client()
        created = client.post(
            STAFF_URL,
            data=_create_payload(branch.id),
            format="json",
            **{"HTTP_HOST": "tenant-a.localhost", **_headers(owner)},
        ).json()
        staff_id = created["staff"]["id"]

        denied = client.patch(
            f"{STAFF_URL}/{staff_id}",
            data={"role": "manager"},
            format="json",
            **{"HTTP_HOST": "tenant-a.localhost", **_headers(owner)},
        )
        assert denied.status_code == 422
        assert denied.json()["error"]["code"] == "role_not_enabled"

        tenant_a.enabled_roles = ["owner", "reception", "technician", "manager"]
        tenant_a.save(update_fields=["enabled_roles", "updated_at"])
        allowed = client.patch(
            f"{STAFF_URL}/{staff_id}",
            data={"role": "manager", "display_name": "Now Manager"},
            format="json",
            **{"HTTP_HOST": "tenant-a.localhost", **_headers(owner)},
        )
        assert allowed.status_code == 200
        assert allowed.json()["role"] == "manager"
        assert AuditLog.objects.filter(
            action="staff.updated", entity_id=uuid.UUID(staff_id)
        ).exists()

    def test_owner_record_is_readable_but_immutable(self, owner: StaffUser) -> None:
        client = _client()
        headers = {
            "HTTP_HOST": "tenant-a.localhost",
            **_headers(owner),
        }
        read = client.get(f"{STAFF_URL}/{owner.id}", **headers)
        assert read.status_code == 200
        assert read.json()["is_owner"] is True

        for method, path, data in (
            ("patch", f"{STAFF_URL}/{owner.id}", {"display_name": "Hacked"}),
            ("post", f"{STAFF_URL}/{owner.id}/deactivate", {}),
            ("post", f"{STAFF_URL}/{owner.id}/reset-password", {}),
        ):
            response = getattr(client, method)(
                path, data=data, format="json", **headers
            )
            assert response.status_code == 403
            assert response.json()["error"]["code"] == "owner_immutable"

    def test_cross_tenant_staff_id_is_404(
        self, owner: StaffUser, tenant_b: Any
    ) -> None:
        with tenant_context(tenant_b):
            branch = BranchFactory(code="TB1", name="Tenant B Branch")
            foreign = StaffUserFactory(
                role=Role.TECHNICIAN,
                branch=branch,
                email="foreign@tenantb.test",
            )

        response = _client().get(
            f"{STAFF_URL}/{foreign.id}",
            **{"HTTP_HOST": "tenant-a.localhost", **_headers(owner)},
        )
        assert response.status_code == 404

    def test_deactivate_revokes_session_and_reactivate_restores_login(
        self, owner: StaffUser, tenant_a: Any, branch: Any
    ) -> None:
        client = _client()
        created = client.post(
            STAFF_URL,
            data=_create_payload(
                branch.id,
                email="lifecycle@staffcrud.test",
            ),
            format="json",
            **{"HTTP_HOST": "tenant-a.localhost", **_headers(owner)},
        ).json()
        staff_id = created["staff"]["id"]
        # New accounts are pending; activate it so login can be exercised.
        password = _activate(tenant_a, "lifecycle@staffcrud.test")

        with tenant_context(tenant_a):
            staff = StaffUser.objects.get(pk=staff_id)
            live_token = _session(staff)

        deactivated = client.post(
            f"{STAFF_URL}/{staff_id}/deactivate",
            data={},
            format="json",
            **{"HTTP_HOST": "tenant-a.localhost", **_headers(owner)},
        )
        assert deactivated.status_code == 200
        assert deactivated.json()["status"] == "deactivated"

        # The old access token is dead immediately (revocation marker).
        blocked = client.get(
            "/api/v1/branches",
            **{
                "HTTP_HOST": "tenant-a.localhost",
                "HTTP_AUTHORIZATION": f"Bearer {live_token}",
            },
        )
        assert blocked.status_code == 401

        reactivated = client.post(
            f"{STAFF_URL}/{staff_id}/reactivate",
            data={},
            format="json",
            **{"HTTP_HOST": "tenant-a.localhost", **_headers(owner)},
        )
        assert reactivated.status_code == 200
        assert reactivated.json()["status"] == "active"

        login = client.post(
            "/api/v1/auth/login",
            data={"email": "lifecycle@staffcrud.test", "password": password},
            format="json",
            HTTP_HOST="tenant-a.localhost",
        )
        assert login.status_code == 200
        # Temp passwords are gone; an activated account is not forced to change.
        assert login.json()["user"]["must_change_password"] is False

    def test_reset_password_locks_out_until_the_code_is_redeemed(
        self, owner: StaffUser, tenant_a: Any, branch: Any
    ) -> None:
        # Issuing a reset credential disables the current password at once;
        # the holder sets a new one by redeeming the code.
        client = _client()
        created = client.post(
            STAFF_URL,
            data=_create_payload(branch.id, email="reset@staffcrud.test"),
            format="json",
            **{"HTTP_HOST": "tenant-a.localhost", **_headers(owner)},
        ).json()
        staff_id = created["staff"]["id"]
        old_password = _activate(tenant_a, "reset@staffcrud.test")

        reset = client.post(
            f"{STAFF_URL}/{staff_id}/reset-password",
            data={},
            format="json",
            **{"HTTP_HOST": "tenant-a.localhost", **_headers(owner)},
        )
        assert reset.status_code == 200
        body = reset.json()
        assert body["enrollment_kind"] == "code"
        code = body["enrollment_code"]
        assert "temp_password" not in body

        # The current password stopped working when the code was issued.
        no_longer_valid = client.post(
            "/api/v1/auth/login",
            data={"email": "reset@staffcrud.test", "password": old_password},
            format="json",
            HTTP_HOST="tenant-a.localhost",
        )
        assert no_longer_valid.status_code == 401

        # Redeeming the code and completing enrollment sets a new password.
        new_password = "Rotated-Passw0rd-7z"
        done = _enroll_code_via_api(
            client, "reset@staffcrud.test", code, password=new_password
        )
        assert done.status_code == 200

        old_login = client.post(
            "/api/v1/auth/login",
            data={"email": "reset@staffcrud.test", "password": old_password},
            format="json",
            HTTP_HOST="tenant-a.localhost",
        )
        assert old_login.status_code == 401

        new_login = client.post(
            "/api/v1/auth/login",
            data={"email": "reset@staffcrud.test", "password": new_password},
            format="json",
            HTTP_HOST="tenant-a.localhost",
        )
        assert new_login.status_code == 200
        assert new_login.json()["user"]["must_change_password"] is False

    def test_second_owner_is_rejected(self, owner: StaffUser, branch: Any) -> None:
        response = _client().post(
            STAFF_URL,
            data=_create_payload(branch.id, role="owner"),
            format="json",
            **{"HTTP_HOST": "tenant-a.localhost", **_headers(owner)},
        )
        assert response.status_code == 422
        assert response.json()["error"]["code"] == "validation_error"

    def test_staff_cannot_use_any_staff_mutation(
        self, owner: StaffUser, reception: StaffUser
    ) -> None:
        client = _client()
        headers = {"HTTP_HOST": "tenant-a.localhost", **_headers(reception)}
        for method, path, data in (
            ("patch", f"{STAFF_URL}/{owner.id}", {"display_name": "x"}),
            ("post", f"{STAFF_URL}/{owner.id}/deactivate", {}),
            ("post", f"{STAFF_URL}/{owner.id}/reactivate", {}),
            ("post", f"{STAFF_URL}/{owner.id}/reset-password", {}),
            ("get", f"{STAFF_URL}/{owner.id}", None),
        ):
            if method == "get":
                response = client.get(path, **headers)
            else:
                response = getattr(client, method)(
                    path, data=data, format="json", **headers
                )
            assert response.status_code == 403

    def test_rename_preserves_multi_branch_assignments(
        self, owner: StaffUser, tenant_a: Any, branch: Any
    ) -> None:
        with tenant_context(tenant_a):
            second = BranchFactory(code="SC2", name="Second Staff Branch")
            manager = StaffUserFactory(
                role=Role.MANAGER,
                branch=branch,
                email="multi@staffcrud.test",
                display_name="Multi Branch",
            )
            StaffBranch.objects.create(
                staff_user=manager, branch=branch, is_primary=True
            )
            StaffBranch.objects.create(staff_user=manager, branch=second)

        response = _client().patch(
            f"{STAFF_URL}/{manager.id}",
            data={"display_name": "Renamed Manager"},
            format="json",
            **{"HTTP_HOST": "tenant-a.localhost", **_headers(owner)},
        )
        assert response.status_code == 200
        with tenant_context(tenant_a):
            assert StaffBranch.objects.filter(staff_user_id=manager.id).count() == 2

    def test_cursor_pagination_returns_every_row_once(
        self, owner: StaffUser, branch: Any
    ) -> None:
        client = _client()
        for index in range(3):
            created = client.post(
                STAFF_URL,
                data=_create_payload(branch.id, email=f"page{index}@staffcrud.test"),
                format="json",
                **{"HTTP_HOST": "tenant-a.localhost", **_headers(owner)},
            )
            assert created.status_code == 201

        seen: list[str] = []
        cursor: str | None = None
        for _ in range(5):
            query = f"?limit=1{f'&cursor={cursor}' if cursor else ''}"
            response = client.get(
                f"{STAFF_URL}{query}",
                **{"HTTP_HOST": "tenant-a.localhost", **_headers(owner)},
            )
            body = response.json()
            seen.extend(row["id"] for row in body["results"])
            cursor = body["next_cursor"]
            if not cursor:
                break
        assert len(seen) == 3
        assert len(set(seen)) == 3

    def test_staff_limit_counts_owner_and_blocks_next_create(
        self, owner: StaffUser, tenant_a: Any, branch: Any
    ) -> None:
        plan = Subscription.objects.get(
            tenant=tenant_a, status=Subscription.Status.ACTIVE
        ).plan
        plan.max_staff = 2  # Owner + one staff member
        plan.save(update_fields=["max_staff"])

        client = _client()
        first = client.post(
            STAFF_URL,
            data=_create_payload(branch.id, email="seat1@staffcrud.test"),
            format="json",
            **{"HTTP_HOST": "tenant-a.localhost", **_headers(owner)},
        )
        assert first.status_code == 201

        second = client.post(
            STAFF_URL,
            data=_create_payload(branch.id, email="seat2@staffcrud.test"),
            format="json",
            **{"HTTP_HOST": "tenant-a.localhost", **_headers(owner)},
        )
        assert second.status_code == 422
        body = second.json()["error"]
        assert body["code"] == "staff_limit_reached"
        assert body["details"]["limit"] == 2


@pytest.mark.django_db
@pytest.mark.tenancy
class TestOnboardingCannotBeBypassed:
    def test_pending_account_cannot_log_in(self, tenant_a: Any) -> None:
        # Temporary passwords are gone. A pending account (awaiting enrollment)
        # has an unusable password and must never be able to authenticate — it
        # redeems a one-time enrollment credential instead. This is the
        # onboarding-cannot-be-bypassed guarantee at the login boundary.
        with tenant_context(tenant_a):
            pending = StaffUserFactory(
                role=Role.RECEPTION,
                branch=BranchFactory(code="TP1", name="Temp Branch"),
                email="pending@staffcrud.test",
                display_name="Pending Reception",
                password_hash=make_password(None),
                activation_pending=True,
                totp_enabled=False,
            )

        client = _client()
        login = client.post(
            "/api/v1/auth/login",
            data={"email": pending.email, "password": "anything-at-all"},
            format="json",
            HTTP_HOST="tenant-a.localhost",
        )
        assert login.status_code == 401
        assert login.json()["error"]["code"] == "invalid_credentials"

    def test_mandatory_role_disabling_totp_revokes_session(self, tenant_a: Any) -> None:
        with tenant_context(tenant_a):
            owner = StaffUserFactory(
                role=Role.OWNER,
                branch=None,
                email="disabletotp@staffcrud.test",
                display_name="TOTP Owner",
                password_hash=make_password("OwnerPassword123!"),
                totp_enabled=True,
            )
            token = _session(owner)

        client = _client()
        disabled = client.post(
            "/api/v1/auth/totp/disable",
            data={"current_password": "OwnerPassword123!"},
            format="json",
            **{
                "HTTP_HOST": "tenant-a.localhost",
                "HTTP_AUTHORIZATION": f"Bearer {token}",
            },
        )
        assert disabled.status_code == 200
        assert disabled.json()["re_enrol_required"] is True

        blocked = client.get(
            "/api/v1/branches",
            **{
                "HTTP_HOST": "tenant-a.localhost",
                "HTTP_AUTHORIZATION": f"Bearer {token}",
            },
        )
        assert blocked.status_code == 401

    def test_mandatory_totp_session_cannot_skip_enrolment(self, tenant_a: Any) -> None:
        with tenant_context(tenant_a):
            owner = StaffUserFactory(
                role=Role.OWNER,
                branch=None,
                email="totpowner@staffcrud.test",
                display_name="TOTP Owner",
                password_hash=make_password("OwnerPassword123!"),
                totp_enabled=False,
            )

        client = _client()
        login = client.post(
            "/api/v1/auth/login",
            data={"email": owner.email, "password": "OwnerPassword123!"},
            format="json",
            HTTP_HOST="tenant-a.localhost",
        )
        assert login.status_code == 200
        token = login.json()["access"]

        blocked = client.get(
            "/api/v1/branches",
            **{
                "HTTP_HOST": "tenant-a.localhost",
                "HTTP_AUTHORIZATION": f"Bearer {token}",
            },
        )
        # 10 Dec 2026 decision (replaces old D2): TOTP is mandatory for
        # Owner/Manager — missing enrolment blocks every route except
        # enrolment plus the baseline, until confirmed below.
        assert blocked.status_code == 403
        assert blocked.json()["error"]["code"] == "totp_enrollment_required"

        enroll = client.post(
            "/api/v1/auth/totp/enroll",
            data={},
            format="json",
            **{
                "HTTP_HOST": "tenant-a.localhost",
                "HTTP_AUTHORIZATION": f"Bearer {token}",
            },
        )
        assert enroll.status_code == 200
        secret = enroll.json()["secret"]

        confirm = client.post(
            "/api/v1/auth/totp/enroll/confirm",
            data={"code": pyotp.TOTP(secret).now()},
            format="json",
            **{
                "HTTP_HOST": "tenant-a.localhost",
                "HTTP_AUTHORIZATION": f"Bearer {token}",
            },
        )
        assert confirm.status_code == 200

        allowed = client.get(
            "/api/v1/branches",
            **{
                "HTTP_HOST": "tenant-a.localhost",
                "HTTP_AUTHORIZATION": f"Bearer {token}",
            },
        )
        assert allowed.status_code == 200

    @pytest.mark.parametrize(
        ("role", "required"),
        [
            (Role.OWNER, True),
            (Role.MANAGER, True),
            (Role.PATHOLOGIST, True),
            (Role.RECEPTION, False),
        ],
    )
    def test_me_reports_live_totp_enrollment_state(
        self, tenant_a: Any, role: str, required: bool
    ) -> None:
        # Regression: /auth/me is the one route an onboarding-limited session
        # can always reach, so a long-lived tab or a stale token needs it to
        # expose live enrolment state rather than the bare profile fields.
        with tenant_context(tenant_a):
            member = StaffUserFactory(
                role=role,
                email="metotp@staffcrud.test",
                password_hash=make_password("OwnerPassword123!"),
                totp_enabled=False,
            )
            token = _session(member)

        client = _client()
        me = client.get(
            "/api/v1/auth/me",
            **{
                "HTTP_HOST": "tenant-a.localhost",
                "HTTP_AUTHORIZATION": f"Bearer {token}",
            },
        )
        assert me.status_code == 200
        body = me.json()
        assert body["must_change_password"] is False
        assert body["totp_enrollment_required"] is required


@pytest.mark.django_db
@pytest.mark.tenancy
def test_platform_cannot_disable_role_with_active_staff(
    tenant_a: Any, owner: StaffUser, reception: StaffUser
) -> None:
    platform_user = cast(Any, PlatformUserFactory(totp_enabled=True))
    token, _jti, _exp = platform_mint_access_token(platform_user.id, "super_admin")
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")

    blocked = client.put(
        f"/api/v1/platform/access/{tenant_a.id}",
        data={"roles": [{"role": "reception", "enabled": False}]},
        format="json",
        HTTP_HOST="localhost",
    )
    assert blocked.status_code == 422
    body = blocked.json()
    assert body["code"] == "role_has_active_staff"
    assert body["errors"]["role"] == ["reception"]


@pytest.mark.django_db
@pytest.mark.tenancy
def test_platform_enables_role_then_owner_can_create_it(
    tenant_a: Any, owner: StaffUser
) -> None:
    platform_user = cast(Any, PlatformUserFactory(totp_enabled=True))
    token, _jti, _exp = platform_mint_access_token(platform_user.id, "super_admin")
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")

    enabled = client.put(
        f"/api/v1/platform/access/{tenant_a.id}",
        data={"roles": [{"role": "pathologist", "enabled": True}]},
        format="json",
        HTTP_HOST="localhost",
    )
    assert enabled.status_code == 200

    created = _client().post(
        STAFF_URL,
        data={
            "display_name": "Dr Ayesha Khan",
            "email": "path@staffcrud.test",
            "role": "pathologist",
            "branch_id": None,
        },
        format="json",
        **{"HTTP_HOST": "tenant-a.localhost", **_headers(owner)},
    )
    assert created.status_code == 201
    assert created.json()["staff"]["role"] == "pathologist"
    assert created.json()["staff"]["branch"] is None


@pytest.mark.django_db
@pytest.mark.tenancy
def test_tenant_owner_cannot_call_platform_role_endpoint(
    tenant_a: Any, owner: StaffUser
) -> None:
    # The platform URLconf lives on the apex host. A tenant JWT presented
    # there must not authenticate as a platform operator.
    response = _client().put(
        f"/api/v1/platform/access/{tenant_a.id}",
        data={"roles": [{"role": "pathologist", "enabled": True}]},
        format="json",
        **{"HTTP_HOST": "localhost", **_headers(owner)},
    )
    assert response.status_code in (401, 403)


@pytest.mark.django_db
@pytest.mark.tenancy
def test_platform_d_d_resolution_and_audit(
    tenant_a: Any, owner: StaffUser, reception: StaffUser
) -> None:
    platform_user = cast(Any, PlatformUserFactory(totp_enabled=True))
    token, _jti, _exp = platform_mint_access_token(platform_user.id, "super_admin")
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")

    blocked = client.put(
        f"/api/v1/platform/access/{tenant_a.id}",
        data={"roles": [{"role": "reception", "enabled": False}]},
        format="json",
        HTTP_HOST="localhost",
    )
    assert blocked.status_code == 422

    deactivated = _client().post(
        f"{STAFF_URL}/{reception.id}/deactivate",
        data={},
        format="json",
        **{"HTTP_HOST": "tenant-a.localhost", **_headers(owner)},
    )
    assert deactivated.status_code == 200

    enabled = client.put(
        f"/api/v1/platform/access/{tenant_a.id}",
        data={"roles": [{"role": "reception", "enabled": False}]},
        format="json",
        HTTP_HOST="localhost",
    )
    assert enabled.status_code == 200
    assert "reception" not in enabled.json()["enabled_roles"]
    assert PlatformAudit.objects.filter(
        action="role.disabled", entity_id=tenant_a.id
    ).exists()

    blocked_reactivate = _client().post(
        f"{STAFF_URL}/{reception.id}/reactivate",
        data={},
        format="json",
        **{"HTTP_HOST": "tenant-a.localhost", **_headers(owner)},
    )
    assert blocked_reactivate.status_code == 422
    assert blocked_reactivate.json()["error"]["code"] == "role_not_enabled"


@pytest.mark.django_db
@pytest.mark.tenancy
def test_reset_password_revokes_live_sessions(
    owner: StaffUser, tenant_a: Any, branch: Any
) -> None:
    # Issuing a reset enrollment credential ends the account's live sessions at
    # once, without waiting for the code to be redeemed.
    client = _client()
    created = client.post(
        STAFF_URL,
        data=_create_payload(branch.id, email="refreshkill@staffcrud.test"),
        format="json",
        **{"HTTP_HOST": "tenant-a.localhost", **_headers(owner)},
    ).json()
    staff_id = created["staff"]["id"]
    password = _activate(tenant_a, "refreshkill@staffcrud.test")

    login = client.post(
        "/api/v1/auth/login",
        data={"email": "refreshkill@staffcrud.test", "password": password},
        format="json",
        HTTP_HOST="tenant-a.localhost",
    )
    assert login.status_code == 200
    access = login.json()["access"]

    reset = client.post(
        f"{STAFF_URL}/{staff_id}/reset-password",
        data={},
        format="json",
        **{"HTTP_HOST": "tenant-a.localhost", **_headers(owner)},
    )
    assert reset.status_code == 200
    assert reset.json()["enrollment_kind"] == "code"

    # The live access token is dead.
    ended = client.get(
        "/api/v1/branches",
        **{
            "HTTP_HOST": "tenant-a.localhost",
            "HTTP_AUTHORIZATION": f"Bearer {access}",
        },
    )
    assert ended.status_code == 401


@pytest.mark.django_db
@pytest.mark.tenancy
def test_platform_role_rows_include_active_counts(
    tenant_a: Any, owner: StaffUser, reception: StaffUser
) -> None:
    platform_user = cast(Any, PlatformUserFactory(totp_enabled=True))
    token, _jti, _exp = platform_mint_access_token(platform_user.id, "super_admin")
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")

    response = client.get(
        f"/api/v1/platform/access/{tenant_a.id}", HTTP_HOST="localhost"
    )
    assert response.status_code == 200
    rows = {row["role"]: row for row in response.json()["roles"]}
    assert rows["owner"]["immutable"] is True
    assert rows["reception"]["active_staff_count"] == 1
    assert rows["reception"]["label"] == "Receptionist / Collection Staff"


@pytest.mark.django_db
@pytest.mark.tenancy
class TestForgotPasswordResets:
    """Forgot Password — tenant-side enrollment-credential and 2FA resets."""

    @staticmethod
    def _make(tenant_a: Any, role: str, email: str, branch: Any = None) -> StaffUser:
        with tenant_context(tenant_a):
            user = cast(
                StaffUser,
                StaffUserFactory(
                    role=role,
                    branch=branch,
                    email=email,
                    display_name=email.split("@")[0],
                ),
            )
            if branch is not None:
                StaffBranch.objects.create(
                    staff_user=user, branch=branch, is_primary=True
                )
            return user

    def test_manager_reset_supersedes_prior_enrollment_credential(
        self, tenant_a: Any, owner: StaffUser, branch: Any, reception: StaffUser
    ) -> None:
        # A Manager may reset a Receptionist. Each reset issues a one-time
        # enrollment code; a second reset supersedes the first so only one
        # live credential ever exists, and the prior code can no longer be
        # redeemed. No temporary password is produced.
        tenant_a.enabled_roles = ["owner", "manager", "reception", "technician"]
        tenant_a.save(update_fields=["enabled_roles", "updated_at"])
        manager = self._make(tenant_a, Role.MANAGER, "manager@resets.test", branch)

        client = _client()
        headers = _headers(manager)
        url = f"{STAFF_URL}/{reception.id}/reset-password"

        first = client.post(
            url, {}, format="json", HTTP_HOST="tenant-a.localhost", **headers
        )
        assert first.status_code == 200, first.content
        assert first.json()["enrollment_kind"] == "code"
        assert "temp_password" not in first.json()

        second = client.post(
            url, {}, format="json", HTTP_HOST="tenant-a.localhost", **headers
        )
        assert second.status_code == 200, second.content
        assert second.json()["enrollment_code"] != first.json()["enrollment_code"]

        with tenant_context(tenant_a):
            live = EnrollmentCredential.objects.filter(
                staff_user_id=reception.id,
                used_at__isnull=True,
                superseded_at__isnull=True,
            )
            assert live.count() == 1
            assert (
                EnrollmentCredential.objects.filter(
                    staff_user_id=reception.id, superseded_at__isnull=False
                ).count()
                == 1
            )
            assert (
                AuditLog.objects.filter(
                    action="staff.password_reset", entity_id=reception.id
                ).count()
                == 2
            )

    @pytest.mark.parametrize(
        "target_role", [Role.OWNER, Role.MANAGER, Role.PATHOLOGIST]
    )
    def test_manager_denied_for_protected_roles(
        self, tenant_a: Any, owner: StaffUser, branch: Any, target_role: str
    ) -> None:
        tenant_a.enabled_roles = ["owner", "manager", "reception", "technician"]
        tenant_a.save(update_fields=["enabled_roles", "updated_at"])
        manager = self._make(tenant_a, Role.MANAGER, "manager2@resets.test", branch)
        target = self._make(tenant_a, target_role, f"{target_role}@resets.test")

        response = _client().post(
            f"{STAFF_URL}/{target.id}/reset-password",
            {},
            format="json",
            HTTP_HOST="tenant-a.localhost",
            **_headers(manager),
        )
        assert response.status_code == 403

    def test_manager_list_is_narrowed_to_resettable_roles(
        self, tenant_a: Any, owner: StaffUser, branch: Any, reception: StaffUser
    ) -> None:
        tenant_a.enabled_roles = ["owner", "manager", "reception", "technician"]
        tenant_a.save(update_fields=["enabled_roles", "updated_at"])
        manager = self._make(tenant_a, Role.MANAGER, "listmgr@resets.test", branch)
        technician = self._make(
            tenant_a, Role.TECHNICIAN, "listtech@resets.test", branch
        )
        pathologist = self._make(tenant_a, Role.PATHOLOGIST, "listpath@resets.test")

        response = _client().get(
            STAFF_URL,
            HTTP_HOST="tenant-a.localhost",
            **_headers(manager),
        )
        assert response.status_code == 200, response.content
        body = response.json()
        assert body["owner"] is None
        roles = {row["role"] for row in body["results"]}
        assert roles == {"reception", "technician"}
        ids = {row["id"] for row in body["results"]}
        assert str(reception.id) in ids
        assert str(technician.id) in ids
        assert str(pathologist.id) not in ids
        assert str(manager.id) not in ids
        assert str(owner.id) not in ids

    def test_reset_totp_clears_secret_codes_and_audits(
        self, tenant_a: Any, owner: StaffUser, reception: StaffUser
    ) -> None:
        with tenant_context(tenant_a):
            reception.totp_enabled = True
            reception.totp_secret_encrypted = "encrypted-secret"
            reception.totp_backup_codes_hash = ["hashed-code"]
            reception.save(
                update_fields=[
                    "totp_enabled",
                    "totp_secret_encrypted",
                    "totp_backup_codes_hash",
                ]
            )

        response = _client().post(
            f"{STAFF_URL}/{reception.id}/reset-totp",
            {},
            format="json",
            HTTP_HOST="tenant-a.localhost",
            **_headers(owner),
        )
        assert response.status_code == 200, response.content
        assert response.json()["totp_enabled"] is False

        with tenant_context(tenant_a):
            updated = StaffUser.objects.get(pk=reception.id)
            assert updated.totp_enabled is False
            assert updated.totp_secret_encrypted is None
            assert updated.totp_backup_codes_hash is None
            assert AuditLog.objects.filter(
                action="staff.totp_reset", entity_id=reception.id
            ).exists()

    def test_reset_totp_revokes_target_live_sessions(
        self, tenant_a: Any, owner: StaffUser, reception: StaffUser
    ) -> None:
        # Gap 5: resetting a staff member's 2FA must kill their live sessions,
        # so a session that authenticated under the old TOTP cannot continue.
        with tenant_context(tenant_a):
            reception.totp_enabled = True
            reception.totp_secret_encrypted = "encrypted-secret"
            reception.save(update_fields=["totp_enabled", "totp_secret_encrypted"])
            live_token = _session(reception)

        client = _client()
        # The session works before the reset.
        before = client.get(
            "/api/v1/branches",
            **{
                "HTTP_HOST": "tenant-a.localhost",
                "HTTP_AUTHORIZATION": f"Bearer {live_token}",
            },
        )
        assert before.status_code == 200

        reset = client.post(
            f"{STAFF_URL}/{reception.id}/reset-totp",
            {},
            format="json",
            HTTP_HOST="tenant-a.localhost",
            **_headers(owner),
        )
        assert reset.status_code == 200

        # The previously-live access token is dead immediately after the reset.
        after = client.get(
            "/api/v1/branches",
            **{
                "HTTP_HOST": "tenant-a.localhost",
                "HTTP_AUTHORIZATION": f"Bearer {live_token}",
            },
        )
        assert after.status_code == 401


@pytest.mark.django_db
@pytest.mark.tenancy
class TestCredentialsFollowTheAccount:
    """A live enrollment code must not survive a change to what it unlocks."""

    def _create(self, owner: StaffUser, branch: Any, email: str) -> str:
        created = _client().post(
            STAFF_URL,
            data=_create_payload(branch.id, email=email),
            format="json",
            **{"HTTP_HOST": "tenant-a.localhost", **_headers(owner)},
        )
        assert created.status_code == 201, created.content
        return str(created.json()["staff"]["id"])

    def _live(self, tenant: Any, staff_id: str) -> int:
        with tenant_context(tenant):
            return EnrollmentCredential.objects.filter(
                staff_user_id=staff_id,
                used_at__isnull=True,
                superseded_at__isnull=True,
            ).count()

    def test_role_change_supersedes_the_live_code(
        self, owner: StaffUser, tenant_a: Any, branch: Any
    ) -> None:
        tenant_a.enabled_roles = ["owner", "manager", "reception", "technician"]
        tenant_a.save(update_fields=["enabled_roles", "updated_at"])
        staff_id = self._create(owner, branch, "promote@staffcrud.test")
        assert self._live(tenant_a, staff_id) == 1

        changed = _client().patch(
            f"{STAFF_URL}/{staff_id}",
            data={"role": "manager"},
            format="json",
            **{"HTTP_HOST": "tenant-a.localhost", **_headers(owner)},
        )

        assert changed.status_code == 200, changed.content
        assert self._live(tenant_a, staff_id) == 0

    def test_deactivation_supersedes_the_live_code(
        self, owner: StaffUser, tenant_a: Any, branch: Any
    ) -> None:
        staff_id = self._create(owner, branch, "leaver@staffcrud.test")

        gone = _client().post(
            f"{STAFF_URL}/{staff_id}/deactivate",
            data={},
            format="json",
            **{"HTTP_HOST": "tenant-a.localhost", **_headers(owner)},
        )

        assert gone.status_code == 200, gone.content
        assert self._live(tenant_a, staff_id) == 0

    def test_reset_tells_the_issuer_the_account_is_locked(
        self, owner: StaffUser, tenant_a: Any, branch: Any
    ) -> None:
        staff_id = self._create(owner, branch, "locked@staffcrud.test")
        with tenant_context(tenant_a):
            StaffUser.objects.filter(id=staff_id).update(enrollment_failed_attempts=5)

        reset = _client().post(
            f"{STAFF_URL}/{staff_id}/reset-password",
            data={},
            format="json",
            **{"HTTP_HOST": "tenant-a.localhost", **_headers(owner)},
        )

        assert reset.status_code == 200, reset.content
        assert reset.json()["enrollment_locked"] is True
