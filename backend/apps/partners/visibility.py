"""Who may see a referral partner's name (Doc 05 §4, RM-8).

Owner and Manager only. Every response that can carry the name goes through
these helpers, and an unknown role counts as not allowed.
"""

from __future__ import annotations

import re
from collections.abc import Mapping
from typing import Any

from apps.core.authorization import ADMIN

_REDACTED = "referral partner"
_FREE_TEXT_KEYS = ("reason", "reference")


def can_see_partner_names(role: str | None) -> bool:
    return role in ADMIN


def request_can_see_partner_names(context: Mapping[str, Any]) -> bool:
    """For serializers: read the caller's role from ``context["request"]``."""
    user = getattr(context.get("request"), "user", None)
    return can_see_partner_names(getattr(user, "role", None))


def redact_partner_name(value: Any, name: str | None) -> Any:
    """Return ``value`` with ``name`` removed from its staff-typed free text.

    Only ``*reason`` and ``*reference`` keys are rewritten, so a patient who
    shares the partner's name keeps their own.
    """
    words = (name or "").split()
    if not words:
        return value
    pattern = re.compile(
        r"(?<!\w)" + r"\s+".join(re.escape(w) for w in words) + r"(?!\w)",
        re.IGNORECASE,
    )

    def clean(node: Any) -> Any:
        if isinstance(node, dict):
            return {
                key: pattern.sub(_REDACTED, item)
                if isinstance(item, str) and str(key).endswith(_FREE_TEXT_KEYS)
                else clean(item)
                for key, item in node.items()
            }
        if isinstance(node, list):
            return [clean(item) for item in node]
        return node

    return clean(value)
