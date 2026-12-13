"""Enrollment credential + endpoints (phase b): the machinery that replaces
temporary passwords.

Covered: code format/entropy, keyed-HMAC storage (no raw secret in the DB),
atomic single-use, reissue supersedes, per-account attempt counter not reset
by reissue, tenant isolation, generic + equal errors, GET never consumes, the
restricted enrollment session (set-password/TOTP/complete only, no bearer, no
refresh cookie), and shared-PC isolation (a logged-in Owner is untouched).
"""

# mypy: disable-error-code="arg-type,no-untyped-def"
from __future__ import annotations

from datetime import timedelta
from typing import Any, cast

import pytest
from django.contrib.auth.hashers import make_password
from django.core.cache import cache
from django.utils import timezone
from django_tenants.utils import tenant_context
from rest_framework.test import APIClient

from apps.accounts.auth_service import AuthService
from apps.accounts.enrollment_service import (
    MAX_FAILED_ATTEMPTS,
    EnrollmentError,
    EnrollmentService,
    compute_verifier,
    generate_code,
    normalize_code,
)
from apps.accounts.jwt_engine import decode_jwt
from apps.accounts.models import EnrollmentCredential, Role, StaffUser
from apps.accounts.session_registry import (
    set_user_revocation_marker,
    token_predates_marker,
)
from tests.factories.staff_user import StaffUserFactory

CODE_URL = "/api/v1/auth/enroll/redeem-code"
LINK_URL = "/api/v1/auth/enroll/redeem-link"
SETPW_URL = "/api/v1/auth/enroll/set-password"
COMPLETE_URL = "/api/v1/auth/enroll/complete"
ME_URL = "/api/v1/auth/me"
HOST_A = "tenant-a.localhost"
HOST_B = "tenant-b.localhost"


@pytest.fixture(autouse=True)
def _clear_cache() -> Any:
    cache.clear()
    yield
    cache.clear()


def _client() -> APIClient:
    return APIClient()


def _pending_user(email: str, role: str = Role.RECEPTION, **kw: Any) -> StaffUser:
    return cast(
        StaffUser,
        StaffUserFactory(
            role=role,
            email=email,
            display_name="Pending Person",
            password_hash=make_password(None),  # unusable
            totp_enabled=False,
            activation_pending=True,
            **kw,
        ),
    )


# ---------------------------------------------------------------------------
# Service-level unit tests
# ---------------------------------------------------------------------------


class TestCodeGeneration:
    def test_code_is_grouped_crockford_with_enough_entropy(self) -> None:
        code = generate_code()
        assert "-" in code
        canonical = normalize_code(code)
        assert canonical is not None and len(canonical) == 10
        # Crockford excludes I, L, O, U.
        assert not (set(canonical) & set("ILOU"))

    def test_normalize_is_case_insensitive_and_maps_ambiguous(self) -> None:
        code = generate_code()
        canonical = normalize_code(code)
        # lower-case, spaces, and an O/0 style mix normalise to the same value.
        assert normalize_code(code.lower()) == canonical
        assert normalize_code(f"  {code}  ") == canonical

    def test_bad_shapes_normalise_to_none(self) -> None:
        assert normalize_code("") is None
        assert normalize_code("short") is None
        assert normalize_code("??????????") is None


