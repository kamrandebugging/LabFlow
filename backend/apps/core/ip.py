"""Trusted-proxy aware client IP extraction (LAB-49 fix-up, security review).

The origin sits behind Caddy and, in production, Cloudflare. Only the
immediate peer may assert a client IP; a direct request must never have its
``X-Forwarded-For`` / ``CF-Connecting-IP`` trusted.

Caddy passes a client-supplied ``CF-Connecting-IP`` through unchanged, so a
trusted peer alone does not make that header genuine. It is honoured only when
the last ``X-Forwarded-For`` hop (the address that connected to Caddy) is a
trusted proxy with a public address, i.e. a Cloudflare edge. A private last hop
is the Docker gateway or another container, never Cloudflare, so the header is
ignored and the private address is returned.

``TRUSTED_PROXY_CIDRS`` defaults to loopback + RFC1918 (Docker/Caddy peers).
A Cloudflare-proxied deployment MUST add Cloudflare's published ranges to this
setting (and to Caddy's ``trusted_proxies``); see docs/security/edge-hardening.md.
"""

from __future__ import annotations

import ipaddress
from functools import lru_cache
from typing import Any

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured

_DEFAULT_TRUSTED = "127.0.0.1/32,::1/128,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16"


@lru_cache(maxsize=4)
def _networks(raw: str) -> tuple[ipaddress.IPv4Network | ipaddress.IPv6Network, ...]:
    networks = []
    for item in raw.split(","):
        value = item.strip()
        if not value:
            continue
        try:
            networks.append(ipaddress.ip_network(value, strict=False))
        except ValueError as exc:
            raise ImproperlyConfigured(
                f"TRUSTED_PROXY_CIDRS entry {value!r} is not a valid IP or CIDR "
                f"({exc}). Use comma-separated values."
            ) from exc
    return tuple(networks)


def trusted_proxy_networks() -> tuple[
    ipaddress.IPv4Network | ipaddress.IPv6Network, ...
]:
    """Parse ``TRUSTED_PROXY_CIDRS`` or raise ``ImproperlyConfigured``."""
    return _networks(
        str(
            getattr(settings, "TRUSTED_PROXY_CIDRS", _DEFAULT_TRUSTED)
            or _DEFAULT_TRUSTED
        )
    )


def parse_admin_allowlist(
    raw: str,
) -> tuple[ipaddress.IPv4Network | ipaddress.IPv6Network, ...]:
    """Parse ``ADMIN_ALLOWED_IPS`` (space-separated IPs/CIDRs) or raise.

    Unlike in ``TRUSTED_PROXY_CIDRS``, host bits are refused: ``203.0.113.10/8``
    is far more likely a typo than a request to admit sixteen million addresses.
    """
    networks = []
    for item in raw.split():
        try:
            networks.append(ipaddress.ip_network(item))
        except ValueError as exc:
            raise ImproperlyConfigured(
                f"ADMIN_ALLOWED_IPS entry {item!r} is not a valid IP or CIDR "
                f"({exc}). Use space-separated values."
            ) from exc
    return tuple(networks)


def _parse_ip(value: Any) -> ipaddress.IPv4Address | ipaddress.IPv6Address | None:
    """Parse one address; ``None`` for anything that is not a plain IP."""
    try:
        address = ipaddress.ip_address(str(value or "").strip())
    except ValueError:
        return None
    if isinstance(address, ipaddress.IPv6Address):
        # A zone ID may hold arbitrary text, so it never passes as an address.
        if address.scope_id is not None:
            return None
        # Dual-stack sockets report IPv4 peers as ::ffff:a.b.c.d.
        if address.ipv4_mapped is not None:
            return address.ipv4_mapped
    return address


def get_client_ip(request: Any) -> str:
    """Return the client IP, trusting forwarding headers only from a proxy.

    The result is always a valid IP address, or ``"unknown"``.
    """
    meta = getattr(request, "META", {}) or {}
    remote = _parse_ip(meta.get("REMOTE_ADDR"))
    if remote is None:
        return "unknown"
    networks = trusted_proxy_networks()

    def is_trusted(
        address: ipaddress.IPv4Address | ipaddress.IPv6Address,
    ) -> bool:
        return any(address in network for network in networks)

    if not is_trusted(remote):
        return str(remote)
    # Caddy appends the peer that connected to it, so only the last hop counts.
    forwarded = str(meta.get("HTTP_X_FORWARDED_FOR") or "")
    last_hop = _parse_ip(forwarded.split(",")[-1])
    if last_hop is None:
        return str(remote)
    is_internal = any(last_hop in network for network in _networks(_DEFAULT_TRUSTED))
    if is_trusted(last_hop) and not is_internal:
        cloudflare_ip = _parse_ip(meta.get("HTTP_CF_CONNECTING_IP"))
        if cloudflare_ip is not None:
            return str(cloudflare_ip)
    return str(last_hop)


def client_ip_or_blank(request: Any) -> str:
    """``get_client_ip`` for audit rows and sessions: ``""`` when unknown.

    Those columns are ``inet``; Django stores ``""`` as NULL but would fail on
    the word ``"unknown"``.
    """
    client_ip = get_client_ip(request)
    return "" if client_ip == "unknown" else client_ip
