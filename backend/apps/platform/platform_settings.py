"""The operator's own settings (``platform_setting``), as the server uses them."""

from __future__ import annotations

from typing import Any, Final

from apps.core.models import PlatformSetting, Tenant
from apps.platform.access import current_subscriptions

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


def annual_maintenance_pct() -> int:
    """The yearly fee of a lifetime licence, as a percentage of its price."""
    return int(section_value("commercial_tiers").get("annual_maintenance_pct", 15))


def founding_offer() -> dict[str, Any]:
    """The founding offer: the one source for every screen that shows it."""
    saved = section_value("founding_offer")
    return {
        "enabled": bool(saved.get("enabled", True)),
        "slots_total": int(saved.get("slots_total", 10)),
        "slots_used": current_subscriptions()
        .filter(plan__name__icontains="founding")
        .exclude(tenant__status=Tenant.Status.DELETED)
        .count(),
    }