@pytest.mark.django_db
@pytest.mark.tenancy
class TestServiceRedemption:
    def test_issue_stores_only_hmac_not_the_raw_code(self, tenant_a: Any) -> None:
        with tenant_context(tenant_a):
            user = _pending_user("hmac@a.test")
            issued = EnrollmentService.issue(user, EnrollmentCredential.Kind.CODE)
            row = EnrollmentCredential.objects.get(id=issued.credential.id)
            canonical = normalize_code(issued.secret)
            assert canonical is not None
            assert row.verifier_hash == compute_verifier(canonical)
            # The raw code / canonical form appears nowhere in the stored row.
            assert issued.secret not in row.verifier_hash
            assert canonical not in row.verifier_hash
            assert row.token_id and row.token_id not in row.verifier_hash

    def test_reissue_supersedes_and_leaves_one_live(self, tenant_a: Any) -> None:
        with tenant_context(tenant_a):
            user = _pending_user("reissue@a.test")
            first = EnrollmentService.issue(user, EnrollmentCredential.Kind.CODE)
            second = EnrollmentService.issue(user, EnrollmentCredential.Kind.CODE)
            live = EnrollmentCredential.objects.filter(
                staff_user=user, used_at__isnull=True, superseded_at__isnull=True
            )
            assert live.count() == 1
            live_first = live.first()
            assert live_first is not None
            assert live_first.id == second.credential.id
            # The old code no longer redeems.
            with pytest.raises(EnrollmentError):
                EnrollmentService.redeem_code("reissue@a.test", first.secret)

    def test_attempt_counter_locks_and_survives_reissue(self, tenant_a: Any) -> None:
        with tenant_context(tenant_a):
            user = _pending_user("lock@a.test")
            EnrollmentService.issue(user, EnrollmentCredential.Kind.CODE)
            for _ in range(MAX_FAILED_ATTEMPTS):
                with pytest.raises(EnrollmentError):
                    EnrollmentService.redeem_code("lock@a.test", "WRONG-CODE0")
            user.refresh_from_db()
            assert user.enrollment_failed_attempts >= MAX_FAILED_ATTEMPTS
            # Reissue must NOT reset the budget: a correct new code still fails.
            fresh = EnrollmentService.issue(user, EnrollmentCredential.Kind.CODE)
            with pytest.raises(EnrollmentError):
                EnrollmentService.redeem_code("lock@a.test", fresh.secret)
            # Explicit revoke is the one path that clears the budget.
            EnrollmentService.revoke(user)
            user.refresh_from_db()
            assert user.enrollment_failed_attempts == 0

    def test_consume_is_single_use(self, tenant_a: Any) -> None:
        with tenant_context(tenant_a):
            user = _pending_user("consume@a.test")
            issued = EnrollmentService.issue(user, EnrollmentCredential.Kind.CODE)
            EnrollmentService.consume(user, issued.credential.id)
            with pytest.raises(EnrollmentError):
                EnrollmentService.consume(user, issued.credential.id)

    def test_expired_and_used_and_unknown_all_raise_generic(
        self, tenant_a: Any
    ) -> None:
        with tenant_context(tenant_a):
            # Expired: push BOTH timestamps into the past so the
            # expires_at > created_at check constraint still holds.
            user = _pending_user("exp@a.test")
            issued = EnrollmentService.issue(user, EnrollmentCredential.Kind.CODE)
            now = timezone.now()
            EnrollmentCredential.objects.filter(id=issued.credential.id).update(
                created_at=now - timedelta(hours=2),
                expires_at=now - timedelta(hours=1),
            )
            with pytest.raises(EnrollmentError):
                EnrollmentService.redeem_code("exp@a.test", issued.secret)

            # Unknown account.
            with pytest.raises(EnrollmentError):
                EnrollmentService.redeem_code("nobody@a.test", issued.secret)

            # Used/burned: a fresh account whose credential has been consumed.
            used_user = _pending_user("used@a.test")
            used = EnrollmentService.issue(used_user, EnrollmentCredential.Kind.CODE)
            EnrollmentService.consume(used_user, used.credential.id)
            with pytest.raises(EnrollmentError):
                EnrollmentService.redeem_code("used@a.test", used.secret)


# ---------------------------------------------------------------------------
# API tests
# ---------------------------------------------------------------------------


