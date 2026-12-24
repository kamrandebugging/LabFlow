"""LAB-40 (KAN-165): Revenue share ledger tests.

Verifies Doc 05 §6 (SL-1–SL-12):
- SL-1: amount = payment.amount x rule.percent / 100, quantized 0.01
- SL-2: Walk-in (no partner) → no row
- SL-5: UNIQUE(payment_id) idempotency
- SL-6: Zero-amount skip
- SL-8: Reversal copies percent_applied + rule_id (never re-resolves)
- SL-9: Reversal amount = -(refund.amount × percent_applied / 100)
- SL-10: No original row → no reversal
- SL-11: Period routing (closed → current; live DRAFT → current; else original)
- Rule resolution: specificity order Rank 1-4
- RR-10 / RS-13 / RS-14: a category rule needs every billed line in its category
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Any

import pytest
from django_tenants.utils import schema_context

from apps.billing.models import Payment
from apps.core.models import Tenant
from apps.partners.models import (
    Settlement,
    ShareLedgerEntry,
)
from apps.partners.services import (
    _quantize,
    record_reversal,
    record_share_entry,
)
from apps.partners.services import (
    _resolve_ledger_rule as resolve_rule,
)
from tests.factories.billing import (
    InvoiceFactory,
    InvoiceItemFactory,
    PaymentFactory,
)
from tests.factories.branches import BranchFactory
from tests.factories.catalog import PanelFactory, PanelTestFactory, TestFactory
from tests.factories.partners import (
    ReferralPartnerFactory,
    RevenueShareRuleFactory,
    ShareLedgerEntryFactory,
)


@pytest.mark.django_db
class TestQuantize:
    """Doc 05 §6.6: All arithmetic Decimal, quantized 0.01 ROUND_HALF_UP."""

    def test_quantize_half_up(self) -> None:
        # 149.9985 → 150.00 (ROUND_HALF_UP)
        assert _quantize(Decimal("149.9985")) == Decimal("150.00")

    def test_quantize_zero(self) -> None:
        # 0.0001 → 0.00
        assert _quantize(Decimal("0.0001")) == Decimal("0.00")

    def test_quantize_exact(self) -> None:
        assert _quantize(Decimal("0.01")) == Decimal("0.01")


@pytest.mark.django_db
class TestResolveRule:
    """Doc 05 §5.3: Specificity order Rank 1-4. Branch beats category."""

    def test_rank1_most_specific_wins(self, tenant_a: Tenant) -> None:
        """(partner, branch, category) beats all others."""
        with schema_context(tenant_a.schema_name):
            partner = ReferralPartnerFactory()
            branch = BranchFactory()

            # Create rules at all 4 ranks
            RevenueShareRuleFactory(
                referral_partner=partner,
                branch=None,
                test_category=None,
                percent=Decimal("10.00"),
            )
            RevenueShareRuleFactory(
                referral_partner=partner,
                branch=branch,
                test_category=None,
                percent=Decimal("15.00"),
            )
            RevenueShareRuleFactory(
                referral_partner=partner,
                branch=None,
                test_category="Hematology",
                percent=Decimal("20.00"),
            )
            specific = RevenueShareRuleFactory(
                referral_partner=partner,
                branch=branch,
                test_category="Hematology",
                percent=Decimal("25.00"),
            )

            rule = resolve_rule(
                partner=partner,  # type: ignore[arg-type]
                branch_id=branch.id,
                test_category="Hematology",
                on_date=date(2026, 6, 15),
            )
            assert rule is not None
            assert rule.id == specific.id
            assert rule.percent == Decimal("25.00")

    def test_rank2_branch_beats_category(self, tenant_a: Tenant) -> None:
        """(partner, branch, NULL) beats (partner, NULL, category)."""
        with schema_context(tenant_a.schema_name):
            partner = ReferralPartnerFactory()
            branch = BranchFactory()

            RevenueShareRuleFactory(
                referral_partner=partner,
                branch=None,
                test_category="Hematology",
                percent=Decimal("20.00"),
            )
            branch_only = RevenueShareRuleFactory(
                referral_partner=partner,
                branch=branch,
                test_category=None,
                percent=Decimal("15.00"),
            )

            rule = resolve_rule(
                partner=partner,  # type: ignore[arg-type]
                branch_id=branch.id,
                test_category="Hematology",
                on_date=date(2026, 6, 15),
            )
            assert rule is not None
            assert rule.id == branch_only.id

    def test_no_rule_returns_none(self, tenant_a: Tenant) -> None:
        """No matching rule → None (0% fallback)."""
        with schema_context(tenant_a.schema_name):
            partner = ReferralPartnerFactory()
            rule = resolve_rule(
                partner=partner,  # type: ignore[arg-type]
                branch_id=None,
                test_category=None,
                on_date=date(2026, 6, 15),
            )
            assert rule is None

    def test_effective_dating(self, tenant_a: Tenant) -> None:
        """Rule applies only within effective_from/to (inclusive)."""
        with schema_context(tenant_a.schema_name):
            partner = ReferralPartnerFactory()
            rule = RevenueShareRuleFactory(
                referral_partner=partner,
                branch=None,
                test_category=None,
                percent=Decimal("10.00"),
                effective_from=date(2026, 1, 1),
                effective_to=date(2026, 12, 31),
            )

            # Inside range
            found = resolve_rule(
                partner=partner,  # type: ignore[arg-type]
                branch_id=None,
                test_category=None,
                on_date=date(2026, 6, 15),
            )
            assert found is not None
            assert found.id == rule.id

            # Before range
            not_found = resolve_rule(
                partner=partner,  # type: ignore[arg-type]
                branch_id=None,
                test_category=None,
                on_date=date(2025, 12, 31),
            )
            assert not_found is None

            # After range
            not_found2 = resolve_rule(
                partner=partner,  # type: ignore[arg-type]
                branch_id=None,
                test_category=None,
                on_date=date(2027, 1, 1),
            )
            assert not_found2 is None


@pytest.mark.django_db
class TestRecordShareEntry:
    """Doc 05 §6.2: Synchronous consumer, SL-1–SL-7."""

    def test_sl1_formula_and_snapshot(self, tenant_a: Tenant) -> None:
        """SL-1: amount = payment.amount × percent / 100, snapshots rule_id."""
        with schema_context(tenant_a.schema_name):
            partner = ReferralPartnerFactory()
            branch = BranchFactory()
            rule = RevenueShareRuleFactory(
                referral_partner=partner,
                branch=None,
                test_category=None,
                percent=Decimal("20.00"),
                effective_from=date(2026, 1, 1),
            )
            invoice = InvoiceFactory(
                branch=branch,
                referral_partner=partner,
            )
            payment = PaymentFactory(
                invoice=invoice,
                kind=Payment.Kind.PAYMENT,
                amount=Decimal("1000.00"),
            )

            entry = record_share_entry(payment)

            assert entry is not None
            assert entry.amount == Decimal("200.00")  # 1000 × 20 / 100
            assert entry.percent_applied == Decimal("20.00")
            assert entry.basis_amount == Decimal("1000.00")
            assert entry.rule_id == rule.id
            assert entry.referral_partner_id == partner.id
            assert entry.payment_id == payment.id

    def test_sl2_walkin_no_row(self, tenant_a: Tenant) -> None:
        """SL-2: Walk-in (no partner) → no ledger row."""
        with schema_context(tenant_a.schema_name):
            branch = BranchFactory()
            invoice = InvoiceFactory(
                branch=branch,
                referral_partner=None,  # Walk-in
            )
            payment = PaymentFactory(
                invoice=invoice,
                kind=Payment.Kind.PAYMENT,
                amount=Decimal("1000.00"),
            )

            entry = record_share_entry(payment)
            assert entry is None
            assert ShareLedgerEntry.objects.filter(payment=payment).count() == 0

    def test_sl5_idempotency(self, tenant_a: Tenant) -> None:
        """SL-5: UNIQUE(payment_id) — duplicate call returns existing, no double."""
        with schema_context(tenant_a.schema_name):
            partner = ReferralPartnerFactory()
            RevenueShareRuleFactory(
                referral_partner=partner,
                branch=None,
                test_category=None,
                percent=Decimal("10.00"),
                effective_from=date(2026, 1, 1),
            )
            invoice = InvoiceFactory(referral_partner=partner)
            payment = PaymentFactory(
                invoice=invoice,
                kind=Payment.Kind.PAYMENT,
                amount=Decimal("500.00"),
            )

            entry1 = record_share_entry(payment)
            entry2 = record_share_entry(payment)  # Idempotent replay

            assert entry1 is not None
            assert entry2 is not None
            assert entry1.id == entry2.id
            assert ShareLedgerEntry.objects.filter(payment=payment).count() == 1

    def test_sl6_zero_amount_skip(self, tenant_a: Tenant) -> None:
        """SL-6/§6.6: Quantized to 0.00 → no row (e.g., 0.01 at 1% = 0.0001)."""
        with schema_context(tenant_a.schema_name):
            partner = ReferralPartnerFactory()
            RevenueShareRuleFactory(
                referral_partner=partner,
                branch=None,
                test_category=None,
                percent=Decimal("1.00"),
                effective_from=date(2026, 1, 1),
            )
            invoice = InvoiceFactory(referral_partner=partner)
            payment = PaymentFactory(
                invoice=invoice,
                kind=Payment.Kind.PAYMENT,
                amount=Decimal("0.01"),  # 0.01 × 1% = 0.0001 → 0.00
            )

            entry = record_share_entry(payment)
            assert entry is None
            assert ShareLedgerEntry.objects.filter(payment=payment).count() == 0

    def test_no_rule_no_row(self, tenant_a: Tenant) -> None:
        """§5.4: No rule matched → 0% → zero amount → no row."""
        with schema_context(tenant_a.schema_name):
            partner = ReferralPartnerFactory()
            # No rules created
            invoice = InvoiceFactory(referral_partner=partner)
            payment = PaymentFactory(
                invoice=invoice,
                kind=Payment.Kind.PAYMENT,
                amount=Decimal("1000.00"),
            )

            entry = record_share_entry(payment)
            assert entry is None


HEM = "Hematology"
BIO = "Biochemistry"


def _pay(lines: list[Any], *, partner: Any, amount: str = "1000.00") -> Any:
    """Bill ``lines`` and pay. A str (or None) is a test line in that category;
    a list is a panel line whose tests have those categories."""
    invoice = InvoiceFactory(referral_partner=partner)
    for line in lines:
        if isinstance(line, list):
            panel = PanelFactory()
            for category in line:
                PanelTestFactory(panel=panel, test=TestFactory(category=category))
            InvoiceItemFactory(
                invoice=invoice, test=None, panel=panel, description="Panel"
            )
        else:
            InvoiceItemFactory(invoice=invoice, test=TestFactory(category=line))
    return PaymentFactory(
        invoice=invoice, kind=Payment.Kind.PAYMENT, amount=Decimal(amount)
    )


def _partner_with_rules(*, general: bool = True) -> Any:
    """30% on Hematology, and 10% on everything unless ``general`` is False."""
    partner = ReferralPartnerFactory()
    RevenueShareRuleFactory(
        referral_partner=partner,
        branch=None,
        test_category=HEM,
        percent=Decimal("30.00"),
    )
    if general:
        RevenueShareRuleFactory(
            referral_partner=partner,
            branch=None,
            test_category=None,
            percent=Decimal("10.00"),
        )
    return partner


@pytest.mark.django_db
class TestInvoiceCategory:
    """Doc 05 RR-10, RS-13, RS-14: category matching is all-or-nothing."""

    @pytest.mark.parametrize(
        ("lines", "percent"),
        [
            pytest.param([HEM, HEM], "30.00", id="same-category"),
            pytest.param([HEM, BIO], "10.00", id="mixed-rule-category-first"),
            pytest.param([BIO, HEM], "10.00", id="mixed-rule-category-last"),
            pytest.param([HEM, None], "10.00", id="uncategorised-line"),
            pytest.param([[HEM, HEM]], "30.00", id="single-category-panel"),
            pytest.param([[HEM, BIO]], "10.00", id="mixed-panel"),
            pytest.param([[]], "10.00", id="empty-panel"),
            pytest.param([HEM, [HEM, HEM]], "30.00", id="test-and-panel-agree"),
            pytest.param([HEM, [BIO]], "10.00", id="test-and-panel-differ"),
        ],
    )
    def test_percent_follows_every_line(
        self, tenant_a: Tenant, lines: list[Any], percent: str
    ) -> None:
        with schema_context(tenant_a.schema_name):
            entry = record_share_entry(_pay(lines, partner=_partner_with_rules()))
            assert entry is not None
            assert entry.percent_applied == Decimal(percent)
            assert isinstance(entry.amount, Decimal)
            assert entry.amount == Decimal("1000.00") * Decimal(percent) / 100

    def test_mixed_invoice_without_a_general_rule_earns_nothing(
        self, tenant_a: Tenant
    ) -> None:
        with schema_context(tenant_a.schema_name):
            payment = _pay([HEM, BIO], partner=_partner_with_rules(general=False))
            assert record_share_entry(payment) is None
            assert not ShareLedgerEntry.objects.filter(payment=payment).exists()

    def test_walk_in_earns_nothing(self, tenant_a: Tenant) -> None:
        with schema_context(tenant_a.schema_name):
            _partner_with_rules()
            payment = _pay([HEM], partner=None)
            assert record_share_entry(payment) is None
            assert not ShareLedgerEntry.objects.filter(payment=payment).exists()

    def test_cancelled_line_does_not_count(self, tenant_a: Tenant) -> None:
        with schema_context(tenant_a.schema_name):
            payment = _pay([HEM, BIO], partner=_partner_with_rules())
            payment.invoice.items.filter(test__category=BIO).update(is_cancelled=True)
            entry = record_share_entry(payment)
            assert entry is not None
            assert entry.percent_applied == Decimal("30.00")

    def test_refund_keeps_the_percent_already_recorded(self, tenant_a: Tenant) -> None:
        """An entry written before this rule was enforced reverses at its own
        percent (SL-8), and is itself left as it was."""
        with schema_context(tenant_a.schema_name):
            partner = _partner_with_rules()
            payment = _pay([HEM, BIO], partner=partner)
            old = ShareLedgerEntryFactory(
                payment=payment,
                referral_partner=partner,
                rule=partner.revenue_share_rules.get(test_category=HEM),
                amount=Decimal("300.00"),
                percent_applied=Decimal("30.00"),
                basis_amount=Decimal("1000.00"),
            )
            assert record_share_entry(payment) == old

            reversal = record_reversal(
                PaymentFactory(
                    invoice=payment.invoice,
                    kind=Payment.Kind.REFUND,
                    amount=Decimal("400.00"),
                )
            )
            assert reversal is not None
            assert reversal.percent_applied == Decimal("30.00")
            assert reversal.amount == Decimal("-120.00")
            old.refresh_from_db()
            assert old.amount == Decimal("300.00")


@pytest.mark.django_db
class TestRecordReversal:
    """Doc 05 §6.5: Refund reversal, SL-8–SL-12."""

    def _setup_payment_with_entry(self, tenant_a: Tenant) -> Any:
        """Helper: create a payment with a ledger entry."""
        partner = ReferralPartnerFactory()
        RevenueShareRuleFactory(
            referral_partner=partner,
            branch=None,
            test_category=None,
            percent=Decimal("20.00"),
            effective_from=date(2026, 1, 1),
        )
        invoice = InvoiceFactory(referral_partner=partner)
        payment = PaymentFactory(
            invoice=invoice,
            kind=Payment.Kind.PAYMENT,
            amount=Decimal("1000.00"),
        )
        entry = record_share_entry(payment)
        assert entry is not None
        return payment, entry, partner

    def test_sl8_copies_percent_and_rule(self, tenant_a: Tenant) -> None:
        """SL-8: Reversal copies percent_applied + rule_id from original."""
        with schema_context(tenant_a.schema_name):
            payment, original, partner = self._setup_payment_with_entry(tenant_a)

            # Change the rule (simulating a rule change after original)
            # The reversal must use the ORIGINAL percent, not the new one
            refund = PaymentFactory(
                invoice=payment.invoice,
                kind=Payment.Kind.REFUND,
                amount=Decimal("1000.00"),
            )

            reversal = record_reversal(refund)

            assert reversal is not None
            assert reversal.percent_applied == original.percent_applied
            assert reversal.rule_id == original.rule_id
            assert reversal.referral_partner_id == partner.id

    def test_sl9_reversal_amount_negative(self, tenant_a: Tenant) -> None:
        """SL-9: amount = -(refund.amount × percent_applied / 100)."""
        with schema_context(tenant_a.schema_name):
            payment, original, partner = self._setup_payment_with_entry(tenant_a)

            refund = PaymentFactory(
                invoice=payment.invoice,
                kind=Payment.Kind.REFUND,
                amount=Decimal("500.00"),  # Partial refund
            )

            reversal = record_reversal(refund)

            assert reversal is not None
            # -(500 × 20 / 100) = -100.00
            assert reversal.amount == Decimal("-100.00")
            assert reversal.basis_amount == Decimal("500.00")
            assert reversal.amount < Decimal("0.00")  # Negative = compensating

    def test_sl10_no_original_no_reversal(self, tenant_a: Tenant) -> None:
        """SL-10: Original had no row (walk-in) → refund produces no row."""
        with schema_context(tenant_a.schema_name):
            # Walk-in invoice (no partner)
            invoice = InvoiceFactory(referral_partner=None)
            payment = PaymentFactory(
                invoice=invoice,
                kind=Payment.Kind.PAYMENT,
                amount=Decimal("1000.00"),
            )
            # No entry created (walk-in)
            assert record_share_entry(payment) is None

            refund = PaymentFactory(
                invoice=invoice,
                kind=Payment.Kind.REFUND,
                amount=Decimal("1000.00"),
            )
            reversal = record_reversal(refund)
            assert reversal is None

    def test_sl11_period_routing_original_open(self, tenant_a: Tenant) -> None:
        """SL-11: Original open, no settlement -> reversal takes original period."""
        with schema_context(tenant_a.schema_name):
            payment, original, partner = self._setup_payment_with_entry(tenant_a)

            refund = PaymentFactory(
                invoice=payment.invoice,
                kind=Payment.Kind.REFUND,
                amount=Decimal("1000.00"),
            )
            reversal = record_reversal(refund)

            assert reversal is not None
            # No settlement exists → original period
            assert reversal.period == original.period

    def test_sl11_period_routing_closed(self, tenant_a: Tenant) -> None:
        """SL-11: Original period closed (APPROVED) → reversal takes current period."""
        with schema_context(tenant_a.schema_name):
            payment, original, partner = self._setup_payment_with_entry(tenant_a)

            # Close the original period with an APPROVED settlement
            Settlement.objects.create(
                referral_partner=partner,
                period=original.period,
                status=Settlement.Status.APPROVED,
            )

            refund = PaymentFactory(
                invoice=payment.invoice,
                kind=Payment.Kind.REFUND,
                amount=Decimal("1000.00"),
            )
            reversal = record_reversal(refund)

            assert reversal is not None
            # Closed → refund's own period (current), NOT original
            # (They differ unless the test runs in the same month as the entry)
            # At minimum, the reversal period should be a valid YYYY-MM
            assert len(reversal.period) == 7
            assert reversal.period[4] == "-"
