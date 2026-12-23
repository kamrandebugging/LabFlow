"""What is the patient asking, and in which language? Plain rules, no model.

Order is the safety property. A message is checked for a medical question
FIRST: "report ready? is my sugar normal?" must reach a person, so the clinical
rule wins over everything. When unsure the answer is ``other``, which the bot
does not answer at all — staff do.
"""

from __future__ import annotations

import logging
import re
from dataclasses import dataclass

from django.conf import settings
from django.utils.module_loading import import_string

from apps.whatsapp.models import Language

logger = logging.getLogger(__name__)

STATUS = "status_check"
PDF = "send_pdf"
TIMINGS = "timings_location"
CLINICAL = "clinical"
OTHER = "other"

#: What an optional classifier may return. Never ``clinical`` → something else:
#: the clinical rule has already run by then.
_CLASSIFIER_MAY_RETURN = frozenset({STATUS, PDF, TIMINGS, CLINICAL, OTHER})

MAX_CLASSIFIED_LENGTH = 400

_F = re.IGNORECASE | re.UNICODE


def _words(*parts: str) -> re.Pattern[str]:
    return re.compile(r"(?<!\w)(?:" + "|".join(parts) + r")(?!\w)", _F)


def _any(*parts: str) -> re.Pattern[str]:
    return re.compile("|".join(parts), _F)


_CLINICAL = (
    _words(
        r"(?:ab)?normal",
        r"high(?:er)?",
        r"low(?:er)?",
        r"danger(?:ous)?",
        r"serious",
        r"worr(?:y|ied|ying)",
        r"mean(?:s|ing)?",
        r"interpret\w*",
        r"explain\w*",
        r"diagnos\w*",
        r"medicines?",
        r"medications?",
        r"tablets?",
        r"dos(?:e|age)",
        r"treat(?:ment)?",
        r"cure",
        r"symptoms?",
        r"pain(?:ful)?",
        r"fever",
        r"should i",
        r"positive",
        r"negative",
        r"cancer",
        r"disease",
        r"infection",
        r"pregnan\w*",
        r"advi[cs]e",
        r"(?:is|are|was) (?:it|my \w+|the \w+|\w+ results?|results?) "
        r"(?:ok(?:ay)?|good|bad|fine|alright)",
        # Roman Urdu
        r"khatarnaa?k",
        r"khatr[ae]",
        r"b(?:i|ee)maa?ri",
        r"il+aa?j",
        r"dawa+(?:i|ee|yi)?",
        r"goli(?:yan)?",
        r"matlab",
        r"z(?:y|i)ada",
        r"kam (?:hai|he|h|hain|aa?ya|aa?yi)",
        r"dard",
        r"bukhaa?r",
        r"mashwa?ra",
        r"pareshaa?n",
        r"hamal",
        r"kya kar(?:oo|u)n?",
        r"(?:reports?|results?|natija|natije|sab|sb|kya|kia)\W.{0,25}"
        r"(?:theek|thek|thik|theak|sahi|sahih|achi|acha|kharab)",
        r"(?:theek|thek|thik|sahi) (?:hai|he|h) (?:na|ya)",
    ),
    _any(
        r"نارمل",
        r"خطرناک",
        r"خطرہ",
        r"بیماری",
        r"علاج",
        r"دوا(?:ئی)?(?!\w)",
        r"گولی",
        r"مطلب",
        r"زیادہ",
        r"(?<!\w)کم (?:ہے|ہیں|آ)",
        r"(?<!\w)درد",
        r"بخار",
        r"تشخیص",
        r"مثبت",
        r"منفی",
        r"پریشان",
        r"مشورہ",
        r"(?<!\w)حمل",
        r"کینسر",
        r"کیا کروں",
        r"(?:رپورٹ|نتیج|رزلٹ|سب|کیا).{0,25}(?:ٹھیک|صحیح|خراب|اچھ)",
    ),
)

