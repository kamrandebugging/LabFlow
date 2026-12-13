"""Staff enrollment by typed code or emailed link, and no reset-request queue."""

# mypy: disable-error-code="arg-type,no-untyped-def"
from __future__ import annotations

import re
from datetime import timedelta
from typing import Any, cast
from unittest.mock import patch

import pytest
from django.core import mail
from django.core.cache import cache
from django.utils import timezone
from django_tenants.utils import schema_context, tenant_context
from rest_framework.test import APIClient

from apps.accounts.auth_service import AuthService
from apps.accounts.models import (
    AuditLog,
    EnrollmentCredential,
    Role,
    StaffBranch,
    StaffPasswordResetRequest,
    StaffUser,
)
from apps.accounts.tasks import send_password_reset_email_task
from tests.factories.branch import BranchFactory
from tests.factories.staff_user import StaffUserFactory

HOST = "tenant-a.localhost"
OTHER_HOST = "tenant-b.localhost"
STAFF_URL = "/api/v1/staff"
LOGIN_URL = "/api/v1/auth/login"
LINK_URL = "/api/v1/auth/enroll/redeem-link"
SETPW_URL = "/api/v1/auth/enroll/set-password"
COMPLETE_URL = "/api/v1/auth/enroll/complete"
RESET_URL = "/api/v1/auth/password-reset/request"
RESET_CONFIRM_URL = "/api/v1/auth/password-reset/confirm"
PASSWORD = "an-Old-Passphrase-9"
NEW_PASSWORD = "a-New-Passphrase-9"


@pytest.fixture(autouse=True)
def _clear_cache() -> Any:
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def branch(tenant_a: Any) -> Any:
    tenant_a.enabled_roles = ["owner", "manager", "reception", "technician"]
    tenant_a.save(update_fields=["enabled_roles", "updated_at"])
    with tenant_context(tenant_a):
        return BranchFactory(code="DL1", name="Delivery Branch")


def _user(tenant: Any, email: str, role: str, branch: Any = None) -> StaffUser:
    with tenant_context(tenant):
        user = cast(
            StaffUser,
            StaffUserFactory(
                email=email,
                role=role,
                branch=branch,
                password=PASSWORD,
                totp_enabled=role == Role.OWNER,
            ),
        )
        if branch is not None:
            StaffBranch.objects.create(staff_user=user, branch=branch, is_primary=True)
        return user


@pytest.fixture
def owner(tenant_a: Any, branch: Any) -> StaffUser:
    return _user(tenant_a, "owner@dl.test", Role.OWNER)


def _as(tenant: Any, actor: StaffUser) -> APIClient:
    with tenant_context(tenant):
        session = AuthService.create_session(user=actor, tenant_id=tenant.schema_name)
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {session['access']}")
    return client


def _post(url: str, data: Any = None, host: str = HOST, **extra: Any) -> Any:
    return APIClient().post(url, data or {}, format="json", HTTP_HOST=host, **extra)


def _create(tenant: Any, actor: StaffUser, branch: Any, **body: Any) -> Any:
    payload = {
        "display_name": "New Hire",
        "email": "hire@dl.test",
        "role": "reception",
        "branch_id": str(branch.id),
        **body,
    }
    return _as(tenant, actor).post(STAFF_URL, payload, format="json", HTTP_HOST=HOST)


def _reset(tenant: Any, actor: StaffUser, target_id: Any, **body: Any) -> Any:
    return _as(tenant, actor).post(
        f"{STAFF_URL}/{target_id}/reset-password",
        body,
        format="json",
        HTTP_HOST=HOST,
    )


def _emailed_token() -> str:
    match = re.search(r"/enroll#(\S+)", str(mail.outbox[-1].body))
    assert match is not None
    return match.group(1)


def _complete(token: str, host: str = HOST) -> Any:
    opened = _post(LINK_URL, {"token": token}, host)
    if opened.status_code != 200:
        return opened
    extra = {"HTTP_X_ENROLLMENT_SESSION": str(opened.json()["enrollment_session"])}
    _post(SETPW_URL, {"password": NEW_PASSWORD}, host, **extra)
    return _post(COMPLETE_URL, {}, host, **extra)


def _credentials(tenant: Any, email: str) -> list[EnrollmentCredential]:
    with tenant_context(tenant):
        return list(
            EnrollmentCredential.objects.filter(staff_user__email=email).order_by(
                "created_at"
            )
        )


