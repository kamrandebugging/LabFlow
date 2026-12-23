"""``ADMIN_ALLOWED_IPS`` enforcement on the Django admin."""

from __future__ import annotations

import os
import secrets
import subprocess
import sys
from typing import Any

import pytest
from cryptography.fernet import Fernet
from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from django.test import Client, override_settings

from apps.core.checks import check_admin_allowlist
from apps.core.middleware import AdminIPAllowlistMiddleware

CADDY = "172.18.0.5"
OPERATOR = "203.0.113.10"
OUTSIDER = "198.51.100.66"


def _get(path: str, peer: str, host: str = "localhost", **headers: Any) -> Any:
    return Client(HTTP_HOST=host, REMOTE_ADDR=peer).get(path, **headers)


def _assert_reaches_admin_login(response: Any) -> None:
    assert response.status_code == 302
    assert response["Location"].startswith("/admin/login/")


class TestConfiguredAllowlist:
    @pytest.fixture(autouse=True)
    def _allowlist(self) -> Any:
        with override_settings(
            ADMIN_ALLOWED_IPS=f"{OPERATOR} 192.0.2.0/24 2001:db8:1::/48"
        ):
            yield

    @pytest.mark.parametrize(
        "client_ip", [OPERATOR, "192.0.2.1", "192.0.2.254", "2001:db8:1::5"]
    )
    def test_allowed_ip_or_range_reaches_admin_login(self, client_ip: str) -> None:
        _assert_reaches_admin_login(_get("/admin/", client_ip))
        assert _get("/admin/login/", client_ip).status_code == 200

    @pytest.mark.parametrize(
        "client_ip", [OUTSIDER, "203.0.113.11", "192.0.3.1", "2001:db8:2::5"]
    )
    @pytest.mark.parametrize(
        "path", ["/admin", "/admin/", "/admin/login/", "/admin/no-such-page/"]
    )
    def test_other_ip_gets_404(self, path: str, client_ip: str) -> None:
        assert _get(path, client_ip).status_code == 404

    def test_client_ip_is_resolved_through_caddy(self) -> None:
        _assert_reaches_admin_login(
            _get("/admin/", CADDY, HTTP_X_FORWARDED_FOR=OPERATOR)
        )
        assert _get("/admin/", CADDY, HTTP_X_FORWARDED_FOR=OUTSIDER).status_code == 404

    def test_untrusted_peer_cannot_spoof_forwarded_for(self) -> None:
        response = _get("/admin/", OUTSIDER, HTTP_X_FORWARDED_FOR=OPERATOR)
        assert response.status_code == 404

    def test_forged_headers_through_caddy_are_denied(self) -> None:
        response = _get(
            "/admin/",
            CADDY,
            HTTP_X_FORWARDED_FOR=f"{OPERATOR}, {OUTSIDER}",
            HTTP_CF_CONNECTING_IP=OPERATOR,
        )
        assert response.status_code == 404

    def test_unresolvable_client_ip_is_denied(self) -> None:
        assert _get("/admin/", "not-an-ip").status_code == 404

    def test_non_admin_path_stays_open(self) -> None:
        assert _get("/readyz", OUTSIDER).status_code == 200

    @pytest.mark.usefixtures("tenant_a")
    def test_tenant_hosts_are_gated_too(self) -> None:
        host = "tenant-a.localhost"
        _assert_reaches_admin_login(_get("/admin/", OPERATOR, host))
        assert _get("/admin/", OUTSIDER, host).status_code == 404
        assert _get("/api/v1/auth/tenant", OUTSIDER, host).status_code == 200


class TestEmptyAllowlist:
    @override_settings(ADMIN_ALLOWED_IPS="")
    def test_dev_and_test_settings_leave_admin_open(self) -> None:
        assert settings.ADMIN_IP_ALLOWLIST_REQUIRED is False
        _assert_reaches_admin_login(_get("/admin/", OUTSIDER))

    @pytest.mark.parametrize("empty", ["", "   "])
    @pytest.mark.parametrize("client_ip", [OUTSIDER, CADDY, "127.0.0.1"])
    def test_required_allowlist_denies_everyone(
        self, empty: str, client_ip: str
    ) -> None:
        with override_settings(
            ADMIN_ALLOWED_IPS=empty, ADMIN_IP_ALLOWLIST_REQUIRED=True
        ):
            assert _get("/admin/", client_ip).status_code == 404
            assert _get("/readyz", client_ip).status_code == 200


