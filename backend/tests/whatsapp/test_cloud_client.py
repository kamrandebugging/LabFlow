"""What is actually sent to Meta. The network is always replaced."""

from __future__ import annotations

import json
from typing import Any

import pytest

from apps.core import safe_fetch
from apps.whatsapp.client import CloudClient, Recipient, SendError


@pytest.fixture
def meta(monkeypatch: Any, settings: Any) -> dict[str, Any]:
    settings.WHATSAPP_ACCESS_TOKEN = "test-token"
    state: dict[str, Any] = {"status": 200, "body": {"messages": [{"id": "wamid.1"}]}}

    def fake_post(url: str, **kwargs: Any) -> safe_fetch.SafeResponse:
        state["url"], state["call"] = url, kwargs
        if state.get("raises"):
            raise safe_fetch.SafeFetchError("secret inside")
        return safe_fetch.SafeResponse(
            state["status"], json.dumps(state["body"]).encode()
        )

    monkeypatch.setattr(safe_fetch, "post", fake_post)
    return state


def _send(body: str = "hello") -> str:
    return CloudClient().send_text(
        phone_number_id="1/../2", to=Recipient(number="923001110001"), body=body
    )


def test_text(meta: dict[str, Any]) -> None:
    assert _send() == "wamid.1"
    assert meta["url"] == "https://graph.facebook.com/v24.0/1%2F..%2F2/messages"
    assert meta["call"]["headers"] == {"Authorization": "Bearer test-token"}
    sent = meta["call"]["json_body"]
    assert sent["to"] == "923001110001"
    assert sent["text"] == {"body": "hello", "preview_url": False}


def test_template(meta: dict[str, Any]) -> None:
    CloudClient().send_template(
        phone_number_id="1",
        to=Recipient(user_id="PK.1"),
        name="hi",
        language="ur",
        params=["a"],
    )
    sent = meta["call"]["json_body"]
    assert sent["recipient"] == "PK.1"
    assert "to" not in sent
    assert sent["template"]["components"][0]["parameters"] == [
        {"type": "text", "text": "a"}
    ]


@pytest.mark.parametrize(
    ("status", "body", "code"),
    [
        (400, {"error": {"code": 131047, "message": "late"}}, "131047"),
        (500, [], "http_500"),
        (302, {}, "http_302"),
        (200, {}, "bad_response"),
    ],
)
def test_refusals(meta: dict[str, Any], status: int, body: Any, code: str) -> None:
    meta["status"], meta["body"] = status, body
    with pytest.raises(SendError) as caught:
        _send()
    assert caught.value.code == code


def test_network_error_hides_details(meta: dict[str, Any]) -> None:
    meta["raises"] = True
    with pytest.raises(SendError) as caught:
        _send()
    assert (caught.value.code, caught.value.detail) == (
        "network_error",
        "SafeFetchError",
    )


def test_no_token(meta: dict[str, Any], settings: Any) -> None:
    settings.WHATSAPP_ACCESS_TOKEN = ""
    with pytest.raises(SendError, match="not_configured"):
        _send()
