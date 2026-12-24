"""Meta's side of the door."""

from __future__ import annotations

import json
import time
from typing import Any

import pytest
from django.test import Client
from django_tenants.utils import schema_context

from apps.whatsapp.client import FakeClient
from apps.whatsapp.models import Conversation, Message, MessageEvent
from tests.whatsapp.conftest import (
    PATIENT_NUMBER,
    PHONE_ID_A,
    WEBHOOK,
    envelope,
    inbound,
    post_raw,
    sign,
)

pytestmark = [pytest.mark.django_db, pytest.mark.tenancy]


class TestHandshake:
    def _get(self, **params: str) -> Any:
        return Client(HTTP_HOST="localhost").get(
            WEBHOOK, {f"hub.{k}": v for k, v in params.items()}
        )

    def test_echoes_the_challenge(self) -> None:
        res = self._get(
            mode="subscribe", verify_token="test-verify-token", challenge="42<b>"
        )
        assert res.status_code == 200
        assert res.content == b"42<b>"
        assert res["Content-Type"].startswith("text/plain")

    @pytest.mark.parametrize(
        ("mode", "token"),
        [("subscribe", "wrong"), ("subscribe", ""), ("other", "test-verify-token")],
    )
    def test_refuses(self, mode: str, token: str) -> None:
        res = self._get(mode=mode, verify_token=token, challenge="42")
        assert res.status_code == 403
        assert b"42" not in res.content

    def test_refuses_everything_when_not_configured(self, settings: Any) -> None:
        settings.WHATSAPP_VERIFY_TOKEN = ""
        assert (
            self._get(mode="subscribe", verify_token="", challenge="1").status_code
            == 403
        )


class TestSignature:
    @pytest.mark.parametrize(
        "case", ["missing", "wrong_secret", "no_prefix", "tampered"]
    )
    def test_bad_signature_stores_nothing(self, lab: Any, case: str) -> None:
        raw = envelope(PHONE_ID_A, messages=[inbound("hello")])
        given = {
            "missing": None,
            "wrong_secret": sign(raw, "other"),
            "no_prefix": sign(raw).removeprefix("sha256="),
            "tampered": sign(raw + b" "),
        }[case]
        assert post_raw(raw, given).status_code == 401
        with schema_context(lab.schema):
            assert not Message.objects.exists()

    def test_no_secret_means_closed(self, lab: Any, settings: Any) -> None:
        settings.WHATSAPP_APP_SECRET = ""
        raw = envelope(PHONE_ID_A, messages=[inbound("hello")])
        assert post_raw(raw, sign(raw, "")).status_code == 401


class TestInbound:
    def test_redelivery_creates_no_duplicate_and_no_second_answer(
        self, lab: Any, django_capture_on_commit_callbacks: Any
    ) -> None:
        raw = envelope(PHONE_ID_A, messages=[inbound("what are your timings")])
        for _ in range(3):
            with django_capture_on_commit_callbacks(execute=True):
                assert post_raw(raw, sign(raw)).status_code == 200
        with schema_context(lab.schema):
            assert Message.objects.filter(direction="in").count() == 1
            assert Message.objects.filter(sender="bot").count() == 1
            assert Conversation.objects.get().unread_count == 1
        assert len(FakeClient.sent) == 1

    @pytest.mark.parametrize(
        "extra",
        [
            {"type": "image", "image": {"id": "1", "caption": "my slip"}},
            {"type": "audio", "audio": {"id": "1"}},
            {"type": "location", "location": {"latitude": 1}},
            {"type": "unsupported", "errors": [{"code": 131051}]},
            {"type": "image", "image": None},
            {"type": None},
            {"type": "interactive", "interactive": "junk"},
        ],
    )
    def test_non_text_is_stored_and_left_for_staff(
        self, lab: Any, say: Any, extra: dict[str, Any]
    ) -> None:
        assert say(lab, **extra) == []
        with schema_context(lab.schema):
            assert Message.objects.count() == 1
            assert Conversation.objects.get().needs_staff

    def test_reaction_asks_nothing(self, lab: Any, say: Any) -> None:
        say(lab, type="reaction", reaction={"emoji": "👍"})
        with schema_context(lab.schema):
            row = Conversation.objects.get()
            assert (row.unread_count, row.awaiting_since, row.window_open) == (
                0,
                None,
                False,
            )

    @pytest.mark.parametrize(
        "body",
        [
            b"[]",
            b"null",
            b'{"entry": 5}',
            b'{"entry": [{"changes": [{"field": "messages", "value": 3}]}]}',
            b'{"entry": [null, {"changes": [{"field": "other"}]}]}',
        ],
    )
    def test_odd_payloads_do_not_crash(self, body: bytes) -> None:
        assert post_raw(body, sign(body)).status_code == 200

    def test_unknown_number_id_is_ignored(self, lab: Any) -> None:
        raw = envelope("999", messages=[inbound("hi")])
        assert post_raw(raw, sign(raw)).status_code == 200
        with schema_context(lab.schema):
            assert not Message.objects.exists()

    def test_nul_and_bad_timestamp(self, lab: Any, say: Any) -> None:
        say(lab, "he\x00llo", timestamp="soon")
        with schema_context(lab.schema):
            assert Message.objects.get().body == "hello"

    def test_future_timestamp_cannot_stretch_the_window(
        self, lab: Any, say: Any
    ) -> None:
        say(lab, "hello", timestamp=str(int(time.time()) + 10**6))
        with schema_context(lab.schema):
            row = Conversation.objects.get()
            assert row.last_inbound_at is not None
            assert row.last_inbound_at.timestamp() <= time.time() + 1


