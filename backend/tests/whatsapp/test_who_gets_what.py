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
from apps.core import tenant_cache
from apps.core.observability import scrub_event
from apps.patients.models import PatientConsent, PatientContact
from apps.patients.services import PatientService
from apps.reports.models import Report, ReportAccessToken, ReportDelivery
from apps.reports.tasks import deliver_report_task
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
        # Consent is the patient's, so it survives a main-phone correction.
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


class TestEditingTheWhatsAppNumber:
    """The separate WhatsApp number, through the ordinary patient edit API."""

    WRONG = "923007770007"

    @pytest.fixture
    def patient(self, lab: Any) -> Any:
        patient = lab.patient(phone="0300-5550005")
        lab.report(patient)
        with schema_context(lab.schema):
            PatientContactFactory(
                patient=patient, kind="whatsapp", value="0300-7770007"
            )
        return patient

    @staticmethod
    def _patch(lab: Any, patient: Any, **data: Any) -> Any:
        api = lab.api(lab.staff(Role.RECEPTION), base="patients")
        response = api("PATCH", str(patient.pk), data)
        assert response.status_code == 200, response.content
        return response.json()

    def _refused(self, lab: Any, say: Any, number: str) -> None:
        for text in ("report ready?", "send my report"):
            assert NEUTRAL in say(lab, text, number=number)[0]

    def test_old_number_is_refused_after_a_change(
        self, lab: Any, say: Any, patient: Any
    ) -> None:
        assert "https://" in say(lab, "send my report", number=self.WRONG)[0]
        self._patch(lab, patient, whatsapp_number="0300 1110099")
        self._refused(lab, say, self.WRONG)

    def test_old_number_is_refused_after_removal(
        self, lab: Any, say: Any, patient: Any
    ) -> None:
        assert "https://" in say(lab, "send my report", number=self.WRONG)[0]
        body = self._patch(lab, patient, whatsapp_number=None)
        assert not [c for c in body["contacts"] if c["kind"] == "whatsapp"]
        self._refused(lab, say, self.WRONG)

    @pytest.mark.parametrize("field", ["whatsapp_number", "phone"])
    def test_consent_survives_a_corrected_number(
        self, lab: Any, say: Any, patient: Any, field: str
    ) -> None:
        with schema_context(lab.schema):
            before = PatientConsent.objects.get()
        self._patch(lab, patient, **{field: "03001110099"})
        assert "https://" in say(lab, "send my report", number=NEW_NUMBER)[0]
        with schema_context(lab.schema):
            after = PatientConsent.objects.get()  # the same row, untouched
            assert (after.pk, after.granted_at, after.revoked_at) == (
                before.pk,
                before.granted_at,
                None,
            )
            assert not AuditLog.objects.filter(
                action__startswith="patient.whatsapp_opt"
            ).exists()

    def test_without_consent_no_number_gets_a_pdf(
        self, lab: Any, say: Any, patient: Any
    ) -> None:
        with schema_context(lab.schema):
            PatientConsent.objects.all().delete()
        phone = "923005550005"
        for number in (self.WRONG, phone):
            assert "https://" not in say(lab, "send my report", number=number)[0]
        self._patch(lab, patient, whatsapp_number="03001110099")
        for number in (NEW_NUMBER, phone):
            assert "https://" not in say(lab, "send my report", number=number)[0]
        self._patch(lab, patient, phone="03001110088")
        assert "https://" not in say(lab, "send my report", number="923001110088")[0]
        with schema_context(lab.schema):
            assert not ReportAccessToken.objects.exists()
            assert not PatientConsent.objects.exists()

    def test_staff_can_record_and_withdraw_consent_here(
        self, lab: Any, say: Any, patient: Any
    ) -> None:
        self._patch(lab, patient, consent_reports=False)
        assert "https://" not in say(lab, "send my report", number=self.WRONG)[0]
        self._patch(lab, patient, consent_reports=True)
        assert "https://" in say(lab, "send my report", number=self.WRONG)[0]

    def test_same_number_in_another_format_changes_nothing(
        self, lab: Any, patient: Any
    ) -> None:
        self._patch(lab, patient, whatsapp_number="+92 300 7770007")
        with schema_context(lab.schema):
            assert patient.contacts.get().value == "0300-7770007"
            assert PatientConsent.objects.filter(revoked_at=None).exists()

    def test_change_is_audited_without_the_full_number(
        self, lab: Any, patient: Any
    ) -> None:
        user = lab.staff(Role.RECEPTION)
        lab.api(user, base="patients")(
            "PATCH", str(patient.pk), {"whatsapp_number": "03001110099"}
        )
        with schema_context(lab.schema):
            row = AuditLog.objects.get(action="patient.updated")
            assert (row.actor_id, row.at is not None) == (user.pk, True)
            assert row.before_jsonb == {"whatsapp_number": "…0007"}
            assert row.after_jsonb == {"whatsapp_number": "…0099"}

    def test_delivery_history_stays_and_nothing_queued_goes_out(
        self, lab: Any, patient: Any
    ) -> None:
        with schema_context(lab.schema):
            contact = patient.contacts.get()
            delivery = ReportDelivery.objects.create(
                report=Report.objects.get(), channel="whatsapp", contact=contact
            )
        self._patch(lab, patient, whatsapp_number="03001110099")
        result = deliver_report_task(lab.schema, str(delivery.pk))
        assert result["reason"] == "contact_changed"
        with schema_context(lab.schema):
            delivery.refresh_from_db()
            assert (delivery.status, delivery.next_attempt_at) == ("FAILED", None)
            assert delivery.whatsapp_url is None
            assert (delivery.contact.kind, delivery.contact.value) == (
                "phone",
                "0300-7770007",
            )

    def test_staff_of_another_branch_or_lab_cannot_change_it(
        self, lab: Any, lab_b: Any, patient: Any
    ) -> None:
        with schema_context(lab.schema):
            other = BranchFactory()
        attackers = [
            lab.api(lab.staff(Role.RECEPTION, branch=other), base="patients"),
            lab.api(lab.staff(Role.MANAGER, branch=other), base="patients"),
            lab_b.api(lab_b.staff(Role.OWNER), base="patients"),
        ]
        change = {"whatsapp_number": "03001110099", "consent_reports": True}
        for api in attackers:
            for data in (change, {"whatsapp_number": None}):
                assert api("PATCH", str(patient.pk), data).status_code == 404
        technician = lab.api(lab.staff(Role.TECHNICIAN), base="patients")
        assert technician("PATCH", str(patient.pk), change).status_code == 403
        with schema_context(lab.schema):
            assert patient.contacts.get().value == "0300-7770007"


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


