"""
LAB-35 (KAN-160): Tenant settings registry.

Doc 04 §10: Per-tenant key/value settings. Each key has a type, default,
validator, and description. New settings are added to the registry — never
requiring a migration (Doc 02 §5.12).

The six keys from Doc 04 §10.2 / seeds P-7:
- billing_hold_enabled: bool — block new invoices when True
- report_default_language: "en" | "ur" — patient-facing messages (A-16)
- report_link_validity_days: int 1-30 — signed report link TTL
- transfer_late_after_hours: int >= 1 — transfer exception threshold
- brand_display_name: str — tenant display name on reports
- brand_accent_colour: hex colour — brand accent on reports

Locked report design (Dec 2026 pack) branding additions — same registry
pattern, no migration needed (Doc 02 §5.12):
- brand_urdu_name: optional one-line Urdu lab name for the report header
- brand_uan: tenant UAN printed in the header/footer
- brand_whatsapp: tenant WhatsApp number printed in the header
- brand_website: tenant website host printed in the header/footer
"""

import base64
import binascii
import logging
import re
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

logger = logging.getLogger(__name__)

_HEX_COLOUR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")

# The abnormal/critical red of the locked report design. A tenant accent may
# never compete with it: red means abnormal/critical and nothing else.
_ABNORMAL_RED_HUE = 8.0  # degrees, #B42318
_ACCENT_RED_TOLERANCE = 20.0  # degrees of hue on either side that still clash


def _hex_to_hue_sat(hex_colour: str) -> tuple[float, float]:
    """(hue degrees, saturation 0-1) of a #rrggbb colour."""
    r = int(hex_colour[1:3], 16) / 255.0
    g = int(hex_colour[3:5], 16) / 255.0
    b = int(hex_colour[5:7], 16) / 255.0
    mx, mn = max(r, g, b), min(r, g, b)
    delta = mx - mn
    if delta == 0:
        return 0.0, 0.0
    if mx == r:
        hue = (60 * ((g - b) / delta) + 360) % 360
    elif mx == g:
        hue = 60 * ((b - r) / delta) + 120
    else:
        hue = 60 * ((r - g) / delta) + 240
    return hue, delta / mx if mx else 0.0


def _validate_bool(value: str) -> bool:
    """Parse 'true'/'false' (case-insensitive). Raises ValueError if invalid."""
    normalized = value.strip().lower()
    if normalized == "true":
        return True
    if normalized == "false":
        return False
    raise ValueError(f"Invalid boolean value: {value!r} (expected 'true' or 'false')")


def _validate_language(value: str) -> str:
    """Validate report language code. Raises ValueError if invalid."""
    normalized = value.strip().lower()
    if normalized in ("en", "ur"):
        return normalized
    raise ValueError(f"Invalid language: {value!r} (expected 'en' or 'ur')")


def _validate_link_validity_days(value: str) -> int:
    """Validate report link validity days (1-30). Raises ValueError if invalid."""
    try:
        days = int(value.strip())
    except (ValueError, AttributeError) as exc:
        raise ValueError(f"Invalid integer: {value!r}") from exc
    if not 1 <= days <= 30:
        raise ValueError(f"Out of range: {days} (expected 1-30 days)")
    return days


def _validate_transfer_late_hours(value: str) -> int:
    """Validate transfer late threshold hours (>= 1). Raises ValueError if invalid."""
    try:
        hours = int(value.strip())
    except (ValueError, AttributeError) as exc:
        raise ValueError(f"Invalid integer: {value!r}") from exc
    if hours < 1:
        raise ValueError(f"Out of range: {hours} (expected >= 1 hour)")
    return hours


_RETENTION_MONTH_CHOICES = (12, 18, 24, 36, 60)


def _validate_retention_months(value: str) -> int:
    """Validate the records-retention choice (12 | 18 | 24 | 36 | 60 months)."""
    try:
        months = int(value.strip())
    except (ValueError, AttributeError) as exc:
        raise ValueError(f"Invalid integer: {value!r}") from exc
    if months not in _RETENTION_MONTH_CHOICES:
        raise ValueError(
            f"Out of range: {months} (expected one of "
            f"{' / '.join(str(m) for m in _RETENTION_MONTH_CHOICES)})"
        )
    return months


def _validate_display_name(value: str) -> str:
    """Validate brand display name (max 100 chars; empty means 'use tenant name')."""
    stripped = value.strip()
    if len(stripped) > 100:
        raise ValueError("Display name must not exceed 100 characters")
    return stripped


