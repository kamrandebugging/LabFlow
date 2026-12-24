"""Strict serializers for the Billing module (Doc 03 §5.3, §6.4, KAN-124 / LAB-18).

- MoneyField: Decimal strings only, max 2 decimals (BL-V1, money_must_be_string).
- Unknown fields rejected (KAN-119 strict pattern).
- Client-sent totals (total/subtotal) are accepted but IGNORED (BL-2).
"""

import re
from collections.abc import Mapping
from datetime import timedelta
from decimal import Decimal, InvalidOperation
from typing import Any

from rest_framework import serializers

from apps.billing.models import Payment
from apps.partners.visibility import (
    redact_partner_name,
    request_can_see_partner_names,
)


class MoneyField(serializers.Field):
    """Monetary amount: Decimal string, max 2 decimals, >= 0 (BL-V1)."""

    default_error_messages = {
        "invalid": "Amount must be a valid decimal string.",
        "not_a_string": "Amount must be a string.",
        "max_two_decimals": "Amount must have at most 2 decimal places.",
        "negative": "Amount cannot be negative.",
    }

    def to_internal_value(self, data: Any) -> Decimal:
        if not isinstance(data, str):
            self.fail("not_a_string")
        trimmed = data.strip()
        if not re.match(r"^\d+(\.\d{1,2})?$", trimmed):
            if re.match(r"^\d+\.\d{3,}$", trimmed):
                self.fail("max_two_decimals")
            if trimmed.startswith("-"):
                self.fail("negative")
            self.fail("invalid")
        try:
            val = Decimal(trimmed)
        except InvalidOperation:
            self.fail("invalid")
        if val < Decimal("0.00"):
            self.fail("negative")
        return val

    def to_representation(self, value: Any) -> str:
        if isinstance(value, Decimal):
            return f"{value:.2f}"
        return str(value)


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


class InvoiceItemInputSerializer(serializers.Serializer):
    """One billed line: test_id XOR panel_id, qty >= 1 (BL-1, BL-V2)."""

    test_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    panel_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    qty = serializers.IntegerField(min_value=1)

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        attrs = _reject_unknown_fields(self, attrs)
        has_test = attrs.get("test_id") is not None
        has_panel = attrs.get("panel_id") is not None
        if has_test == has_panel:
            raise serializers.ValidationError(
                "Exactly one of test_id or panel_id is required."
            )
        return attrs


class InvoiceCreateSerializer(serializers.Serializer):
    """POST /api/v1/invoices body (BL-1..BL-4, BL-V1..BL-V3)."""

    patient_id = serializers.UUIDField()
    branch_id = serializers.UUIDField()
    referral_partner_id = serializers.UUIDField(
        required=False, allow_null=True, default=None
    )
    items = serializers.ListField(
        child=InvoiceItemInputSerializer(),
        min_length=1,
        max_length=200,
        allow_empty=False,
    )
    discount_amount = MoneyField(required=False, default=Decimal("0.00"))
    discount_reason = serializers.CharField(
        required=False, allow_null=True, allow_blank=True, default=None
    )
    # BL-2: client-sent totals are accepted but IGNORED — server computes.
    total = serializers.CharField(required=False, write_only=True)
    subtotal = serializers.CharField(required=False, write_only=True)

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        return _reject_unknown_fields(self, attrs)


class InvoiceItemSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    test_id = serializers.UUIDField(allow_null=True)
    panel_id = serializers.UUIDField(allow_null=True)
    description = serializers.CharField()
    unit_price = MoneyField()
    quantity = serializers.IntegerField()
    line_total = MoneyField()
    is_cancelled = serializers.BooleanField(default=False)
    reporting_time = serializers.SerializerMethodField()

    def get_reporting_time(self, obj: Any) -> str | None:
        test = obj.get("test") if isinstance(obj, dict) else getattr(obj, "test", None)
        created_at = (
            obj.get("created_at")
            if isinstance(obj, dict)
            else getattr(obj, "created_at", None)
        )
        if test and getattr(test, "tat_hours", None) and created_at:
            from zoneinfo import ZoneInfo

            karachi = ZoneInfo("Asia/Karachi")
            target_dt = (created_at + timedelta(hours=test.tat_hours)).astimezone(
                karachi
            )
            return target_dt.isoformat()
        return None


