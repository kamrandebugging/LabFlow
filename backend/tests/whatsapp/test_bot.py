"""What the bot says, to whom, and when it must not speak."""

from __future__ import annotations

import re
from datetime import timedelta
from typing import Any

import pytest
from django.core.cache import cache
from django.test import Client
from django.utils import timezone
from django_tenants.utils import schema_context

from apps.patients.models import PatientConsent
from apps.reports.models import ReportAccessToken, ReportDelivery
from apps.whatsapp import services, tasks
from apps.whatsapp.client import FakeClient, SendError
from apps.whatsapp.models import Conversation, Message, MessageEvent
from tests.factories import PatientContactFactory, TenantSettingFactory
from tests.whatsapp.conftest import PATIENT_NUMBER, STRANGER

pytestmark = [pytest.mark.django_db, pytest.mark.tenancy]

NEUTRAL = "cannot share report information"


def _conversation(lab: Any) -> Conversation:
    with schema_context(lab.schema):
        return Conversation.objects.get()


class TestStatus:
    def test_ready_and_in_progress(self, lab: Any, say: Any) -> None:
        patient = lab.patient()
        ready, draft = lab.report(patient), lab.report(patient, status="draft")
        [reply] = say(lab, "Is my report ready?")
        assert f"{ready.sample.accession_id}: report ready" in reply
        assert f"{draft.sample.accession_id}: in progress" in reply
        row = _conversation(lab)
        assert row.patient_id == patient.pk
        assert (row.needs_staff, row.awaiting_since) == (False, None)

    @pytest.mark.parametrize(
        ("ask", "expected"),
        [
            ("meri report tayyar hai?", "report tayyar hai"),
            ("کیا میری رپورٹ تیار ہے؟", "رپورٹ تیار ہے"),
        ],
    )
    def test_answers_in_the_patients_language(
        self, lab: Any, say: Any, ask: str, expected: str
    ) -> None:
        lab.report(lab.patient())
        [reply] = say(lab, ask)
        assert expected in reply

    def test_whatsapp_contact_counts_as_registered(self, lab: Any, say: Any) -> None:
        patient = lab.patient(phone="03217654321")
        lab.report(patient)
        with schema_context(lab.schema):
            PatientContactFactory(patient=patient, kind="phone", value="03001110001")
        assert NEUTRAL in say(lab, "report ready?")[0]
        with schema_context(lab.schema):
            PatientContactFactory(patient=patient, kind="whatsapp", value="03001110001")
        assert "report ready" in say(lab, "report ready?")[0]


class TestAccess:
    def test_stranger_and_wrong_reference_get_identical_words(
        self, lab: Any, say: Any
    ) -> None:
        mine, other = lab.patient(), lab.patient(phone="03005556666")
        lab.report(mine)
        report = lab.report(other)
        replies = {
            say(lab, "report ready?", number=STRANGER)[0],
            say(lab, f"report {report.sample.accession_id} ready?")[0],
            say(lab, f"report {other.mrn} ready?")[0],
            say(lab, "report CIT20200101999999 ready?")[0],
        }
        assert len(replies) == 1
        assert NEUTRAL in replies.pop()

    def test_deleted_patient_is_a_stranger(self, lab: Any, say: Any) -> None:
        lab.report(lab.patient(deleted_at=timezone.now()))
        assert NEUTRAL in say(lab, "report ready?")[0]

    def test_shared_family_phone_must_name_the_patient(
        self, lab: Any, say: Any
    ) -> None:
        one, two = lab.patient(name="One"), lab.patient(name="Two")
        first, second = lab.report(one), lab.report(two)
        [ask] = say(lab, "send my report pdf")
        assert "MRN" in ask
        assert first.sample.accession_id not in ask
        [reply] = say(lab, two.mrn)
        assert second.sample.accession_id in reply
        assert "/report-access/" in reply
        assert first.sample.accession_id not in reply

    def test_five_failures_then_silence_for_an_hour(self, lab: Any, say: Any) -> None:
        for _ in range(5):
            assert NEUTRAL in say(lab, "report ready?", number=STRANGER)[0]
        assert say(lab, "report ready?", number=STRANGER) == []
        assert say(lab, "what are your timings", number=STRANGER) == []
        with schema_context(lab.schema):
            assert Message.objects.filter(direction="in").count() == 7
        # Other people are not affected.
        assert say(lab, "what are your timings", number="923007770007")
        cache.clear()  # the hour passes
        assert say(lab, "what are your timings", number=STRANGER)

    def test_guessing_other_peoples_numbers_is_limited_too(
        self, lab: Any, say: Any
    ) -> None:
        lab.report(lab.patient())
        for n in range(5):
            say(lab, f"report CIT2020010100000{n}")
        assert say(lab, "report ready?") == []


