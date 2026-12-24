"""The only code that talks to Meta.

``CloudClient`` calls the WhatsApp Cloud API at one fixed host through
``apps.core.safe_fetch`` (HTTPS only, no redirects, capped body).
``FakeClient`` is for tests and local work: it sends nothing and is refused at
boot outside the dev/test settings, so production can never pretend to send.
"""

from __future__ import annotations

import json
import re
import uuid
from dataclasses import dataclass
from typing import Any, Protocol
from urllib.parse import quote

from django.conf import settings
from django.utils.module_loading import import_string

from apps.core import safe_fetch

GRAPH_HOST = "graph.facebook.com"
FAKE_CLIENT_PATH = "apps.whatsapp.client.FakeClient"


class SendError(Exception):
    """Meta (or the network) refused the message."""

    def __init__(self, code: str, detail: str = "", *, refused: bool = False) -> None:
        super().__init__(code)
        self.code = code
        #: Meta said no, so nothing was delivered. A timeout is not a no.
        self.refused = refused
        self.detail = detail[:500]


@dataclass(frozen=True)
class Recipient:
    """A phone number, or the business-scoped user id when it is hidden."""

    number: str | None = None
    user_id: str | None = None

    def payload(self) -> dict[str, str]:
        if self.number:
            return {"to": self.number}
        return {"recipient": self.user_id or ""}


@dataclass(frozen=True)
class RemoteTemplate:
    name: str
    language: str
    body: str
    param_count: int
    is_approved: bool


class WhatsAppClient(Protocol):
    def send_text(self, *, phone_number_id: str, to: Recipient, body: str) -> str: ...

    def send_template(
        self,
        *,
        phone_number_id: str,
        to: Recipient,
        name: str,
        language: str,
        params: list[str],
    ) -> str: ...

    def list_templates(self, *, waba_id: str) -> list[RemoteTemplate]: ...


def _parse(content: bytes) -> dict[str, Any]:
    try:
        parsed = json.loads(content or b"{}")
    except ValueError:
        return {}
    return parsed if isinstance(parsed, dict) else {}


class CloudClient:
    def _url(self, *path: str) -> str:
        version = str(settings.WHATSAPP_API_VERSION)
        return "/".join(
            [f"https://{GRAPH_HOST}", version, *(quote(p, safe="") for p in path)]
        )

    def _headers(self) -> dict[str, str]:
        token = str(settings.WHATSAPP_ACCESS_TOKEN or "")
        if not token:
            raise SendError("not_configured", "WHATSAPP_ACCESS_TOKEN is not set.")
        return {"Authorization": f"Bearer {token}"}

    def _send(self, phone_number_id: str, payload: dict[str, Any]) -> str:
        headers = self._headers()
        try:
            response = safe_fetch.post(
                self._url(phone_number_id, "messages"),
                json_body={"messaging_product": "whatsapp", **payload},
                headers=headers,
                timeout=20,
            )
        except (safe_fetch.SafeFetchError, safe_fetch.UnsafeURLError) as exc:
            # No exception text: it can hold the request.
            raise SendError("network_error", type(exc).__name__) from exc
        data = _parse(response.content)
        if response.status_code >= 300:
            error = data.get("error")
            error = error if isinstance(error, dict) else {}
            raise SendError(
                str(error.get("code") or f"http_{response.status_code}"),
                str(error.get("message") or ""),
                refused=400 <= response.status_code < 500,
            )
        messages = data.get("messages")
        if isinstance(messages, list) and messages and isinstance(messages[0], dict):
            provider_id = str(messages[0].get("id") or "")
            if provider_id:
                return provider_id
        raise SendError("bad_response", "Meta returned no message id.")

    def send_text(self, *, phone_number_id: str, to: Recipient, body: str) -> str:
        return self._send(
            phone_number_id,
            {
                "recipient_type": "individual",
                **to.payload(),
                "type": "text",
                # No preview: Meta's crawler would open the patient's link.
                "text": {"body": body, "preview_url": False},
            },
        )

    def send_template(
        self,
        *,
        phone_number_id: str,
        to: Recipient,
        name: str,
        language: str,
        params: list[str],
    ) -> str:
        template: dict[str, Any] = {"name": name, "language": {"code": language}}
        if params:
            template["components"] = [
                {
                    "type": "body",
                    "parameters": [{"type": "text", "text": p} for p in params],
                }
            ]
        return self._send(
            phone_number_id, {**to.payload(), "type": "template", "template": template}
        )

    def list_templates(self, *, waba_id: str) -> list[RemoteTemplate]:
        url = self._url(waba_id, "message_templates") + "?limit=200"
        try:
            response = safe_fetch.get(url, headers=self._headers(), timeout=20)
        except (safe_fetch.SafeFetchError, safe_fetch.UnsafeURLError) as exc:
            raise SendError("network_error", type(exc).__name__) from exc
        data = _parse(response.content)
        if response.status_code >= 300:
            raise SendError(f"http_{response.status_code}")
        rows = data.get("data")
        return parse_templates(rows if isinstance(rows, list) else [])


