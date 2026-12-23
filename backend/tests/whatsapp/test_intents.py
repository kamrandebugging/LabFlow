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

    @pytest.mark.parametrize("name", ["_says_nonsense", "_explodes"])
    def test_bad_answers_go_to_staff(self, settings: Any, name: str) -> None:
        self._use(settings, name)
        assert intents.classify_intent("anything new for me") == intents.OTHER