class TestPdf:
    def _link(self, reply: str) -> str:
        found = re.search(r"https://\S+", reply)
        assert found
        return found.group(0)

    def test_sends_a_working_link_and_stores_no_token(self, lab: Any, say: Any) -> None:
        report = lab.report(lab.patient())
        link = self._link(say(lab, "Please send my report")[0])
        assert link.startswith("https://tenant-a.localhost/api/v1/report-access/")
        token = link.rsplit("/report-access/", 1)[1].rstrip("/")
        with schema_context(lab.schema):
            stored = Message.objects.get(sender="bot")
            assert token not in stored.body
            assert "{{report_link}}" in stored.body
            row = ReportAccessToken.objects.get()
            assert row.report_id == report.pk
            lifetime = row.expires_at - row.created_at
            assert timedelta(days=6, hours=23) < lifetime <= timedelta(days=7, hours=1)
            delivery = ReportDelivery.objects.get()
            assert (delivery.status, delivery.channel) == ("SENT", "whatsapp")
        res = Client(HTTP_HOST="tenant-a.localhost").get(
            link.removeprefix("https://tenant-a.localhost")
        )
        assert res.status_code == 302

    @pytest.mark.parametrize("status", ["draft", "void"])
    def test_unapproved_report_is_never_sent(
        self, lab: Any, say: Any, status: str
    ) -> None:
        lab.report(lab.patient(), status=status)
        [reply] = say(lab, "send my report")
        assert "https://" not in reply
        with schema_context(lab.schema):
            assert not ReportAccessToken.objects.exists()

    def test_report_withdrawn_before_sending_is_not_sent(
        self, lab: Any, say: Any, monkeypatch: Any
    ) -> None:
        report = lab.report(lab.patient())
        real = services.build_report_link

        def withdraw_first(message: Any) -> Any:
            report.status = "draft"
            report.save()
            return real(message)

        monkeypatch.setattr(tasks, "build_report_link", withdraw_first)
        assert say(lab, "send my report") == []
        with schema_context(lab.schema):
            assert MessageEvent.objects.filter(status="failed").exists()
            assert Conversation.objects.get().needs_staff

    def test_no_consent_goes_to_staff(self, lab: Any, say: Any) -> None:
        lab.report(lab.patient(), consent=False)
        [reply] = say(lab, "send my report")
        assert "contact reception" in reply
        assert _conversation(lab).needs_staff

    def test_withdrawn_consent_counts_as_none(self, lab: Any, say: Any) -> None:
        lab.report(lab.patient())
        with schema_context(lab.schema):
            PatientConsent.objects.update(revoked_at=timezone.now())
        assert "contact reception" in say(lab, "send my report")[0]

    def test_billing_hold_goes_to_staff(self, lab: Any, say: Any) -> None:
        lab.report(lab.patient(), status="final")
        with schema_context(lab.schema):
            TenantSettingFactory(key="billing_hold_enabled", value="true")
        assert "contact reception" in say(lab, "send my report")[0]

    @pytest.mark.parametrize(
        ("file_url", "allowed"),
        [
            ("https://files.example.test/x?sig=1", True),
            ("http://files.example.test/x", False),
            ("https://files.example.test.evil.test/x", False),
            ("https://files.example.test:8443/x", False),
            ("https://files.example.test@evil.test/x", False),
            ("//evil.test/x", False),
        ],
    )
    def test_file_host_must_match_exactly(
        self,
        lab: Any,
        say: Any,
        settings: Any,
        monkeypatch: Any,
        file_url: str,
        allowed: bool,
    ) -> None:
        settings.REPORT_STORAGE_HOST = "files.example.test"
        monkeypatch.setattr(
            "apps.reports.storage.ReportStorage.presigned_url",
            lambda self, key, expires_seconds=0: file_url,
        )
        lab.report(lab.patient())
        assert bool(say(lab, "send my report")) is allowed

    def test_object_storage_without_a_configured_host_is_refused(
        self, lab: Any, say: Any, monkeypatch: Any
    ) -> None:
        monkeypatch.setattr(
            "apps.reports.storage.ReportStorage.presigned_url",
            lambda self, key, expires_seconds=0: "https://any.example.test/x",
        )
        lab.report(lab.patient())
        assert say(lab, "send my report") == []


class TestGuardrail:
    @pytest.mark.parametrize(
        ("ask", "expected"),
        [
            ("Is my sugar normal? send report", "contact the lab"),
            ("report theek hai?", "lab se rabta karein"),
            ("کیا میری شوگر نارمل ہے؟", "لیب سے رابطہ کریں"),
        ],
    )
    def test_medical_question_is_refused_and_left_for_staff(
        self, lab: Any, say: Any, ask: str, expected: str
    ) -> None:
        report = lab.report(lab.patient())
        [reply] = say(lab, ask)
        assert expected in reply
        assert report.sample.accession_id not in reply
        assert "https://" not in reply
        assert _conversation(lab).needs_staff

    def test_anything_else_is_silent_and_waits_for_staff(
        self, lab: Any, say: Any
    ) -> None:
        assert say(lab, "I want to book home sampling") == []
        row = _conversation(lab)
        assert row.needs_staff
        assert row.awaiting_since is not None

    def test_a_later_easy_question_does_not_hide_an_earlier_hard_one(
        self, lab: Any, say: Any
    ) -> None:
        say(lab, "I want to book home sampling")
        say(lab, "what are your timings")
        assert _conversation(lab).awaiting_since is not None


