"""Locked report design (2026-12-05 pack) — localhost verification harness.

Generates the pack's seven report states through the REAL pipeline
(build_report_context -> WeasyPrint render_report_pdf -> ReportStorage ->
ReportVersion rows) inside one tenant schema, and copies every produced PDF
to --out as <accession>.pdf for side-by-side visual comparison against the
prototype pages.

Refuses to run in production. All names/values here are SYNTHETIC DEMO
DATA. Clinical values use the tenant's own seeded reference ranges and
critical thresholds; nothing from the prototype's sample ranges is written
into production seeds. The Anti-CCP hero demo creates clearly-coded demo
catalog rows (code PACKCCP) marked illustrative — they exist only in the
dev tenant that runs this command, never in committed seed data.

Usage:
    python manage.py report_pack_demo --out=/out [--schema=tenant_ahad]
"""

from __future__ import annotations

import json
import os
from dataclasses import dataclass
from datetime import datetime, timedelta
from decimal import Decimal
from typing import Any
from zoneinfo import ZoneInfo

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone
from django_tenants.utils import schema_context

PKT = ZoneInfo("Asia/Karachi")


def _dt(day: int, hour: int, minute: int, month: int = 12) -> datetime:
    """Fixed Dec-2026 PKT timestamps for reproducible reports."""
    return datetime(2026, month, day, hour, minute, tzinfo=PKT)


@dataclass(frozen=True)
class DemoInvoicePlan:
    """Billed lines for one demo invoice.

    ``test_to_panel`` maps each ordered test that an ordered panel already
    covers to that panel's id; those tests get no line of their own.
    ``standalone_test_ids`` are billed one line each. ``subtotal`` is the sum
    of every line, so the invoice header always equals its lines.
    """

    test_to_panel: dict[Any, Any]
    standalone_test_ids: list[Any]
    subtotal: Decimal


def _plan_demo_invoice(
    *,
    panel_ids: list[Any],
    test_ids: list[Any],
    panel_members: dict[Any, set[Any]],
    unit_price: Decimal,
) -> DemoInvoicePlan:
    """Decide which demo lines to bill, mirroring BillingService semantics.

    A panel is one line at ``unit_price``; a test inside an ordered panel is
    not billed again; any other test is one line at ``unit_price``.
    """
    test_to_panel: dict[Any, Any] = {}
    for panel_id in panel_ids:
        for test_id in panel_members.get(panel_id, set()):
            test_to_panel.setdefault(test_id, panel_id)
    standalone: list[Any] = []
    for test_id in test_ids:
        if test_id not in test_to_panel and test_id not in standalone:
            standalone.append(test_id)
    subtotal = unit_price * (len(panel_ids) + len(standalone))
    return DemoInvoicePlan(
        test_to_panel={t: test_to_panel[t] for t in test_ids if t in test_to_panel},
        standalone_test_ids=standalone,
        subtotal=subtotal,
    )


def _panel_members(panel_ids: list[Any]) -> dict[Any, set[Any]]:
    """{panel_id: {test_id, ...}} for the given panels, in one query."""
    if not panel_ids:
        return {}
    from apps.catalog.models import PanelTest

    members: dict[Any, set[Any]] = {pid: set() for pid in panel_ids}
    for panel_id, test_id in PanelTest.objects.filter(
        panel_id__in=panel_ids
    ).values_list("panel_id", "test_id"):
        members[panel_id].add(test_id)
    return members


# Synthetic demo results per report state. Values were chosen against the
# tenant's seeded adult reference ranges so the engine's own flags fire
# (computed, never hardcoded — see _flag_for below).
CBC_VALUES: dict[str, str] = {
    "HB": "10.8",
    "RBC": "4.1",
    "HCT": "33",
    "MCV": "80",
    "MCH": "26",
    "MCHC": "32.5",
    "PLT": "42",  # below CRITICAL_VALUES PLT low (50) -> critical
    "WBC": "12.6",
    "NEUT": "62",
    "LYMPH": "26",
    "MONO": "6",
    "EOS": "3",
}
CBC_PREV_VALUES: dict[str, str] = {
    "HB": "11.4",
    "RBC": "4.3",
    "HCT": "35",
    "MCV": "81",
    "MCH": "27",
    "MCHC": "32.6",
    "PLT": "96",
    "WBC": "10.9",
    "NEUT": "58",
    "LYMPH": "30",
    "MONO": "7",
    "EOS": "2",
}
CHEM_VALUES: dict[str, str] = {
    "BSF": "142",
    "HBA1C": "7.8",
    "UREA": "52",
    "CREAT": "1.4",
    "NA": "138",
    "K": "5.6",
    "ALT": "68",
    "AST": "38",
    "CHOL": "228",
    "LDL": "168",
    "HDL": "34",
    "TG": "196",
}
CHEM_PREV: dict[str, str] = {
    "BSF": "128",
    "HBA1C": "7.4",
    "UREA": "44",
    "CREAT": "1.2",
    "NA": "139",
    "K": "5.0",
    "ALT": "54",
    "AST": "35",
    "CHOL": "214",
    "LDL": "152",
    "HDL": "36",
    "TG": "178",
}
SEROLOGY: dict[str, tuple[str, str | None]] = {
    # test code -> (value, unit/index text printed in the Unit column)
    "HBSAG": ("Non-Reactive", "S/CO 0.32"),
    "PACKHCV": ("Reactive", "S/CO 8.40"),
    "HIV_AB": ("Non-Reactive", "S/CO 0.21"),
}


