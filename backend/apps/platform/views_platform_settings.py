"""Phase 2 Platform Commercial & Operational Settings views (Doc 15).

Covers:
- GET /api/v1/platform/settings
- PUT /api/v1/platform/settings (TOTP-gated write, audit, syncs Plan prices)
"""

import contextlib
import uuid
from collections.abc import Callable
from decimal import Decimal, InvalidOperation
from typing import Any, Final

from django.core.cache import cache
from django.db import transaction
from rest_framework import status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.ip import client_ip_or_blank
from apps.core.models import Plan, PlatformSetting
from apps.platform.platform_settings import platform_toggles, section_value
from apps.platform.step_up import require_step_up
from apps.platform.views import (
    IsAuthenticatedPlatformUser,
    PlatformJWTAuthentication,
    problem_response,
)
from apps.platform.views_admin import (
    _get_platform_user,
    _unauthorized,
    _write_platform_audit,
)
from apps.platform.views_metrics import METRICS_CACHE_KEY, lab_subscriptions


class _InvalidSettingError(ValueError):
    pass


def _price(value: object) -> str:
    try:
        price = Decimal(str(value))
    except InvalidOperation:
        price = Decimal("NaN")
    if not price.is_finite() or not 0 < price < 10**8:
        raise _InvalidSettingError("A price must be a number above zero.")
    if price != price.quantize(Decimal("0.01")):
        raise _InvalidSettingError("A price can have two decimals at most.")
    return f"{price:.2f}"


def _switch(value: object) -> bool:
    if not isinstance(value, bool):
        raise _InvalidSettingError("A switch must be true or false.")
    return value


def _whole(limit: int) -> Callable[[object], int]:
    def check(value: object) -> int:
        if isinstance(value, bool) or not isinstance(value, int):
            raise _InvalidSettingError("Enter a whole number.")
        if not 0 <= value <= limit:
            raise _InvalidSettingError(f"Enter a number from 0 to {limit}.")
        return value

    return check


#: Which plan each price belongs to.
_PRICED_PLANS: Final[dict[str, dict[str, str]]] = {
    "starter_price": {"name__iexact": "Starter"},
    "growth_price": {"name__iexact": "Growth"},
    "scale_price": {"name__iexact": "Scale"},
    "lifetime_single_price": {"name__icontains": "Lifetime (Single"},
    "lifetime_multi_price": {"name__icontains": "Lifetime (Multi"},
}

_SECTIONS: Final[dict[str, dict[str, Callable[[object], Any]]]] = {
    "commercial_tiers": {
        **dict.fromkeys(_PRICED_PLANS, _price),
        "annual_maintenance_pct": _whole(100),
    },
    "founding_offer": {"enabled": _switch, "slots_total": _whole(1000)},
    "platform_toggles": {
        "new_signups_enabled": _switch,
        "maintenance_mode": _switch,
    },
}


def _settings_data() -> dict[str, Any]:
    """The whole Settings page: what both reading and saving answer with."""
    # 1. Commercial Tiers: Read live prices from Plan table
    plans_by_name = {p.name.lower(): p for p in Plan.objects.filter(is_active=True)}

    starter_price = (
        f"{plans_by_name['starter'].price:.2f}"
        if "starter" in plans_by_name
        else "2999.00"
    )
    growth_price = (
        f"{plans_by_name['growth'].price:.2f}"
        if "growth" in plans_by_name
        else "5999.00"
    )
    scale_price = (
        f"{plans_by_name['scale'].price:.2f}" if "scale" in plans_by_name else "9999.00"
    )

    lifetime_single_plan = next(
        (
            p
            for name, p in plans_by_name.items()
            if "single" in name and "lifetime" in name
        ),
        None,
    )
    lifetime_multi_plan = next(
        (
            p
            for name, p in plans_by_name.items()
            if "multi" in name and "lifetime" in name
        ),
        None,
    )

    lifetime_single_price = (
        f"{lifetime_single_plan.price:.2f}" if lifetime_single_plan else "71999.00"
    )
    lifetime_multi_price = (
        f"{lifetime_multi_plan.price:.2f}" if lifetime_multi_plan else "143999.00"
    )

    annual_maintenance_pct = section_value("commercial_tiers").get(
        "annual_maintenance_pct", 15
    )

    commercial_tiers = {
        "starter_price": starter_price,
        "growth_price": growth_price,
        "scale_price": scale_price,
        "lifetime_single_price": lifetime_single_price,
        "lifetime_multi_price": lifetime_multi_price,
        "annual_maintenance_pct": annual_maintenance_pct,
    }

    # 2. Founding Offer
    founding_val = section_value("founding_offer")
    slots_used = lab_subscriptions().filter(plan__name__icontains="founding").count()

    founding_offer = {
        "slots_total": founding_val.get("slots_total", 10),
        "slots_used": slots_used,
        "enabled": founding_val.get("enabled", True),
    }

    return {
        "commercial_tiers": commercial_tiers,
        "founding_offer": founding_offer,
        "platform_toggles": platform_toggles(),
    }


class PlatformSettingsView(APIView):
    """GET / PUT /api/v1/platform/settings."""

    authentication_classes = [PlatformJWTAuthentication]
    permission_classes = [IsAuthenticatedPlatformUser]

    def get(self, request: Request) -> Response:
        user = _get_platform_user(request)
        if not user:
            return _unauthorized()

        return Response(_settings_data(), status=status.HTTP_200_OK)

    def put(self, request: Request) -> Response:
        user = _get_platform_user(request)
        if not user:
            return _unauthorized()

        totp_err = require_step_up(request, user)
        if totp_err:
            return totp_err

        data = request.data if isinstance(request.data, dict) else {}
        section = data.get("section")
        section_data = data.get("data")

        if not section or not isinstance(section_data, dict):
            return problem_response(
                code="validation_error",
                title="Validation error",
                detail="section and data dict are required.",
                status_code=422,
            )

        checks = _SECTIONS.get(str(section))
        if checks is None:
            return problem_response(
                code="unknown_section",
                title="Unknown settings section",
                detail=f"Section {section} is not supported.",
                status_code=422,
            )
        try:
            unknown = set(section_data) - set(checks)
            if unknown:
                raise _InvalidSettingError(f"Unknown setting: {sorted(unknown)[0]}.")
            clean = {key: checks[key](value) for key, value in section_data.items()}
        except _InvalidSettingError as exc:
            return problem_response(
                code="validation_error",
                title="Validation error",
                detail=str(exc),
                status_code=422,
            )

        with transaction.atomic():
            before_val = section_value(section)
            if section == "commercial_tiers":
                # The live Plan rows are what labs are charged.
                for key, plan in _PRICED_PLANS.items():
                    if key in clean:
                        Plan.objects.filter(**plan).update(price=Decimal(clean[key]))
            PlatformSetting.objects.update_or_create(
                key=section,
                defaults={"value": {**before_val, **clean}, "updated_by": user},
            )
            _write_platform_audit(
                actor_id=user.id,
                action="settings.updated",
                entity_type="platform_setting",
                entity_id=uuid.uuid4(),
                before={section: before_val},
                after={section: clean},
                ip=client_ip_or_blank(request),
                user_agent=request.META.get("HTTP_USER_AGENT"),
            )
        with contextlib.suppress(Exception):
            cache.delete(METRICS_CACHE_KEY)

        return Response(
            {"ok": True, "section": section, "data": clean, **_settings_data()},
            status=status.HTTP_200_OK,
        )
