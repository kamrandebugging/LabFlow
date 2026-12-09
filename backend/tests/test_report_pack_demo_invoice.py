"""report_pack_demo must build invoices whose lines add up to the header.

Regression for the 7 Dec 2026 walkthrough: a demo CBC invoice showed the CBC
panel line *and* every CBC analyte as its own 1 x PKR 1,500 line, while the
header said subtotal PKR 1,500. The real BillingService bills a panel once and
never bills its member tests again; the demo harness now does the same.
"""

from __future__ import annotations

from decimal import Decimal

from apps.core.management.commands.report_pack_demo import _plan_demo_invoice

PRICE = Decimal("1500.00")


def _line_count(plan, panel_ids):  # type: ignore[no-untyped-def]
    return len(panel_ids) + len(plan.standalone_test_ids)


def test_panel_members_are_not_billed_again() -> None:
    cbc = "panel-cbc"
    analytes = ["hb", "hct", "wbc", "plt"]
    plan = _plan_demo_invoice(
        panel_ids=[cbc],
        test_ids=analytes,
        panel_members={cbc: set(analytes)},
        unit_price=PRICE,
    )
    assert plan.standalone_test_ids == []
    assert plan.test_to_panel == {t: cbc for t in analytes}
    assert plan.subtotal == PRICE
    assert plan.subtotal == PRICE * _line_count(plan, [cbc])


def test_tests_outside_any_panel_get_their_own_line() -> None:
    lft = "panel-lft"
    plan = _plan_demo_invoice(
        panel_ids=[lft],
        test_ids=["alt", "ast", "hcv"],
        panel_members={lft: {"alt", "ast", "alp"}},
        unit_price=PRICE,
    )
    assert plan.standalone_test_ids == ["hcv"]
    assert plan.test_to_panel == {"alt": lft, "ast": lft}
    assert plan.subtotal == PRICE * 2


def test_no_panels_bills_each_test_once() -> None:
    plan = _plan_demo_invoice(
        panel_ids=[],
        test_ids=["ccp", "ccp", "crp"],
        panel_members={},
        unit_price=PRICE,
    )
    assert plan.standalone_test_ids == ["ccp", "crp"]
    assert plan.subtotal == PRICE * 2


def test_test_in_two_panels_maps_to_the_first() -> None:
    plan = _plan_demo_invoice(
        panel_ids=["p1", "p2"],
        test_ids=["shared"],
        panel_members={"p1": {"shared"}, "p2": {"shared"}},
        unit_price=PRICE,
    )
    assert plan.test_to_panel == {"shared": "p1"}
    assert plan.subtotal == PRICE * 2


def test_mk_sample_invoice_lines_add_up_to_subtotal(tenant_a) -> None:  # type: ignore[no-untyped-def]
    """End to end: the harness's own _mk_sample writes a consistent invoice."""
    from datetime import UTC, datetime

    from django.db.models import Sum
    from django_tenants.utils import schema_context

    from apps.billing.models import Invoice, InvoiceItem
    from apps.core.management.commands.report_pack_demo import Command
    from apps.samples.models import Sample, SampleTest
    from tests.factories.branches import BranchFactory
    from tests.factories.catalog import PanelFactory, PanelTestFactory, TestFactory
    from tests.factories.patients import PatientFactory

    with schema_context(tenant_a.schema_name):
        branch = BranchFactory()
        patient = PatientFactory(branch=branch)
        cbc = PanelFactory(code="CBC", name="Complete Blood Count")
        analytes = [TestFactory() for _ in range(4)]
        for t in analytes:
            PanelTestFactory(panel=cbc, test=t)
        extra = TestFactory()

        sample = Command()._mk_sample(
            Sample,
            Invoice,
            InvoiceItem,
            SampleTest,
            branch,
            patient,
            None,
            "AHD2026129901",
            datetime(2026, 12, 5, 4, 14, tzinfo=UTC),
            ready=True,
            extra_tests=[*analytes, extra],
            ordered_panels=[cbc],
        )
        invoice = Invoice.objects.get(pk=sample.invoice_id)
        items = list(invoice.items.all())
        line_sum = invoice.items.aggregate(s=Sum("line_total"))["s"]

        assert len(items) == 2  # the CBC panel line + the one standalone test
        assert line_sum == invoice.subtotal == invoice.total == PRICE * 2
        links = SampleTest.objects.filter(sample=sample)
        assert links.count() == 5
        panel_item = next(i for i in items if i.panel_id == cbc.pk)
        assert {st.test_id for st in links.filter(invoice_item=panel_item)} == {
            t.pk for t in analytes
        }
