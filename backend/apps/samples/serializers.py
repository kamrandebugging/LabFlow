"""Strict serializers for the Samples module (Doc 03 §5.4, KAN-137 / LAB-21,
KAN-138 / LAB-22).

- Unknown fields rejected (same pattern as billing).
- accession_id is never accepted from the client (SM-1: server-minted).
"""

from typing import Any

from django.utils import timezone
from rest_framework import serializers

from apps.results.models import Result
from apps.samples.models import Sample, SampleTest


def _reject_unknown_fields(
    serializer: serializers.Serializer, attrs: dict[str, Any]
) -> dict[str, Any]:
    """Strict request serialization: unknown parameters are rejected."""
    initial = getattr(serializer, "initial_data", None)
    if not isinstance(initial, dict):
        return attrs
    known = set(serializer.fields)
    unknown = set(initial.keys()) - known
    if unknown:
        raise serializers.ValidationError(
            f"Unknown fields: {', '.join(sorted(str(u) for u in unknown))}."
        )
    return attrs


class SampleCreateSerializer(serializers.Serializer):
    """POST /api/v1/samples — invoice_id required, optional item subset."""

    invoice_id = serializers.UUIDField()
    invoice_item_ids = serializers.ListField(
        child=serializers.UUIDField(), required=False, allow_empty=True
    )
    notes = serializers.CharField(
        required=False, allow_blank=True, allow_null=True, max_length=500
    )

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        return _reject_unknown_fields(self, attrs)


class SampleSerializer(serializers.Serializer):
    """Sample summary for the 201 response."""

    id = serializers.UUIDField()
    accession_id = serializers.CharField()
    invoice_id = serializers.UUIDField(source="invoice.id")
    branch_id = serializers.UUIDField(source="branch.id")
    status = serializers.CharField()
    collected_at = serializers.DateTimeField()
    collected_by = serializers.EmailField(
        source="collected_by.email", allow_null=True, default=None
    )


class SampleListSerializer(serializers.Serializer):
    """List serializer for GET /api/v1/samples satisfying SampleSummary."""

    id = serializers.UUIDField(read_only=True)
    accession_id = serializers.CharField(read_only=True)
    invoice_id = serializers.UUIDField(source="invoice.id", read_only=True)
    patient_id = serializers.UUIDField(source="invoice.patient.id", read_only=True)
    patient_name = serializers.CharField(source="invoice.patient.name", read_only=True)
    patient_mrn = serializers.CharField(source="invoice.patient.mrn", read_only=True)
    patient_sex = serializers.CharField(
        source="invoice.patient.sex", allow_null=True, required=False, read_only=True
    )
    patient_age_years = serializers.SerializerMethodField()
    branch_id = serializers.UUIDField(source="branch.id", read_only=True)
    branch_name = serializers.CharField(source="branch.name", read_only=True)
    status = serializers.CharField(read_only=True)
    tests = serializers.SerializerMethodField()
    tests_entered = serializers.SerializerMethodField()
    tests_rejected = serializers.SerializerMethodField()
    collected_at = serializers.DateTimeField(read_only=True)
    age_display = serializers.SerializerMethodField()
    rejection_reason_code = serializers.CharField(
        allow_null=True, required=False, read_only=True
    )
    rejection_note = serializers.CharField(
        allow_null=True, required=False, read_only=True
    )

    def get_tests_entered(self, obj: Sample) -> int | None:
        """Tests with an entered or approved value; None outside the list query.

        Counted per test: a pending amendment sits beside the approved row it
        replaces, and that is still one test.
        """
        rows = getattr(obj, "result_states", None)
        return None if rows is None else len(self._live_tests(rows))

    def get_tests_rejected(self, obj: Sample) -> list[str]:
        """Names of tests whose last value was rejected and not entered again."""
        rows = getattr(obj, "result_states", None) or []
        live = self._live_tests(rows)
        last = {row.test_id: row.status for row in rows}  # rows are oldest first
        return [
            st.test.name
            for st in obj.sample_tests.all()
            if st.test_id not in live and last.get(st.test_id) == Result.Status.REJECTED
        ]

    @staticmethod
    def _live_tests(rows: list[Result]) -> set[Any]:
        live = (Result.Status.ENTERED, Result.Status.APPROVED)
        return {row.test_id for row in rows if row.status in live}

    def get_patient_age_years(self, obj: Sample) -> int | None:
        patient = getattr(getattr(obj, "invoice", None), "patient", None)
        if not patient or not patient.date_of_birth:
            return None
        today = timezone.localdate()
        dob = patient.date_of_birth
        return today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day))

    def get_age_display(self, obj: Sample) -> str | None:
        patient = getattr(getattr(obj, "invoice", None), "patient", None)
        if not patient or not patient.date_of_birth:
            return None
        collected_on = (
            timezone.localtime(obj.collected_at).date()
            if obj.collected_at
            else timezone.localdate()
        )
        days = (collected_on - patient.date_of_birth).days
        if days < 0:
            return None
        if days < 30:
            return f"{days}d"
        dob = patient.date_of_birth
        months = (
            (collected_on.year - dob.year) * 12
            + collected_on.month
            - dob.month
            - (collected_on.day < dob.day)
        )
        if months < 24:
            return f"{max(months, 1)}m"
        return f"{months // 12}y"

    def get_tests(self, obj: Sample) -> list[str]:
        return [
            st.test.name
            for st in obj.sample_tests.all()
            if getattr(st, "test", None) and getattr(st.test, "name", None)
        ]


