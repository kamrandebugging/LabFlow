from typing import Any

from django.db import migrations

from apps.whatsapp.phone import canonical_number


def move_left_behind_numbers(apps: Any, schema_editor: Any) -> None:
    """Fix WhatsApp contacts that kept a phone number the lab later corrected.

    Until now, editing a patient's phone left the copied WhatsApp contact on the
    old number. The bot trusts that contact, so it must follow the phone. The
    old numbers are known from the ``patient.updated`` audit rows; a WhatsApp
    number that never was the patient's phone is left alone.
    """
    if getattr(schema_editor.connection, "schema_name", "public") == "public":
        return
    AuditLog = apps.get_model("accounts", "AuditLog")
    Contact = apps.get_model("patients", "PatientContact")
    Patient = apps.get_model("patients", "Patient")
    former: dict[Any, set[str]] = {}
    for patient_id, before in AuditLog.objects.filter(
        action="patient.updated", before_jsonb__has_key="phone"
    ).values_list("entity_id", "before_jsonb"):
        former.setdefault(patient_id, set()).add(canonical_number(before["phone"]))
    for contact in Contact.objects.filter(
        kind="whatsapp", patient_id__in=list(former)
    ).iterator():
        phone = Patient.objects.values_list("phone", flat=True).get(
            pk=contact.patient_id
        )
        number = canonical_number(contact.value)
        if number != canonical_number(phone) and number in former[contact.patient_id]:
            contact.value = phone
            contact.save(update_fields=["value"])


class Migration(migrations.Migration):
    dependencies = [
        ("whatsapp", "0002_append_only"),
        ("accounts", "0015_enrollmentcredential_delivery_status"),
        ("patients", "0004_patient_sex_other_unknown"),
    ]

    operations = [
        migrations.RunPython(move_left_behind_numbers, migrations.RunPython.noop),
    ]