def test_one_labs_failed_lookups_never_count_against_another(
    lab: Any, lab_b: Any, say: Any
) -> None:
    # The worst case: same phone AND the same conversation id in both labs.
    same = uuid.uuid4()
    for each in (lab, lab_b):
        with schema_context(each.schema):
            Conversation.objects.create(pk=same, wa_number=PATIENT_NUMBER)
    for _ in range(5):
        assert say(lab, "report ready?")
    assert say(lab, "report ready?") == []
    for _ in range(5):  # lab B still has its whole allowance
        assert say(lab_b, "report ready?")
    assert say(lab_b, "report ready?") == []


def test_tenant_cache_separates_labs_expires_and_needs_a_lab(
    lab: Any, lab_b: Any
) -> None:
    with schema_context(lab.schema):
        tenant_cache.set("x", 1, seconds=60)
        with pytest.raises(ValueError, match="expire"):
            tenant_cache.set("x", 1, seconds=0)
    with schema_context(lab_b.schema):
        assert tenant_cache.get("x") is None
        tenant_cache.delete("x")
    with schema_context(lab.schema):
        assert tenant_cache.get("x") == 1
    with pytest.raises(tenant_cache.NoTenantError):
        tenant_cache.get("x")


def test_limiter_keys_hold_no_phone_number_and_expire(
    lab: Any, say: Any, monkeypatch: Any
) -> None:
    written: list[tuple[str, Any, int]] = []
    monkeypatch.setattr(
        tenant_cache.cache,
        "set",
        lambda key, value, timeout: written.append((key, value, timeout)),
    )
    say(lab, "report ready?")
    with schema_context(lab.schema):
        chat = Conversation.objects.get().pk
    mine = [row for row in written if ":whatsapp:" in row[0]]
    assert [(k, t) for k, _, t in mine] == [
        (f"tenant:{lab.schema}:whatsapp:{chat}:failed_at", 3600)
    ]
    assert "3001110001" not in str(mine)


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