def _hide_partner_name(
    data: dict[str, Any], context: Mapping[str, Any]
) -> dict[str, Any]:
    """Doc 05 RM-8: only Owner and Manager responses carry the partner's name.

    A referral discount's reason names the partner by design, so it goes too.
    """
    name = data["referral_partner_name"]
    if name is None or request_can_see_partner_names(context):
        return data
    data["referral_partner_name"] = None
    data["discount_reason"] = None
    redacted: dict[str, Any] = redact_partner_name(data, name)
    return redacted


class InvoiceSerializer(serializers.Serializer):
    """Response shape for a created / replayed invoice."""

    id = serializers.UUIDField()
    patient_id = serializers.UUIDField()
    branch_id = serializers.UUIDField()
    referral_partner_id = serializers.UUIDField(allow_null=True)
    referral_partner_name = serializers.SerializerMethodField()
    status = serializers.CharField()
    subtotal = MoneyField()
    discount_amount = MoneyField()
    discount_reason = serializers.CharField(allow_null=True)
    total = MoneyField()
    items = InvoiceItemSerializer(many=True)
    pickup_access_code = serializers.CharField(required=False, allow_null=True)

    def get_referral_partner_name(self, obj: Any) -> str | None:
        partner = getattr(obj, "referral_partner", None)
        return getattr(partner, "name", None)

    def to_representation(self, instance: Any) -> dict[str, Any]:
        return _hide_partner_name(super().to_representation(instance), self.context)


class PositiveMoneyField(MoneyField):
    """MoneyField variant requiring >= 0.01 (BL-V1 for payments/refunds)."""

    default_error_messages = {
        **MoneyField.default_error_messages,
        "too_small": "Amount must be at least 0.01.",
    }

    def to_internal_value(self, data: Any) -> Decimal:
        val = super().to_internal_value(data)
        if val < Decimal("0.01"):
            self.fail("too_small")
        return val


class PaymentCreateSerializer(serializers.Serializer):
    """POST /api/v1/invoices/{id}/payments body (BL-5, BL-7, BL-10, BL-V1)."""

    kind = serializers.ChoiceField(choices=["payment", "refund"])
    method = serializers.ChoiceField(
        choices=["cash", "card", "bank_transfer", "easypaisa", "jazzcash", "other"]
    )
    amount = PositiveMoneyField()
    reference = serializers.CharField(
        required=False, allow_null=True, allow_blank=True, default=None
    )
    refund_reason = serializers.CharField(
        required=False, allow_null=True, allow_blank=True, default=None
    )

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        if attrs.get("refund_reason") and attrs.get("kind") != "refund":
            raise serializers.ValidationError(
                {"refund_reason": "refund_reason is only valid for kind=refund."}
            )
        return _reject_unknown_fields(self, attrs)


class PaymentSerializer(serializers.Serializer):
    """Response shape for a recorded / replayed payment."""

    id = serializers.UUIDField()
    invoice_id = serializers.UUIDField()
    kind = serializers.CharField()
    method = serializers.CharField()
    amount = MoneyField()
    reference = serializers.CharField(allow_null=True)
    refund_reason = serializers.CharField(allow_null=True, required=False, default=None)
    received_by = serializers.SerializerMethodField()
    created_at = serializers.DateTimeField()

    def get_received_by(self, obj: Any) -> str | None:
        """Operator display name; the raw staff UUID is unreadable in the UI."""
        staff = getattr(obj, "received_by", None)
        if staff is None:
            return None
        return getattr(staff, "name", None) or getattr(staff, "email", None)


class CreditNoteCreateSerializer(serializers.Serializer):
    """Request body for POST /invoices/{id}/credit-notes (v1 full reversal)."""

    amount = PositiveMoneyField()
    reason = serializers.CharField()
    method = serializers.ChoiceField(
        choices=Payment.Method.choices, required=False, default=Payment.Method.CASH
    )
    reversed_methods = serializers.DictField(
        child=PositiveMoneyField(), required=False, default=dict
    )

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        return _reject_unknown_fields(self, attrs)