@pytest.mark.django_db
@pytest.mark.tenancy
class TestEmailedLink:
    def test_owner_creates_staff_with_an_emailed_link(
        self, tenant_a: Any, owner: StaffUser, branch: Any
    ) -> None:
        response = _create(tenant_a, owner, branch, enrollment_delivery="link")

        assert response.status_code == 201, response.content
        body = response.json()
        assert body["enrollment_kind"] == "link"
        assert body["delivery_status"] == "queued"
        assert "enrollment_code" not in body
        assert mail.outbox[-1].to == ["hire@dl.test"]
        token = _emailed_token()
        assert token not in response.content.decode()
        (credential,) = _credentials(tenant_a, "hire@dl.test")
        assert credential.kind == "link" and credential.delivery_status == "sent"
        assert token.split(".", 1)[1] not in credential.verifier_hash
        lifetime = credential.expires_at - timezone.now()
        assert timedelta(hours=23) < lifetime <= timedelta(hours=24)
        with tenant_context(tenant_a):
            logged = str(list(AuditLog.objects.values_list("after_jsonb", flat=True)))
        assert token.split(".", 1)[1] not in logged

        assert _complete(token).status_code == 200
        assert (
            _post(
                LOGIN_URL, {"email": "hire@dl.test", "password": NEW_PASSWORD}
            ).status_code
            == 200
        )

    def test_task_arguments_carry_no_secret(
        self, tenant_a: Any, owner: StaffUser, branch: Any
    ) -> None:
        with patch("apps.accounts.tasks.send_enrollment_link_task.delay") as delay:
            _create(tenant_a, owner, branch, enrollment_delivery="link")

        (credential,) = _credentials(tenant_a, "hire@dl.test")
        assert delay.call_args.args == (tenant_a.schema_name, str(credential.id))
        assert mail.outbox == []

    def test_link_is_single_use_and_expires(
        self, tenant_a: Any, owner: StaffUser, branch: Any
    ) -> None:
        _create(tenant_a, owner, branch, enrollment_delivery="link")
        token = _emailed_token()
        with tenant_context(tenant_a):
            # Both move back: the database requires expiry after creation.
            EnrollmentCredential.objects.update(
                created_at=timezone.now() - timedelta(hours=25),
                expires_at=timezone.now() - timedelta(seconds=1),
            )
        assert _post(LINK_URL, {"token": token}).status_code == 400
        with tenant_context(tenant_a):
            EnrollmentCredential.objects.update(
                expires_at=timezone.now() + timedelta(hours=1)
            )
        assert _complete(token).status_code == 200
        assert _post(LINK_URL, {"token": token}).status_code == 400

    def test_link_from_one_lab_is_refused_by_another(
        self, tenant_a: Any, tenant_b: Any, owner: StaffUser, branch: Any
    ) -> None:
        _create(tenant_a, owner, branch, enrollment_delivery="link")
        token = _emailed_token()

        assert _post(LINK_URL, {"token": token}, OTHER_HOST).status_code == 400
        assert _complete(token).status_code == 200

    def test_reset_by_link_locks_out_and_a_reissue_supersedes(
        self, tenant_a: Any, owner: StaffUser, branch: Any
    ) -> None:
        target = _user(tenant_a, "away@dl.test", Role.RECEPTION, branch)

        first = _reset(tenant_a, owner, target.id, enrollment_delivery="link")
        first_token = _emailed_token()

        assert first.status_code == 200, first.content
        assert first.json()["enrollment_kind"] == "link"
        assert "enrollment_code" not in first.json()
        assert (
            _post(LOGIN_URL, {"email": target.email, "password": PASSWORD}).status_code
            == 401
        )

        second = _reset(tenant_a, owner, target.id)
        assert second.json()["enrollment_kind"] == "code"
        assert _post(LINK_URL, {"token": first_token}).status_code == 400
        live = [
            c
            for c in _credentials(tenant_a, target.email)
            if c.used_at is None and c.superseded_at is None
        ]
        assert [c.kind for c in live] == ["code"]

    def test_a_late_task_cannot_revive_a_superseded_link(
        self, tenant_a: Any, owner: StaffUser, branch: Any
    ) -> None:
        from apps.accounts.tasks import send_enrollment_link_task

        target = _user(tenant_a, "late@dl.test", Role.RECEPTION, branch)
        with patch("apps.accounts.tasks.send_enrollment_link_task.delay") as delay:
            _reset(tenant_a, owner, target.id, enrollment_delivery="link")
        _reset(tenant_a, owner, target.id)

        send_enrollment_link_task(*delay.call_args.args)

        assert mail.outbox == []

    def test_manager_may_choose_a_link_in_their_branch(
        self, tenant_a: Any, owner: StaffUser, branch: Any
    ) -> None:
        manager = _user(tenant_a, "mgr@dl.test", Role.MANAGER, branch)
        with tenant_context(tenant_a):
            StaffUser.objects.filter(id=manager.id).update(totp_enabled=True)
        target = _user(tenant_a, "mine@dl.test", Role.RECEPTION, branch)

        response = _reset(tenant_a, manager, target.id, enrollment_delivery="link")

        assert response.status_code == 200, response.content
        assert mail.outbox[-1].to == [target.email]

    def test_failed_mail_is_recorded_and_can_be_reissued(
        self, tenant_a: Any, owner: StaffUser, branch: Any
    ) -> None:
        sent: list[str] = []

        def _fail(*args: Any, **kwargs: Any) -> int:
            sent.append(str(args[1]))
            raise OSError("relay down")

        with patch("apps.accounts.emails.send_mail", side_effect=_fail):
            created = _create(tenant_a, owner, branch, enrollment_delivery="link")

        assert created.status_code == 201, created.content
        dead = re.search(r"/enroll#(\S+)", sent[0])
        assert dead is not None
        assert _post(LINK_URL, {"token": dead.group(1)}).status_code == 400
        (credential,) = _credentials(tenant_a, "hire@dl.test")
        assert credential.delivery_status == "failed"
        with tenant_context(tenant_a):
            assert AuditLog.objects.filter(
                action="staff.enrollment_link_failed"
            ).exists()
        pending = _as(tenant_a, owner).get(
            f"{STAFF_URL}/enrollment/pending", HTTP_HOST=HOST
        )
        assert '"delivery_status":"failed"' in pending.content.decode()

        staff_id = created.json()["staff"]["id"]
        _reset(tenant_a, owner, staff_id, enrollment_delivery="link")
        assert _complete(_emailed_token()).status_code == 200

    def test_unavailable_queue_is_reported_as_failed(
        self, tenant_a: Any, owner: StaffUser, branch: Any
    ) -> None:
        with patch(
            "apps.accounts.tasks.send_enrollment_link_task.delay",
            side_effect=ConnectionError("broker down"),
        ):
            response = _create(tenant_a, owner, branch, enrollment_delivery="link")

        assert response.status_code == 201, response.content
        assert response.json()["delivery_status"] == "failed"
        (credential,) = _credentials(tenant_a, "hire@dl.test")
        assert credential.delivery_status == "failed"

    @pytest.mark.parametrize("value", ["sms", "", 5])
    def test_unknown_delivery_choice_changes_nothing(
        self, tenant_a: Any, owner: StaffUser, branch: Any, value: Any
    ) -> None:
        target = _user(tenant_a, "keep@dl.test", Role.RECEPTION, branch)

        created = _create(tenant_a, owner, branch, enrollment_delivery=value)
        reset = _reset(tenant_a, owner, target.id, enrollment_delivery=value)

        assert created.status_code == reset.status_code == 422, reset.content
        assert (
            _post(LOGIN_URL, {"email": target.email, "password": PASSWORD}).status_code
            == 200
        )

    def test_typed_code_stays_the_default(
        self, tenant_a: Any, owner: StaffUser, branch: Any
    ) -> None:
        response = _create(tenant_a, owner, branch)

        assert set(response.json()) == {
            "staff",
            "enrollment_code",
            "enrollment_kind",
            "activation_pending",
            "expires_at",
        }
        assert mail.outbox == []
        (credential,) = _credentials(tenant_a, "hire@dl.test")
        assert credential.expires_at - timezone.now() <= timedelta(minutes=10)


