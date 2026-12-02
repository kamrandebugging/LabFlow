"""DRF serializers for the referral-partner registry (Doc 05 §5.1–§5.4,
KAN-164 / LAB-39).

Strict input: unknown fields are rejected. Money/percent values are
Decimal strings (Doc 02 §12 — money is never float).
"""

from __future__ import annotations

from decimal import Decimal, InvalidOperation
from typing import Any

from django.core.validators import EmailValidator
from rest_framework import serializers
from rest_framework.exceptions import ErrorDetail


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


class PercentField(serializers.Field):
    """Revenue-share percent: Decimal string, max 2 decimals, 0–100."""

    def to_internal_value(self, data: Any) -> Decimal:
        if not isinstance(data, str):
            raise serializers.ValidationError(
                "percent_must_be_string",
                code="percent_must_be_string",
            )
        trimmed = data.strip()
        try:
            val = Decimal(trimmed)
        except InvalidOperation as exc:
            raise serializers.ValidationError(
                "validation_error", code="validation_error"
            ) from exc
        exponent = val.as_tuple().exponent
        if isinstance(exponent, int) and exponent < -2:
            raise serializers.ValidationError(
                "validation_error", code="validation_error"
            )
        if val < Decimal("0") or val > Decimal("100"):
            raise serializers.ValidationError(
                "validation_error", code="validation_error"
            )
        return val

    def to_representation(self, value: Any) -> str:
        if isinstance(value, Decimal):
            return f"{value:.2f}"
        return str(value)


class PartnerCreateSerializer(serializers.Serializer):
    name = serializers.CharField(required=True, allow_blank=False, max_length=500)
    organisation = serializers.CharField(
        required=False, allow_blank=True, allow_null=True, max_length=500
    )
    phone = serializers.CharField(
        required=False, allow_blank=True, allow_null=True, max_length=50
    )
    email = serializers.CharField(
        required=False, allow_blank=True, allow_null=True, max_length=255
    )
    is_active = serializers.BooleanField(required=False, default=True)

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        attrs = _reject_unknown_fields(self, attrs)
        email = attrs.get("email")
        if email:
            try:
                EmailValidator()(email)
            except Exception as exc:
                raise serializers.ValidationError(
                    {"email": ErrorDetail("validation_error", code="validation_error")}
                ) from exc
        return attrs


class PartnerUpdateSerializer(serializers.Serializer):
    name = serializers.CharField(required=False, allow_blank=False, max_length=500)
    organisation = serializers.CharField(
        required=False, allow_blank=True, allow_null=True, max_length=500
    )
    phone = serializers.CharField(
        required=False, allow_blank=True, allow_null=True, max_length=50
    )
    email = serializers.CharField(
        required=False, allow_blank=True, allow_null=True, max_length=255
    )
    is_active = serializers.BooleanField(required=False)

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        attrs = _reject_unknown_fields(self, attrs)
        if "email" in attrs and attrs["email"]:
            try:
                EmailValidator()(attrs["email"])
            except Exception as exc:
                raise serializers.ValidationError(
                    {"email": ErrorDetail("validation_error", code="validation_error")}
                ) from exc
        return attrs


class RuleCreateSerializer(serializers.Serializer):
    branch_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    test_category = serializers.CharField(
        required=False,
        allow_blank=False,
        allow_null=True,
        default=None,
        max_length=200,
    )
    percent = PercentField(required=True)
    effective_from = serializers.DateField(required=True)

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        return _reject_unknown_fields(self, attrs)


class RuleUpdateSerializer(serializers.Serializer):
    """PATCH /revenue-share-rules/{id}: close-old + insert-new (RR-3).

    Accepts a new percent and/or a new effective_from. The old row is
    closed (effective_to = new effective_from - 1 day) and a new row is
    inserted; the old row's percent and effective_from are never mutated.
    """

    percent = PercentField(required=False)
    effective_from = serializers.DateField(required=False)

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        return _reject_unknown_fields(self, attrs)


def format_rule(rule: Any) -> dict[str, Any]:
    return {
        "id": str(rule.id),
        "referral_partner_id": str(rule.referral_partner_id),
        "branch_id": str(rule.branch_id) if rule.branch_id else None,
        "test_category": rule.test_category,
        "percent": f"{rule.percent:.2f}",
        "effective_from": rule.effective_from.isoformat(),
        "effective_to": rule.effective_to.isoformat() if rule.effective_to else None,
        "created_at": rule.created_at.isoformat(),
    }


