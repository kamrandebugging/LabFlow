"""Admin Foundation (Prompt 1) — Settings registry additions.

Locked Veyla Settings 2026-12-01: retention choice + five alert toggles are
registry-only (no migration); defaults preserve current behaviour (1-4 ON,
5 OFF); the PATCH endpoint writes audit rows per key like every other key.
"""

from __future__ import annotations

from typing import Any

import pytest
from django.contrib.auth.hashers import make_password
from django.test import Client
from django_tenants.utils import schema_context

from apps.accounts.jwt_engine import mint_access_token
from apps.accounts.models import AuditLog, Role, StaffUser
from apps.platform.settings_accessor import get_setting
from apps.platform.settings_registry import SETTING_REGISTRY, validate_setting

NEW_ALERT_KEYS = (
    "alert_queue_threshold",
    "alert_new_signin_places",
    "alert_source_trouble",
    "alert_morning_digest",
)


@pytest.fixture
def settings_owner(tenant_a: Any) -> StaffUser:
    with schema_context(tenant_a.schema_name):
        return StaffUser.objects.create(
            email="owner@adminfoundation.local",
            password_hash=make_password("OwnerSecretPass123!"),
            role=Role.OWNER,
            is_active=True,
            totp_enabled=True,
        )


def _token(user: StaffUser) -> str:
    token, _, _ = mint_access_token(
        staff_user_id=user.id, tenant_slug="tenant_a", role=user.role
    )
    return token


def _client() -> Client:
    return Client(HTTP_HOST="tenant-a.localhost")


class TestRegistryShape:
    def test_new_keys_present(self) -> None:
        for key in (
            *NEW_ALERT_KEYS,
            "alert_critical_chime",
            "record_retention_months",
        ):
            assert key in SETTING_REGISTRY

    def test_defaults_match_locked_design(self) -> None:
        """Locked: toggles 1-4 default ON, chime default OFF, retention 18."""
        for key in NEW_ALERT_KEYS:
            assert SETTING_REGISTRY[key].default == "true"
        assert SETTING_REGISTRY["alert_critical_chime"].default == "false"
        assert SETTING_REGISTRY["record_retention_months"].default == "18"

    @pytest.mark.parametrize("months", ["12", "18", "24", "36", "60"])
    def test_retention_accepts_locked_choices(self, months: str) -> None:
        assert validate_setting("record_retention_months", months) == int(months)

    @pytest.mark.parametrize("months", ["7", "0", "61", "abc"])
    def test_retention_rejects_invented_durations(self, months: str) -> None:
        with pytest.raises(ValueError):
            validate_setting("record_retention_months", months)


@pytest.mark.django_db
@pytest.mark.tenancy
class TestSettingsAPI:
    def test_owner_can_persist_alert_toggle(
        self, tenant_a: Any, settings_owner: StaffUser
    ) -> None:
        with schema_context(tenant_a.schema_name):
            res = _client().patch(
                "/api/v1/settings",
                data={"settings": {"alert_critical_chime": "true"}},
                content_type="application/json",
                HTTP_AUTHORIZATION=f"Bearer {_token(settings_owner)}",
            )
            assert res.status_code == 200, res.content
            assert get_setting("alert_critical_chime") is True
            assert AuditLog.objects.filter(action="tenant_setting.updated").exists()

    def test_reception_cannot_patch_settings(
        self, tenant_a: Any, settings_owner: StaffUser
    ) -> None:
        with schema_context(tenant_a.schema_name):
            reception = StaffUser.objects.create(
                email="reception@adminfoundation.local",
                password_hash=make_password("ReceptionSecret123!"),
                role=Role.RECEPTION,
                is_active=True,
            )
            res = _client().patch(
                "/api/v1/settings",
                data={"settings": {"alert_critical_chime": "true"}},
                content_type="application/json",
                HTTP_AUTHORIZATION=f"Bearer {_token(reception)}",
            )
            assert res.status_code == 403

    def test_retention_out_of_range_is_422(
        self, tenant_a: Any, settings_owner: StaffUser
    ) -> None:
        with schema_context(tenant_a.schema_name):
            res = _client().patch(
                "/api/v1/settings",
                data={"settings": {"record_retention_months": "13"}},
                content_type="application/json",
                HTTP_AUTHORIZATION=f"Bearer {_token(settings_owner)}",
            )
            assert res.status_code == 422
            # /api/v1/settings uses the flat {"code", "message"} error shape.
            assert res.json()["code"] == "invalid_setting_value"

    def test_get_exposes_new_keys_with_defaults(
        self, tenant_a: Any, settings_owner: StaffUser
    ) -> None:
        with schema_context(tenant_a.schema_name):
            res = _client().get(
                "/api/v1/settings",
                HTTP_AUTHORIZATION=f"Bearer {_token(settings_owner)}",
            )
            assert res.status_code == 200
            settings = res.json()["settings"]
            assert settings["alert_critical_chime"]["value"] is False
            assert settings["record_retention_months"]["value"] == 18
            # Pre-existing keys keep working (response only ever added to).
            assert "billing_hold_enabled" in settings
