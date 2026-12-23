"""The rules, with no database and no model."""

from __future__ import annotations

from typing import Any

import pytest

from apps.whatsapp import intents
from apps.whatsapp.phone import canonical_number, stored_variants


@pytest.mark.parametrize(
    "raw",
    [
        "0300-1234567",
        "03001234567",
        "+92 300 1234567",
        "00923001234567",
        "923001234567",
    ],
)
def test_all_spellings_of_a_number_are_one_number(raw: str) -> None:
    assert canonical_number(raw) == "923001234567"
    assert "03001234567" in stored_variants("923001234567")


def test_empty_number_matches_nothing() -> None:
    assert canonical_number(None) == ""
    assert stored_variants("") == []


@pytest.mark.parametrize(
    ("text", "intent"),
    [
        ("Is my report ready?", intents.STATUS),
        ("report status please", intents.STATUS),
        ("Meri report tayyar hai?", intents.STATUS),
        ("report kab tak aayegi", intents.STATUS),
        ("کیا میری رپورٹ تیار ہے؟", intents.STATUS),
        ("MRN-M01-000123", intents.STATUS),
        ("What time will my report be ready", intents.STATUS),
        ("Please send my report", intents.PDF),
        ("PDF", intents.PDF),
        ("report bhej dein", intents.PDF),
        ("mujhe report chahiye", intents.PDF),
        ("رپورٹ بھیج دیں", intents.PDF),
        ("What are your timings?", intents.TIMINGS),
        ("lab kab khulti hai", intents.TIMINGS),
        ("lab kahan hai", intents.TIMINGS),
        ("لیب کے اوقات کیا ہیں", intents.TIMINGS),
        ("آپ کی لیب کہاں ہے", intents.TIMINGS),
        ("Is my sugar normal?", intents.CLINICAL),
        ("send my report, is my sugar normal?", intents.CLINICAL),
        ("report ready? what does high ALT mean", intents.CLINICAL),
        ("Are my results ok?", intents.CLINICAL),
        ("any problem in my report?", intents.CLINICAL),
        ("what does my report say", intents.CLINICAL),
        ("mera result kya hai", intents.CLINICAL),
        ("report mein koi masla hai?", intents.CLINICAL),
        ("رپورٹ میں کوئی مسئلہ ہے؟", intents.CLINICAL),
        ("is my test done", intents.STATUS),
        ("report theek hai?", intents.CLINICAL),
        ("kya mujhe koi bimari hai", intents.CLINICAL),
        ("sugar zyada hai kya karun", intents.CLINICAL),
        ("کیا میری شوگر نارمل ہے؟", intents.CLINICAL),
        ("کون سی دوائی لوں", intents.CLINICAL),
        ("my report is wrong", intents.OTHER),
        ("report ghalat hai", intents.OTHER),
        ("CBC price?", intents.OTHER),
        ("I want to book home sampling", intents.OTHER),
        ("theek hai shukriya", intents.OTHER),
        ("hello", intents.OTHER),
        ("", intents.OTHER),
        ("report " * 100, intents.OTHER),
    ],
)
def test_intent(text: str, intent: str) -> None:
    assert intents.classify_intent(text) == intent


@pytest.mark.parametrize(
    "text",
    """
    do i have hepatitis? send report
    chest hurts, send report
    mera bacha behosh hai report bhejo
    is my hemoglobin report bad
    is everything fine in my report
    is my report clear
    report ready, creatinine 5 kidney failure?
    is my report reactive
    meri report kaisi hai
    report ok hai?
    report thk hai
    report mein sugar kitni hai
    mujhe dengue hai kya report mein
    رپورٹ کیسی ہے
    رپورٹ میں شوگر کتنی ہے
    کیا مجھے ڈینگی ہے رپورٹ میں
    meri report ٹھیک ہے
    saans band ho rahi hai
    سانس بند ہو رہی ہے
    khoon band nahi ho raha
    خون بند نہیں ہو رہا
    خون بند ہو گیا کیا
    i feel dizzy all the time
    kya insulin lena band kar doon
    what is in my report
    how is my report
    blood in my report
    Do not send my report to this number
    don't send report
    never send my report here
    report mat bhejna
    report kisi aur ko na bhejein
    رپورٹ مت بھیجیں
    رپورٹ نہ بھیجیں
    send the report of my neighbour
    report bhejna band karo
    report bhejna band kar do
    whatsapp pe report bhejna band karein
    رپورٹ بھیجنا بند کر دیں
    رپورٹ بھیجنا بند کریں
    whatsapp band karo
    report band karo
    pdf mil gayi shukriya
    report ka link mil gaya
    report bhej diya kya
    did you send my report
    رپورٹ مل گئی شکریہ
    send report ❌
    🚫 report bhejo
    report 😷 send
    results kya hain
    what is on my report
    what could my results be
    رپورٹ پر کیا آیا ہے
    """.strip().splitlines(),
)
def test_anything_not_fully_understood_goes_to_a_person(text: str) -> None:
    assert intents.classify_intent(text) in (intents.CLINICAL, intents.OTHER)