class PickupCodeVerifySerializer(serializers.Serializer):
    """Body for POST /invoices/{id}/verify-pickup-code."""

    code = serializers.CharField(max_length=16)

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        return _reject_unknown_fields(self, attrs)


class CreditNoteVoidSerializer(serializers.Serializer):
    """Body for POST /invoices/{id}/credit-notes/{note}/void."""

    reason = serializers.CharField()

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        return _reject_unknown_fields(self, attrs)


class CreditNoteSerializer(serializers.Serializer):
    """Response shape for an issued credit note (append-only document)."""

    id = serializers.UUIDField()
    number = serializers.CharField()
    invoice_id = serializers.UUIDField()
    amount = MoneyField()
    reason = serializers.CharField()
    method = serializers.CharField()
    reversed_methods = serializers.DictField()
    issued_by = serializers.UUIDField(allow_null=True)
    issued_by_name = serializers.SerializerMethodField()
    issued_at = serializers.DateTimeField()
    voided_at = serializers.DateTimeField(allow_null=True)
    void_reason = serializers.CharField(allow_null=True)
    voided_by = serializers.UUIDField(allow_null=True)
    voided_by_name = serializers.SerializerMethodField()

    def get_issued_by_name(self, obj: Any) -> str | None:
        staff = getattr(obj, "issued_by", None)
        if staff is None:
            return None
        return getattr(staff, "name", None) or getattr(staff, "email", None)

    def get_voided_by_name(self, obj: Any) -> str | None:
        staff = getattr(obj, "voided_by", None)
        if staff is None:
            return None
        return getattr(staff, "name", None) or getattr(staff, "email", None)


class DayCloseCreateSerializer(serializers.Serializer):
    """Body for POST /day-close — close one completed branch-day."""

    branch_id = serializers.UUIDField()
    date = serializers.DateField(required=False)
    counted_cash = MoneyField(required=False)
    counted_methods = serializers.DictField(
        child=MoneyField(), required=False, default=None
    )
    difference_note = serializers.CharField(required=False, allow_blank=True)
    approver_email = serializers.EmailField(required=False, allow_blank=True)
    approver_password = serializers.CharField(
        required=False, allow_blank=True, write_only=True
    )
    approver_totp = serializers.CharField(
        required=False, allow_blank=True, write_only=True
    )
    approval_token = serializers.CharField(
        required=False, allow_blank=True, write_only=True
    )

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        attrs = _reject_unknown_fields(self, attrs)
        if attrs.get("counted_cash") is None and attrs.get("counted_methods") is None:
            raise serializers.ValidationError(
                {"counted_cash": "counted_cash or counted_methods is required."}
            )
        return attrs


class DayCloseSummarySerializer(serializers.Serializer):
    """The immutable reconciliation document written by a close."""

    id = serializers.UUIDField()
    branch_id = serializers.UUIDField()
    business_date = serializers.DateField()
    method_totals = serializers.DictField()
    counted_methods = serializers.DictField(required=False)
    method_differences = serializers.DictField(required=False)
    total_invoices = serializers.IntegerField()
    total_discount = MoneyField()
    total_credit_notes = MoneyField()
    expected_cash = MoneyField()
    counted_cash = MoneyField()
    difference = MoneyField()
    difference_note = serializers.CharField(allow_null=True)
    closed_by = serializers.UUIDField(source="closed_by_id", allow_null=True)
    closed_by_name = serializers.SerializerMethodField()
    approved_by = serializers.UUIDField(
        source="approved_by_id", allow_null=True, required=False
    )
    approved_by_name = serializers.SerializerMethodField()
    closed_at = serializers.DateTimeField()

    def get_closed_by_name(self, obj: Any) -> str | None:
        staff = getattr(obj, "closed_by", None)
        if staff is None:
            return None
        return getattr(staff, "name", None) or getattr(staff, "email", None)

    def get_approved_by_name(self, obj: Any) -> str | None:
        staff = getattr(obj, "approved_by", None)
        if staff is None:
            return None
        return getattr(staff, "name", None) or getattr(staff, "email", None)


