"""Per-lab feature switches (console: Tenant Access & Feature Scopes).

A lab has a feature until the operator switches it off, so a missing row means
on. ``FeatureSwitchMiddleware`` refuses the API of a feature that is off; what
is not an address of its own (a referral partner on an invoice, a report sent
by WhatsApp, the bot) asks ``feature_enabled``.
"""

from __future__ import annotations

import re
from typing import Final

from django.db import connection

from apps.core.models import Tenant, TenantFeatureFlag

REFERRAL_PARTNERS: Final = "referral_partners"
SETTLEMENTS: Final = "settlements"
ADVANCED_ANALYTICS: Final = "advanced_analytics"
AUTOMATED_WHATSAPP: Final = "automated_whatsapp"

FEATURE_NAMES: Final[dict[str, str]] = {
    REFERRAL_PARTNERS: "Referral partners",
    SETTLEMENTS: "Settlements",
    ADVANCED_ANALYTICS: "Report analytics",
    AUTOMATED_WHATSAPP: "WhatsApp",
}

# The partner routes are mounted a second time under /api/v1/partners/.
_FEATURE_PATHS: Final[tuple[tuple[str, re.Pattern[str]], ...]] = (
    (
        REFERRAL_PARTNERS,
        re.compile(
            r"^/api/v1/(partners/)?"
            r"(referral-partners|referral-partner-names|revenue-share-rules)(/|$)"
        ),
    ),
    # The delivery callback reports on statements that were already sent.
    (
        SETTLEMENTS,
        re.compile(r"^/api/v1/(partners/)?settlements(?!/delivery-callback/?$)(/|$)"),
    ),
    (ADVANCED_ANALYTICS, re.compile(r"^/api/v1/reports/analytics(\.csv)?/?$")),
    (AUTOMATED_WHATSAPP, re.compile(r"^/api/v1/whatsapp(/|$)")),
)


def feature_for_path(path: str) -> str | None:
    return next((key for key, rx in _FEATURE_PATHS if rx.match(path)), None)


def feature_flags(tenant: Tenant) -> dict[str, bool]:
    """Every switch the console offers, with its state for this lab."""
    saved = dict(
        TenantFeatureFlag.objects.filter(
            tenant=tenant, flag_key__in=FEATURE_NAMES
        ).values_list("flag_key", "enabled")
    )
    return {key: saved.get(key, True) for key in FEATURE_NAMES}


def feature_enabled(tenant: Tenant | None, key: str) -> bool:
    return (
        tenant is None
        or not TenantFeatureFlag.objects.filter(
            tenant_id=tenant.pk, flag_key=key, enabled=False
        ).exists()
    )


def feature_enabled_here(key: str) -> bool:
    """``feature_enabled`` for the lab whose schema is active."""
    return not TenantFeatureFlag.objects.filter(
        tenant__schema_name=getattr(connection, "schema_name", "public"),
        flag_key=key,
        enabled=False,
    ).exists()


def switched_off_message(key: str) -> str:
    return (
        f"{FEATURE_NAMES[key]} is switched off for this lab. "
        "Please contact LabFlow to turn it on."
    )