class SampleTestItemSerializer(serializers.ModelSerializer[SampleTest]):
    test_id = serializers.UUIDField(source="test.id")
    test_name = serializers.CharField(source="test.name")
    test_code = serializers.CharField(source="test.code")
    invoice_item_id = serializers.UUIDField(source="invoice_item.id")
    category = serializers.CharField(source="test.category", allow_null=True)
    unit = serializers.SerializerMethodField()
    reference_range = serializers.SerializerMethodField()
    panel_codes = serializers.SerializerMethodField()

    class Meta:
        model = SampleTest
        fields = [
            "id",
            "test_id",
            "test_name",
            "test_code",
            "invoice_item_id",
            "category",
            "unit",
            "reference_range",
            "panel_codes",
        ]

    def _resolve_range(self, obj: SampleTest) -> Any:
        from apps.catalog.services import CatalogService

        sample = obj.sample
        patient = sample.invoice.patient
        dob = patient.date_of_birth
        age_days = (sample.collected_at.date() - dob).days if dob is not None else None
        return CatalogService.resolve_reference_range(
            test_id=obj.test_id,
            patient_sex=patient.sex,
            patient_age_days=age_days,
            collection_date=sample.collected_at,
        )

    def get_unit(self, obj: SampleTest) -> str | None:
        resolved = self._resolve_range(obj)
        return resolved.unit if resolved is not None else obj.test.unit

    def get_reference_range(self, obj: SampleTest) -> dict[str, Any] | None:
        resolved = self._resolve_range(obj)
        if resolved is None:
            return None
        return {
            "low": str(resolved.low) if resolved.low is not None else None,
            "high": str(resolved.high) if resolved.high is not None else None,
            "unit": resolved.unit,
            "critical_low": (
                str(resolved.critical_low)
                if resolved.critical_low is not None
                else None
            ),
            "critical_high": (
                str(resolved.critical_high)
                if resolved.critical_high is not None
                else None
            ),
        }

    def get_panel_codes(self, obj: SampleTest) -> list[str]:
        from apps.catalog.models import Panel

        return sorted(
            Panel.objects.filter(panel_tests__test_id=obj.test_id).values_list(
                "code", flat=True
            )
        )


class SampleDetailSerializer(SampleListSerializer):
    patient_dob = serializers.DateField(
        source="invoice.patient.date_of_birth", allow_null=True, required=False
    )
    collected_by = serializers.CharField(
        source="collected_by.email", allow_null=True, required=False
    )
    collection_notes = serializers.CharField(
        read_only=True, allow_null=True, required=False
    )
    recollected_from_id = serializers.UUIDField(
        source="recollected_from.id", read_only=True, allow_null=True, required=False
    )
    recollected_from_accession = serializers.CharField(
        source="recollected_from.accession_id",
        read_only=True,
        allow_null=True,
        required=False,
    )
    sample_tests = SampleTestItemSerializer(many=True, read_only=True)
    events = serializers.SerializerMethodField()
    open_transfer = serializers.SerializerMethodField()

    def get_open_transfer(self, obj: Sample) -> dict[str, Any] | None:
        """The transfer in transit, so the sample page can receive, cancel or
        mark it lost, and does not offer a second transfer (SM-7)."""
        transfer = (
            obj.transfers.filter(status="open")
            .select_related("from_branch", "to_branch")
            .first()
        )
        if transfer is None:
            return None
        return {
            "id": str(transfer.id),
            "from_branch": {
                "id": str(transfer.from_branch_id),
                "name": transfer.from_branch.name,
            },
            "to_branch": {
                "id": str(transfer.to_branch_id),
                "name": transfer.to_branch.name,
            },
            "dispatched_at": transfer.dispatched_at,
            "status": transfer.status,
        }

    def get_events(self, obj: Sample) -> list[dict[str, Any]]:
        """Append-only custody timeline, oldest first (Doc 02 §5.5, §6).

        The detail screen renders this as the audit trail; without it the
        timeline is permanently empty even though sample_event rows exist.
        """
        from apps.samples.services import _event_payload

        rows = obj.events.select_related("actor", "branch").order_by("created_at")
        transfers = list(
            obj.transfers.select_related("from_branch", "to_branch").order_by(
                "created_at"
            )
        )
        return [
            {
                "id": str(e.id),
                "event": e.event,
                "actor": e.actor.email if e.actor_id and e.actor else None,
                "branch": (
                    {"id": str(e.branch_id), "name": e.branch.name}
                    if e.branch_id and e.branch
                    else None
                ),
                "timestamp": e.created_at.isoformat(),
                "payload": _event_payload(e, transfers),
            }
            for e in rows
        ]


