"""Numbers change, families share phones, staff take over late.

Each case here once let a report, a chat or a message reach the wrong person.
"""

from __future__ import annotations

import importlib
import uuid
from types import SimpleNamespace
from typing import Any

import pytest
from django.apps import apps as django_apps
from django.db import connection
from django.utils import timezone
from django_tenants.utils import schema_context

from apps.accounts.models import AuditLog, Role
from apps.core.observability import scrub_event
from apps.patients.models import PatientConsent, PatientContact
from apps.patients.services import PatientService
from apps.reports.models import ReportAccessToken, ReportDelivery
from apps.whatsapp import bot, services, tasks
from apps.whatsapp.client import FakeClient, SendError
from apps.whatsapp.models import Conversation, Message, MessageEvent
from tests.factories import (
    AuditLogFactory,
    BranchFactory,
    PatientConsentFactory,
    PatientContactFactory,
    WhatsAppTemplateFactory,
)
from tests.whatsapp.conftest import PATIENT_NUMBER

pytestmark = pytest.mark.django_db

NEUTRAL = "cannot share report information"
NEW_PHONE = "0300-1110099"
NEW_NUMBER = "923001110099"


def _change_phone(lab: Any, patient: Any, phone: str) -> None:
    owner = lab.staff(Role.OWNER)
    with schema_context(lab.schema):
        PatientService.update_patient(owner, patient.pk, {"phone": phone})


class TestCorrectedPhone:
    def test_old_number_loses_access_and_new_one_gains_it(
        self, lab: Any, say: Any
    ) -> None:
        patient = lab.patient()
        lab.report(patient)
        with schema_context(lab.schema):  # what registration with consent creates
            PatientContactFactory(
                patient=patient, kind="whatsapp", value="0300-1110001"
            )
        assert "https://" in say(lab, "send my report")[0]
        _change_phone(lab, patient, NEW_PHONE)
        for text in ("send my report", "report ready?"):
            assert NEUTRAL in say(lab, text)[0]
        assert "https://" in say(lab, "send my report", number=NEW_NUMBER)[0]
        with schema_context(lab.schema):
            old = Conversation.objects.get(wa_number=PATIENT_NUMBER)
            assert old.patient is None
            # The chat stays private to the branch that had the patient.
            assert old.branch_ids == [lab.branch.pk]

    def test_a_separate_whatsapp_number_is_kept(self, lab: Any, say: Any) -> None:
        patient = lab.patient(phone="0300-5550005")
        lab.report(patient)
        with schema_context(lab.schema):
            PatientContactFactory(
                patient=patient, kind="whatsapp", value="0300-1110001"
            )
        _change_phone(lab, patient, NEW_PHONE)
        assert "report ready" in say(lab, "report ready?")[0]

    def test_a_delivery_does_not_grant_access(self, lab: Any, say: Any) -> None:
        lab.report(lab.patient())
        assert "https://" in say(lab, "send my report")[0]
        with schema_context(lab.schema):
            assert not PatientContact.objects.filter(kind="whatsapp").exists()

    def test_changed_between_answer_and_send(
        self, lab: Any, say: Any, monkeypatch: Any
    ) -> None:
        patient = lab.patient()
        lab.report(patient)
        monkeypatch.setattr(tasks.send_message_task, "delay", lambda *a: None)
        say(lab, "send my report")
        _change_phone(lab, patient, NEW_PHONE)
        with schema_context(lab.schema):
            pk = str(Message.objects.get(sender="bot").pk)
        assert tasks.send_message_task(lab.schema, pk) == "failed"
        assert FakeClient.sent == []
        with schema_context(lab.schema):
            assert not ReportAccessToken.objects.exists()

    def test_numbers_left_behind_earlier_are_repaired(self, lab: Any) -> None:
        moved, separate = lab.patient(phone=NEW_PHONE), lab.patient(phone=NEW_PHONE)
        repair = importlib.import_module(
            "apps.whatsapp.migrations.0003_repair_moved_numbers"
        )
        with schema_context(lab.schema):
            for patient, former in ((moved, "0300-1110001"), (separate, "0300-7")):
                PatientContactFactory(
                    patient=patient, kind="whatsapp", value="0300-1110001"
                )
                AuditLogFactory(
                    action="patient.updated",
                    entity_type="patient",
                    entity_id=patient.pk,
                    before_jsonb={"phone": former},
                )
            repair.move_left_behind_numbers(
                django_apps, SimpleNamespace(connection=connection)
            )
            assert moved.contacts.get().value == NEW_PHONE
            assert separate.contacts.get().value == "0300-1110001"

    def test_panel_shows_every_number_with_access(self, lab: Any, say: Any) -> None:
        patient = lab.patient()
        with schema_context(lab.schema):
            PatientContactFactory(
                patient=patient, kind="whatsapp", value="0300-1110099"
            )
        say(lab, "hello")
        api = lab.api(lab.staff(Role.OWNER))
        [chat] = api("GET", "conversations").json()["results"]
        [shown] = api("GET", f"conversations/{chat['id']}/patient").json()["results"]
        assert shown["whatsapp_numbers"] == [NEW_NUMBER]


