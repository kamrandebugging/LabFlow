"""The staff Inbox API."""

from __future__ import annotations

import uuid
from datetime import timedelta
from typing import Any

import pytest
from django.core.management import CommandError, call_command
from django.db import DatabaseError, transaction
from django.utils import timezone
from django_tenants.utils import schema_context

from apps.accounts.models import AuditLog, Role
from apps.core.models import WhatsAppNumber
from apps.whatsapp.client import FakeClient, RemoteTemplate, parse_templates
from apps.whatsapp.models import (
    Conversation,
    Message,
    QuickReply,
    WhatsAppSetting,
    WhatsAppTemplate,
)
from tests.factories import BranchFactory, WhatsAppTemplateFactory
from tests.whatsapp.conftest import PATIENT_NUMBER, STRANGER

pytestmark = [pytest.mark.django_db, pytest.mark.tenancy]


@pytest.fixture
def chat(lab: Any, say: Any) -> str:
    """One patient conversation that is waiting for staff."""
    lab.report(lab.patient())
    say(lab, "I want to book home sampling")
    with schema_context(lab.schema):
        return str(Conversation.objects.get().pk)


def _send(api: Any, chat: str, **data: Any) -> Any:
    payload = {"client_key": str(uuid.uuid4()), **data}
    return api("POST", f"conversations/{chat}/messages", payload)


def _close_window(lab: Any) -> None:
    with schema_context(lab.schema):
        Conversation.objects.update(
            last_inbound_at=timezone.now() - timedelta(hours=25)
        )


class TestRoles:
    @pytest.mark.parametrize("role", [Role.TECHNICIAN, Role.PATHOLOGIST])
    def test_lab_bench_is_refused_everywhere(
        self, lab: Any, chat: str, role: str
    ) -> None:
        api = lab.api(lab.staff(role))
        base = f"conversations/{chat}"
        for method, path in [
            ("GET", "summary"),
            ("GET", "conversations"),
            ("GET", base),
            ("GET", f"{base}/messages"),
            ("POST", f"{base}/messages"),
            ("GET", f"{base}/patient"),
            ("POST", f"{base}/opt-in"),
            ("POST", f"{base}/read"),
            ("POST", f"{base}/take-over"),
            ("POST", f"{base}/hand-back"),
            ("POST", f"{base}/mark-answered"),
            ("GET", "quick-replies"),
            ("GET", "templates"),
            ("GET", "settings"),
        ]:
            assert api(method, path, {}).status_code == 403, (method, path)

    @pytest.mark.parametrize("role", [Role.RECEPTION, Role.OWNER, Role.MANAGER])
    def test_front_desk_can_read_and_reply(
        self, lab: Any, chat: str, role: str
    ) -> None:
        api = lab.api(lab.staff(role))
        assert api("GET", "conversations").json()["results"][0]["id"] == chat
        assert _send(api, chat, body="Yes, we can come tomorrow.").status_code == 201

    def test_receptionist_cannot_change_settings(self, lab: Any) -> None:
        api = lab.api(lab.staff(Role.RECEPTION))
        assert api("PATCH", "settings", {"is_enabled": False}).status_code == 403
        assert api("POST", "quick-replies", {}).status_code == 403

    def test_no_token(self, lab: Any, client: Any) -> None:
        res = client.get(
            "/api/v1/whatsapp/conversations", HTTP_HOST="tenant-a.localhost"
        )
        assert res.status_code in (401, 403)


class TestIsolation:
    def test_lab_b_never_sees_lab_a(self, lab: Any, lab_b: Any, chat: str) -> None:
        api = lab_b.api(lab_b.staff(Role.OWNER))
        assert api("GET", "conversations").json()["results"] == []
        for path in ("", "/messages", "/patient"):
            assert api("GET", f"conversations/{chat}{path}").status_code == 404
        assert _send(api, chat, body="hello").status_code == 404
        assert api("POST", f"conversations/{chat}/take-over").status_code == 404

    def test_lab_a_token_is_refused_on_lab_b(self, lab: Any, lab_b: Any) -> None:
        user = lab.staff(Role.OWNER)
        lab.schema = lab_b.schema  # same token, other lab's address
        assert lab.api(user)("GET", "conversations").status_code in (401, 403)

    def test_other_branch_is_hidden_but_unknown_numbers_are_not(
        self, lab: Any, chat: str, say: Any
    ) -> None:
        with schema_context(lab.schema):
            other = BranchFactory()
        say(lab, "hello", number=STRANGER)
        api = lab.api(lab.staff(Role.RECEPTION, branch=other))
        shown = api("GET", "conversations").json()["results"]
        assert [c["number"] for c in shown] == [STRANGER]
        assert api("GET", f"conversations/{chat}/messages").status_code == 404
        assert api("GET", "summary").json() == {"unread": 1, "waiting": 1}