class Command(BaseCommand):
    help = (
        "Generate the locked report design's seven sample states through the "
        "real builder + WeasyPrint path and copy PDFs to --out."
    )

    def add_arguments(self, parser: Any) -> None:
        parser.add_argument("--out", type=str, required=True)
        parser.add_argument("--schema", type=str, default="tenant_ahad")

    def handle(self, *args: Any, **options: Any) -> None:
        is_production = os.environ.get("DJANGO_ENV", "").lower() in (
            "production",
            "prod",
        ) or os.environ.get("ENVIRONMENT", "").lower() in ("production", "prod")
        if is_production:
            raise CommandError("report_pack_demo refuses to run in production.")

        out_dir = options["out"]
        os.makedirs(out_dir, exist_ok=True)
        schema = options["schema"]

        with schema_context(schema):
            manifest = self._run(out_dir)

        for line in manifest:
            self.stdout.write(f"{line['kind']:<26} {line['file']:<24} {line['status']}")
        manifest_path = os.path.join(out_dir, "manifest.json")
        with open(manifest_path, "w", encoding="utf-8") as fh:
            json.dump(manifest, fh, indent=2)
        self.stdout.write(
            self.style.SUCCESS(f"report_pack_demo: {len(manifest)} PDFs -> {out_dir}")
        )

    # ------------------------------------------------------------------ core

    def _run(self, out_dir: str) -> list[dict[str, str]]:
        from apps.accounts.models import Role, StaffUser, TenantSetting
        from apps.billing.models import Invoice, InvoiceItem
        from apps.branches.models import Branch
        from apps.catalog.models import Panel, ReferenceRange, Test
        from apps.patients.models import Patient
        from apps.reports.models import Report
        from apps.reports.pdf.builder import build_report_context
        from apps.reports.pdf.rendering import render_report_pdf
        from apps.reports.services import ReportAccessService  # noqa: F401  (validity default)
        from apps.reports.storage import ReportStorage, report_pdf_key
        from apps.results.models import CriticalNotification, Result, ResultApproval
        from apps.samples.models import Sample, SampleTest

        branch = Branch.objects.filter(code="HQ1").first() or Branch.objects.first()
        if branch is None:
            raise CommandError("No branch in the tenant — run seed first.")
        owner = StaffUser.objects.filter(is_active=True).order_by("created_at").first()
        if owner is None:
            raise CommandError("No staff user in the tenant — run seed first.")

        # A named pathologist as the real approver (display_name, never email).
        pathologist, _ = StaffUser.objects.get_or_create(
            email="pack.pathologist@ahad.test",
            defaults={
                "branch": branch,
                "role": Role.PATHOLOGIST,
                "display_name": "Dr. A. Rahman",
                "password_hash": "!",
            },
        )

        self._branding(TenantSetting, owner)

        def _patient(mrn: str, name: str = "Hamza Raza") -> Patient:
            """One synthetic patient per report family, so previous-visit
            lookups can never bleed across the demo states."""
            pat, _ = Patient.objects.get_or_create(
                mrn=mrn,
                defaults={
                    "branch": branch,
                    "name": name,
                    "phone": "+923009990001",
                    "sex": Patient.Sex.MALE,
                    "date_of_birth": datetime(1987, 6, 12).date(),
                },
            )
            return pat

        pat_cbc = _patient("MRN-AHD-PACK61")
        pat_chem = _patient("MRN-AHD-PACK62")
        pat_ccp = _patient("MRN-AHD-PACK63")
        pat_amd = _patient("MRN-AHD-PACK64")
        pat_pre = _patient("MRN-AHD-PACK65")
        pat_big = _patient("MRN-AHD-PACK66")
        pat_sparse = _patient("MRN-AHD-PACK67")
        partner = self._partner()

        def _ordered(tests: list[Any], codes: list[str]) -> list[Any]:
            by_code = {t.code: t for t in tests}
            return [by_code[c] for c in codes if c in by_code]

        cbc_codes = [
            "HB",
            "RBC",
            "HCT",
            "MCV",
            "MCH",
            "MCHC",
            "WBC",
            "NEUT",
            "LYMPH",
            "MONO",
            "EOS",
            "PLT",
        ]

        storage = ReportStorage()
        manifest: list[dict[str, str]] = []

        def emit(
            report: Report, version: int, kind: str, finalised_at: datetime
        ) -> None:
            ctx = build_report_context(report, version, finalised_at=finalised_at)
            pdf_bytes = render_report_pdf(ctx)
            pdf_key = report_pdf_key(report.id, version)
            storage.save_pdf(pdf_key, pdf_bytes)
            from django.db import connection as _conn

            with _conn.cursor() as _cur:
                _cur.execute(
                    "INSERT INTO report_version (id, report_id, version, pdf_key, "
                    "generated_by, created_at) "
                    "VALUES (gen_random_uuid(), %s, %s, %s, %s, %s) "
                    "ON CONFLICT (report_id, version) DO NOTHING",
                    [str(report.pk), version, pdf_key, str(owner.pk), finalised_at],
                )
            accession = report.sample.accession_id
            fname = (
                f"{accession}.pdf" if version == 1 else f"{accession}-v{version}.pdf"
            )
            target = os.path.join(out_dir, fname)
            with open(target, "wb") as fh:
                fh.write(pdf_bytes)
            manifest.append(
                {
                    "kind": kind,
                    "accession": accession,
                    "version": str(version),
                    "status": report.status,
                    "file": fname,
                }
            )

        cbc_tests = self._panel_tests(Panel, Test, "CBC")
        cbc_ordered = _ordered(cbc_tests, cbc_codes)
        cbc_panel = Panel.objects.get(code="CBC")
        all_panels = list(Panel.objects.filter(code__in=["CBC", "LFT", "RFT", "LIPID"]))

        # ------------------------------------------------------------------
        # (a) CBC with abnormal + critical platelet (prototype p.2)
        # ------------------------------------------------------------------
        # Previous visit (for the dated Prev. column), collected 28-Nov.
        prev_sample = self._mk_sample(
            Sample,
            Invoice,
            InvoiceItem,
            SampleTest,
            branch,
            pat_cbc,
            partner,
            "AHD2026122001",
            _dt(30, 9, 5, 11),
            ready=True,
            extra_tests=cbc_ordered,
            ordered_panels=[cbc_panel],
        )
        for i, test_obj in enumerate(cbc_ordered):
            value = CBC_PREV_VALUES.get(test_obj.code)
            if value is None:
                continue
            self._mk_result(
                Result,
                ResultApproval,
                prev_sample,
                test_obj,
                value,
                pathologist,
                _dt(30, 11, i, 11),
                note="",
            )
        prev_report = self._mk_report(
            Report, prev_sample, "final", _dt(30, 14, 0, 11), 1
        )
        emit(prev_report, 1, "previous-visit", _dt(30, 14, 0, 11))

        cbc_sample = self._mk_sample(
            Sample,
            Invoice,
            InvoiceItem,
            SampleTest,
            branch,
            pat_cbc,
            partner,
            "AHD2026122011",
            _dt(5, 9, 14),
            ready=True,
            received_at=_dt(5, 9, 41),
            extra_tests=cbc_ordered,
            ordered_panels=[cbc_panel],
        )
        plt_result = None
        for i, test_obj in enumerate(cbc_ordered):
            value = CBC_VALUES.get(test_obj.code, "5.5")
            res = self._mk_result(
                Result,
                ResultApproval,
                cbc_sample,
                test_obj,
                value,
                pathologist,
                _dt(5, 13, 0) + timedelta(minutes=i),
                note="Platelet count verified on peripheral smear; "
                "no platelet clumps seen."
                if test_obj.code == "PLT"
                else "",
            )
            if test_obj.code == "PLT":
                plt_result = res
        if plt_result is not None:
            CriticalNotification.objects.get_or_create(
                result=plt_result,
                defaults={
                    "notified_name": "Dr. S. Ahmed (referring clinician)",
                    "notified_at": _dt(5, 14, 10),
                    "read_back": True,
                    "recorded_by": pathologist,
                },
            )
        cbc_report = self._mk_report(Report, cbc_sample, "final", _dt(5, 14, 32), 1)
        emit(cbc_report, 1, "cbc-abnormal-critical", _dt(5, 14, 32))

        # ------------------------------------------------------------------
        # (b) chemistry + serology with a Reactive result (prototype p.3)
        # ------------------------------------------------------------------
        chem_codes = list(CHEM_VALUES)
        chem_by_code = {
            t.code: t for t in Test.objects.filter(code__in=chem_codes, is_active=True)
        }
        for code in chem_codes:
            if code not in chem_by_code:
                chem_by_code[code] = self._demo_test(Test, code)
        chem_tests = [chem_by_code[c] for c in chem_codes]
        serology_tests = [
            Test.objects.get(code="HBSAG"),
            Test.objects.get(code="HIV_AB"),
        ]
        anti_hcv, _ = Test.objects.get_or_create(
            code="PACKHCV",
            defaults={
                "name": "Anti-HCV Antibody",
                "category": "Immunology",
                "unit": None,
            },
        )
        serology_tests.append(anti_hcv)

        chemo_prev = self._mk_sample(
            Sample,
            Invoice,
            InvoiceItem,
            SampleTest,
            branch,
            pat_chem,
            partner,
            "AHD2026122002",
            _dt(30, 9, 5, 11),
            ready=True,
            extra_tests=[*chem_tests, *serology_tests],
        )
        for i, test_obj in enumerate(chem_tests):
            value = CHEM_PREV.get(test_obj.code)
            if value is None:
                continue
            self._mk_result(
                Result,
                ResultApproval,
                chemo_prev,
                test_obj,
                value,
                pathologist,
                _dt(30, 14, i, 11),
                note="",
            )
        self._mk_report(Report, chemo_prev, "final", _dt(30, 15, 30, 11), 1)

        chem_sample = self._mk_sample(
            Sample,
            Invoice,
            InvoiceItem,
            SampleTest,
            branch,
            pat_chem,
            partner,
            "AHD2026122012",
            _dt(5, 9, 14),
            ready=True,
            received_at=_dt(5, 9, 41),
            extra_tests=[*chem_tests, *serology_tests],
        )
        for i, test_obj in enumerate(chem_tests):
            value = CHEM_VALUES.get(test_obj.code, "45")
            self._mk_result(
                Result,
                ResultApproval,
                chem_sample,
                test_obj,
                value,
                pathologist,
                _dt(5, 15, 40 + i),
                note="Haemolysis excluded on repeat analysis (*RECHECKED)."
                if test_obj.code == "K"
                else "",
            )
        for j, test_obj in enumerate(serology_tests):
            value, index = SEROLOGY[test_obj.code]
            self._mk_result(
                Result,
                ResultApproval,
                chem_sample,
                test_obj,
                value,
                pathologist,
                _dt(5, 15, 55 + j),
                unit=index,
                note="",
            )
        chem_report = self._mk_report(Report, chem_sample, "final", _dt(5, 16, 5), 1)
        emit(chem_report, 1, "chemistry-serology", _dt(5, 16, 5))

        # ------------------------------------------------------------------
        # (c) single-test hero — Anti-CCP (prototype p.4), demo bands
        # ------------------------------------------------------------------
        ccp = self._ensure_ccp(Test, ReferenceRange)
        ccp_prev = self._mk_sample(
            Sample,
            Invoice,
            InvoiceItem,
            SampleTest,
            branch,
            pat_ccp,
            partner,
            "AHD2026122003",
            _dt(30, 9, 5, 11),
            ready=True,
            single_test=ccp,
        )
        self._mk_result(
            Result,
            ResultApproval,
            ccp_prev,
            ccp,
            "12",
            pathologist,
            _dt(30, 16, 0, 11),
            unit="U/mL",
            note="",
        )
        self._mk_report(Report, ccp_prev, "final", _dt(30, 16, 30, 11), 1)
        ccp_sample = self._mk_sample(
            Sample,
            Invoice,
            InvoiceItem,
            SampleTest,
            branch,
            pat_ccp,
            partner,
            "AHD2026122013",
            _dt(5, 9, 14),
            ready=True,
            received_at=_dt(5, 9, 41),
            single_test=ccp,
        )
        self._mk_result(
            Result,
            ResultApproval,
            ccp_sample,
            ccp,
            "16",
            pathologist,
            _dt(5, 17, 12),
            unit="U/mL",
            note="",
        )
        ccp_report = self._mk_report(Report, ccp_sample, "final", _dt(5, 17, 20), 1)
        emit(ccp_report, 1, "single-test-hero", _dt(5, 17, 20))

        # ------------------------------------------------------------------
        # (d) amended CBC (prototype p.5): v1 final, then platelet 125 -> 42
        # ------------------------------------------------------------------
        amd_sample = self._mk_sample(
            Sample,
            Invoice,
            InvoiceItem,
            SampleTest,
            branch,
            pat_amd,
            partner,
            "AHD2026122014",
            _dt(5, 8, 50),
            ready=True,
            received_at=_dt(5, 9, 20),
            extra_tests=cbc_ordered,
            ordered_panels=[cbc_panel],
        )
        first_pass: dict[str, Result] = {}
        for i, test_obj in enumerate(cbc_ordered):
            value = CBC_VALUES.get(test_obj.code, "5.5")
            if test_obj.code == "PLT":
                value = "125"  # the value about to be corrected
            res = self._mk_result(
                Result,
                ResultApproval,
                amd_sample,
                test_obj,
                value,
                pathologist,
                _dt(5, 13, 30) + timedelta(minutes=i),
                note="",
            )
            first_pass[test_obj.code] = res
        amd_report = self._mk_report(Report, amd_sample, "final", _dt(5, 14, 32), 1)
        emit(amd_report, 1, "amended-before", _dt(5, 14, 32))

        # Amendment (same supersede mechanics as services.amend): withdrawn
        # old + superseding approved row + report version 2. Idempotent:
        # skipped once a superseding row exists (reruns must not supersede
        # the corrected value again).
        old_plt = first_pass["PLT"]
        plt_test = old_plt.test
        already_amended = Result.objects.filter(
            sample=amd_sample, test=plt_test, supersedes__isnull=False
        ).exists()
        if not already_amended:
            with transaction.atomic():
                Result.objects.filter(pk=old_plt.pk).update(status="withdrawn")
                old_plt.refresh_from_db()
                corrected = Result.objects.create(
                    sample=amd_sample,
                    test=plt_test,
                    value="42",
                    unit=plt_test.unit or "x10^9/L",
                    flag="critical",
                    status="approved",
                    entered_by=owner,
                    supersedes=old_plt,
                    amend_reason="Analyser platelet count not confirmed on the initial "
                    "run; manual smear review showed true thrombocytopenia without "
                    "clumping.",
                )
                corr_ap = ResultApproval.objects.create(
                    result=corrected,
                    pathologist=pathologist,
                    decision="approved",
                    note="",
                )
                ResultApproval.objects.filter(pk=corr_ap.pk).update(
                    created_at=_dt(5, 18, 0)
                )
                CriticalNotification.objects.get_or_create(
                    result=corrected,
                    defaults={
                        "notified_name": "Dr. S. Ahmed (referring clinician)",
                        "notified_at": _dt(5, 18, 2),
                        "read_back": True,
                        "recorded_by": pathologist,
                    },
                )
                amd_report.status = Report.Status.AMENDED
                amd_report.current_version = 2
                amd_report.finalised_at = _dt(5, 18, 5)
                amd_report.save(
                    update_fields=[
                        "status",
                        "current_version",
                        "finalised_at",
                        "updated_at",
                    ]
                )
        emit(amd_report, 2, "amended-cbc", amd_report.finalised_at or _dt(5, 18, 5))

        # ------------------------------------------------------------------
        # (e) preliminary report — approved + pending tests, no QR
        # ------------------------------------------------------------------
        pre_sample = self._mk_sample(
            Sample,
            Invoice,
            InvoiceItem,
            SampleTest,
            branch,
            pat_pre,
            partner,
            "AHD2026122015",
            _dt(5, 10, 5),
            ready=True,
            received_at=_dt(5, 10, 30),
            extra_tests=cbc_ordered,
            ordered_panels=[cbc_panel],
        )
        for test_obj in cbc_ordered[:4]:
            self._mk_result(
                Result,
                ResultApproval,
                pre_sample,
                test_obj,
                CBC_VALUES.get(test_obj.code, "5.5"),
                pathologist,
                _dt(5, 11, 30),
                note="",
            )
        for test_obj in cbc_ordered[4:]:  # still entered, not yet approved
            existing = Result.objects.filter(
                sample=pre_sample, test=test_obj, status="entered"
            ).first()
            if existing is not None:
                continue
            res = Result.objects.create(
                sample=pre_sample,
                test=test_obj,
                value="",
                unit=test_obj.unit or "",
                flag=None,
                status="entered",
                entered_by=owner,
            )
            Result.objects.filter(pk=res.pk).update(created_at=_dt(5, 11, 0))
        pre_report = self._mk_report(Report, pre_sample, "draft", None, 0)
        emit(pre_report, 1, "preliminary", _dt(5, 11, 45))

        # ------------------------------------------------------------------
        # (f) multi-page report — 45 analytes, two departments
        # ------------------------------------------------------------------
        big_tests = list(Test.objects.filter(is_active=True)[:45])
        if len(big_tests) < 40:
            raise CommandError(
                f"Tenant catalog too small for the 40+ demo: {len(big_tests)}"
            )
        big_prev = self._mk_sample(
            Sample,
            Invoice,
            InvoiceItem,
            SampleTest,
            branch,
            pat_big,
            partner,
            "AHD2026122006",
            _dt(30, 9, 5, 11),
            ready=True,
            extra_tests=big_tests,
            ordered_panels=all_panels,
        )
        for i, test_obj in enumerate(big_tests):
            self._mk_result(
                Result,
                ResultApproval,
                big_prev,
                test_obj,
                "0.9",
                pathologist,
                _dt(30, 11, 0, 11) + timedelta(minutes=i),
                note="",
                force_numeric=True,
            )
        self._mk_report(Report, big_prev, "final", _dt(30, 12, 30, 11), 1)
        big_sample = self._mk_sample(
            Sample,
            Invoice,
            InvoiceItem,
            SampleTest,
            branch,
            pat_big,
            partner,
            "AHD2026122016",
            _dt(5, 8, 30),
            ready=True,
            received_at=_dt(5, 9, 0),
            extra_tests=big_tests,
            ordered_panels=all_panels,
        )
        for i, test_obj in enumerate(big_tests):
            value = "1.0" if i % 3 else "9.9"
            self._mk_result(
                Result,
                ResultApproval,
                big_sample,
                test_obj,
                value,
                pathologist,
                _dt(5, 15, 0) + timedelta(minutes=i),
                note="",
                force_numeric=True,
            )
        big_report = self._mk_report(Report, big_sample, "final", _dt(5, 16, 40), 1)
        emit(big_report, 1, "multi-page-45", _dt(5, 16, 40))

        # ------------------------------------------------------------------
        # (g) sparse report — no previous results, empty optional fields
        # ------------------------------------------------------------------
        sparse = self._mk_sample(
            Sample,
            Invoice,
            InvoiceItem,
            SampleTest,
            branch,
            pat_sparse,
            None,
            "AHD2026122017",
            _dt(5, 7, 55),
            ready=True,  # no RECEIVED event
            single_test=Test.objects.get(code="BSR"),
        )
        bsr = Test.objects.get(code="BSR")
        self._mk_result(
            Result,
            ResultApproval,
            sparse,
            bsr,
            "92",
            pathologist,
            _dt(5, 12, 0),
            unit=bsr.unit or "mg/dL",
            note="",
        )
        sparse_report = self._mk_report(Report, sparse, "final", _dt(5, 12, 10), 1)
        emit(sparse_report, 1, "sparse-empty-fields", _dt(5, 12, 10))

        return manifest

    # ------------------------------------------------------------- branding

    def _branding(self, TenantSetting: Any, owner: Any) -> None:
        from apps.platform.settings_registry import validate_setting

        values = {
            # Demo tenant identity — matches the prototype's Ahad branding
            # so pages are directly comparable. (Display name is a normal
            # tenant setting labs configure themselves.)
            "brand_display_name": "Ahad Diagnostic Laboratory",
            "brand_urdu_name": "احد ڈائیگناسٹک لیبارٹری",
            "brand_uan": "042-111-000-000",
            "brand_whatsapp": "0320-0000000",
            "brand_website": "ahadlab.pk",
            "brand_accent_colour": "#0c5b4c",
        }
        for key, raw in values.items():
            validate_setting(key, raw)  # registry validator must accept it
            row, created = TenantSetting.objects.get_or_create(
                key=key, defaults={"value": raw, "updated_by_id": owner.id}
            )
            if not created and row.value != raw:
                row.value = raw
                row.save(update_fields=["value", "updated_at"])

    def _partner(self) -> Any:
        from apps.partners.models import ReferralPartner

        partner, _ = ReferralPartner.objects.get_or_create(
            name="Dr. S. Ahmed",
            defaults={"organisation": "Ahmed Clinic, Johar Town", "is_active": True},
        )
        return partner

    # -------------------------------------------------------------- factory

    def _panel_tests(self, Panel: Any, Test: Any, code: str) -> list[Any]:
        panel = Panel.objects.filter(code=code).first()
        if panel is None:
            raise CommandError(f"Panel {code} not seeded in this tenant.")
        return [
            pt.test
            for pt in panel.panel_tests.select_related("test").order_by("test__code")
            if pt.test.is_active
        ]

    def _demo_test(self, Test: Any, code: str) -> Any:
        test_obj, _ = Test.objects.get_or_create(
            code=code,
            defaults={
                "name": code.replace("_", " ").title(),
                "category": "Biochemistry",
                "unit": "mg/dL",
            },
        )
        return test_obj

    def _ensure_ccp(self, Test: Any, ReferenceRange: Any) -> Any:
        """ILLUSTRATIVE demo bands for the hero state — created only in the
        dev tenant running this harness, never in committed seed data.
        A production tenant must obtain pathologist-approved bands."""
        ccp, created = Test.objects.get_or_create(
            code="PACKCCP",
            defaults={
                "name": "Anti-Cyclic Citrullinated Peptide (Anti-CCP)",
                "category": "Immunology",
                "unit": "U/mL",
                "method": "Electrochemiluminescence (ECLIA)",
                "specimen_type": "Serum",
                "interpretation_template": (
                    "Anti-CCP antibodies are associated with rheumatoid "
                    "arthritis; in a patient with inflammatory joint symptoms "
                    "a positive result supports that diagnosis. A positive "
                    "result alone does not confirm rheumatoid arthritis and a "
                    "negative result does not exclude it. Please correlate "
                    "with the clinical picture and rheumatology assessment."
                ),
                "urdu_summary_template": (
                    "آپ کی رپورٹ میں Anti-CCP مثبت آیا ہے۔ یہ جوڑوں کی سوزش "
                    "والی بیماری کی طرف اشارہ کر سکتا ہے، لیکن اکیلی رپورٹ سے "
                    "بیماری ثابت نہیں ہوتی۔ براہ کرم یہ رپورٹ اپنے ڈاکٹر کو دکھائیں۔"
                ),
            },
        )
        if created:
            ReferenceRange.objects.create(
                test=ccp,
                sex="B",
                age_min_days=6570,
                low=None,
                high=None,
                unit="U/mL",
                effective_from=ccp.created_at.date()
                if ccp.created_at
                else timezone.localdate(),
            )
        from apps.catalog.models import TestCategoryBand

        if not TestCategoryBand.objects.filter(test=ccp).exists():
            TestCategoryBand.objects.create(
                test=ccp,
                label="Negative",
                lower=None,
                upper=Decimal("7"),
                position=0,
            )
            TestCategoryBand.objects.create(
                test=ccp,
                label="Equivocal",
                lower=Decimal("7"),
                upper=Decimal("10"),
                position=1,
            )
            TestCategoryBand.objects.create(
                test=ccp,
                label="Positive",
                lower=Decimal("10"),
                upper=None,
                is_abnormal=True,
                position=2,
            )
        return ccp

    def _mk_sample(
        self,
        Sample: Any,
        Invoice: Any,
        InvoiceItem: Any,
        SampleTest: Any,
        branch: Any,
        patient: Any,
        partner: Any,
        accession: str,
        collected: datetime,
        *,
        ready: bool,
        received_at: datetime | None = None,
        single_test: Any | None = None,
        extra_tests: list[Any] | None = None,
        ordered_panels: list[Any] | None = None,
    ) -> Any:
        existing = Sample.objects.filter(accession_id=accession).first()
        if existing is not None:
            return existing
        unit_price = Decimal("1500.00")
        tests = [single_test] if single_test is not None else list(extra_tests or [])
        tests = [t for t in tests if t is not None]
        panels = list(ordered_panels or [])
        plan = _plan_demo_invoice(
            panel_ids=[p.pk for p in panels],
            test_ids=[t.pk for t in tests],
            panel_members=_panel_members([p.pk for p in panels]),
            unit_price=unit_price,
        )
        invoice = Invoice.objects.create(
            branch=branch,
            patient=patient,
            referral_partner=partner,
            status=Invoice.Status.UNPAID,
            subtotal=plan.subtotal,
            discount_amount=Decimal("0.00"),
            total=plan.subtotal,
            idempotency_key=f"pack-demo-inv-{accession}",
        )
        Invoice.objects.filter(pk=invoice.pk).update(
            created_at=collected - timedelta(minutes=10)
        )
        # One billed line per ordered panel, exactly as BillingService does;
        # the panel's member tests ride on that line and are never billed again.
        panel_items: dict[Any, Any] = {}
        for panel_obj in panels:
            panel_items[panel_obj.pk] = InvoiceItem.objects.create(
                invoice=invoice,
                panel=panel_obj,
                description=panel_obj.name,
                unit_price=unit_price,
                quantity=1,
                line_total=unit_price,
            )
        sample = Sample.objects.create(
            invoice=invoice,
            branch=branch,
            accession_id=accession,
            status="ready" if ready else "received",
            collected_at=collected,
        )
        Sample.objects.filter(pk=sample.pk).update(created_at=collected)
        for test_obj in tests:
            covering_panel = plan.test_to_panel.get(test_obj.pk)
            if covering_panel is not None:
                item = panel_items[covering_panel]
            else:
                item = InvoiceItem.objects.create(
                    invoice=invoice,
                    test=test_obj,
                    description=test_obj.name,
                    unit_price=unit_price,
                    quantity=1,
                    line_total=unit_price,
                )
            SampleTest.objects.get_or_create(
                sample=sample, test=test_obj, defaults={"invoice_item": item}
            )
        if received_at is not None:
            from apps.samples.models import SampleEvent

            if not SampleEvent.objects.filter(sample=sample, event="RECEIVED").exists():
                # sample_event is trigger append-only (UPDATE prohibited),
                # and auto_now_add cannot be overridden — so the harness
                # inserts the row directly with its synthetic timestamp.
                from django.db import connection

                with connection.cursor() as cur:
                    cur.execute(
                        "INSERT INTO sample_event "
                        "(id, sample_id, event, note, created_at) "
                        "VALUES (gen_random_uuid(), %s, 'RECEIVED', %s, %s)",
                        [str(sample.pk), "Sample received in lab", received_at],
                    )
        return sample

    def _mk_result(
        self,
        Result: Any,
        ResultApproval: Any,
        sample: Any,
        test_obj: Any,
        value: str,
        pathologist: Any,
        at: datetime,
        *,
        unit: str | None = "",
        note: str = "",
        force_numeric: bool = False,
    ) -> Any:
        existing = Result.objects.filter(sample=sample, test=test_obj).first()
        if existing is not None and existing.status in ("approved", "amended"):
            return existing
        flag = self._flag_for(test_obj, value, sample, force_numeric=force_numeric)
        res = Result.objects.create(
            sample=sample,
            test=test_obj,
            value=value,
            unit=unit if unit else (test_obj.unit or ""),
            flag=flag,
            status="approved",
            entered_by=pathologist,
        )
        Result.objects.filter(pk=res.pk).update(created_at=at)
        ap = ResultApproval.objects.create(
            result=res,
            pathologist=pathologist,
            decision="approved",
            note=note,
        )
        ResultApproval.objects.filter(pk=ap.pk).update(
            created_at=at + timedelta(minutes=2)
        )
        return res

    def _flag_for(
        self, test_obj: Any, value: str, sample: Any, *, force_numeric: bool = False
    ) -> str | None:
        """Flag through the LAB-24 engine against the tenant's own ranges —
        computed, never hardcoded. Qualitative values (non-numeric) get no
        flag by design."""
        from apps.results.engine import (
            RangeRow,
            compute_flag,
            parse_result,
            select_range,
        )

        numeric = parse_result(value).value
        if numeric is None and not force_numeric:
            return None
        if numeric is None:
            # force_numeric demo rows (45-analyte page): invent no range;
            # flag against a synthetic 0-2 band only for the layout demo.
            return "high" if value == "9.9" else None
        rows = [
            RangeRow(
                sex=r.sex,
                age_min_days=r.age_min_days,
                age_max_days=r.age_max_days,
                effective_from=r.effective_from,
                effective_to=r.effective_to,
                low=r.low,
                high=r.high,
                critical_low=r.critical_low,
                critical_high=r.critical_high,
                test_id=r.test_id,
                created_at=r.created_at,
            )
            for r in test_obj.reference_ranges.all()
        ]
        patient_sex = sample.invoice.patient.sex
        dob = sample.invoice.patient.date_of_birth
        collected = sample.collected_at.astimezone(PKT)
        age_days = (collected.date() - dob).days if dob else None
        picked = select_range(
            rows,
            patient_sex=patient_sex,
            age_in_days=age_days,
            collection_date=collected.date(),
        )
        if picked is None:
            return None
        out = compute_flag(
            numeric, picked.low, picked.high, picked.critical_low, picked.critical_high
        )
        return out.value if out is not None else None

    def _mk_report(
        self,
        Report: Any,
        sample: Any,
        status: str,
        finalised_at: datetime | None,
        version: int,
    ) -> Any:
        existing = Report.objects.filter(sample=sample).first()
        if existing is not None:
            return existing
        return Report.objects.create(
            sample=sample,
            status=status,
            current_version=version,
            finalised_at=finalised_at,
        )