class TestSharedPhoneAcrossBranches:
    def test_only_the_branches_involved_see_it(self, lab: Any, say: Any) -> None:
        with schema_context(lab.schema):
            second, third = BranchFactory(), BranchFactory()
        lab.patient()
        with schema_context(lab.schema):
            from tests.factories import PatientFactory

            PatientFactory(branch=second, phone="0300-1110001")
        say(lab, "hello")
        with schema_context(lab.schema):
            chat = Conversation.objects.get().pk
        seen = {}
        for name, branch in (("a", lab.branch), ("b", second), ("c", third)):
            api = lab.api(lab.staff(Role.RECEPTION, branch=branch))
            seen[name] = (
                api("GET", f"conversations/{chat}/messages").status_code,
                api("GET", "summary").json()["unread"],
            )
        assert seen == {"a": (200, 1), "b": (200, 1), "c": (404, 0)}

    def test_unknown_number_becomes_private_once_registered(
        self, lab: Any, say: Any
    ) -> None:
        with schema_context(lab.schema):
            other = BranchFactory()
        say(lab, "hello")
        outsider = lab.api(lab.staff(Role.RECEPTION, branch=other))
        assert len(outsider("GET", "conversations").json()["results"]) == 1
        actor = lab.staff(Role.OWNER)
        with schema_context(lab.schema):
            PatientService.register_patient(
                actor=actor,
                name="Test Patient New",
                phone="0300-1110001",
                sex="male",
                branch_id=lab.branch.pk,
            )
        assert outsider("GET", "conversations").json()["results"] == []

    def test_staff_with_no_branch_see_nothing_and_cannot_write(
        self, lab: Any, say: Any
    ) -> None:
        say(lab, "hello")
        user = lab.staff(Role.RECEPTION)
        with schema_context(lab.schema):
            user.staff_branches.all().delete()
            chat = Conversation.objects.get().pk
        api = lab.api(user)
        assert api("GET", "conversations").json()["results"] == []
        res = api("POST", f"conversations/{chat}/take-over")
        assert res.status_code == 403

    def test_one_refusal_on_a_shared_phone_blocks_templates(
        self, lab: Any, say: Any
    ) -> None:
        agreed, refused = lab.patient(), lab.patient()
        with schema_context(lab.schema):
            PatientConsentFactory(patient=agreed)
            assert not services.everyone_opted_in(
                services.patients_for_number(PATIENT_NUMBER)
            )
            PatientConsentFactory(patient=refused)
            assert services.everyone_opted_in(
                services.patients_for_number(PATIENT_NUMBER)
            )
            PatientConsent.objects.filter(patient=refused).update(
                revoked_at=timezone.now()
            )
            assert not services.everyone_opted_in(
                services.patients_for_number(PATIENT_NUMBER)
            )


