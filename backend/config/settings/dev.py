"""
Local development settings for LabFlow.
Used for local testing and health checks.
"""

import os

from .base import *

DEBUG = True

# Local dev serves plain HTTP.
SECURE_SSL_REDIRECT = False
SECURE_HSTS_SECONDS = 0
DOCS_ENABLED = True

# Development fallback for local verification if env var is not set
SECRET_KEY = os.environ.get(
    "DJANGO_SECRET_KEY",
    "django-insecure-dev-only-secret-key-for-local-scaffold-boot",
)

ALLOWED_HOSTS = ["*"]

# Local-only mail sink. Production uses real SMTP (config/settings/prod.py);
# tests use locmem. In dev we have no SMTP host, so transactional mail — the
# enrollment link and password-reset link in particular — is written to the
# process log instead of silently failing against an empty EMAIL_HOST. This
# lets a local walkthrough read the one-time link without a mail server.
MAILERS = {
    "default": {
        "BACKEND": "django.core.mail.backends.console.EmailBackend",
    }
}
