"""Cross-cutting security middleware (LAB-49 Phase 3.1/3.2/3.6, Phase 5.7).

- :class:`PayloadLimitMiddleware` — 413 before DRF parses an oversize body.
- :class:`SecurityHeadersMiddleware` — CSP (report-only), Permissions-Policy,
  COOP/CORP and ``Cache-Control: no-store`` on API JSON responses.
- :class:`InternalPathMiddleware` — ``/internal/*`` is refused for public
  source addresses even when Caddy is bypassed.
- :class:`AdminIPAllowlistMiddleware` — ``/admin/*`` is a 404 for any client IP
  outside ``ADMIN_ALLOWED_IPS``.
- :class:`DocsGateMiddleware` — API docs/schema are off unless explicitly on.
- :class:`OriginCheckMiddleware` — cookie-bearing auth routes reject a
  cross-site ``Origin`` header.
"""

from __future__ import annotations

import ipaddress
from typing import Any
from urllib.parse import urlparse

from django.conf import settings
from django.http import HttpResponse, JsonResponse

from apps.core.ip import (
    get_client_ip,
    parse_admin_allowlist,
    trusted_proxy_networks,
)

_ERROR_413 = {
    "error": {
        "code": "payload_too_large",
        "message": "Request body exceeds the configured limit.",
    }
}
_ERROR_404 = {"error": {"code": "not_found", "message": "Not found."}}
_ERROR_403 = {
    "error": {"code": "forbidden", "message": "Cross-origin request refused."}
}

_CSP_REPORT_ONLY = (
    "default-src 'self'; "
    "img-src 'self' data:; "
    "style-src 'self' 'unsafe-inline'; "
    "script-src 'self'; "
    "connect-src 'self'; "
    "frame-ancestors 'none'; "
    "base-uri 'self'; "
    "form-action 'self'"
)
_PERMISSIONS_POLICY = (
    "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()"
)


def _apply_security_headers(response: Any) -> None:
    """Headers Django does not emit by itself (shared with /healthz)."""
    response.setdefault("Content-Security-Policy-Report-Only", _CSP_REPORT_ONLY)
    response.setdefault("Permissions-Policy", _PERMISSIONS_POLICY)
    response.setdefault("Cross-Origin-Opener-Policy", "same-origin")
    response.setdefault("Cross-Origin-Resource-Policy", "same-origin")
    response.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")


class HealthzMiddleware:
    """Answer ``GET /healthz`` before host, SSL-redirect and tenant checks.

    The container healthcheck calls ``http://127.0.0.1:8000/healthz``. Under
    prod settings 127.0.0.1 is not an allowed host, ``SECURE_SSL_REDIRECT``
    sends a 301 to https and no tenant domain matches the IP, so the probe
    could never pass. Liveness only proves the process is up; it reads no
    data, so it is safe to answer here (task 16).
    """

    def __init__(self, get_response: Any) -> None:
        self.get_response = get_response

    def __call__(self, request: Any) -> Any:
        if request.path == "/healthz" and request.method in ("GET", "HEAD"):
            response = JsonResponse({"status": "ok"})
            # This returns before SecurityMiddleware, SecurityHeadersMiddleware
            # and XFrameOptionsMiddleware run, so set their headers here too.
            response.setdefault("X-Content-Type-Options", "nosniff")
            response.setdefault("X-Frame-Options", "DENY")
            _apply_security_headers(response)
            return response
        return self.get_response(request)


class TlsAskMiddleware:
    """Answer Caddy's on-demand TLS ``ask`` before host, SSL and tenant checks.

    Caddy calls ``http://backend:8000/internal/tls-check`` inside the Compose
    network. ``backend`` is neither an allowed host nor a tenant domain, and
    prod settings redirect plain http, so the request never reached the view
    and no certificate could be issued. Only private peers are answered;
    Caddy refuses ``/internal/*`` from outside.
    """

    _PATHS = ("/internal/tls-check", "/internal/tls-check/")

    def __init__(self, get_response: Any) -> None:
        self.get_response = get_response

    def __call__(self, request: Any) -> HttpResponse:
        if request.path not in self._PATHS:
            return self.get_response(request)
        if _is_public_address(request.META.get("REMOTE_ADDR")):
            return JsonResponse(_ERROR_404, status=404)

        from django_tenants.utils import get_public_schema_name, schema_context

        from apps.platform.tls import tls_check_view

        with schema_context(get_public_schema_name()):
            return tls_check_view(request)