@pytest.mark.django_db
@pytest.mark.tenancy
class TestNoResetRequestQueue:
    @pytest.mark.parametrize(
        "url",
        [
            "/api/v1/auth/password-reset/staff-request",
            "/api/v1/auth/enroll/request-new",
        ],
    )
    def test_public_request_endpoints_are_gone(
        self, tenant_a: Any, owner: StaffUser, url: str
    ) -> None:
        response = _post(url, {"email": owner.email})

        assert response.status_code == 404
        with tenant_context(tenant_a):
            assert not StaffPasswordResetRequest.objects.exists()

    def test_queue_review_endpoints_are_gone(
        self, tenant_a: Any, owner: StaffUser
    ) -> None:
        with tenant_context(tenant_a):
            row = StaffPasswordResetRequest.objects.create(email="x@dl.test")
        client = _as(tenant_a, owner)

        listed = client.get(f"{STAFF_URL}/password-requests", HTTP_HOST=HOST)
        resolved = client.post(
            f"{STAFF_URL}/password-requests/{row.id}/resolve", HTTP_HOST=HOST
        )

        assert listed.status_code == resolved.status_code == 404

    def test_direct_email_reset_still_works(self, tenant_a: Any, branch: Any) -> None:
        user = _user(tenant_a, "self@dl.test", Role.RECEPTION, branch)

        requested = _post(RESET_URL, {"email": user.email})
        unknown = _post(RESET_URL, {"email": "nobody@dl.test"})

        assert requested.status_code == unknown.status_code == 202
        assert requested.json() == unknown.json()
        assert [m.to for m in mail.outbox] == [[user.email]]
        match = re.search(r"token=([\w.\-]+)", str(mail.outbox[-1].body))
        assert match is not None
        body = {"token": match.group(1), "new_password": NEW_PASSWORD}
        assert _post(RESET_CONFIRM_URL, body).status_code == 200
        assert _post(RESET_CONFIRM_URL, body).status_code == 400
        with tenant_context(tenant_a):
            assert not StaffPasswordResetRequest.objects.exists()


@pytest.mark.django_db
@pytest.mark.tenancy
def test_reset_email_task_runs_outside_the_request(tenant_a: Any, branch: Any) -> None:
    """A worker starts in the public schema, unlike an eager test run."""
    user = _user(tenant_a, "worker@dl.test", Role.RECEPTION, branch)
    with patch("apps.accounts.tasks.send_password_reset_email_task.delay") as delay:
        assert _post(RESET_URL, {"email": user.email}).status_code == 202

    with schema_context("public"):
        send_password_reset_email_task(*delay.call_args.args)

    assert [m.to for m in mail.outbox] == [[user.email]]
