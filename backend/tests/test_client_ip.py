"""Client-IP resolution must not be steerable by request headers."""

from __future__ import annotations

from types import SimpleNamespace

import pytest
from django.core.exceptions import ImproperlyConfigured
from django.test import override_settings

from apps.core.checks import check_trusted_proxies
from apps.core.ip import get_client_ip
from apps.core.middleware import AdminIPAllowlistMiddleware

CADDY = "172.18.0.5"
ATTACKER = "198.51.100.66"
OPERATOR = "203.0.113.10"
CLOUDFLARE_EDGE = "173.245.48.7"
CLOUDFLARE_EDGE_V6 = "2400:cb00::7"
CLOUDFLARE_CIDRS = "172.16.0.0/12,173.245.48.0/20,2400:cb00::/32"


def _resolve(**meta: str) -> str:
    return get_client_ip(SimpleNamespace(META=meta))


def test_forged_cloudflare_header_direct_to_caddy_is_ignored() -> None:
    assert (
        _resolve(
            REMOTE_ADDR=CADDY,
            HTTP_X_FORWARDED_FOR=ATTACKER,
            HTTP_CF_CONNECTING_IP=OPERATOR,
        )
        == ATTACKER
    )


@override_settings(TRUSTED_PROXY_CIDRS=CLOUDFLARE_CIDRS)
def test_forged_cloudflare_header_is_ignored_with_cloudflare_configured() -> None:
    assert (
        _resolve(
            REMOTE_ADDR=CADDY,
            HTTP_X_FORWARDED_FOR=f"{CLOUDFLARE_EDGE}, {ATTACKER}",
            HTTP_CF_CONNECTING_IP=OPERATOR,
        )
        == ATTACKER
    )


@override_settings(TRUSTED_PROXY_CIDRS=CLOUDFLARE_CIDRS)
@pytest.mark.parametrize(
    ("edge", "client"),
    [
        (CLOUDFLARE_EDGE, OPERATOR),
        (CLOUDFLARE_EDGE_V6, "2001:db8::10"),
    ],
)
def test_cloudflare_path_honours_cloudflare_header(edge: str, client: str) -> None:
    assert (
        _resolve(
            REMOTE_ADDR=CADDY,
            HTTP_X_FORWARDED_FOR=f"{client}, {edge}",
            HTTP_CF_CONNECTING_IP=client,
        )
        == client
    )


@pytest.mark.parametrize("cidrs", ["", CLOUDFLARE_CIDRS])
@pytest.mark.parametrize("hop", ["172.18.0.1", "10.0.0.9", "192.168.1.4", "::1"])
def test_private_last_hop_never_unlocks_the_cloudflare_header(
    hop: str, cidrs: str
) -> None:
    """Docker's gateway or the n8n container is not Cloudflare."""
    with override_settings(TRUSTED_PROXY_CIDRS=cidrs):
        assert (
            _resolve(
                REMOTE_ADDR=CADDY,
                HTTP_X_FORWARDED_FOR=f"{OPERATOR}, {hop}",
                HTTP_CF_CONNECTING_IP=OPERATOR,
            )
            == hop
        )


@pytest.mark.parametrize("raw", ["10.0.0.0/8 172.16.0.0/12", "10.0.0.0/99", "nope"])
def test_invalid_proxy_list_stops_startup(raw: str) -> None:
    with override_settings(TRUSTED_PROXY_CIDRS=raw):
        with pytest.raises(ImproperlyConfigured, match="TRUSTED_PROXY_CIDRS"):
            AdminIPAllowlistMiddleware(lambda request: request)
        assert [error.id for error in check_trusted_proxies(None)] == ["core.E003"]


@pytest.mark.parametrize("peer", [ATTACKER, "2001:db8::66"])
def test_untrusted_peer_cannot_forge_any_header(peer: str) -> None:
    assert (
        _resolve(
            REMOTE_ADDR=peer,
            HTTP_X_FORWARDED_FOR=f"{OPERATOR}, {CADDY}",
            HTTP_CF_CONNECTING_IP=OPERATOR,
        )
        == peer
    )


def test_forged_leftmost_forwarded_hop_is_ignored() -> None:
    assert (
        _resolve(REMOTE_ADDR=CADDY, HTTP_X_FORWARDED_FOR=f"{OPERATOR}, {ATTACKER}")
        == ATTACKER
    )


@pytest.mark.parametrize("forwarded", [{}, {"HTTP_X_FORWARDED_FOR": ""}])
def test_missing_forwarded_for_never_trusts_cloudflare_header(
    forwarded: dict[str, str],
) -> None:
    assert (
        _resolve(REMOTE_ADDR=CADDY, HTTP_CF_CONNECTING_IP=OPERATOR, **forwarded)
        == CADDY
    )


@pytest.mark.parametrize(
    "garbage",
    [
        "not-an-ip",
        "999.1.1.1",
        "203.0.113.10:443",
        "203.0.113.10/32",
        "<script>",
        "fe80::1%<script>",
    ],
)
class TestInvalidValues:
    def test_invalid_last_hop_falls_back_to_the_peer(self, garbage: str) -> None:
        assert (
            _resolve(
                REMOTE_ADDR=CADDY,
                HTTP_X_FORWARDED_FOR=f"{OPERATOR}, {garbage}",
                HTTP_CF_CONNECTING_IP=OPERATOR,
            )
            == CADDY
        )

    @override_settings(TRUSTED_PROXY_CIDRS=CLOUDFLARE_CIDRS)
    def test_invalid_cloudflare_header_falls_back_to_last_hop(
        self, garbage: str
    ) -> None:
        assert (
            _resolve(
                REMOTE_ADDR=CADDY,
                HTTP_X_FORWARDED_FOR=CLOUDFLARE_EDGE,
                HTTP_CF_CONNECTING_IP=garbage,
            )
            == CLOUDFLARE_EDGE
        )

    def test_invalid_peer_is_unknown(self, garbage: str) -> None:
        assert _resolve(REMOTE_ADDR=garbage, HTTP_X_FORWARDED_FOR=OPERATOR) == "unknown"


def test_ipv6_client_through_caddy() -> None:
    assert (
        _resolve(
            REMOTE_ADDR="::1",
            HTTP_X_FORWARDED_FOR="2001:DB8:0:0::66",
            HTTP_CF_CONNECTING_IP="2001:db8::10",
        )
        == "2001:db8::66"
    )


def test_ipv4_mapped_peer_is_matched_as_ipv4() -> None:
    assert (
        _resolve(REMOTE_ADDR=f"::ffff:{CADDY}", HTTP_X_FORWARDED_FOR=ATTACKER)
        == ATTACKER
    )
