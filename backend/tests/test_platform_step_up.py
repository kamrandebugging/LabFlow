"""Fresh-code check on sensitive platform writes (Doc 04 §12.1)."""

from __future__ import annotations

import time
import uuid
from typing import Any
from unittest.mock import patch

import pyotp
import pytest
from django.core.cache import cache

from apps.core.models import PlatformAudit, PlatformUser, Tenant
from apps.platform.auth_service import MAX_LOGIN_ATTEMPTS_PER_EMAIL
from tests.factories.core import TEST_TOTP_SECRET, PlatformUserFactory
from tests.platform_client import HEADER, OperatorClient, fresh_code

HOST = "localhost"
BASE = "/api/v1/platform"
ANY = uuid.UUID(int=7)

SENSITIVE = [
    ("post", f"subscriptions/{ANY}/mark-paid"),
    ("post", f"subscriptions/{ANY}/change-plan"),
    ("post", f"tenants/{ANY}/subscription"),
    ("put", f"access/{ANY}"),
    ("put", "settings"),
    ("post", f"tenants/{ANY}/suspend"),
    ("post", f"tenants/{ANY}/reactivate"),
    ("post", f"tenants/{ANY}/offboard"),
    ("post", f"tenants/{ANY}/complete-offboarding"),
    ("post", f"tenants/{ANY}/owner/enrollment-link"),
    ("post", f"tenants/{ANY}/owner/reset-2fa"),
    ("post", "plans"),
    ("post", f"plans/{ANY}/retire"),
    ("post", "users/invite"),
    ("post", f"users/{ANY}/disable"),
]


@pytest.fixture(autouse=True)
def _clear_cache() -> Any:
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def operator() -> Any:
    return PlatformUserFactory(totp_enabled=True)


@pytest.fixture
def lab() -> Any:
    """A lab row without a schema: these tests stop before any lab data."""
    lab = Tenant(slug="stepuplab", schema_name="tenant_stepuplab", name="Step Up Lab")
    lab.status = Tenant.Status.ACTIVE
    lab.auto_create_schema = False
    lab.save()
    return lab


def _suspend(operator: PlatformUser, lab: Tenant, code: str | None) -> Any:
    extra = {} if code is None else {HEADER: code}
    client = OperatorClient(operator)
    # Passing the header, even blank, stops the client adding a good one.
    return client.post(
        f"{BASE}/tenants/{lab.id}/suspend",
        {"reason": "Test"},
        format="json",
        HTTP_HOST=HOST,
        **{HEADER: "", **extra},  # type: ignore[arg-type]
    )


def _is_active(lab: Tenant) -> bool:
    return Tenant.objects.get(pk=lab.pk).status == Tenant.Status.ACTIVE


@pytest.mark.django_db
@pytest.mark.parametrize("code,expected", [("", "step_up_required"), ("000000", None)])
@pytest.mark.parametrize("method,path", SENSITIVE)
def test_every_sensitive_write_refuses_a_missing_or_wrong_code(
    operator: Any, method: str, path: str, code: str, expected: str | None
) -> None:
    response = getattr(OperatorClient(operator), method)(
        f"{BASE}/{path}", {}, format="json", HTTP_HOST=HOST, **{HEADER: code}
    )

    assert response.status_code == 403, response.content
    assert response.json()["code"] == (expected or "invalid_totp_code")


@pytest.mark.django_db
@pytest.mark.parametrize("method,path", SENSITIVE)
def test_support_is_refused_even_with_a_good_code(method: str, path: str) -> None:
    support = PlatformUserFactory(role="support", totp_enabled=True)

    response = getattr(OperatorClient(support, "support"), method)(
        f"{BASE}/{path}", {}, format="json", HTTP_HOST=HOST
    )

    assert response.status_code == 403
    assert response.json().get("code") not in ("step_up_required", "invalid_totp_code")


@pytest.mark.django_db
def test_only_the_code_showing_now_works_and_only_once(operator: Any, lab: Any) -> None:
    good = fresh_code(operator)
    step = int(time.time()) // 30
    totp = pyotp.TOTP(TEST_TOTP_SECRET)

    for stale in (totp.at((step - 1) * 30), totp.at((step + 1) * 30)):
        refused = _suspend(operator, lab, stale)
        assert refused.json()["code"] == "invalid_totp_code"
    assert _is_active(lab)

    assert _suspend(operator, lab, good).status_code == 200
    assert not _is_active(lab)

    Tenant.objects.filter(pk=lab.pk).update(status=Tenant.Status.ACTIVE)
    replay = _suspend(operator, lab, good)
    assert (replay.status_code, replay.json()["code"]) == (403, "totp_code_used")
    assert _is_active(lab)


@pytest.mark.django_db
def test_wrong_codes_lock_the_step_up_even_for_the_right_code(
    operator: Any, lab: Any
) -> None:
    for _ in range(MAX_LOGIN_ATTEMPTS_PER_EMAIL):
        assert _suspend(operator, lab, "000000").status_code == 403

    locked = _suspend(operator, lab, fresh_code(operator))

    assert locked.status_code == 429
    assert locked.json()["code"] == "rate_limited"
    assert 0 < int(locked["Retry-After"]) <= 15 * 60
    assert _is_active(lab)
    failures = PlatformAudit.objects.filter(action="auth.step_up_failed")
    assert failures.count() == MAX_LOGIN_ATTEMPTS_PER_EMAIL


@pytest.mark.django_db
def test_a_good_code_resets_the_count(operator: Any, lab: Any) -> None:
    for _ in range(MAX_LOGIN_ATTEMPTS_PER_EMAIL - 1):
        _suspend(operator, lab, "000000")
    assert _suspend(operator, lab, fresh_code(operator)).status_code == 200

    assert _suspend(operator, lab, "000000").status_code == 403


@pytest.mark.django_db
def test_a_code_spent_on_signing_in_cannot_authorise_a_write(
    operator: Any, lab: Any
) -> None:
    code = fresh_code(operator)
    client = OperatorClient(operator)
    challenge = client.post(
        f"{BASE}/auth/login",
        {"email": operator.email, "password": "SuperAdminPassword123!"},
        format="json",
        HTTP_HOST=HOST,
    ).json()
    signed_in = client.post(
        f"{BASE}/auth/totp/verify",
        {
            "email": operator.email,
            "challenge_id": challenge["challenge_id"],
            "code": code,
        },
        format="json",
        HTTP_HOST=HOST,
    )
    assert signed_in.status_code == 200, signed_in.content

    assert _suspend(operator, lab, code).json()["code"] == "totp_code_used"
    assert _is_active(lab)


@pytest.mark.django_db
def test_the_check_fails_closed_when_the_counter_store_is_down(
    operator: Any, lab: Any
) -> None:
    code = fresh_code(operator)
    with patch("apps.platform.step_up._count_attempt", side_effect=OSError("down")):
        response = _suspend(operator, lab, code)

    assert response.status_code == 503
    assert _is_active(lab)