# Not something the bot may answer, even if the word "report" is in it.
_FOR_STAFF = (
    _words(
        r"wrong",
        r"mistake",
        r"incorrect",
        r"complain\w*",
        r"refund\w*",
        r"pric\w+",
        r"rates?",
        r"costs?",
        r"charges?",
        r"pay(?:ment)?",
        r"discount",
        r"cancel\w*",
        r"book(?:ing)?",
        r"appointment",
        r"home (?:sampl\w+|collection|visit|service)",
        r"change",
        r"delete",
        r"stop",
        r"gh?alat",
        r"shikaa?yat",
        r"pais[ae]y?",
        r"q(?:ee|i)mat",
        r"kitn[aei] k[aie]",
        r"kharch[ae]?",
        r"tabdeel",
    ),
    _any(r"غلط", r"شکایت", r"قیمت", r"پیس[ےہا]", r"تبدیل", r"ریٹ", r"بکنگ", r"کینسل"),
)

_REPORT_WORD = (
    r"(?:reports?|rep?orts?|riport|results?|natija|natije|رپورٹس?|ریپورٹ|نتیج\w*|رزلٹ)"
)
_SEND_WORD = (
    r"(?:send|share|forward|download|get|give|need|want|link|copy|"
    r"bh[ei]+j\w*|bhj\w*|chah?i?ye|chahy?e|de ?d(?:o|en|ein)|"
    r"بھیج\w*|چاہی\w*|لنک|دے ?د\w*|ڈاؤن ?لوڈ)"
)
_PDF = _any(
    r"(?<!\w)pdf(?!\w)",
    r"پی ?ڈی ?ایف",
    rf"(?<!\w){_SEND_WORD}(?!\w).{{0,40}}(?<!\w){_REPORT_WORD}(?!\w)",
    rf"(?<!\w){_REPORT_WORD}(?!\w).{{0,40}}(?<!\w){_SEND_WORD}(?!\w)",
)
_STATUS = _any(
    rf"(?<!\w){_REPORT_WORD}(?!\w)",
    r"(?<!\w)(?:status|ready|samples?|ta[iy]+aa?r|tyar|tayar)(?!\w)",
    r"تیار",
    r"سیمپل",
    r"نمونہ",
)
_TIMINGS = _any(
    r"(?<!\w)(?:timings?|hours|open(?:ing|s)?|clos(?:e|es|ed|ing)|address|"
    r"locat(?:ion|ed)|directions?|maps?|where (?:is|are)|what time|"
    r"khul\w*|band|kaha+n|kidh?ar|pata|waqt|auqaa?t|time|taa?im)(?!\w)",
    r"اوقات",
    r"ٹائم",
    r"وقت",
    r"کھل",
    r"(?<!\w)بند(?!\w)",
    r"کہاں",
    r"کدھر",
    r"(?<!\w)پتہ",
    r"ایڈریس",
    r"لوکیشن",
)

_ARABIC_SCRIPT = re.compile(r"[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]")
_ROMAN_URDU = frozenset(
    [
        "hai",
        "hain",
        "kya",
        "kia",
        "kab",
        "kahan",
        "kahaan",
        "kidhar",
        "meri",
        "mera",
        "mere",
        "mujhe",
        "mjhe",
        "bhej",
        "bhejo",
        "bhejdo",
        "bhejdein",
        "bhejen",
        "bhejein",
        "karo",
        "karen",
        "karein",
        "den",
        "dein",
        "gai",
        "gayi",
        "gaya",
        "hogi",
        "hoga",
        "hogai",
        "tayyar",
        "tayar",
        "taiyar",
        "tyar",
        "nahi",
        "nahin",
        "aap",
        "apka",
        "aapka",
        "ap",
        "ka",
        "ki",
        "ke",
        "ko",
        "se",
        "salam",
        "assalam",
        "assalamualaikum",
        "aoa",
        "shukriya",
        "tak",
        "chahiye",
        "chahye",
        "khula",
        "khuli",
        "khulti",
        "khulta",
        "band",
        "pata",
        "waqt",
        "auqat",
        "natija",
        "theek",
        "thik",
        "sahi",
        "matlab",
        "dawai",
        "bimari",
        "dard",
        "bukhar",
        "ghalat",
        "galat",
        "paise",
        "qeemat",
        "ziada",
        "zyada",
        "abhi",
        "kal",
        "aaj",
        "ji",
        "jee",
        "bhai",
    ]
)
_ENGLISH = frozenset(
    [
        "the",
        "is",
        "are",
        "my",
        "your",
        "you",
        "when",
        "what",
        "where",
        "please",
        "can",
        "could",
        "i",
        "we",
        "it",
        "a",
        "an",
        "and",
        "for",
        "of",
        "on",
        "in",
        "ready",
        "send",
        "status",
        "report",
        "hello",
        "hi",
        "thanks",
        "thank",
        "need",
        "want",
    ]
)