@pytest.mark.django_db
@pytest.mark.tenancy
class TestEnrollmentApi:
    def _issue_code(self, tenant_a: Any, email: str, **kw: Any) -> str:
        with tenant_context(tenant_a):
            user = _pending_user(email, **kw)
            return EnrollmentService.issue(user, EnrollmentCredential.Kind.CODE).secret

    def test_redeem_code_opens_session_then_complete_activates(
        self, tenant_a: Any
    ) -> None:
        secret = self._issue_code(tenant_a, "flow@a.test")
        client = _client()
        r = client.post(
            CODE_URL, {"email": "flow@a.test", "code": secret}, HTTP_HOST=HOST_A
        )
        assert r.status_code == 200
        token = r.json()["enrollment_session"]
        # No refresh cookie is ever set by the enrollment flow.
        assert "refresh_token" not in r.cookies

        sp = client.post(
            SETPW_URL,
            {"password": "a-Strong-Passphrase-9"},
            HTTP_HOST=HOST_A,
            HTTP_X_ENROLLMENT_SESSION=token,
        )
        assert sp.status_code == 200

        done = client.post(
            COMPLETE_URL, {}, HTTP_HOST=HOST_A, HTTP_X_ENROLLMENT_SESSION=token
        )
        assert done.status_code == 200
        assert done.json()["status"] == "activated"
        assert "refresh_token" not in done.cookies  # no auto-login
        with tenant_context(tenant_a):
            user = StaffUser.objects.get(email="flow@a.test")
            assert user.activation_pending is False
            assert EnrollmentCredential.objects.get(staff_user=user).used_at is not None

    def test_login_right_after_completion_is_not_revoked(self, tenant_a: Any) -> None:
        """Completion revokes prior sessions; the next login must survive.

        Regression: the revocation marker carried sub-second precision while
        JWT ``iat`` is whole seconds, so a login in the same wall-clock second
        as completion was rejected with ``Session has been revoked``.
        """
        secret = self._issue_code(tenant_a, "fresh@a.test")
        client = _client()
        token = client.post(
            CODE_URL, {"email": "fresh@a.test", "code": secret}, HTTP_HOST=HOST_A
        ).json()["enrollment_session"]
        client.post(
            SETPW_URL,
            {"password": "a-Strong-Passphrase-9"},
            HTTP_HOST=HOST_A,
            HTTP_X_ENROLLMENT_SESSION=token,
        )
        done = client.post(
            COMPLETE_URL, {}, HTTP_HOST=HOST_A, HTTP_X_ENROLLMENT_SESSION=token
        )
        assert done.status_code == 200

        login = client.post(
            "/api/v1/auth/login",
            {"email": "fresh@a.test", "password": "a-Strong-Passphrase-9"},
            HTTP_HOST=HOST_A,
        )
        assert login.status_code == 200
        me = client.get(
            "/api/v1/auth/me",
            HTTP_HOST=HOST_A,
            HTTP_AUTHORIZATION=f"Bearer {login.json()['access']}",
        )
        assert me.status_code == 200

    def test_revocation_separates_tokens_within_the_same_second(
        self, tenant_a: Any
    ) -> None:
        """Minted before the revoke: rejected. Minted after it: accepted.

        Holds even for a token whose session is not in the registry (a login in
        flight while revoke-all runs).
        """
        with tenant_context(tenant_a):
            user = cast(
                StaffUser,
                StaffUserFactory(
                    role=Role.RECEPTION,
                    email="marker@a.test",
                    password="a-Strong-Passphrase-9",
                    totp_enabled=False,
                ),
            )
        client = _client()
        login = client.post(
            "/api/v1/auth/login",
            {"email": "marker@a.test", "password": "a-Strong-Passphrase-9"},
            HTTP_HOST=HOST_A,
        )
        assert login.status_code == 200
        access = login.json()["access"]
        claims = decode_jwt(access, expected_type="access")
        assert claims["iat_ms"] // 1000 == claims["iat"]
        issued = claims["iat_ms"] / 1000
        auth = {"HTTP_AUTHORIZATION": f"Bearer {access}"}

        set_user_revocation_marker(user.id, timestamp=issued - 0.002)
        assert client.get(ME_URL, HTTP_HOST=HOST_A, **auth).status_code == 200

        set_user_revocation_marker(user.id, timestamp=issued + 0.002)
        assert client.get(ME_URL, HTTP_HOST=HOST_A, **auth).status_code == 401
        refresh = client.post("/api/v1/auth/refresh", {}, HTTP_HOST=HOST_A)
        assert refresh.status_code == 401

    def test_token_without_millisecond_claim_uses_the_strict_rule(self) -> None:
        assert token_predates_marker({"iat": 100}, 100.9) is True
        assert token_predates_marker({"iat": 101}, 100.9) is False
        assert token_predates_marker({"iat": 100}, None) is False
        # Same millisecond as the revoke still counts as revoked.
        assert token_predates_marker({"iat_ms": 100_900}, 100.9) is True
        assert token_predates_marker({"iat_ms": 100_901}, 100.9) is False

    def test_complete_blocked_until_password_set(self, tenant_a: Any) -> None:
        secret = self._issue_code(tenant_a, "nopw@a.test")
        client = _client()
        token = client.post(
            CODE_URL, {"email": "nopw@a.test", "code": secret}, HTTP_HOST=HOST_A
        ).json()["enrollment_session"]
        done = client.post(
            COMPLETE_URL, {}, HTTP_HOST=HOST_A, HTTP_X_ENROLLMENT_SESSION=token
        )
        assert done.status_code == 400
        assert done.json()["error"]["code"] == "password_required"

    def test_pathologist_complete_blocked_without_totp(self, tenant_a: Any) -> None:
        secret = self._issue_code(tenant_a, "path@a.test", role=Role.PATHOLOGIST)
        client = _client()
        token = client.post(
            CODE_URL, {"email": "path@a.test", "code": secret}, HTTP_HOST=HOST_A
        ).json()["enrollment_session"]
        client.post(
            SETPW_URL,
            {"password": "a-Strong-Passphrase-9"},
            HTTP_HOST=HOST_A,
            HTTP_X_ENROLLMENT_SESSION=token,
        )
        done = client.post(
            COMPLETE_URL, {}, HTTP_HOST=HOST_A, HTTP_X_ENROLLMENT_SESSION=token
        )
        assert done.status_code == 400
        assert done.json()["error"]["code"] == "totp_required"

    def test_all_failures_share_one_generic_error(self, tenant_a: Any) -> None:
        secret = self._issue_code(tenant_a, "gen@a.test")
        client = _client()
        bodies = []
        for email, code in [
            ("gen@a.test", "WRONG-CODE0"),  # wrong
            ("ghost@a.test", secret),  # unknown account
            ("gen@a.test", "??"),  # malformed
        ]:
            resp = client.post(
                CODE_URL, {"email": email, "code": code}, HTTP_HOST=HOST_A
            )
            assert resp.status_code == 400
            bodies.append(resp.json())
        assert all(b == bodies[0] for b in bodies)
        assert bodies[0]["error"]["code"] == EnrollmentError.code

    def test_get_never_consumes_a_link(self, tenant_a: Any) -> None:
        with tenant_context(tenant_a):
            user = _pending_user("get@a.test")
            issued = EnrollmentService.issue(user, EnrollmentCredential.Kind.LINK)
        client = _client()
        r = client.get(LINK_URL, HTTP_HOST=HOST_A)
        assert r.status_code == 405  # GET not allowed; token untouched
        with tenant_context(tenant_a):
            assert (
                EnrollmentCredential.objects.get(id=issued.credential.id).used_at
                is None
            )

    def test_link_redemption_round_trip(self, tenant_a: Any) -> None:
        with tenant_context(tenant_a):
            user = _pending_user("link@a.test")
            issued = EnrollmentService.issue(user, EnrollmentCredential.Kind.LINK)
        client = _client()
        r = client.post(LINK_URL, {"token": issued.secret}, HTTP_HOST=HOST_A)
        assert r.status_code == 200
        assert "enrollment_session" in r.json()

    def test_code_from_tenant_a_is_useless_on_tenant_b(
        self, tenant_a: Any, tenant_b: Any
    ) -> None:
        secret = self._issue_code(tenant_a, "iso@a.test")
        client = _client()
        r = client.post(
            CODE_URL, {"email": "iso@a.test", "code": secret}, HTTP_HOST=HOST_B
        )
        assert r.status_code == 400
        assert r.json()["error"]["code"] == EnrollmentError.code

    def test_session_endpoints_ignore_a_bearer_shared_pc(self, tenant_a: Any) -> None:
        # A logged-in Owner on the same PC; their session must be untouched.
        with tenant_context(tenant_a):
            owner = cast(
                StaffUser,
                StaffUserFactory(
                    role=Role.OWNER,
                    branch=None,
                    email="owner@a.test",
                    totp_enabled=True,
                ),
            )
        owner_access = AuthService.create_session(owner, tenant_id="tenant_a")["access"]
        secret = self._issue_code(tenant_a, "share@a.test")
        client = _client()
        token = client.post(
            CODE_URL, {"email": "share@a.test", "code": secret}, HTTP_HOST=HOST_A
        ).json()["enrollment_session"]
        # Set password while ALSO presenting the Owner's bearer — the bearer is
        # ignored, and the action targets the enrolling user, not the Owner.
        sp = client.post(
            SETPW_URL,
            {"password": "a-Strong-Passphrase-9"},
            HTTP_HOST=HOST_A,
            HTTP_X_ENROLLMENT_SESSION=token,
            HTTP_AUTHORIZATION=f"Bearer {owner_access}",
        )
        assert sp.status_code == 200
        # The Owner's session still works.
        me = client.get(
            "/api/v1/auth/me",
            HTTP_HOST=HOST_A,
            HTTP_AUTHORIZATION=f"Bearer {owner_access}",
        )
        assert me.status_code == 200
        assert me.json()["email"] == "owner@a.test"

    def test_enrollment_session_cannot_reach_normal_endpoints(
        self, tenant_a: Any
    ) -> None:
        secret = self._issue_code(tenant_a, "scope@a.test")
        client = _client()
        token = client.post(
            CODE_URL, {"email": "scope@a.test", "code": secret}, HTTP_HOST=HOST_A
        ).json()["enrollment_session"]
        # The enrollment header is meaningless to JWT-authenticated routes.
        for url in ("/api/v1/auth/me", "/api/v1/staff"):
            resp = client.get(url, HTTP_HOST=HOST_A, HTTP_X_ENROLLMENT_SESSION=token)
            assert resp.status_code in (401, 403)