class TestSending:
    def test_reply_silences_the_bot_until_handed_back(
        self,
        lab: Any,
        chat: str,
        say: Any,
        django_capture_on_commit_callbacks: Any,
    ) -> None:
        api = lab.api(lab.staff(Role.RECEPTION))
        with django_capture_on_commit_callbacks(execute=True):
            assert _send(api, chat, body="Yes, tomorrow at 9.").status_code == 201
        assert FakeClient.sent[-1]["body"] == "Yes, tomorrow at 9."
        row = api("GET", f"conversations/{chat}").json()
        assert (row["bot_paused"], row["awaiting_since"], row["unread_count"]) == (
            True,
            None,
            0,
        )
        assert say(lab, "is my report ready?") == []
        assert api("GET", f"conversations/{chat}").json()["awaiting_since"]

        assert api("POST", f"conversations/{chat}/hand-back").status_code == 200
        assert "report ready" in say(lab, "is my report ready?")[0]
        with schema_context(lab.schema):
            actions = set(AuditLog.objects.values_list("action", flat=True))
        assert {"whatsapp.taken_over", "whatsapp.handed_back"} <= actions

    def test_take_over_without_replying(self, lab: Any, chat: str, say: Any) -> None:
        api = lab.api(lab.staff(Role.MANAGER))
        assert api("POST", f"conversations/{chat}/take-over").json()["bot_paused"]
        assert say(lab, "what are your timings") == []

    def test_free_text_is_refused_after_24_hours(self, lab: Any, chat: str) -> None:
        api = lab.api(lab.staff(Role.RECEPTION))
        row = api("GET", f"conversations/{chat}").json()
        assert row["window_open"] is True
        assert row["window_expires_at"]
        _close_window(lab)
        assert api("GET", f"conversations/{chat}").json()["window_open"] is False
        res = _send(api, chat, body="hello")
        assert (res.status_code, res.json()["error"]["code"]) == (409, "window_closed")
        with schema_context(lab.schema):
            assert not Message.objects.filter(sender="staff").exists()

    def test_template_works_after_24_hours_with_opt_in(
        self, lab: Any, chat: str, django_capture_on_commit_callbacks: Any
    ) -> None:
        with schema_context(lab.schema):
            template = WhatsAppTemplateFactory(
                body="Dear {{1}}, call {{2}}", param_count=2
            )
        _close_window(lab)
        api = lab.api(lab.staff(Role.RECEPTION))
        ask = {"template_id": str(template.pk)}
        assert _send(api, chat, **ask, params=["one"]).status_code == 422
        with django_capture_on_commit_callbacks(execute=True):
            res = _send(api, chat, **ask, params=["{{2}}", "us"])
        assert res.status_code == 201
        assert res.json()["body"] == "Dear {{2}}, call us"
        assert FakeClient.sent[-1]["params"] == ["{{2}}", "us"]

    def test_template_needs_opt_in_and_approval(self, lab: Any, say: Any) -> None:
        say(lab, "hello", number=STRANGER)
        with schema_context(lab.schema):
            chat = str(Conversation.objects.get().pk)
            good = WhatsAppTemplateFactory(body="Hi", param_count=0)
            bad = WhatsAppTemplateFactory(body="Hi", param_count=0, is_approved=False)
        _close_window(lab)
        api = lab.api(lab.staff(Role.OWNER))
        res = _send(api, chat, template_id=str(good.pk))
        assert res.json()["error"]["code"] == "opt_in_required"
        assert _send(api, chat, template_id=str(bad.pk)).status_code == 404

    def test_double_click_sends_once(self, lab: Any, chat: str) -> None:
        api = lab.api(lab.staff(Role.RECEPTION))
        key = str(uuid.uuid4())
        ids = {
            _send(api, chat, client_key=key, body="hello").json()["id"]
            for _ in range(2)
        }
        assert len(ids) == 1

    @pytest.mark.parametrize(
        "data",
        [
            {},
            {"body": ""},
            {"body": "x" * 4097},
            {"body": "x", "template_id": str(uuid.uuid4())},
            {"body": "x", "sender": "bot"},
        ],
    )
    def test_bad_requests(self, lab: Any, chat: str, data: dict[str, Any]) -> None:
        assert _send(lab.api(lab.staff(Role.OWNER)), chat, **data).status_code == 422

    def test_switched_off(self, lab: Any, chat: str) -> None:
        api = lab.api(lab.staff(Role.OWNER))
        assert api("PATCH", "settings", {"is_enabled": False}).status_code == 200
        res = _send(api, chat, body="hello")
        assert res.json()["error"]["code"] == "whatsapp_disabled"