def partner_slug(name: str) -> str:
    """Readable URL identifier for a partner (G-25): lower-case, hyphenated."""
    import re
    import unicodedata

    value = unicodedata.normalize("NFKD", name or "")
    value = value.encode("ascii", "ignore").decode("ascii").lower()
    value = re.sub(r"[^a-z0-9]+", "-", value).strip("-")
    return value or "partner"


def attach_partner_metrics(partners: list[Any]) -> None:
    """Attach the locked Partners cards/drawer metrics via grouped queries
    (zero N+1): referrals this month AND all time, all-time share earned,
    first/last real dates for the drawer timeline, and the active rule
    summary (percent, scope, since when)."""
    if not partners:
        return
    from datetime import datetime, time
    from django.db.models import Count, Max, Min, Q, Sum
    from django.utils import timezone
    from apps.billing.models import Invoice
    from apps.partners.models import RevenueShareRule, ShareLedgerEntry

    partner_ids = [p.id for p in partners]
    tz = timezone.get_current_timezone()
    today = timezone.localdate()
    month_start = timezone.make_aware(
        datetime.combine(today.replace(day=1), time.min), tz
    )

    ref_rows = (
        Invoice.objects.filter(referral_partner_id__in=partner_ids)
        .values("referral_partner_id")
        .annotate(
            all_time=Count("id"),
            first_at=Min("created_at"),
            this_month=Count("id", filter=Q(created_at__gte=month_start)),
        )
    )
    refs_map: dict[Any, dict[str, object]] = {}
    for r in ref_rows:
        refs_map[r["referral_partner_id"]] = {
            "all_time": int(r["all_time"] or 0),
            "first_at": r["first_at"],
            "this_month": int(r["this_month"] or 0),
        }

    earned_rows = (
        ShareLedgerEntry.objects.filter(referral_partner_id__in=partner_ids)
        .values("referral_partner_id")
        .annotate(total=Sum("amount"), last_at=Max("created_at"))
    )
    earned_map = {
        r["referral_partner_id"]: (
            r["total"] or Decimal("0.00"),
            r["last_at"],
        )
        for r in earned_rows
    }

    rule_rows = (
        RevenueShareRule.objects.filter(
            referral_partner_id__in=partner_ids,
            effective_from__lte=today,
        )
        .filter(effective_to__isnull=True)
        .order_by("referral_partner_id", "-effective_from")
    )
    rule_map: dict[Any, Any] = {}
    for rule in rule_rows:
        rule_map.setdefault(rule.referral_partner_id, rule)

    for p in partners:
        stats = refs_map.get(p.id, {})
        p._referrals_this_month = int(stats.get("this_month", 0))
        p._referrals_all_time = int(stats.get("all_time", 0))
        p._first_referral_at = stats.get("first_at")
        total_earned, last_paid = earned_map.get(
            p.id, (Decimal("0.00"), None)
        )
        p._total_share_earned_pkr = total_earned
        p._last_payment_at = last_paid
        rule = rule_map.get(p.id)
        p._share_percent = rule.percent if rule is not None else None
        p._active_rule = rule


def format_partner(partner: Any) -> dict[str, Any]:
    earned = getattr(partner, "_total_share_earned_pkr", Decimal("0.00"))
    pct = getattr(partner, "_share_percent", None)
    rule = getattr(partner, "_active_rule", None)
    first_ref = getattr(partner, "_first_referral_at", None)
    last_pay = getattr(partner, "_last_payment_at", None)
    return {
        "id": str(partner.id),
        "slug": partner_slug(partner.name),
        "name": partner.name,
        "organisation": partner.organisation,
        "phone": partner.phone,
        "email": partner.email,
        "is_active": partner.is_active,
        "referrals_this_month": getattr(partner, "_referrals_this_month", 0),
        "referrals_all_time": getattr(partner, "_referrals_all_time", 0),
        "first_referral_at": (
            first_ref.isoformat() if first_ref is not None else None
        ),
        "last_payment_at": (
            last_pay.isoformat() if last_pay is not None else None
        ),
        "total_share_earned_pkr": f"{earned:.2f}",
        "share_percent": f"{pct:.2f}" if pct is not None else None,
        "active_rule": (
            {
                "percent": f"{rule.percent:.2f}",
                "effective_from": rule.effective_from.isoformat(),
                "scope": (
                    "branch_category"
                    if rule.branch_id and rule.test_category
                    else "branch"
                    if rule.branch_id
                    else "category"
                    if rule.test_category
                    else "partner_wide"
                ),
                "branch_name": rule.branch.name if rule.branch_id else None,
                "test_category": rule.test_category,
            }
            if rule is not None
            else None
        ),
        "created_at": partner.created_at.isoformat(),
        "updated_at": partner.updated_at.isoformat(),
    }