_MRN = re.compile(r"(?<![A-Z0-9])MRN[\s-]*([A-Z0-9]{1,3})[\s-]*(\d{6})(?!\d)", _F)
_ACCESSION = re.compile(r"(?<![A-Z0-9])([A-Z]{3}\d{14})(?!\d)", _F)


@dataclass(frozen=True)
class References:
    """An MRN or sample number the patient typed."""

    mrn: str | None = None
    accession: str | None = None

    def __bool__(self) -> bool:
        return bool(self.mrn or self.accession)


def extract_references(text: str) -> References:
    mrn = _MRN.search(text)
    accession = _ACCESSION.search(text)
    return References(
        mrn=f"MRN-{mrn.group(1).upper()}-{mrn.group(2)}" if mrn else None,
        accession=accession.group(1).upper() if accession else None,
    )


def is_only_reference(text: str) -> bool:
    rest = _ACCESSION.sub("", _MRN.sub("", text))
    return bool(extract_references(text)) and not re.search(r"\w", rest)


def detect_language(text: str, previous: str = Language.EN) -> str:
    if _ARABIC_SCRIPT.search(text):
        return Language.UR
    words = re.findall(r"[a-z]+", text.lower())
    if any(word in _ROMAN_URDU for word in words):
        return Language.ROMAN_UR
    # "Report?" or an MRN alone says nothing about language: keep the last one.
    if len(words) <= 2 and not any(w in {"hello", "hi", "please"} for w in words):
        return previous
    if any(word in _ENGLISH for word in words):
        return Language.EN
    return previous


def _match(patterns: tuple[re.Pattern[str], ...], text: str) -> bool:
    return any(p.search(text) for p in patterns)


def classify_intent(text: str) -> str:
    """Rules first; the optional classifier sees only what rules left over."""
    text = (text or "").strip()
    if not text:
        return OTHER
    if _match(_CLINICAL, text):
        return CLINICAL
    if len(text) > MAX_CLASSIFIED_LENGTH or _match(_FOR_STAFF, text):
        return OTHER
    if _PDF.search(text):
        return PDF
    if _STATUS.search(text) or is_only_reference(text):
        return STATUS
    if _TIMINGS.search(text):
        return TIMINGS
    return _optional_classifier(text)


def _optional_classifier(text: str) -> str:
    """The seam for an LLM (or n8n) classifier. Off unless configured.

    ``WHATSAPP_CLASSIFIER`` is a dotted path to ``fn(text: str) -> str``. It is
    advisory: any error or unknown answer falls back to ``other``.
    """
    path = str(getattr(settings, "WHATSAPP_CLASSIFIER", "") or "")
    if not path:
        return OTHER
    try:
        answer = import_string(path)(text)
    except Exception:
        logger.exception("whatsapp: optional classifier failed; leaving to staff")
        return OTHER
    return answer if answer in _CLASSIFIER_MAY_RETURN else OTHER