class TestHistoryIsPermanent:
    @pytest.mark.parametrize("method", ["PUT", "PATCH", "DELETE"])
    def test_api_has_no_edit_or_delete(self, lab: Any, chat: str, method: str) -> None:
        api = lab.api(lab.staff(Role.OWNER))
        for path in (f"conversations/{chat}/messages", f"conversations/{chat}"):
            assert api(method, path, {}).status_code in (403, 404, 405)

    def test_database_refuses_too(self, lab: Any, chat: str) -> None:
        with schema_context(lab.schema):
            with pytest.raises(DatabaseError), transaction.atomic():
                Message.objects.update(body="changed")
            with pytest.raises(DatabaseError), transaction.atomic():
                Message.objects.all().delete()


class TestReading:
    def test_list_filters_search_and_paging(
        self, lab: Any, chat: str, say: Any
    ) -> None:
        say(lab, "what are your timings", number=STRANGER)
        api = lab.api(lab.staff(Role.OWNER))

        def numbers(query: str) -> list[str]:
            rows = api("GET", f"conversations?{query}").json()["results"]
            return [c["number"] for c in rows]

        assert numbers("") == [STRANGER, PATIENT_NUMBER]
        assert numbers("filter=waiting") == [PATIENT_NUMBER]
        assert numbers("q=0300111") == [PATIENT_NUMBER]
        assert numbers("q=Test Patient") == [PATIENT_NUMBER]
        assert numbers("q=MRN-") == [PATIENT_NUMBER]
        assert api("GET", "conversations?filter=x").status_code == 422
        page = api("GET", "conversations?limit=1").json()
        assert (len(page["results"]), page["has_more"]) == (1, True)

        assert api("POST", f"conversations/{chat}/read").json()["unread_count"] == 0
        assert numbers("filter=unread") == [STRANGER]

    def test_messages_oldest_first_with_status(self, lab: Any, say: Any) -> None:
        say(lab, "what are your timings")
        api = lab.api(lab.staff(Role.OWNER))
        chat = api("GET", "conversations").json()["results"][0]["id"]
        rows = api("GET", f"conversations/{chat}/messages").json()["results"]
        assert [(m["sender"], m["status"]) for m in rows] == [
            ("patient", None),
            ("bot", "sent"),
        ]

    def test_mark_answered(self, lab: Any, chat: str) -> None:
        api = lab.api(lab.staff(Role.OWNER))
        row = api("POST", f"conversations/{chat}/mark-answered").json()
        assert (row["awaiting_since"], row["bot_paused"]) == (None, False)

    def test_patient_panel(self, lab: Any, chat: str) -> None:
        api = lab.api(lab.staff(Role.RECEPTION))
        [patient] = api("GET", f"conversations/{chat}/patient").json()["results"]
        assert patient["mrn"].startswith("MRN-")
        assert patient["opted_in"] is True
        assert patient["reports"][0]["status"] == "final"
        assert isinstance(patient["invoices"][0]["total"], str)

    def test_opt_in_and_out(self, lab: Any, chat: str) -> None:
        api = lab.api(lab.staff(Role.RECEPTION))
        [patient] = api("GET", f"conversations/{chat}/patient").json()["results"]
        for wanted in (False, True):
            api(
                "POST",
                f"conversations/{chat}/opt-in",
                {"patient_id": patient["id"], "opted_in": wanted},
            )
            [now] = api("GET", f"conversations/{chat}/patient").json()["results"]
            assert now["opted_in"] is wanted
        stranger = lab.patient(phone="03005550000")
        res = api(
            "POST",
            f"conversations/{chat}/opt-in",
            {"patient_id": str(stranger.pk), "opted_in": True},
        )
        assert res.status_code == 404


