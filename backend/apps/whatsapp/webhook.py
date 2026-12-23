"""The one URL Meta calls, on the platform host.

Trust rule: nothing in the body is read until the signature over the raw bytes
is correct. The lab is then chosen by ``phone_number_id`` alone.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import logging
from datetime import UTC, datetime
from typing import Any

from django.conf import settings
from django.http import HttpRequest, HttpResponse, JsonResponse
from django.utils import timezone
from django.utils.decorators import method_decorator
from django.views import View
from django.views.decorators.csrf import csrf_exempt
from django_tenants.utils import schema_context

from apps.core.models import Tenant, WhatsAppNumber
from apps.whatsapp.services import record_status, store_inbound

logger = logging.getLogger(__name__)


def _same(expected: str, given: str) -> bool:
    return bool(expected) and hmac.compare_digest(expected.encode(), given.encode())


def signature_is_valid(raw: bytes, header: str) -> bool:
    secret = str(settings.WHATSAPP_APP_SECRET or "")
    if not secret:
        return False
    digest = hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest()
    return _same(f"sha256={digest}", header)


@method_decorator(csrf_exempt, name="dispatch")
class WhatsAppWebhookView(View):
    """GET: Meta's handshake. POST: messages and delivery statuses."""

    http_method_names = ["get", "post"]

    def get(self, request: HttpRequest) -> HttpResponse:
        if request.GET.get("hub.mode") != "subscribe" or not _same(
            str(settings.WHATSAPP_VERIFY_TOKEN or ""),
            request.GET.get("hub.verify_token", ""),
        ):
            return HttpResponse(status=403)
        # text/plain: the echoed value must never render as HTML.
        return HttpResponse(
            request.GET.get("hub.challenge", ""), content_type="text/plain"
        )

    def post(self, request: HttpRequest) -> HttpResponse:
        if not signature_is_valid(
            request.body, request.headers.get("X-Hub-Signature-256", "")
        ):
            logger.warning("whatsapp webhook: bad signature")
            return JsonResponse({"error": "invalid_signature"}, status=401)
        try:
            payload = json.loads(request.body)
        except ValueError:
            return JsonResponse({"error": "invalid_body"}, status=400)
        # A database error is allowed to surface as a 500: Meta then redelivers,
        # and storing is idempotent.
        for value in _message_changes(payload):
            _ingest(value)
        return JsonResponse({"status": "ok"})


def _dicts(value: Any) -> list[dict[str, Any]]:
    if not isinstance(value, list):
        return []
    return [item for item in value if isinstance(item, dict)]


def _dict(value: Any) -> dict[str, Any]:
    return value if isinstance(value, dict) else {}


def _text(value: Any) -> str:
    # PostgreSQL text can hold neither NUL nor half of a surrogate pair.
    if not isinstance(value, str):
        return ""
    return value.replace("\x00", "").encode("utf-8", "replace").decode()


def _message_changes(payload: Any) -> list[dict[str, Any]]:
    return [
        _dict(change.get("value"))
        for entry in _dicts(_dict(payload).get("entry"))
        for change in _dicts(entry.get("changes"))
        if change.get("field") == "messages"
    ]


def _ingest(value: dict[str, Any]) -> None:
    phone_number_id = _text(_dict(value.get("metadata")).get("phone_number_id"))
    route = (
        WhatsAppNumber.objects.select_related("tenant")
        .filter(phone_number_id=phone_number_id)
        .first()
    )
    if route is None or route.tenant.status != Tenant.Status.ACTIVE:
        logger.warning("whatsapp webhook: no active lab for this number id")
        return
    schema = str(route.tenant.schema_name)
    with schema_context(schema):
        for message in _dicts(value.get("messages")):
            _ingest_message(schema, message, _dicts(value.get("contacts")))
        for status in _dicts(value.get("statuses")):
            _ingest_status(schema, status)


def _ingest_message(
    schema: str, message: dict[str, Any], contacts: list[dict[str, Any]]
) -> None:
    from apps.whatsapp.tasks import process_inbound_task

    provider_id = _text(message.get("id"))
    number = _text(message.get("from"))
    user_id = _text(message.get("from_user_id"))
    if not provider_id or not (number or user_id):
        logger.warning("whatsapp webhook: message without id or sender ignored")
        return
    kind, body = _content(message)
    stored = store_inbound(
        number=number or None,
        user_id=user_id or None,
        profile_name=_profile_name(contacts, number, user_id),
        provider_message_id=provider_id,
        kind=kind,
        body=body,
        sent_at=_timestamp(message.get("timestamp")),
    )
    if stored is None:
        return
    try:
        process_inbound_task.delay(schema, str(stored.pk))
    except Exception:
        # Stored and marked waiting, so staff will see it. A 500 here would only
        # make Meta redeliver a message we would then skip as a duplicate.
        logger.exception("whatsapp webhook: bot could not run for %s", stored.pk)


def _profile_name(contacts: list[dict[str, Any]], number: str, user_id: str) -> str:
    for contact in contacts:
        if (number and contact.get("wa_id") == number) or (
            user_id and contact.get("user_id") == user_id
        ):
            return _text(_dict(contact.get("profile")).get("name")).strip()
    return ""


def _content(message: dict[str, Any]) -> tuple[str, str]:
    """(kind, words). Media files are not downloaded; only a caption is kept."""
    kind = _text(message.get("type")) or "unsupported"
    part = _dict(message.get(kind))
    if kind == "text":
        return "text", _text(part.get("body"))
    if kind == "button":
        return "text", _text(part.get("text"))
    if kind == "interactive":
        choice = _dict(part.get(_text(part.get("type"))))
        return ("text", title) if (title := _text(choice.get("title"))) else (kind, "")
    if kind == "reaction":
        return kind, _text(part.get("emoji"))
    return kind[:40], _text(part.get("caption"))


def _timestamp(raw: Any) -> datetime:
    try:
        return datetime.fromtimestamp(int(raw), tz=UTC)
    except (TypeError, ValueError, OverflowError, OSError):
        return timezone.now()


def _ingest_status(schema: str, status: dict[str, Any]) -> None:
    from apps.whatsapp.tasks import apply_status_task

    errors = _dicts(status.get("errors"))
    error = errors[0] if errors else {}
    update = {
        "provider_message_id": _text(status.get("id")),
        "status": _text(status.get("status")),
        "error_code": str(error.get("code") or ""),
        "error_detail": _text(error.get("title")),
    }
    if not update["provider_message_id"] or record_status(**update):
        return
    # "delivered" can beat our own "sent" row by milliseconds.
    try:
        apply_status_task.apply_async(args=[schema, update], countdown=15)
    except Exception:
        logger.exception("whatsapp webhook: status update could not be queued")