def parse_templates(rows: list[Any]) -> list[RemoteTemplate]:
    """Keep what the Inbox can send: UTILITY templates that are body text only.

    MARKETING is dropped on purpose (locked design: no marketing messages).
    A media header or a button with a variable needs input the picker does not
    collect, and Meta would reject the send.
    """
    kept: list[RemoteTemplate] = []
    for row in rows:
        if not isinstance(row, dict) or row.get("category") != "UTILITY":
            continue
        components = row.get("components")
        if not isinstance(components, list):
            continue
        body = ""
        usable = True
        for part in components:
            if not isinstance(part, dict):
                usable = False
                break
            kind = part.get("type")
            if kind == "BODY":
                body = str(part.get("text") or "")
            elif (
                kind == "HEADER"
                and part.get("format") != "TEXT"
                or kind != "FOOTER"
                and "{{" in json.dumps(part)
            ):
                usable = False
        numbers = {int(n) for n in re.findall(r"\{\{(\d+)\}\}", body)}
        named = re.search(r"\{\{\s*[A-Za-z_]", body)
        if (
            not usable
            or not body
            or named
            or numbers != set(range(1, len(numbers) + 1))
        ):
            continue
        kept.append(
            RemoteTemplate(
                name=str(row.get("name") or ""),
                language=str(row.get("language") or ""),
                body=body,
                param_count=len(numbers),
                is_approved=row.get("status") == "APPROVED",
            )
        )
    return [t for t in kept if t.name and t.language]


class FakeClient:
    """Sends nothing. Records calls so tests can look at them."""

    sent: list[dict[str, Any]] = []
    fail_with: SendError | None = None

    @classmethod
    def reset(cls) -> None:
        cls.sent = []
        cls.fail_with = None

    def _record(self, **call: Any) -> str:
        cls = type(self)
        if cls.fail_with is not None:
            raise cls.fail_with
        cls.sent.append(call)
        return f"wamid.fake.{uuid.uuid4().hex}"

    def send_text(self, *, phone_number_id: str, to: Recipient, body: str) -> str:
        return self._record(
            type="text", phone_number_id=phone_number_id, to=to, body=body
        )

    def send_template(
        self,
        *,
        phone_number_id: str,
        to: Recipient,
        name: str,
        language: str,
        params: list[str],
    ) -> str:
        return self._record(
            type="template",
            phone_number_id=phone_number_id,
            to=to,
            name=name,
            language=language,
            params=params,
        )

    def list_templates(self, *, waba_id: str) -> list[RemoteTemplate]:
        return []


def get_client() -> WhatsAppClient:
    client: WhatsAppClient = import_string(settings.WHATSAPP_CLIENT)()
    return client