class DayCloseReopenCreateSerializer(serializers.Serializer):
    """Body for POST /day-close/reopen — Owner-only, reason required."""

    branch_id = serializers.UUIDField()
    date = serializers.DateField()
    reason = serializers.CharField(
        required=True, allow_blank=False, trim_whitespace=True
    )

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        return _reject_unknown_fields(self, attrs)


class DayCloseReopenSerializer(serializers.Serializer):
    """Append-only reopen audit record visible in Day Close view."""

    id = serializers.UUIDField()
    day_close_id = serializers.UUIDField()
    branch_id = serializers.UUIDField()
    business_date = serializers.DateField()
    reason = serializers.CharField()
    reopened_by = serializers.UUIDField(source="reopened_by_id", allow_null=True)
    reopened_by_name = serializers.SerializerMethodField()
    reopened_at = serializers.DateTimeField()
    prior_expected_cash = MoneyField(source="day_close.expected_cash")
    prior_counted_cash = MoneyField(source="day_close.counted_cash")
    prior_difference = MoneyField(source="day_close.difference")
    prior_closed_at = serializers.DateTimeField(source="day_close.closed_at")
    prior_closed_by_name = serializers.SerializerMethodField()

    def get_reopened_by_name(self, obj: Any) -> str | None:
        staff = getattr(obj, "reopened_by", None)
        if staff is None:
            return None
        return getattr(staff, "name", None) or getattr(staff, "email", None)

    def get_prior_closed_by_name(self, obj: Any) -> str | None:
        close = getattr(obj, "day_close", None)
        staff = getattr(close, "closed_by", None) if close else None
        if staff is None:
            return None
        return getattr(staff, "name", None) or getattr(staff, "email", None)


class DayCloseApproveSerializer(serializers.Serializer):
    """Body for POST /day-close/approve — issue second-approver token."""

    branch_id = serializers.UUIDField()
    date = serializers.DateField()

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        return _reject_unknown_fields(self, attrs)


class DayCloseReadSerializer(serializers.Serializer):
    """Read shape for GET /day-close — live totals plus the locked record."""

    branch_id = serializers.UUIDField()
    date = serializers.DateField()
    closed = serializers.BooleanField()
    totals = serializers.DictField()
    close = DayCloseSummarySerializer(allow_null=True)


class InvoiceCancelSerializer(serializers.Serializer):
    """Body for POST /invoices/{id}/cancel — reason required (BL-8)."""

    reason = serializers.CharField(
        required=True, allow_blank=False, trim_whitespace=True
    )

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        return _reject_unknown_fields(self, attrs)


class InvoiceVoidSerializer(serializers.Serializer):
    """Body for POST /invoices/{id}/void — Owner-only, reason required."""

    reason = serializers.CharField(
        required=True, allow_blank=False, trim_whitespace=True
    )

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        return _reject_unknown_fields(self, attrs)


class InvoiceUpdateSerializer(serializers.Serializer):
    """Body for PATCH /invoices/{id} — update discount or referral partner."""

    discount_amount = MoneyField(required=False)
    discount_reason = serializers.CharField(
        required=False, allow_null=True, allow_blank=True, trim_whitespace=True
    )
    referral_partner_id = serializers.UUIDField(required=False, allow_null=True)

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        return _reject_unknown_fields(self, attrs)


class InvoiceLineCancelSerializer(serializers.Serializer):
    """Body for POST /invoices/{id}/lines/{line_id}/cancel — reason required."""

    reason = serializers.CharField(
        required=True, allow_blank=False, trim_whitespace=True
    )

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        return _reject_unknown_fields(self, attrs)


class InvoiceSummarySerializer(serializers.Serializer):
    """List row for GET /invoices (cursor page).

    The dashboard and invoice list show a patient label and the open balance,
    so the summary carries the same patient identity fields as the detail and
    the server-computed ``net_paid`` annotation from InvoiceQueryService.
    """

    id = serializers.UUIDField()
    patient_id = serializers.UUIDField()
    patient_name = serializers.CharField(source="patient.name")
    patient_mrn = serializers.CharField(source="patient.mrn")
    branch_id = serializers.UUIDField()
    status = serializers.CharField()
    subtotal = MoneyField()
    discount_amount = MoneyField()
    total = MoneyField()
    net_paid = MoneyField()
    net_revenue = MoneyField()
    balance = MoneyField(required=False)
    created_at = serializers.DateTimeField()

    def to_representation(self, instance: Any) -> dict[str, Any]:
        data = super().to_representation(instance)
        request = self.context.get("request")
        role = getattr(getattr(request, "user", None), "role", None)
        if role == "technician":
            from apps.platform.settings_accessor import get_setting

            if get_setting("hide_prices_for_technicians"):
                data["subtotal"] = None
                data["discount_amount"] = None
                data["total"] = None
                data["net_paid"] = None
                data["net_revenue"] = None
                data["balance"] = None
        return data