class TestHiddenNumber:
    """Since 2026 WhatsApp may send a user id instead of the phone number."""

    USER = "PK.13491208655302741918"

    def test_message_is_kept_and_answered_to_the_user_id(
        self, lab: Any, say: Any
    ) -> None:
        say(lab, "what are your timings", number=None, from_user_id=self.USER)
        with schema_context(lab.schema):
            row = Conversation.objects.get()
            assert (row.wa_number, row.wa_user_id) == (None, self.USER)
        assert FakeClient.sent[0]["to"].payload() == {"recipient": self.USER}

    def test_known_chat_still_gets_no_report_without_the_number(
        self, lab: Any, say: Any
    ) -> None:
        lab.report(lab.patient())
        assert "ready" in say(lab, "report ready?", from_user_id=self.USER)[0]
        [reply] = say(lab, "report ready?", number=None, from_user_id=self.USER)
        assert "cannot share" in reply
        with schema_context(lab.schema):
            assert Conversation.objects.count() == 1

    def test_same_user_id_from_another_number_is_another_chat(
        self, lab: Any, say: Any
    ) -> None:
        say(lab, "hello", from_user_id=self.USER)
        say(lab, "hello", number="923001110002", from_user_id=self.USER)
        with schema_context(lab.schema):
            assert Conversation.objects.count() == 2


class TestStatuses:
    def _status(self, status: str, provider_id: str, **extra: Any) -> None:
        raw = envelope(
            PHONE_ID_A, statuses=[{"id": provider_id, "status": status, **extra}]
        )
        assert post_raw(raw, sign(raw)).status_code == 200

    def test_progress_and_failure_are_recorded(self, lab: Any, say: Any) -> None:
        say(lab, "what are your timings")
        with schema_context(lab.schema):
            sent = MessageEvent.objects.get(status="sent")
            provider_id = str(sent.provider_message_id)
        self._status("delivered", provider_id)
        self._status("delivered", provider_id)
        self._status("warning", provider_id)
        self._status("failed", provider_id, errors=[{"code": 131047, "title": "Late"}])
        with schema_context(lab.schema):
            assert MessageEvent.objects.filter(status="delivered").count() == 1
            failed = MessageEvent.objects.get(status="failed")
            assert (failed.error_code, failed.error_detail) == ("131047", "Late")
            assert Conversation.objects.get().needs_staff

    def test_unknown_id_is_ignored(self, lab: Any) -> None:
        self._status("read", "wamid.nobody")


class TestTenantRouting:
    def test_each_lab_gets_only_its_own_messages(
        self, lab: Any, lab_b: Any, say: Any
    ) -> None:
        say(lab, "hello from A")
        say(lab_b, "hello from B")
        for one, body in ((lab, "hello from A"), (lab_b, "hello from B")):
            with schema_context(one.schema):
                assert [m.body for m in Message.objects.all()] == [body]

    def test_a_patient_of_lab_a_is_a_stranger_to_lab_b(
        self, lab: Any, lab_b: Any, say: Any
    ) -> None:
        report = lab.report(lab.patient())
        [reply] = say(lab_b, f"report {report.sample.accession_id} ready?")
        assert "cannot share" in reply
        assert report.sample.accession_id not in reply

    def test_suspended_lab_is_ignored(self, lab: Any) -> None:
        lab.tenant.status = "suspended"
        lab.tenant.save()
        raw = envelope(PHONE_ID_A, messages=[inbound("hi")])
        assert post_raw(raw, sign(raw)).status_code == 200
        with schema_context(lab.schema):
            assert not Message.objects.exists()


def test_two_changes_in_one_delivery(lab: Any) -> None:
    raw = envelope(
        PHONE_ID_A,
        messages=[inbound("one"), inbound("two", number="923001110002")],
        contacts=[{"wa_id": PATIENT_NUMBER, "profile": {"name": "Test Name"}}],
    )
    json.loads(raw)
    assert post_raw(raw, sign(raw)).status_code == 200
    with schema_context(lab.schema):
        names = set(Conversation.objects.values_list("profile_name", flat=True))
    assert names == {"Test Name", ""}