class TestInvalidAllowlist:
    @pytest.mark.parametrize(
        "raw",
        [
            "203.0.113.0/33",
            "not-an-ip",
            f"{OPERATOR} bogus",
            f"{OPERATOR},192.0.2.1",
            "203.0.113.10/24",
        ],
    )
    def test_invalid_entry_fails_startup_and_system_check(self, raw: str) -> None:
        with override_settings(ADMIN_ALLOWED_IPS=raw):
            with pytest.raises(ImproperlyConfigured, match="ADMIN_ALLOWED_IPS"):
                AdminIPAllowlistMiddleware(lambda request: request)
            assert [error.id for error in check_admin_allowlist(None)] == ["core.E002"]

    @override_settings(ADMIN_ALLOWED_IPS=f"{OPERATOR} 192.0.2.0/24")
    def test_valid_allowlist_passes_the_system_check(self) -> None:
        assert check_admin_allowlist(None) == []


_BOOT = """
from config.wsgi import application
from django.conf import settings
from django.test import RequestFactory
from apps.core.middleware import AdminIPAllowlistMiddleware

gate = AdminIPAllowlistMiddleware(lambda request: None)
def status(path, ip):
    response = gate(RequestFactory().get(path, REMOTE_ADDR=ip))
    return response.status_code if response else "passed"

print(settings.SETTINGS_MODULE, status("/admin/", "203.0.113.10"),
      status("/admin/", "127.0.0.1"), status("/healthz", "198.51.100.66"))
"""


def _boot(module: str, allowlist: str | None) -> subprocess.CompletedProcess[str]:
    """Load the real settings module and WSGI app the way gunicorn does."""
    env = os.environ | {
        "DJANGO_SETTINGS_MODULE": module,
        "DJANGO_ALLOWED_HOSTS": "labflow.example",
        "DJANGO_SECRET_KEY": secrets.token_urlsafe(48),
        "JWT_SIGNING_KEY": secrets.token_urlsafe(48),
        "LABFLOW_TOTP_ENCRYPTION_KEY": Fernet.generate_key().decode(),
        "N8N_WEBHOOK_SECRET": secrets.token_urlsafe(48),
        "N8N_CALLBACK_HMAC_SECRET": secrets.token_urlsafe(48),
        "DATABASE_URL": "postgresql://user:unused@db.example:5432/labflow",
        "EMAIL_HOST": "smtp.example",
        "ADMIN_ALLOWED_IPS": allowlist or "",
    }
    if allowlist is None:
        del env["ADMIN_ALLOWED_IPS"]
    return subprocess.run(
        [sys.executable, "-c", _BOOT],
        cwd=settings.BASE_DIR,
        env=env,
        capture_output=True,
        text=True,
        timeout=120,
        check=False,
    )


class TestRealSettingsModules:
    @pytest.mark.parametrize("module", ["config.settings.prod", "config.settings.base"])
    @pytest.mark.parametrize(
        ("allowlist", "operator"), [(None, "404"), ("", "404"), (OPERATOR, "passed")]
    )
    def test_production_fails_closed(
        self, module: str, allowlist: str | None, operator: str
    ) -> None:
        result = _boot(module, allowlist)
        assert result.returncode == 0, result.stderr
        assert result.stdout.split() == [module, operator, "404", "passed"]

    def test_dev_stays_open_when_empty(self) -> None:
        result = _boot("config.settings.dev", "")
        assert result.returncode == 0, result.stderr
        assert result.stdout.split()[1:] == ["passed", "passed", "passed"]

    def test_production_refuses_to_boot_on_invalid_cidr(self) -> None:
        result = _boot("config.settings.prod", "203.0.113.0/99")
        assert result.returncode != 0
        assert "ADMIN_ALLOWED_IPS entry '203.0.113.0/99'" in result.stderr