class SampleLabelSerializer(serializers.Serializer):
    """GET /api/v1/samples/{id}/label — stored-data payload (SM-4)."""

    accession_id = serializers.CharField()
    patient_name = serializers.CharField()
    mrn = serializers.CharField()
    date_of_birth = serializers.CharField(allow_null=True)
    collected_at = serializers.CharField()
    collected_by = serializers.EmailField(allow_null=True)
    branch_name = serializers.CharField()
    tests = serializers.ListField(child=serializers.CharField())
    barcode = serializers.DictField()


class SampleBulkLabelPrintSerializer(serializers.Serializer):
    """POST /api/v1/samples/labels/print — bulk label print request."""

    sample_ids = serializers.ListField(
        child=serializers.UUIDField(),
        allow_empty=False,
        max_length=100,
    )

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        return _reject_unknown_fields(self, attrs)


class SampleRejectSerializer(serializers.Serializer):
    """POST /api/v1/samples/{id}/reject — SM-8 reason code + note (KAN-138).

    Unknown reason codes -> 422 via the view's validation handler. The
    `other`-requires-note rule lives in the service (422
    reject_note_required).
    """

    reason_code = serializers.ChoiceField(choices=Sample.RejectionReasonCode.choices)
    note = serializers.CharField(required=False, allow_blank=True, default="")

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        return _reject_unknown_fields(self, attrs)


class SampleCancelSerializer(serializers.Serializer):
    """POST /api/v1/samples/{id}/cancel — SM-11 (KAN-138).

    reason is optional at the serializer level so an empty/missing reason
    surfaces as the domain-coded 422 cancel_reason_required from the
    service instead of a generic validation error.
    """

    reason = serializers.CharField(required=False, allow_blank=True, default="")

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        return _reject_unknown_fields(self, attrs)


class TransferCreateSerializer(serializers.Serializer):
    """POST /api/v1/samples/{id}/transfer — SM-7 (KAN-143).

    to_branch_id is required; unknown fields rejected. Destination
    eligibility (open processing branch) is enforced in the service
    (422 branch_cannot_receive). The optional courier note is kept on the
    append-only TRANSFERRED_OUT event (Doc 02 sample_event.note).
    """

    to_branch_id = serializers.UUIDField()
    note = serializers.CharField(
        required=False, allow_blank=True, default="", max_length=500
    )

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        return _reject_unknown_fields(self, attrs)


class TransferMarkLostSerializer(serializers.Serializer):
    """POST /api/v1/transfers/{id}/mark-lost (KAN-143).

    note is optional at the serializer level so a missing/blank note
    surfaces as the domain-coded 422 mark_lost_note_required from the
    service instead of a generic validation error.
    """

    note = serializers.CharField(required=False, allow_blank=True, default="")

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        return _reject_unknown_fields(self, attrs)


class BranchRefSerializer(serializers.Serializer):
    """Branch reference for transfer responses."""

    id = serializers.UUIDField()
    code = serializers.CharField()
    name = serializers.CharField()


class TransferSerializer(serializers.Serializer):
    """SampleTransfer summary for transfer responses (KAN-143)."""

    id = serializers.UUIDField()
    sample_id = serializers.UUIDField(source="sample.id")
    accession_id = serializers.CharField(source="sample.accession_id")
    patient_name = serializers.CharField(
        source="sample.invoice.patient.name",
        read_only=True,
        allow_null=True,
        required=False,
    )
    mrn = serializers.CharField(
        source="sample.invoice.patient.mrn",
        read_only=True,
        allow_null=True,
        required=False,
    )
    from_branch = BranchRefSerializer()
    to_branch = BranchRefSerializer()
    status = serializers.CharField()
    dispatched_at = serializers.DateTimeField(allow_null=True)
    received_at = serializers.DateTimeField(allow_null=True)
    transferred_by = serializers.EmailField(
        source="transferred_by.email", allow_null=True, default=None
    )
    received_by = serializers.EmailField(
        source="received_by.email", allow_null=True, default=None
    )
