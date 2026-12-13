"""Manager branch scope, immediate reset lock-out, re-enable and session cookies."""

# mypy: disable-error-code="arg-type,no-untyped-def"
from __future__ import annotations

from typing import Any, cast

import pytest
from django.core.cache import cache
from django_tenants.utils import tenant_context
from rest_framework.test import APIClient

from apps.accounts.auth_service import AuthService
from apps.accounts.enrollment_service import EnrollmentService
from apps.accounts.models import (
    EnrollmentCredential,
    Role,
    StaffBranch,
    StaffPasswordResetRequest,
    StaffUser,
)
from tests.factories.branch import BranchFactory
from tests.factories.staff_user import StaffUserFactory

HOST = "tenant-a.localhost"
STAFF_URL = "/api/v1/staff"
LOGIN_URL = "/api/v1/auth/login"
REFRESH_URL = "/api/v1/auth/refresh"
CODE_URL = "/api/v1/auth/enroll/redeem-code"
SETPW_URL = "/api/v1/auth/enroll/set-password"
COMPLETE_URL = "/api/v1/auth/enroll/complete"
BRANCHES_URL = "/api/v1/branches"
PASSWORD = "an-Old-Passphrase-9"
NEW_PASSWORD = "a-New-Passphrase-9"


@pytest.fixture(autouse=True)
def _clear_cache() -> Any:
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def branches(tenant_a: Any) -> tuple[Any, Any]:
    tenant_a.enabled_roles = ["owner", "manager", "reception", "technician"]
    tenant_a.save(update_fields=["enabled_roles", "updated_at"])
    with tenant_context(tenant_a):
        return (
            BranchFactory(code="AA1", name="Branch A"),
            BranchFactory(code="BB1", name="Branch B"),
        )


def _user(tenant: Any, email: str, role: str, branch: Any = None) -> StaffUser:
    with tenant_context(tenant):
        user = cast(
            StaffUser,
            StaffUserFactory(
                email=email,
                role=role,
                branch=branch,
                password=PASSWORD,
                totp_enabled=False,
            ),
        )
        if branch is not None:
            StaffBranch.objects.create(staff_user=user, branch=branch, is_primary=True)
        return user


def _owner(tenant: Any) -> StaffUser:
    owner = _user(tenant, "owner@a.test", Role.OWNER)
    with tenant_context(tenant):
        owner.totp_enabled = True
        owner.save(update_fields=["totp_enabled"])
    return owner


def _call(
    method: str,
    url: str,
    actor: StaffUser | None = None,
    tenant: Any = None,
    **data: Any,
) -> Any:
    client = APIClient()
    if actor is not None:
        with tenant_context(tenant):
            session = AuthService.create_session(
                user=actor, tenant_id=tenant.schema_name
            )
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {session['access']}")
    if method == "get":
        return client.get(url, HTTP_HOST=HOST)
    return client.post(url, data, format="json", HTTP_HOST=HOST)


def _login(email: str, password: str = PASSWORD) -> tuple[APIClient, Any]:
    client = APIClient()
    response = client.post(
        LOGIN_URL,
        {"email": email, "password": password},
        format="json",
        HTTP_HOST=HOST,
    )
    return client, response


def _branches_with(access: str) -> int:
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {access}")
    return int(client.get(BRANCHES_URL, HTTP_HOST=HOST).status_code)


def _refresh(client: APIClient) -> Any:
    return client.post(REFRESH_URL, HTTP_HOST=HOST)


def _enroll(email: str, code: str) -> Any:
    opened = _call("post", CODE_URL, email=email, code=code)
    assert opened.status_code == 200, opened.content
    session = str(opened.json()["enrollment_session"])
    client = APIClient()
    extra = {"HTTP_HOST": HOST, "HTTP_X_ENROLLMENT_SESSION": session}
    client.post(SETPW_URL, {"password": NEW_PASSWORD}, format="json", **extra)
    return client.post(COMPLETE_URL, {}, format="json", **extra)


