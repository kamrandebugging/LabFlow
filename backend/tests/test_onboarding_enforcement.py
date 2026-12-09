"""Task 10 (9 Dec 2026 audit): a temp password must be changed before any
other authenticated action — previously only a `must_change_password` flag
in the login response, never enforced server-side."""

from __future__ import annotations

from typing import Any

import pytest
from django.test import Client
from django_tenants.utils import tenant_context

from apps.accounts.auth_service import AuthService
from apps.accounts.models import StaffUser
from tests.factories.accounts import StaffUserFactory


def _headers(staff_user: StaffUser) -> dict[str, str]:
    session = AuthService.create_session(user=staff_user, tenant_id="tenant_a")
    return {
        "Authorization": f"Bearer {session['access']}",
        "Host": "tenant-a.localhost",
    }


@pytest.mark.django_db
def test_temp_password_user_blocked_from_other_routes_but_not_password_change(
    tenant_a: Any,
) -> None:
    with tenant_context(tenant_a):
        staff = StaffUserFactory(password_is_temporary=True)
        headers = _headers(staff)

    client = Client()
    blocked = client.get(
        "/api/v1/auth/sessions",
        HTTP_AUTHORIZATION=headers["Authorization"],
        HTTP_HOST=headers["Host"],
    )
    assert blocked.status_code == 403
    assert blocked.json()["error"]["code"] == "password_change_required"

    allowed = client.get(
        "/api/v1/auth/me",
        HTTP_AUTHORIZATION=headers["Authorization"],
        HTTP_HOST=headers["Host"],
    )
    assert allowed.status_code != 403