class TestSettingsAndQuickReplies:
    def test_quick_reply_lifecycle(self, lab: Any) -> None:
        api = lab.api(lab.staff(Role.MANAGER))
        row = api(
            "POST", "quick-replies", {"title": "Hi", "body": "Hello", "language": "en"}
        ).json()
        assert api("GET", "quick-replies").json()["results"] == [row]
        assert api("DELETE", f"quick-replies/{row['id']}").status_code == 204
        assert api("DELETE", f"quick-replies/{row['id']}").status_code == 404

    def test_lab_cannot_set_its_own_number_id(self, lab: Any) -> None:
        api = lab.api(lab.staff(Role.OWNER))
        res = api("PATCH", "settings", {"phone_number_id": "100000000000002"})
        assert res.status_code == 422

    def test_cannot_switch_on_before_connecting(self, lab: Any) -> None:
        with schema_context(lab.schema):
            WhatsAppSetting.objects.all().delete()
        api = lab.api(lab.staff(Role.OWNER))
        assert api("GET", "settings").json()["is_connected"] is False
        assert api("PATCH", "settings", {"is_enabled": True}).status_code == 409


class TestCommands:
    def _configure(self, slug: str, number_id: str) -> None:
        call_command(
            "configure_whatsapp",
            slug,
            phone_number_id=number_id,
            display_number="+92 300 0000000",
            waba_id="55",
            verbosity=0,
        )

    def test_connects_a_lab_switched_off(self, tenant_a: Any) -> None:
        self._configure("tenant_a", "777")
        self._configure("tenant_a", "778")
        assert WhatsAppNumber.objects.get().phone_number_id == "778"
        with schema_context(tenant_a.schema_name):
            assert WhatsAppSetting.objects.get().is_enabled is False
            assert QuickReply.objects.count() == 4

    def test_two_labs_cannot_share_a_number(self, tenant_a: Any, tenant_b: Any) -> None:
        self._configure("tenant_a", "777")
        with pytest.raises(CommandError, match="Another lab"):
            self._configure("tenant_b", "777")

    def test_template_sync_retires_missing_ones(
        self, tenant_a: Any, monkeypatch: Any
    ) -> None:
        self._configure("tenant_a", "777")
        with schema_context(tenant_a.schema_name):
            WhatsAppTemplateFactory(name="old")
        monkeypatch.setattr(
            FakeClient,
            "list_templates",
            lambda self, waba_id: [RemoteTemplate("new", "en", "Hi", 0, True)],
        )
        call_command("sync_whatsapp_templates", "tenant_a", verbosity=0)
        with schema_context(tenant_a.schema_name):
            live = WhatsAppTemplate.objects.filter(is_approved=True)
            assert [t.name for t in live] == ["new"]


def test_only_plain_utility_templates_are_kept() -> None:
    def row(name: str, category: str = "UTILITY", *parts: Any) -> dict[str, Any]:
        body = {"type": "BODY", "text": "Hi {{1}}"}
        return {
            "name": name,
            "language": "en",
            "category": category,
            "status": "APPROVED",
            "components": [body, *parts],
        }

    kept = parse_templates(
        [
            row("good"),
            row("promo", "MARKETING"),
            row("image", "UTILITY", {"type": "HEADER", "format": "IMAGE"}),
            row(
                "button", "UTILITY", {"type": "BUTTONS", "buttons": [{"url": "{{1}}"}]}
            ),
            "junk",
        ]
    )
    assert [(t.name, t.param_count) for t in kept] == [("good", 1)]
