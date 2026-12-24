"""Platform operator roles are enforced by the API."""

# mypy: disable-error-code="arg-type,no-untyped-def"
from __future__ import annotations

import re
import uuid
from typing import Any
from unittest.mock import patch

import pytest
from django.core import mail
from django.core.cache import cache
from rest_framework.test import APIClient

from apps.core.models import PlatformUser
from apps.platform.platform_jwt import platform_mint_access_token
from tests.factories.core import PlatformUserFactory

HOST = "localhost"
BASE = "/api/v1/platform"
ANY = uuid.UUID(int=4)
PASSWORD = "Operator-Passphrase-91"

READS = ["tenants", "users", "audit", "plans", "subscriptions", "support/tickets"]
LIFECYCLE = [
    ("post", "tenants"),
    ("post", f"tenants/{ANY}/suspend"),
    ("post", f"tenants/{ANY}/reactivate"),
    ("post", f"tenants/{ANY}/offboard"),
    ("post", f"tenants/{ANY}/complete-offboarding"),
    ("post", f"tenants/{ANY}/retry-provisioning"),
    ("post", f"tenants/{ANY}/resend-activation"),
    ("post", f"subscriptions/{ANY}/mark-paid"),
    ("post", f"subscriptions/{ANY}/change-plan"),
    ("post", f"tenants/{ANY}/subscription"),
]
ROOT_ONLY = [
    ("post", "users/invite"),
    ("post", f"users/{ANY}/disable"),
    ("post", f"tenants/{ANY}/owner/enrollment-link"),
    ("post", f"tenants/{ANY}/owner/reset-2fa"),
    ("post", "plans"),
    ("post", f"plans/{ANY}/retire"),
    ("put", "settings"),
    ("put", f"access/{ANY}"),
    ("post", f"support/tickets/{ANY}/reply"),
    ("patch", f"demo-requests/{ANY}"),
    ("post", f"demo-requests/{ANY}/convert"),
    ("post", "health/failures/x/retry"),
]


@pytest.fixture(autouse=True)
def _clear_cache() -> Any:
    cache.clear()
    yield
    cache.clear()


def _as(role: str, claim: str | None = None) -> APIClient:
    operator = PlatformUserFactory(role=role, totp_enabled=True)
    token, _jti, _exp = platform_mint_access_token(operator.id, claim or role)
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
    return client


def _send(client: APIClient, method: str, path: str) -> int:
    response = getattr(client, method)(
        f"{BASE}/{path}", {}, format="json", HTTP_HOST=HOST
    )
    return int(response.status_code)


@pytest.mark.django_db
@pytest.mark.parametrize("role", ["support", "admin"])
@pytest.mark.parametrize("path", READS)
def test_limited_operators_can_read(role: str, path: str) -> None:
    response = _as(role).get(f"{BASE}/{path}", HTTP_HOST=HOST)

    assert response.status_code == 200, response.content


@pytest.mark.django_db
@pytest.mark.parametrize("method,path", LIFECYCLE + ROOT_ONLY)
def test_support_cannot_change_anything(method: str, path: str) -> None:
    assert _send(_as("support"), method, path) == 403


@pytest.mark.django_db
@pytest.mark.parametrize("method,path", ROOT_ONLY)
def test_admin_cannot_use_super_admin_actions(method: str, path: str) -> None:
    assert _send(_as("admin"), method, path) == 403


@pytest.mark.django_db
@pytest.mark.parametrize("method,path", LIFECYCLE)
def test_admin_may_run_lab_lifecycle_and_settlements(method: str, path: str) -> None:
    assert _send(_as("admin"), method, path) != 403


@pytest.mark.django_db
def test_unknown_role_cannot_even_read() -> None:
    # The stored role decides, whatever a validly signed token claims.
    assert _send(_as("owner", claim="super_admin"), "get", "tenants") == 403


@pytest.mark.django_db
@pytest.mark.parametrize("role", ["support", "admin", "super_admin"])
def test_invited_operator_gets_exactly_the_invited_role(role: str) -> None:
    email = f"new.{role.replace('_', '')}@labflow.app"
    with patch("apps.platform.views_users._require_totp", return_value=None):
        invited = _as("super_admin").post(
            f"{BASE}/users/invite",
            {"email": email, "role": role},
            format="json",
            HTTP_HOST=HOST,
        )
    assert invited.status_code == 200, invited.content
    match = re.search(r"/platform-enroll#(\S+)", str(mail.outbox[-1].body))
    assert match is not None
    enrolled = APIClient().post(
        f"{BASE}/users/enroll",
        {"token": match.group(1), "password": PASSWORD},
        format="json",
        HTTP_HOST=HOST,
    )
    assert enrolled.status_code == 200, enrolled.content

    login = APIClient().post(
        f"{BASE}/auth/login",
        {"email": email, "password": PASSWORD},
        format="json",
        HTTP_HOST=HOST,
    )

    assert PlatformUser.objects.get(email=email).role == role
    assert login.json()["user"]["role"] == role


@pytest.mark.django_db
def test_an_unknown_invite_role_is_rejected() -> None:
    with patch("apps.platform.views_users._require_totp", return_value=None):
        response = _as("super_admin").post(
            f"{BASE}/users/invite",
            {"email": "odd@labflow.app", "role": "root"},
            format="json",
            HTTP_HOST=HOST,
        )

    assert response.status_code == 422


@pytest.mark.django_db
def test_support_operator_can_still_set_up_two_factor() -> None:
    assert _send(_as("support"), "post", "auth/totp/enroll") == 200


@pytest.mark.django_db
def test_platform_refresh_cookie_is_a_session_cookie() -> None:
    operator = PlatformUserFactory(totp_enabled=False)
    client = APIClient()
    login = client.post(
        f"{BASE}/auth/login",
        {"email": operator.email, "password": "SuperAdminPassword123!"},
        format="json",
        HTTP_HOST=HOST,
    )
    refreshed = client.post(f"{BASE}/auth/refresh", HTTP_HOST=HOST)

    for response in (login, refreshed):
        assert response.status_code == 200, response.content
        cookie = response.cookies["labflow_refresh"]
        assert cookie["max-age"] == "" and cookie["expires"] == ""
        assert cookie["httponly"] is True