def _validate_accent_colour(value: str) -> str:
    """Validate hex colour (#rrggbb) and reject red clashes.

    Locked report design rule: red (#B42318) means abnormal/critical and
    nothing else — a saturated near-red accent could be read as a flag, so
    tenant accents are validated against clashing with it. Raises ValueError
    for an invalid hex or a clashing red.
    """
    stripped = value.strip()
    if not _HEX_COLOUR_RE.match(stripped):
        raise ValueError(f"Invalid hex colour: {value!r} (expected #rrggbb)")
    hue, sat = _hex_to_hue_sat(stripped.lower())
    if sat >= 0.45 and (
        hue <= _ABNORMAL_RED_HUE + _ACCENT_RED_TOLERANCE
        or hue >= 360.0 - (_ACCENT_RED_TOLERANCE - _ABNORMAL_RED_HUE)
    ):
        raise ValueError(
            f"Accent colour {stripped!r} clashes with the reserved abnormal/"
            f"critical red (#B42318); choose a non-red brand colour"
        )
    return stripped.lower()


def _validate_logo_url(value: str) -> str:
    """Validate tenant logo URL or image data URI (empty disables logo)."""
    stripped = value.strip()
    if not stripped:
        return ""
    if len(stripped) > 2048:
        raise ValueError("Logo URL must not exceed 2048 characters")
    if any(ch.isspace() or ord(ch) < 32 for ch in stripped):
        raise ValueError("Logo URL must not contain whitespace or control characters.")
    lower = stripped.lower()
    if stripped.startswith("/") and not stripped.startswith(("//", "/\\")):
        return stripped
    if lower.startswith("https://"):
        return stripped
    data_prefixes = (
        "data:image/png;base64,",
        "data:image/jpeg;base64,",
        "data:image/jpg;base64,",
        "data:image/webp;base64,",
    )
    for prefix in data_prefixes:
        if lower.startswith(prefix):
            payload = stripped[len(prefix) :]
            if not payload:
                break
            try:
                base64.b64decode(payload, validate=True)
            except (binascii.Error, ValueError) as exc:
                raise ValueError("Invalid base64 image data URI.") from exc
            return stripped
    raise ValueError(
        "Logo URL must be an https:// URL, local / path, or base64 PNG/JPEG/WebP image."
    )


def _validate_brand_text(max_len: int, label: str) -> Callable[[str], str]:
    """Build a stripped-short-text validator (empty = not configured)."""

    def _validate(value: str) -> str:
        stripped = value.strip()
        if len(stripped) > max_len:
            raise ValueError(f"{label} must not exceed {max_len} characters")
        return stripped

    return _validate


_UAN_RE = re.compile(r"^[0-9+()\-\s]{5,32}$")


def _validate_phone_number(value: str) -> str:
    """Validate a printed phone-style number (UAN / WhatsApp); empty allowed."""
    stripped = value.strip()
    if not stripped:
        return ""
    if not _UAN_RE.match(stripped):
        raise ValueError(
            "Invalid phone number: use digits, +, -, spaces or brackets (max 32)"
        )
    return stripped


_HOSTNAME_RE = re.compile(
    r"^(https?://)?[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?"
    r"(\.[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?)+$"
)


def _validate_website(value: str) -> str:
    """Validate a bare website host (optional scheme, no path); empty allowed."""
    stripped = value.strip().rstrip("/")
    if not stripped:
        return ""
    if any(ch.isspace() for ch in stripped) or not _HOSTNAME_RE.match(stripped):
        raise ValueError("Invalid website: expected a domain such as ahadlab.pk")
    return stripped


@dataclass(frozen=True)
class SettingSpec:
    """Specification for a single tenant setting key."""

    key: str
    type_name: str
    default: str
    validator: Callable[[str], Any]
    description: str


