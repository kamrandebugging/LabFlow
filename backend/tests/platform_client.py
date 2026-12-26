"""An API client that behaves like the platform console.

The console asks for the operator's authenticator code before every sensitive
write and sends it in ``X-Platform-TOTP``; this client does the same. Tests
about the code itself pass the header (or use a plain ``APIClient``).
"""

import time
from typing import Any, Final

import pyotp
from django.core.cache import cache
from rest_framework.test import APIClient

from apps.platform.auth_service import PlatformAuthService
from apps.platform.platform_jwt import platform_mint_access_token
from tests.factories.core import TEST_TOTP_SECRET

HEADER: Final[str] = "HTTP_X_PLATFORM_TOTP"


def fresh_code(user: Any) -> str:
    """The code showing now, usable even if this step was already spent."""
    if (left := 30 - time.time() % 30) < 4:  # not a code about to expire
        time.sleep(left + 0.1)
    totp = pyotp.TOTP(TEST_TOTP_SECRET)
    step = int(time.time()) // 30
    cache.delete(PlatformAuthService.totp_used_key(user, step))
    return totp.at(step * 30)


class OperatorClient(APIClient):
    """Signed in as ``user``; adds a fresh code to every write."""

    def __init__(self, user: Any, claim: str = "super_admin", **defaults: Any) -> None:
        super().__init__(**defaults)
        self.operator = user
        token, _jti, _exp = platform_mint_access_token(user.id, claim)
        self.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")

    def generic(self, *args: Any, **extra: Any) -> Any:
        if (
            args[0] not in ("GET", "HEAD", "OPTIONS")
            and self.operator.totp_enabled
            and HEADER not in extra
        ):
            extra[HEADER] = fresh_code(self.operator)
        return super().generic(*args, **extra)