class TestTakeoverRaces:
    def test_queued_bot_reply_is_dropped_after_takeover(
        self, lab: Any, say: Any, monkeypatch: Any
    ) -> None:
        monkeypatch.setattr(tasks.send_message_task, "delay", lambda *a: None)
        say(lab, "what are your timings")
        actor = lab.staff(Role.RECEPTION)
        with schema_context(lab.schema):
            message = Message.objects.get(sender="bot")
            services.take_over(message.conversation_id, actor)
        assert tasks.send_message_task(lab.schema, str(message.pk)) == "superseded"
        assert FakeClient.sent == []

    def test_late_bot_task_does_not_mark_an_answered_chat_waiting(
        self, lab: Any, say: Any, monkeypatch: Any
    ) -> None:
        monkeypatch.setattr(tasks.process_inbound_task, "delay", lambda *a: None)
        say(lab, "hello")
        actor = lab.staff(Role.RECEPTION)
        with schema_context(lab.schema):
            inbound = Message.objects.get()
            services.send_staff_message(
                conversation_id=inbound.conversation_id,
                actor=actor,
                client_key=uuid.uuid4(),
                body="Hello, how can we help?",
            )
        assert tasks.process_inbound_task(lab.schema, str(inbound.pk)) == "paused"
        with schema_context(lab.schema):
            row = Conversation.objects.get()
            assert (row.awaiting_since, row.needs_staff) == (None, False)

    def test_hand_back_does_not_revive_old_work(
        self, lab: Any, say: Any, monkeypatch: Any
    ) -> None:
        monkeypatch.setattr(tasks.process_inbound_task, "delay", lambda *a: None)
        say(lab, "what are your timings")
        actor = lab.staff(Role.RECEPTION)
        with schema_context(lab.schema):
            inbound = Message.objects.get()
            services.send_staff_message(
                conversation_id=inbound.conversation_id,
                actor=actor,
                client_key=uuid.uuid4(),
                body="We open at 9.",
            )
            services.hand_back(inbound.conversation_id, actor)
        assert tasks.process_inbound_task(lab.schema, str(inbound.pk)) == "paused"

    def test_reused_key_with_other_words_is_refused(self, lab: Any, say: Any) -> None:
        say(lab, "hello")
        actor = lab.staff(Role.RECEPTION)
        with schema_context(lab.schema):
            template = WhatsAppTemplateFactory(body="Hi {{1}}", param_count=1)
            chat, key = Conversation.objects.get().pk, uuid.uuid4()

            def send(**what: Any) -> Message:
                return services.send_staff_message(
                    conversation_id=chat, actor=actor, client_key=key, **what
                )

            first = send(template_id=template.pk, params=["A"])
            assert send(template_id=template.pk, params=["A"]).pk == first.pk
            for other in (
                {"template_id": template.pk, "params": ["B"]},
                {"body": "Hi A"},
            ):
                with pytest.raises(services.InboxError, match="already used"):
                    send(**other)


class TestLinkTrail:
    @pytest.mark.parametrize(
        ("error", "revoked"),
        [
            (SendError("131026", refused=True), True),
            (SendError("network_error"), False),
        ],
    )
    def test_link_is_audited_and_withdrawn_only_on_a_clear_no(
        self, lab: Any, say: Any, error: SendError, revoked: bool
    ) -> None:
        lab.report(lab.patient())
        FakeClient.fail_with = error
        say(lab, "send my report")
        with schema_context(lab.schema):
            token = ReportAccessToken.objects.get()
            assert (token.revoked_at is not None) is revoked
            issued = AuditLog.objects.get(action="report.link_issued")
            assert issued.after_jsonb is not None
            assert issued.after_jsonb["token_id"] == str(token.pk)

    def test_later_failure_shows_on_the_report(self, lab: Any, say: Any) -> None:
        lab.report(lab.patient())
        say(lab, "send my report")
        with schema_context(lab.schema):
            sent = MessageEvent.objects.get(status="sent")
            services.record_status(
                provider_message_id=str(sent.provider_message_id),
                status="failed",
                error_code="131026",
            )
            delivery = ReportDelivery.objects.get()
            assert (delivery.status, delivery.next_attempt_at) == ("FAILED", None)


def test_lookup_limit_is_any_sixty_minutes(
    lab: Any, say: Any, monkeypatch: Any
) -> None:
    now = [1_000_000.0]
    monkeypatch.setattr(bot, "time", SimpleNamespace(time=lambda: now[0]))
    say(lab, "report ready?")
    now[0] += 3000
    for _ in range(3):
        say(lab, "report ready?")
    now[0] += 1000  # the first failure is over an hour old, the three are not
    assert say(lab, "report ready?")
    assert say(lab, "report ready?")
    assert say(lab, "report ready?") == []


def test_void_report_is_not_called_in_progress(lab: Any, say: Any) -> None:
    lab.report(lab.patient(), status="void")
    [reply] = say(lab, "report ready?")
    assert "in progress" not in reply


def test_chat_content_never_reaches_error_reports() -> None:
    event: Any = {
        "request": {
            "url": "https://x/api/v1/webhooks/whatsapp",
            "data": {"from": PATIENT_NUMBER, "body": "private words"},
        },
        "exception": {
            "values": [
                {
                    "value": f"duplicate key ({PATIENT_NUMBER})",
                    "stacktrace": {
                        "frames": [
                            {
                                "module": "apps.whatsapp.services",
                                "vars": {"b": "private words"},
                            }
                        ]
                    },
                }
            ]
        },
    }
    scrubbed = str(scrub_event(event))
    assert "private words" not in scrubbed
    assert PATIENT_NUMBER not in scrubbed
    other: Any = {"request": {"url": "https://x/api/v1/patients", "data": {"a": 1}}}
    assert scrub_event(other)["request"]["data"] == {"a": 1}  # type: ignore[index]