@pytest.mark.django_db
@pytest.mark.tenancy
class TestManagerBranchScope:
    @pytest.mark.parametrize(
        "action", ["reset-password", "reset-totp", "enrollment/revoke"]
    )
    def test_manager_cannot_act_on_another_branch(
        self, tenant_a: Any, branches: Any, action: str
    ) -> None:
        here, there = branches
        manager = _user(tenant_a, "m@a.test", Role.MANAGER, here)
        with tenant_context(tenant_a):
            manager.totp_enabled = True
            manager.save(update_fields=["totp_enabled"])
        other = _user(tenant_a, "far@a.test", Role.RECEPTION, there)
        mine = _user(tenant_a, "near@a.test", Role.RECEPTION, here)
        url = f"{STAFF_URL}/{{}}/{action}"

        refused = _call("post", url.format(other.id), manager, tenant_a)
        allowed = _call("post", url.format(mine.id), manager, tenant_a)

        assert refused.status_code == 403, refused.content
        assert allowed.status_code == 200, allowed.content
        assert _login("far@a.test")[1].status_code == 200

    def test_manager_lists_show_their_own_branches_only(
        self, tenant_a: Any, branches: Any
    ) -> None:
        here, there = branches
        manager = _user(tenant_a, "m@a.test", Role.MANAGER, here)
        with tenant_context(tenant_a):
            manager.totp_enabled = True
            manager.save(update_fields=["totp_enabled"])
        mine = _user(tenant_a, "near@a.test", Role.RECEPTION, here)
        other = _user(tenant_a, "far@a.test", Role.RECEPTION, there)
        with tenant_context(tenant_a):
            EnrollmentService.issue(mine, EnrollmentCredential.Kind.CODE)
            EnrollmentService.issue(other, EnrollmentCredential.Kind.CODE)
            near_row = StaffPasswordResetRequest.objects.create(email=mine.email)
            far_row = StaffPasswordResetRequest.objects.create(email=other.email)

        staff = _call("get", STAFF_URL, manager, tenant_a)
        pending = _call("get", f"{STAFF_URL}/enrollment/pending", manager, tenant_a)
        requests = _call("get", f"{STAFF_URL}/password-requests", manager, tenant_a)
        resolve = _call(
            "post",
            f"{STAFF_URL}/password-requests/{far_row.id}/resolve",
            manager,
            tenant_a,
        )

        assert [row["id"] for row in staff.json()["results"]] == [str(mine.id)]
        assert str(other.id) not in pending.content.decode()
        assert str(mine.id) in pending.content.decode()
        assert str(near_row.id) in requests.content.decode()
        assert str(far_row.id) not in requests.content.decode()
        assert resolve.status_code == 403


@pytest.mark.django_db
@pytest.mark.tenancy
class TestResetLocksOutImmediately:
    def test_old_password_and_sessions_die_at_reset_and_code_restores(
        self, tenant_a: Any, branches: Any
    ) -> None:
        here, _there = branches
        owner = _owner(tenant_a)
        target = _user(tenant_a, "target@a.test", Role.RECEPTION, here)
        _user(tenant_a, "bystander@a.test", Role.RECEPTION, here)
        target_client, signed_in = _login("target@a.test")
        other_client, other = _login("bystander@a.test")

        reset = _call(
            "post", f"{STAFF_URL}/{target.id}/reset-password", owner, tenant_a
        )

        assert reset.status_code == 200, reset.content
        assert _login("target@a.test")[1].status_code == 401
        assert _branches_with(signed_in.json()["access"]) == 401
        assert _refresh(target_client).status_code == 401
        assert _branches_with(other.json()["access"]) == 200
        assert _refresh(other_client).status_code == 200

        assert (
            _enroll("target@a.test", reset.json()["enrollment_code"]).status_code == 200
        )
        assert _login("target@a.test", NEW_PASSWORD)[1].status_code == 200
        assert _login("target@a.test")[1].status_code == 401