class TestTimings:
    def test_needs_no_registration(self, lab: Any, say: Any) -> None:
        [reply] = say(lab, "what are your timings", number=STRANGER)
        assert "9am to 9pm" in reply
        assert "12 Test Road" in reply
        assert "صبح 9" in say(lab, "لیب کے اوقات", number=STRANGER)[0]

    def test_nothing_configured_means_no_invented_answer(
        self, lab: Any, say: Any
    ) -> None:
        with schema_context(lab.schema):
            lab.branch.address = ""
            lab.branch.save()
            lab.setting.timings_en = lab.setting.timings_ur = ""
            lab.setting.save()
        assert say(lab, "what are your timings") == []
        assert _conversation(lab).needs_staff


class TestSilence:
    def test_switched_off(self, lab: Any, say: Any) -> None:
        with schema_context(lab.schema):
            lab.setting.is_enabled = False
            lab.setting.save()
        assert say(lab, "what are your timings") == []
        assert _conversation(lab).needs_staff

    def test_past_due_lab(self, lab: Any, say: Any, monkeypatch: Any) -> None:
        monkeypatch.setattr(
            "apps.platform.access.tenant_access_mode", lambda t: "read_only"
        )
        assert say(lab, "what are your timings") == []

    def test_day_old_message_delivered_late(self, lab: Any, say: Any) -> None:
        old = int((timezone.now() - timedelta(hours=25)).timestamp())
        assert say(lab, "what are your timings", timestamp=str(old)) == []

    def test_reply_cap_stops_a_loop(self, lab: Any, say: Any, monkeypatch: Any) -> None:
        monkeypatch.setattr("apps.whatsapp.bot.MAX_BOT_REPLIES_PER_HOUR", 2)
        answers = [bool(say(lab, "what are your timings")) for _ in range(3)]
        assert answers == [True, True, False]


class TestSending:
    def test_failure_is_recorded_and_flagged(self, lab: Any, say: Any) -> None:
        FakeClient.fail_with = SendError("131047", "Re-engagement message")
        say(lab, "what are your timings")
        with schema_context(lab.schema):
            failed = MessageEvent.objects.get(status="failed")
            assert failed.error_code == "131047"
            assert Conversation.objects.get().needs_staff

    def test_unexpected_error_never_leaks_the_link(
        self, lab: Any, say: Any, monkeypatch: Any, caplog: Any
    ) -> None:
        def explode(self: Any, **kwargs: Any) -> str:
            raise RuntimeError(kwargs["body"])

        monkeypatch.setattr(FakeClient, "send_text", explode)
        lab.report(lab.patient())
        say(lab, "send my report")
        assert "report-access" not in caplog.text
        with schema_context(lab.schema):
            failed = MessageEvent.objects.get(status="failed")
            assert "report-access" not in failed.error_detail

    def test_running_the_task_twice_sends_once(self, lab: Any, say: Any) -> None:
        say(lab, "what are your timings")
        with schema_context(lab.schema):
            message = Message.objects.get(sender="bot")
        assert tasks.send_message_task(lab.schema, str(message.pk)) == "already_claimed"
        assert len(FakeClient.sent) == 1

    def test_stuck_message_becomes_a_visible_failure(
        self, lab: Any, say: Any, monkeypatch: Any
    ) -> None:
        monkeypatch.setattr(tasks.send_message_task, "delay", lambda *a: None)
        say(lab, "what are your timings")
        assert tasks.fail_stuck_messages_task()["failed"] == 0
        monkeypatch.setattr(tasks, "STUCK_AFTER", timedelta(0))
        assert tasks.fail_stuck_messages_task()["failed"] == 1
        with schema_context(lab.schema):
            assert MessageEvent.objects.get().error_code == "interrupted"

    def test_broker_down_is_recorded(
        self, lab: Any, say: Any, monkeypatch: Any
    ) -> None:
        def down(*args: Any) -> None:
            raise ConnectionError

        monkeypatch.setattr(tasks.send_message_task, "delay", down)
        say(lab, "what are your timings")
        with schema_context(lab.schema):
            assert MessageEvent.objects.get().error_code == "not_queued"


def test_number_is_masked_nowhere_but_logs(lab: Any, say: Any, caplog: Any) -> None:
    caplog.set_level("DEBUG", logger="apps.whatsapp")
    say(lab, "report ready?")
    assert PATIENT_NUMBER not in caplog.text
