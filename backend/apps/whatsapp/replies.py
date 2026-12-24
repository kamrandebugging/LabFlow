"""Every sentence the bot can say. There is nothing else it can say.

Fixed text only: no result value, no test name, no opinion. Placeholders are
filled with a sample number, a status word, or the lab's own details.
"""

from __future__ import annotations

from apps.whatsapp.models import Language

_T: dict[str, dict[str, str]] = {
    # Same words for an unknown number and for a wrong MRN, so the sender
    # cannot learn whether a report exists.
    "neutral": {
        "en": (
            "Sorry, we cannot share report information on this number. "
            "Please message from the number you gave the lab, "
            "or contact the lab directly."
        ),
        "ur": (
            "معذرت، ہم اس نمبر پر رپورٹ کی معلومات نہیں دے سکتے۔ "
            "براہ کرم اُس نمبر سے پیغام بھیجیں جو آپ نے لیب کو دیا تھا، "
            "یا براہ راست لیب سے رابطہ کریں۔"
        ),
        "roman_ur": (
            "Maazrat, hum is number par report ki maloomat nahi de sakte. "
            "Barah-e-karam us number se message karein jo aap ne lab ko diya "
            "tha, ya lab se rabta karein."
        ),
    },
    "clinical": {
        "en": (
            "We cannot answer medical questions here. "
            "Please contact the lab. Our staff will see your message."
        ),
        "ur": (
            "ہم یہاں طبی سوالات کا جواب نہیں دے سکتے۔ "
            "براہ کرم لیب سے رابطہ کریں۔ ہمارا عملہ آپ کا پیغام دیکھے گا۔"
        ),
        "roman_ur": (
            "Hum yahan medical sawalat ka jawab nahi de sakte. "
            "Barah-e-karam lab se rabta karein. "
            "Hamara staff aap ka message dekhega."
        ),
    },
    "need_reference": {
        "en": (
            "More than one patient is registered on this number. "
            "Please send the MRN printed on your receipt (it starts with MRN-)."
        ),
        "ur": (
            "اس نمبر پر ایک سے زیادہ مریض رجسٹرڈ ہیں۔ "
            "براہ کرم اپنی رسید پر لکھا ہوا MRN بھیجیں (یہ MRN- سے شروع ہوتا ہے)۔"
        ),
        "roman_ur": (
            "Is number par aik se zyada mareez registered hain. "
            "Barah-e-karam apni raseed par likha hua MRN bhejein "
            "(yeh MRN- se shuru hota hai)."
        ),
    },
    "status_header": {
        "en": "Your report status:",
        "ur": "آپ کی رپورٹ کی صورتحال:",
        "roman_ur": "Aap ki report ki soorat-e-haal:",
    },
    "status_ready": {
        "en": "Sample {sample}: report ready",
        "ur": "نمونہ نمبر {sample}: رپورٹ تیار ہے",
        "roman_ur": "Sample {sample}: report tayyar hai",
    },
    "status_progress": {
        "en": "Sample {sample}: in progress",
        "ur": "نمونہ نمبر {sample}: ابھی کام جاری ہے",
        "roman_ur": "Sample {sample}: abhi kaam jari hai",
    },
    "status_attention": {
        "en": "Sample {sample}: please contact the lab",
        "ur": "نمونہ نمبر {sample}: براہ کرم لیب سے رابطہ کریں",
        "roman_ur": "Sample {sample}: barah-e-karam lab se rabta karein",
    },
    "status_pdf_hint": {
        "en": "To get the report, reply PDF.",
        "ur": "رپورٹ حاصل کرنے کے لیے PDF لکھ کر بھیجیں۔",
        "roman_ur": "Report lene ke liye PDF likh kar bhejein.",
    },
    "nothing_recent": {
        "en": "We found no recent sample to report on. Please contact the lab.",
        "ur": "ہمیں کوئی حالیہ نمونہ نہیں ملا۔ براہ کرم لیب سے رابطہ کریں۔",
        "roman_ur": "Hamein koi haaliya sample nahi mila. Lab se rabta karein.",
    },
    "not_ready": {
        "en": "Your report is not ready yet.",
        "ur": "آپ کی رپورٹ ابھی تیار نہیں ہے۔",
        "roman_ur": "Aap ki report abhi tayyar nahi hai.",
    },
    "ask_reception": {
        "en": (
            "Our staff need to help you with this report. "
            "Please contact reception. They will also see your message here."
        ),
        "ur": (
            "اس رپورٹ کے لیے ہمارا عملہ آپ کی مدد کرے گا۔ "
            "براہ کرم ریسیپشن سے رابطہ کریں۔ وہ آپ کا پیغام یہاں بھی دیکھیں گے۔"
        ),
        "roman_ur": (
            "Is report ke liye hamara staff aap ki madad karega. "
            "Barah-e-karam reception se rabta karein. "
            "Woh aap ka message yahan bhi dekhenge."
        ),
    },
    "pdf": {
        "en": (
            "Your report for sample {sample} is ready. Open it here:\n{link}\n"
            "Please do not share this link. It stops working after {days} days."
        ),
        "ur": (
            "نمونہ نمبر {sample} کی رپورٹ تیار ہے۔ یہاں کھولیں:\n{link}\n"
            "براہ کرم یہ لنک کسی کو نہ دیں۔ یہ {days} دن بعد بند ہو جائے گا۔"
        ),
        "roman_ur": (
            "Sample {sample} ki report tayyar hai. Yahan kholein:\n{link}\n"
            "Yeh link kisi ko na dein. Yeh {days} din baad band ho jayega."
        ),
    },
    "timings": {
        "en": "Lab timings: {timings}",
        "ur": "لیب کے اوقات: {timings}",
        "roman_ur": "Lab ke auqaat: {timings}",
    },
    "location": {
        "en": "Location:",
        "ur": "پتہ:",
        "roman_ur": "Pata:",
    },
}


def text(key: str, language: str, **values: str) -> str:
    variants = _T[key]
    template = variants.get(language) or variants[Language.EN]
    return template.format(**values)