@pytest.mark.django_db
@pytest.mark.tenancy
class TestReEnable:
    def test_reenable_restores_login_but_no_old_session_or_code(
        self, tenant_a: Any, branches: Any
    ) -> None:
        here, _there = branches
        owner = _owner(tenant_a)
        target = _user(tenant_a, "back@a.test", Role.RECEPTION, here)
        with tenant_context(tenant_a):
            code = EnrollmentService.issue(
                target, EnrollmentCredential.Kind.CODE
            ).secret
        client, signed_in = _login("back@a.test")
        url = f"{STAFF_URL}/{target.id}"

        assert _call("post", f"{url}/deactivate", owner, tenant_a).status_code == 200
        assert _login("back@a.test")[1].status_code == 401
        assert _call("post", f"{url}/reactivate", owner, tenant_a).status_code == 200

        assert _branches_with(signed_in.json()["access"]) == 401
        assert _refresh(client).status_code == 401
        assert _call("post", CODE_URL, email=target.email, code=code).status_code == 400
        assert _login("back@a.test")[1].status_code == 200

    def test_reenable_keeps_the_existing_second_factor(
        self, tenant_a: Any, branches: Any
    ) -> None:
        here, _there = branches
        owner = _owner(tenant_a)
        target = _user(tenant_a, "mfa@a.test", Role.MANAGER, here)
        with tenant_context(tenant_a):
            target.totp_enabled = True
            target.totp_secret_encrypted = "stored-secret"
            target.save(update_fields=["totp_enabled", "totp_secret_encrypted"])
        url = f"{STAFF_URL}/{target.id}"

        _call("post", f"{url}/deactivate", owner, tenant_a)
        _call("post", f"{url}/reactivate", owner, tenant_a)

        with tenant_context(tenant_a):
            after = StaffUser.objects.get(id=target.id)
        assert after.totp_enabled and after.totp_secret_encrypted == "stored-secret"
        assert _login("mfa@a.test")[1].json()["totp_required"] is True

    @pytest.mark.parametrize("role", [Role.MANAGER, Role.RECEPTION, Role.TECHNICIAN])
    def test_only_the_owner_can_reenable(
        self, tenant_a: Any, branches: Any, role: str
    ) -> None:
        here, _there = branches
        actor = _user(tenant_a, "actor@a.test", role, here)
        with tenant_context(tenant_a):
            actor.totp_enabled = True
            actor.save(update_fields=["totp_enabled"])
        target = _user(tenant_a, "off@a.test", Role.RECEPTION, here)
        with tenant_context(tenant_a):
            StaffUser.objects.filter(id=target.id).update(is_active=False)

        response = _call("post", f"{STAFF_URL}/{target.id}/reactivate", actor, tenant_a)

        assert response.status_code == 403


@pytest.mark.django_db
@pytest.mark.tenancy
class TestRoleSurvivesEnrollment:
    @pytest.mark.parametrize("role", ["reception", "technician"])
    def test_enrolled_account_has_the_selected_role(
        self, tenant_a: Any, branches: Any, role: str
    ) -> None:
        here, _there = branches
        owner = _owner(tenant_a)
        created = _call(
            "post",
            STAFF_URL,
            owner,
            tenant_a,
            display_name="New Person",
            email="hire@a.test",
            role=role,
            branch_id=str(here.id),
        )
        assert created.status_code == 201, created.content

        assert (
            _enroll("hire@a.test", created.json()["enrollment_code"]).status_code == 200
        )

        assert _login("hire@a.test", NEW_PASSWORD)[1].json()["user"]["role"] == role


@pytest.mark.django_db
@pytest.mark.tenancy
def test_refresh_cookie_is_a_session_cookie_on_login_and_refresh(
    tenant_a: Any, branches: Any
) -> None:
    here, _there = branches
    _user(tenant_a, "cookie@a.test", Role.RECEPTION, here)
    client, signed_in = _login("cookie@a.test")
    refreshed = _refresh(client)

    for response in (signed_in, refreshed):
        assert response.status_code == 200, response.content
        cookie = response.cookies["refresh_token"]
        assert cookie["max-age"] == "" and cookie["expires"] == ""
        assert cookie["httponly"] is True
        assert cookie["samesite"] == "Lax"
    assert (
        signed_in.cookies["refresh_token"].value
        != refreshed.cookies["refresh_token"].value
    )