# Registry of all known tenant setting keys (Doc 04 §10.2).
# New settings are added HERE — no migration needed (Doc 02 §5.12 DoD).
SETTING_REGISTRY: dict[str, SettingSpec] = {
    "billing_hold_enabled": SettingSpec(
        key="billing_hold_enabled",
        type_name="bool",
        default="false",
        validator=_validate_bool,
        description="Block new invoice creation when true (Doc 03 OQ-33).",
    ),
    "report_default_language": SettingSpec(
        key="report_default_language",
        type_name="language",
        default="en",
        validator=_validate_language,
        description="Default language for patient-facing messages (A-16).",
    ),
    "report_link_validity_days": SettingSpec(
        key="report_link_validity_days",
        type_name="int",
        default="7",
        validator=_validate_link_validity_days,
        description="Signed report link validity in days (1-30).",
    ),
    "transfer_late_after_hours": SettingSpec(
        key="transfer_late_after_hours",
        type_name="int",
        default="24",
        validator=_validate_transfer_late_hours,
        description="Hours after which a transfer is flagged late.",
    ),
    "brand_display_name": SettingSpec(
        key="brand_display_name",
        type_name="string",
        default="",
        validator=_validate_display_name,
        description="Tenant display name shown on reports.",
    ),
    "brand_accent_colour": SettingSpec(
        key="brand_accent_colour",
        type_name="colour",
        default="#0c5b4c",
        validator=_validate_accent_colour,
        description=(
            "Brand accent colour as #rrggbb. Validated so it can never clash "
            "with the reserved abnormal/critical red (#B42318)."
        ),
    ),
    "brand_urdu_name": SettingSpec(
        key="brand_urdu_name",
        type_name="string",
        default="",
        validator=_validate_brand_text(100, "Urdu lab name"),
        description="Optional one-line Urdu lab name printed under the English name.",
    ),
    "brand_uan": SettingSpec(
        key="brand_uan",
        type_name="string",
        default="",
        validator=_validate_phone_number,
        description="Tenant UAN printed in the report header and footer.",
    ),
    "brand_whatsapp": SettingSpec(
        key="brand_whatsapp",
        type_name="string",
        default="",
        validator=_validate_phone_number,
        description="Tenant WhatsApp number printed in the report header.",
    ),
    "brand_website": SettingSpec(
        key="brand_website",
        type_name="string",
        default="",
        validator=_validate_website,
        description="Tenant website host printed in the header and verification line.",
    ),
    "brand_logo_url": SettingSpec(
        key="brand_logo_url",
        type_name="string",
        default="",
        validator=_validate_logo_url,
        description="Optional lab logo URL or image data URI for printed receipts.",
    ),
    "hide_prices_for_technicians": SettingSpec(
        key="hide_prices_for_technicians",
        type_name="bool",
        default="false",
        validator=_validate_bool,
        description=(
            "Hide money and price fields from technicians on invoice list and detail."
        ),
    ),
    # --- Admin Foundation (locked Veyla Settings, 2026-12-01) -----------------
    # Registry-only additions (Doc 02 §5.12): no migration, table shape unchanged.
    "record_retention_months": SettingSpec(
        key="record_retention_months",
        type_name="retention_months",
        default="18",
        validator=_validate_retention_months,
        description=(
            "How long declined-result records are kept (12 | 18 | 24 | 36 | 60 "
            "months). Policy record only: nothing is purged automatically yet."
        ),
    ),
    "alert_queue_threshold": SettingSpec(
        key="alert_queue_threshold",
        type_name="bool",
        default="true",
        validator=_validate_bool,
        description="Alert when more than 40 results are waiting (fixed threshold).",
    ),
    "alert_new_signin_places": SettingSpec(
        key="alert_new_signin_places",
        type_name="bool",
        default="true",
        validator=_validate_bool,
        description="Ask to confirm sign-ins from a new country or device.",
    ),
    "alert_source_trouble": SettingSpec(
        key="alert_source_trouble",
        type_name="bool",
        default="true",
        validator=_validate_bool,
        description="Alert when a connected service goes Limited or Off.",
    ),
    "alert_morning_digest": SettingSpec(
        key="alert_morning_digest",
        type_name="bool",
        default="true",
        validator=_validate_bool,
        description="Yesterday's numbers by email at 08:00 Asia/Karachi.",
    ),
    "alert_critical_chime": SettingSpec(
        key="alert_critical_chime",
        type_name="bool",
        default="false",
        validator=_validate_bool,
        description="Short chime when a critical result arrives.",
    ),
}


def is_known_key(key: str) -> bool:
    """Return True if the key is in the registry."""
    return key in SETTING_REGISTRY


def get_default(key: str) -> str:
    """Return the default raw string value for a known key.

    Raises KeyError for unknown keys.
    """
    return SETTING_REGISTRY[key].default


def validate_setting(key: str, raw_value: str) -> Any:
    """Validate a raw string value for a known key, returning the parsed value.

    Raises:
        KeyError: if the key is not in the registry (unknown_setting_key).
        ValueError: if the value fails per-key validation.
    """
    spec = SETTING_REGISTRY[key]  # KeyError for unknown keys
    return spec.validator(raw_value)
