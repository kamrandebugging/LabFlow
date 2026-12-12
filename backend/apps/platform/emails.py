"""Platform operator transactional email.

The raw token only ever exists inside the delivery task and the message itself:
it is never stored, logged or placed on the broker.
"""

from __future__ import annotations

import logging

from django.conf import settings
from django.core.mail import send_mail

logger = logging.getLogger(__name__)

PLATFORM_RESET_PATH = "/platform-reset-password"


def platform_base_url() -> str:
    """The operator-facing origin, from configuration only (never the request)."""
    base = str(getattr(settings, "FRONTEND_BASE_URL", "") or "").rstrip("/")
    return base or f"https://{settings.PLATFORM_BASE_DOMAIN}"


def platform_reset_link(raw_token: str) -> str:
    """Build the reset link.

    The token travels in the URL fragment, so it stays out of access logs and
    ``Referer`` headers.
    """
    return f"{platform_base_url()}{PLATFORM_RESET_PATH}#{raw_token}"


def send_platform_password_reset_email(email: str, raw_token: str) -> bool:
    """Email one reset link. Returns whether the mail transport accepted it."""
    try:
        send_mail(
            subject="Reset your LabFlow operator password",
            message=(
                "Use the link below to reset your LabFlow operator password. "
                "It expires in 60 minutes and can be used once:\n\n"
                f"{platform_reset_link(raw_token)}\n\n"
                "If you did not request this, you can ignore this email.\n"
            ),
            from_email=getattr(settings, "DEFAULT_FROM_EMAIL", None),
            recipient_list=[email],
            fail_silently=False,
        )
    except Exception as exc:
        # Transport errors can echo message content: log the type only.
        logger.error(
            "Platform password-reset email delivery failed: %s", type(exc).__name__
        )
        return False
    return True