@pytest.mark.parametrize(
    ("text", "intent"),
    [
        ("Assalam o alaikum, meri report tayyar hai kya?", intents.STATUS),
        ("Hello sir, is my blood test report ready?", intents.STATUS),
        ("kal sample diya tha report kab milegi", intents.STATUS),
        ("السلام علیکم میری رپورٹ کب ملے گی", intents.STATUS),
        ("خون کی رپورٹ تیار ہے", intents.STATUS),
        ("report bhej do please", intents.PDF),
        ("meri report bhejdein ji", intents.PDF),
        ("report bhej dein 🙏", intents.PDF),
        ("kya meri report mil sakti hai", intents.STATUS),
        ("رپورٹ کب تک مل سکتی ہے", intents.STATUS),
        ("lab kab band hoti hai", intents.TIMINGS),
        ("کیا لیب اتوار کو بند ہے", intents.TIMINGS),
        ("mujhe report ki pdf chahiye", intents.PDF),
        ("can you send me my report please", intents.PDF),
        ("رپورٹ کی پی ڈی ایف چاہیے", intents.PDF),
        ("sunday ko lab khuli hai?", intents.TIMINGS),
        ("lab ka address kya hai", intents.TIMINGS),
        ("what time do you close today", intents.TIMINGS),
        ("لیب کب کھلتی ہے", intents.TIMINGS),
        ("lab band kab hoti hai", intents.TIMINGS),
    ],
)
def test_everyday_requests_are_still_answered(text: str, intent: str) -> None:
    assert intents.classify_intent(text) == intent


@pytest.mark.parametrize(
    ("text", "previous", "language"),
    [
        ("Is my report ready?", "ur", "en"),
        ("meri report tayyar hai", "en", "roman_ur"),
        ("میری رپورٹ", "en", "ur"),
        ("PDF", "roman_ur", "roman_ur"),
        ("MRN-M01-000123", "ur", "ur"),
    ],
)
def test_language(text: str, previous: str, language: str) -> None:
    assert intents.detect_language(text, previous) == language


def _says_status(text: str) -> str:
    return intents.STATUS


def _says_pdf(text: str) -> str:
    return intents.PDF


def _says_nonsense(text: str) -> str:
    return "give_diagnosis"


def _explodes(text: str) -> str:
    raise RuntimeError("model down")


class TestOptionalClassifier:
    def _use(self, settings: Any, name: str) -> None:
        settings.WHATSAPP_CLASSIFIER = f"{__name__}.{name}"

    def test_answers_only_what_rules_left_over(self, settings: Any) -> None:
        self._use(settings, "_says_status")
        assert intents.classify_intent("anything new for me") == intents.STATUS

    def test_can_never_override_the_medical_rule(self, settings: Any) -> None:
        self._use(settings, "_says_status")
        assert intents.classify_intent("is it normal") == intents.CLINICAL

    def test_cannot_release_a_report(self, settings: Any) -> None:
        self._use(settings, "_says_pdf")
        assert intents.classify_intent("anything new for me") == intents.OTHER

    @pytest.mark.parametrize("name", ["_says_nonsense", "_explodes"])
    def test_bad_answers_go_to_staff(self, settings: Any, name: str) -> None:
        self._use(settings, name)
        assert intents.classify_intent("anything new for me") == intents.OTHER
