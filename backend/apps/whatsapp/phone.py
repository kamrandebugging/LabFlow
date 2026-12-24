"""One canonical form for phone numbers: digits only, country code first.

WhatsApp always sends ``923001234567``. Reception types ``0300-1234567``. Both
must compare equal, and nothing else may.
"""

from __future__ import annotations

import re


def canonical_number(raw: str | None) -> str:
    """Digits only; ``00`` prefix dropped; a leading ``0`` becomes ``92``."""
    digits = re.sub(r"[^0-9]", "", raw or "")
    if digits.startswith("00"):
        return digits[2:]
    if digits.startswith("0"):
        return "92" + digits[1:]
    return digits


def stored_variants(canonical: str) -> list[str]:
    """Every digit string that canonicalises to ``canonical``."""
    if not canonical:
        return []
    variants = [canonical, "00" + canonical]
    if canonical.startswith("92") and not canonical[2:].startswith("0"):
        variants.append("0" + canonical[2:])
    return variants