class PayloadLimitMiddleware:
    """Reject bodies larger than ``DATA_UPLOAD_MAX_MEMORY_SIZE`` with 413."""

    def __init__(self, get_response: Any) -> None:
        self.get_response = get_response

    def __call__(self, request: Any) -> HttpResponse:
        limit = int(getattr(settings, "DATA_UPLOAD_MAX_MEMORY_SIZE", 0) or 0)
        content_length = getattr(request, "content_length", None)
        if content_length is None:
            raw_length = (getattr(request, "META", {}) or {}).get("CONTENT_LENGTH")
            try:
                content_length = int(raw_length) if raw_length else None
            except (TypeError, ValueError):
                content_length = None
        if limit and content_length is not None and content_length > limit:
            return JsonResponse(_ERROR_413, status=413)
        # A chunked body has no Content-Length, so the check above cannot see
        # its size. API clients send a length; refuse the ambiguous case rather
        # than promise a cap that is not enforced (security review 2026-11-12).
        transfer_encoding = (getattr(request, "META", {}) or {}).get(
            "HTTP_TRANSFER_ENCODING", ""
        )
        if (
            limit
            and content_length is None
            and "chunked" in str(transfer_encoding).lower()
        ):
            return JsonResponse(_ERROR_413, status=413)
        return self.get_response(request)


class SecurityHeadersMiddleware:
    """Headers Django does not emit by itself, plus no-store for API JSON."""

    def __init__(self, get_response: Any) -> None:
        self.get_response = get_response

    def __call__(self, request: Any) -> HttpResponse:
        response = self.get_response(request)
        _apply_security_headers(response)
        path = getattr(request, "path", "")
        if path.startswith("/api/"):
            response.setdefault("Cache-Control", "no-store, no-cache")
            response.setdefault("Pragma", "no-cache")
        return response


def _is_public_address(remote_addr: str | None) -> bool:
    """True only for a clearly public source address."""
    if not remote_addr:
        return True
    try:
        address = ipaddress.ip_address(remote_addr)
    except ValueError:
        return True
    return not (address.is_private or address.is_loopback or address.is_link_local)


class InternalPathMiddleware:
    """Refuse ``/internal/*`` to public clients; Caddy is not the only gate."""

    def __init__(self, get_response: Any) -> None:
        self.get_response = get_response

    def __call__(self, request: Any) -> HttpResponse:
        path = getattr(request, "path", "")
        if path.startswith("/internal/") and _is_public_address(get_client_ip(request)):
            return JsonResponse(_ERROR_404, status=404)
        return self.get_response(request)


class AdminIPAllowlistMiddleware:
    """Serve ``/admin/*`` only to clients in ``ADMIN_ALLOWED_IPS``.

    An empty allowlist denies everyone when ``ADMIN_IP_ALLOWLIST_REQUIRED`` is
    set (every settings module except dev and test) and is a no-op otherwise.
    The setting is parsed here, at startup, because a WSGI server does not run
    system checks: an invalid entry stops the server from booting.
    """

    def __init__(self, get_response: Any) -> None:
        self.get_response = get_response
        self.networks = parse_admin_allowlist(settings.ADMIN_ALLOWED_IPS)
        # The allowlist is only as good as the client IP, so a bad proxy list
        # stops the server too.
        trusted_proxy_networks()
        self.enforced = bool(self.networks) or settings.ADMIN_IP_ALLOWLIST_REQUIRED

    def __call__(self, request: Any) -> HttpResponse:
        # path_info is what the URL resolver matches; ``path`` adds SCRIPT_NAME.
        path = request.path_info
        if (
            self.enforced
            and (path == "/admin" or path.startswith("/admin/"))
            and not self._is_allowed(get_client_ip(request))
        ):
            return JsonResponse(_ERROR_404, status=404)
        return self.get_response(request)

    def _is_allowed(self, client_ip: str) -> bool:
        try:
            address = ipaddress.ip_address(client_ip)
        except ValueError:  # "unknown"
            return False
        return any(address in network for network in self.networks)


class DocsGateMiddleware:
    """Disable interactive docs/schema unless ``DOCS_ENABLED`` is true."""

    _PATHS = ("/api/schema", "/api/docs", "/api/redoc")

    def __init__(self, get_response: Any) -> None:
        self.get_response = get_response

    def __call__(self, request: Any) -> HttpResponse:
        if not getattr(settings, "DOCS_ENABLED", False):
            path = getattr(request, "path", "")
            if any(path.startswith(prefix) for prefix in self._PATHS):
                return JsonResponse(_ERROR_404, status=404)
        return self.get_response(request)


class OriginCheckMiddleware:
    """Reject cookie-bearing auth POSTs whose ``Origin`` is cross-site.

    Non-browser clients typically omit ``Origin``; that is accepted. A present
    ``Origin`` must match the request host (same scheme/host[:port]). This is
    defence in depth on top of ``SameSite=Lax`` (API2 A2-9, Phase 5.7).
    """

    _PATHS = (
        "/api/v1/auth/login",
        "/api/v1/auth/refresh",
        "/api/v1/auth/totp/verify",
    )

    def __init__(self, get_response: Any) -> None:
        self.get_response = get_response

    def __call__(self, request: Any) -> HttpResponse:
        path = getattr(request, "path", "")
        if request.method == "POST" and any(
            path == prefix or path == prefix + "/" for prefix in self._PATHS
        ):
            origin = request.META.get("HTTP_ORIGIN")
            if origin:
                parsed = urlparse(origin)
                host = request.get_host().split(":")[0]
                if parsed.hostname != host:
                    return JsonResponse(_ERROR_403, status=403)
        return self.get_response(request)