class InvoiceDetailSerializer(serializers.Serializer):
    """Detail for GET /invoices/{id} — items + payments + net_paid.

    LAB-49 Phase 5.2: Technician/Pathologist responses omit patient phone,
    patient age and the discount reason (per-role output allowlist).
    """

    _PII_RESTRICTED_ROLES = frozenset({"technician", "pathologist"})

    id = serializers.UUIDField()
    invoice_number = serializers.CharField()
    patient_id = serializers.UUIDField()
    patient_name = serializers.CharField()
    patient_mrn = serializers.CharField()
    patient_sex = serializers.CharField(allow_null=True)
    patient_age = serializers.CharField(allow_null=True)
    patient_phone = serializers.CharField(allow_null=True)
    branch_id = serializers.UUIDField()
    branch_name = serializers.CharField()
    referral_partner_id = serializers.UUIDField(allow_null=True)
    referral_partner_name = serializers.SerializerMethodField()
    status = serializers.CharField()
    subtotal = MoneyField()
    discount_amount = MoneyField()
    discount_reason = serializers.CharField(allow_null=True)
    total = MoneyField()
    items = InvoiceItemSerializer(many=True)
    payments = PaymentSerializer(many=True)
    credit_notes = CreditNoteSerializer(many=True, required=False)
    net_paid = MoneyField()
    net_revenue = MoneyField(required=False)
    balance = MoneyField(required=False)
    voided_at = serializers.DateTimeField(required=False, allow_null=True)
    void_reason = serializers.CharField(required=False, allow_null=True)
    voided_by_name = serializers.CharField(required=False, allow_null=True)
    pickup_code = serializers.SerializerMethodField()
    pickup_code_expires_at = serializers.DateTimeField(required=False, allow_null=True)
    created_at = serializers.DateTimeField()

    def get_pickup_code(self, obj: Any) -> str | None:
        if self.context.get("for_print"):
            if isinstance(obj, dict):
                return obj.get("pickup_code")
            return getattr(obj, "pickup_access_code", None)
        return None

    def get_referral_partner_name(self, obj: Any) -> str | None:
        if isinstance(obj, dict):
            return obj.get("referral_partner_name")
        partner = getattr(obj, "referral_partner", None)
        return getattr(partner, "name", None)

    def to_representation(self, instance: Any) -> dict[str, Any]:
        data = super().to_representation(instance)
        request = self.context.get("request")
        role = getattr(getattr(request, "user", None), "role", None)
        if role in self._PII_RESTRICTED_ROLES:
            data["patient_phone"] = None
            data["patient_age"] = None
            data["discount_reason"] = None
        data = _hide_partner_name(data, self.context)

        if role == "technician":
            from apps.platform.settings_accessor import get_setting

            if get_setting("hide_prices_for_technicians"):
                data["subtotal"] = None
                data["discount_amount"] = None
                data["total"] = None
                data["net_paid"] = None
                data["net_revenue"] = None
                data["balance"] = None
                if "items" in data and isinstance(data["items"], list):
                    for it in data["items"]:
                        if isinstance(it, dict):
                            it["unit_price"] = None
                            it["line_total"] = None
                if "payments" in data and isinstance(data["payments"], list):
                    for p in data["payments"]:
                        if isinstance(p, dict):
                            p["amount"] = None
                if "credit_notes" in data and isinstance(data["credit_notes"], list):
                    for cn in data["credit_notes"]:
                        if isinstance(cn, dict):
                            cn["amount"] = None
                            cn["reversed_methods"] = {}
        return data
