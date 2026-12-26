"""The operator's own settings (``platform_setting``), as the server uses them."""

from __future__ import annotations

from typing import Any, Final

from apps.core.models import PlatformSetting

_TOGGLE_DEFAULTS: Final[dict[str, bool]] = {
    "new_signups_enabled": True,
    "maintenance_mode": False,
}


def section_value(key: str) -> dict[str, Any]:
    row = PlatformSetting.objects.filter(key=key).first()
    return dict(row.value) if row and isinstance(row.value, dict) else {}


def platform_toggles() -> dict[str, bool]:
    saved = section_value("platform_toggles")
    return {
        name: bool(saved.get(name, default))
        for name, default in _TOGGLE_DEFAULTS.items()
    }


def maintenance_mode() -> bool:
    return platform_toggles()["maintenance_mode"]
