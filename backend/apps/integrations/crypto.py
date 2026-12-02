"""Encrypted-credential helper for integrations (Admin Foundation, Screen 5).

Reuses the repo's EXISTING encrypted-secret handling verbatim in mechanism:
Fernet keyed by ``settings.LABFLOW_TOTP_ENCRYPTION_KEY`` — the same key and
cipher used for ``StaffUser.totp_secret_encrypted``
(``apps/accounts/auth_service.py::_get_fernet``) and platform operator TOTP
secrets (``apps/platform/auth_service.py::_fernet``). No new scheme is
invented; only a module-local accessor so callers never touch plaintext.
"""

from __future__ import annotations

import json

from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings


def _get_fernet() -> Fernet:
    key = getattr(settings, "LABFLOW_TOTP_ENCRYPTION_KEY", None)
    if not key:
        raise RuntimeError("LABFLOW_TOTP_ENCRYPTION_KEY is not configured")
    if isinstance(key, str):
        key = key.encode()
    return Fernet(key)


def encrypt_credentials(creds: dict[str, str]) -> str:
    """Fernet-encrypt a credential mapping; returns the ciphertext token."""
    return _get_fernet().encrypt(json.dumps(creds).encode()).decode()


def decrypt_credentials(token: str | None) -> dict[str, str]:
    """Return the credential mapping, or {} when nothing is stored.

    Never logs the secret material (rule 7); InvalidToken is swallowed to a
    safe empty result so a bad row cannot crash the send path.
    """
    if not token:
        return {}
    try:
        raw = _get_fernet().decrypt(token.encode())
        data = json.loads(raw.decode())
        return data if isinstance(data, dict) else {}
    except (InvalidToken, ValueError, TypeError):
        return {}


def mask(value: str) -> str:
    """Last-4 reference for display; never the secret itself."""
    return value[-4:] if len(value) > 4 else ""
