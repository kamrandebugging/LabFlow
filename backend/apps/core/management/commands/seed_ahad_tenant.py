"""Management command to seed realistic synthetic data into tenant_ahad only.

Localhost verification harness: creates patients, referral partners + rules,
invoices + payments (via PaymentService so ShareLedgerEntry rows are created
through the real billing pipeline), samples, results (including rejected and
amended with real superseding rows), and finalised reports + deliveries over
the last 14 days.

Idempotent: safe to run multiple times without duplicating rows.
Refuses to run in production.
"""

from __future__ import annotations

import os
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any
from zoneinfo import ZoneInfo

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone
from django_tenants.utils import schema_context

from apps.accounts.models import Role, StaffUser
from apps.billing.models import Invoice, InvoiceItem, Payment
from apps.billing.services import PaymentService
from apps.branches.models import Branch
from apps.catalog.models import Test, TestPrice
from apps.partners.models import ReferralPartner, RevenueShareRule, ShareLedgerEntry
from apps.patients.models import Patient, PatientContact
from apps.reports.models import Report, ReportDelivery, ReportVersion
from apps.reports.pdf.builder import build_report_context
from apps.reports.pdf.rendering import render_report_pdf
from apps.reports.storage import ReportStorage, report_pdf_key
from apps.results.models import Result, ResultApproval
from apps.samples.models import Sample, SampleTest

PKT = ZoneInfo("Asia/Karachi")
TARGET_SCHEMA = "tenant_ahad"


class Command(BaseCommand):
    """Seed realistic synthetic test data into tenant_ahad only."""

    help = "Seed synthetic test data into tenant_ahad for localhost verification"

    def handle(self, *args: Any, **options: Any) -> None:
        is_production = os.environ.get("DJANGO_ENV", "").lower() in (
            "production",
            "prod",
        ) or os.environ.get("ENVIRONMENT", "").lower() in ("production", "prod")
        if is_production:
            raise CommandError("seed_ahad_tenant refuses to run in production.")

        counts = {
            "partners": [0, 0],
            "rules": [0, 0],
            "patients": [0, 0],
            "invoices": [0, 0],
            "payments": [0, 0],
            "ledger": [0, 0],
            "samples": [0, 0],
            "results": [0, 0],
            "reports": [0, 0],
        }

        today_pkt = datetime.now(PKT).date()
        start_date = today_pkt - timedelta(days=13)

        with schema_context(TARGET_SCHEMA):
            branch = Branch.objects.filter(code="HQ1").first() or Branch.objects.first()
            if not branch:
                raise CommandError("No branch found in tenant_ahad.")

            owner = (
                StaffUser.objects.filter(role=Role.OWNER, is_active=True).first()
                or StaffUser.objects.filter(is_active=True).first()
            )
            if not owner:
                raise CommandError("No active StaffUser found in tenant_ahad.")

            tests = list(Test.objects.filter(is_active=True).order_by("code")[:10])
            if not tests:
                raise CommandError("No active catalogue Tests found in tenant_ahad.")

            price_map: dict[Any, Decimal] = {}
            for tp in TestPrice.objects.filter(test__in=tests).order_by(
                "-effective_from"
            ):
                if tp.test_id not in price_map:
                    price_map[tp.test_id] = tp.price

            # 1. Referral Partners (3) + RevenueShareRule (3)
            # G-91: never generate example.* placeholder emails;
            # omit email when none is on file.
            partner_defs = [
                (
                    "Dr. Tariq Mahmood",
                    "Tariq Diagnostics Clinic, Gulberg III, Lahore",
                    "+923004112233",
                    None,
                    Decimal("15.00"),
                ),
                (
                    "Dr. Saima Farooq",
                    "Al-Shifa Family Medical Centre, Model Town, Lahore",
                    "+923214556677",
                    None,
                    Decimal("12.50"),
                ),
                (
                    "Dr. Kamran Siddiqui",
                    "Siddiqui Care Hospital, Johar Town, Lahore",
                    "+923334889900",
                    None,
                    Decimal("10.00"),
                ),
            ]
            partners: list[ReferralPartner] = []
            for p_name, org, phone, email, pct in partner_defs:
                p_obj, p_created = ReferralPartner.objects.get_or_create(
                    name=p_name,
                    defaults={
                        "organisation": org,
                        "phone": phone,
                        "email": email,
                        "is_active": True,
                    },
                )
                if (
                    not p_created
                    and p_obj.email
                    and p_obj.email.endswith("@example.pk")
                ):
                    p_obj.email = None
                    p_obj.save(update_fields=["email", "updated_at"])
                counts["partners"][0 if p_created else 1] += 1
                partners.append(p_obj)

                has_rule = RevenueShareRule.objects.filter(
                    referral_partner=p_obj, effective_to__isnull=True
                ).exists()
                if not has_rule:
                    RevenueShareRule.objects.create(
                        referral_partner=p_obj,
                        percent=pct,
                        effective_from=today_pkt - timedelta(days=30),
                    )
                    counts["rules"][0] += 1
                else:
                    counts["rules"][1] += 1

            # 2. Patients (12) — synthetic Pakistani test data (no example.* domains)
            patient_defs = [
                (
                    "MRN-AHD-001",
                    "Hamza Raza",
                    "+923001110001",
                    Patient.Sex.MALE,
                    date(1988, 4, 12),
                    None,
                ),
                (
                    "MRN-AHD-002",
                    "Ayesha Siddiqui",
                    "+923001110002",
                    Patient.Sex.FEMALE,
                    date(1993, 9, 25),
                    None,
                ),
                (
                    "MRN-AHD-003",
                    "Bilal Ahmed",
                    "+923001110003",
                    Patient.Sex.MALE,
                    date(1981, 1, 18),
                    None,
                ),
                (
                    "MRN-AHD-004",
                    "Fatima Noor",
                    "+923001110004",
                    Patient.Sex.FEMALE,
                    date(1997, 6, 30),
                    None,
                ),
                (
                    "MRN-AHD-005",
                    "Usman Tariq",
                    "+923001110005",
                    Patient.Sex.MALE,
                    date(1975, 11, 8),
                    None,
                ),
                (
                    "MRN-AHD-006",
                    "Zainab Malik",
                    "+923001110006",
                    Patient.Sex.FEMALE,
                    date(2002, 3, 14),
                    None,
                ),
                (
                    "MRN-AHD-007",
                    "Saad Qureshi",
                    "+923001110007",
                    Patient.Sex.MALE,
                    date(1990, 7, 21),
                    None,
                ),
                (
                    "MRN-AHD-008",
                    "Hira Butt",
                    "+923001110008",
                    Patient.Sex.FEMALE,
                    date(1985, 12, 3),
                    None,
                ),
                (
                    "MRN-AHD-009",
                    "Omar Farooq",
                    "+923001110009",
                    Patient.Sex.MALE,
                    date(1969, 5, 19),
                    None,
                ),
                (
                    "MRN-AHD-010",
                    "Mariam Javed",
                    "+923001110010",
                    Patient.Sex.FEMALE,
                    date(1999, 8, 9),
                    None,
                ),
                (
                    "MRN-AHD-011",
                    "Danish Iqbal",
                    "+923001110011",
                    Patient.Sex.MALE,
                    date(1994, 2, 27),
                    None,
                ),
                (
                    "MRN-AHD-012",
                    "Sanaullah Khan",
                    "+923001110012",
                    Patient.Sex.MALE,
                    date(1979, 10, 15),
                    None,
                ),
            ]
            # Clean up any previously seeded @example.pk patient contacts
            PatientContact.objects.filter(value__iendswith="@example.pk").delete()
            # G-33: repair legacy "AGY" test patient in tenant_ahad
            # without deleting rows
            for agy_pat in Patient.objects.filter(
                mrn="MRN-HQ1-000006"
            ) | Patient.objects.filter(name="AGY"):
                if agy_pat.name == "AGY":
                    agy_pat.name = "Asadullah Tariq"
                if not agy_pat.phone or not agy_pat.phone.strip("0"):
                    agy_pat.phone = "+923001110099"
                agy_pat.sex = agy_pat.sex or Patient.Sex.MALE
                agy_pat.date_of_birth = agy_pat.date_of_birth or date(1986, 5, 14)
                agy_pat.save(update_fields=["name", "phone", "sex", "date_of_birth"])
                PatientContact.objects.filter(
                    patient=agy_pat, value__regex=r"^0+$"
                ).update(value=agy_pat.phone)
                if not PatientContact.objects.filter(
                    patient=agy_pat,
                    kind=PatientContact.Kind.WHATSAPP,
                    value=agy_pat.phone,
                ).exists():
                    PatientContact.objects.create(
                        patient=agy_pat,
                        kind=PatientContact.Kind.WHATSAPP,
                        value=agy_pat.phone,
                        is_primary=True,
                    )
            patients: list[Patient] = []
            for mrn, name, phone, sex, dob, email in patient_defs:
                pat, pat_created = Patient.objects.get_or_create(
                    mrn=mrn,
                    defaults={
                        "branch": branch,
                        "name": name,
                        "phone": phone,
                        "sex": sex,
                        "date_of_birth": dob,
                    },
                )
                counts["patients"][0 if pat_created else 1] += 1
                PatientContact.objects.get_or_create(
                    patient=pat,
                    kind=PatientContact.Kind.WHATSAPP,
                    value=phone,
                    defaults={"is_primary": True},
                )
                if email:
                    PatientContact.objects.get_or_create(
                        patient=pat,
                        kind=PatientContact.Kind.EMAIL,
                        value=email,
                        defaults={"is_primary": False},
                    )
                patients.append(pat)

            # 3. Invoices (20) + Payments over last 14 days
            # Repeat patients: index 0 (4 visits), index 1 (3 visits),
            # rest spread across 12
            patient_sequence = [
                0,
                1,
                2,
                0,
                3,
                4,
                1,
                5,
                6,
                0,
                7,
                8,
                1,
                9,
                10,
                0,
                11,
                2,
                3,
                4,
            ]
            methods = [
                Payment.Method.CASH,
                Payment.Method.BANK_TRANSFER,
                Payment.Method.EASYPAISA,
                Payment.Method.JAZZCASH,
            ]
            invoices: list[tuple[Invoice, InvoiceItem, datetime]] = []

            for i in range(20):
                day_offset = 13 - ((i * 14) // 20)
                if i >= 17:
                    day_offset = 0  # Ensure 3 invoices are on today (2026-12-02)
                inv_day = today_pkt - timedelta(days=day_offset)
                inv_dt_pkt = datetime(
                    inv_day.year,
                    inv_day.month,
                    inv_day.day,
                    10 + (i % 6),
                    15,
                    tzinfo=PKT,
                )
                inv_dt_utc = inv_dt_pkt.astimezone(UTC)

                pat = patients[patient_sequence[i]]
                test_obj = tests[i % len(tests)]
                unit_price = price_map.get(test_obj.id, Decimal("1800.00"))
                if unit_price <= Decimal("0.00"):
                    unit_price = Decimal("1800.00")

                partner = partners[i % len(partners)] if i % 2 == 0 else None
                idem_key = f"ahad-seed-inv-{i + 1:03d}"

                existing_inv = Invoice.objects.filter(idempotency_key=idem_key).first()
                if existing_inv:
                    counts["invoices"][1] += 1
                    item = existing_inv.items.first()
                    if item is None:
                        item = InvoiceItem.objects.create(
                            invoice=existing_inv,
                            test=test_obj,
                            description=test_obj.name,
                            unit_price=unit_price,
                            quantity=1,
                            line_total=unit_price,
                        )
                    invoices.append((existing_inv, item, inv_dt_utc))
                    continue

                with transaction.atomic():
                    inv = Invoice.objects.create(
                        branch=branch,
                        patient=pat,
                        referral_partner=partner,
                        status=Invoice.Status.UNPAID,
                        subtotal=unit_price,
                        discount_amount=Decimal("0.00"),
                        total=unit_price,
                        idempotency_key=idem_key,
                    )
                    Invoice.objects.filter(pk=inv.pk).update(created_at=inv_dt_utc)
                    inv.refresh_from_db()
                    item = InvoiceItem.objects.create(
                        invoice=inv,
                        test=test_obj,
                        description=test_obj.name,
                        unit_price=unit_price,
                        quantity=1,
                        line_total=unit_price,
                    )
                    counts["invoices"][0] += 1

                    # 12 PAID, 4 PARTIAL, 4 UNPAID (today's 3 are all PAID
                    # across Cash/Bank/Easypaisa)
                    pay_amount = Decimal("0.00")
                    if i < 12 or i >= 17:
                        pay_amount = unit_price
                    elif i < 16:
                        pay_amount = (unit_price / Decimal("2")).quantize(
                            Decimal("0.01")
                        )

                    if pay_amount > Decimal("0.00"):
                        method = methods[i % len(methods)]
                        ledger_before = ShareLedgerEntry.objects.count()
                        pmt, pmt_created = PaymentService.record_payment(
                            invoice_id=inv.id,
                            kind=Payment.Kind.PAYMENT,
                            method=method,
                            amount=pay_amount,
                            reference=f"REF-AHD-{i + 1:03d}"
                            if method != Payment.Method.CASH
                            else None,
                            idempotency_key=f"ahad-seed-pmt-{i + 1:03d}",
                            actor=owner,
                        )
                        if pmt_created:
                            counts["payments"][0] += 1
                            ledger_after = ShareLedgerEntry.objects.count()
                            if ledger_after > ledger_before:
                                counts["ledger"][0] += ledger_after - ledger_before
                        else:
                            counts["payments"][1] += 1
                    inv.refresh_from_db()
                    invoices.append((inv, item, inv_dt_utc))

            # 4. Samples (25) + Results + Approvals + Reports
            # 12 FINAL reports, 3 REJECTED, 2 AMENDED (withdrawn +
            # superseding), 8 in-progress/entered/received/collected
            storage = ReportStorage()
            for s_idx in range(25):
                inv, item, inv_dt_utc = invoices[s_idx % len(invoices)]
                test_obj = item.test or tests[s_idx % len(tests)]
                acc_id = f"AHD202612{s_idx + 1:04d}"

                existing_sample = Sample.objects.filter(accession_id=acc_id).first()
                if existing_sample:
                    # G-61 / G-62: idempotently repair stale waiting
                    # times on pending samples
                    # and implausible ANA unit/value if previously seeded.
                    if s_idx >= 17 and existing_sample.status in (
                        Sample.Status.IN_PROCESS,
                        Sample.Status.RECEIVED,
                        Sample.Status.COLLECTED,
                    ):
                        fresh_dt = timezone.now() - timedelta(
                            minutes=30 + (s_idx - 17) * 20
                        )
                        if (
                            existing_sample.collected_at
                            and existing_sample.collected_at
                            < timezone.now() - timedelta(hours=24)
                        ):
                            Sample.objects.filter(pk=existing_sample.pk).update(
                                collected_at=fresh_dt
                            )
                    Result.objects.filter(
                        sample=existing_sample,
                        test__code="ANA",
                        value="14.5",
                        unit="mg/dL",
                    ).update(value="Negative", unit="")
                    # Ensure every seeded ReportVersion has an actual
                    # PDF file in storage.
                    existing_report = Report.objects.filter(
                        sample=existing_sample
                    ).first()
                    if existing_report is not None and existing_report.status in (
                        Report.Status.FINAL,
                        Report.Status.AMENDED,
                    ):
                        for ver in ReportVersion.objects.filter(report=existing_report):
                            if not storage.pdf_exists(ver.pdf_key):
                                ctx = build_report_context(
                                    existing_report,
                                    version=ver.version,
                                    finalised_at=existing_report.finalised_at
                                    or timezone.now(),
                                )
                                storage.save_pdf(ver.pdf_key, render_report_pdf(ctx))
                    counts["samples"][1] += 1
                    continue

                if s_idx >= 17:
                    # Pending worklist / approvals samples must be same-day (G-61)
                    collected_dt = timezone.now() - timedelta(
                        minutes=30 + (s_idx - 17) * 20
                    )
                else:
                    collected_dt = inv_dt_utc + timedelta(minutes=15)
                if s_idx < 12:
                    s_status = Sample.Status.READY
                elif s_idx < 15:
                    s_status = Sample.Status.REJECTED
                elif s_idx < 17:
                    s_status = Sample.Status.READY
                elif s_idx < 20:
                    s_status = Sample.Status.IN_PROCESS
                elif s_idx < 23:
                    s_status = Sample.Status.RECEIVED
                else:
                    s_status = Sample.Status.COLLECTED

                with transaction.atomic():
                    sample = Sample.objects.create(
                        invoice=inv,
                        branch=branch,
                        accession_id=acc_id,
                        status=s_status,
                        collected_at=collected_dt,
                        collected_by=owner,
                        rejection_reason_code=Sample.RejectionReasonCode.HEMUSHED
                        if s_status == Sample.Status.REJECTED
                        else None,
                        rejection_note="Specimen hemolyzed"
                        if s_status == Sample.Status.REJECTED
                        else None,
                    )
                    Sample.objects.filter(pk=sample.pk).update(created_at=collected_dt)
                    SampleTest.objects.create(
                        sample=sample,
                        test=test_obj,
                        invoice_item=item,
                    )
                    counts["samples"][0] += 1

                    # Results + Approvals + Reports
                    if s_idx < 12:
                        # Approved + Finalised Report
                        res_dt = collected_dt + timedelta(minutes=50 + (s_idx % 4) * 20)
                        res = Result.objects.create(
                            sample=sample,
                            test=test_obj,
                            value=str(12 + (s_idx % 5)),
                            unit=test_obj.unit or "mg/dL",
                            flag=Result.Flag.HIGH
                            if s_idx % 4 == 0
                            else Result.Flag.NORMAL,
                            status=Result.Status.APPROVED,
                            entered_by=owner,
                        )
                        Result.objects.filter(pk=res.pk).update(created_at=res_dt)
                        app = ResultApproval.objects.create(
                            result=res,
                            pathologist=owner,
                            decision=ResultApproval.Decision.APPROVED,
                            note="Verified within clinical context",
                        )
                        ResultApproval.objects.filter(pk=app.pk).update(
                            created_at=res_dt + timedelta(minutes=15)
                        )
                        counts["results"][0] += 1

                        rep_dt = res_dt + timedelta(minutes=25)
                        rep = Report.objects.create(
                            sample=sample,
                            status=Report.Status.FINAL,
                            current_version=1,
                            finalised_at=rep_dt,
                            generation_status=Report.GenerationStatus.IDLE,
                        )
                        Report.objects.filter(pk=rep.pk).update(created_at=rep_dt)
                        pdf_key = report_pdf_key(rep.id, 1)
                        ctx = build_report_context(rep, version=1, finalised_at=rep_dt)
                        storage.save_pdf(pdf_key, render_report_pdf(ctx))
                        ReportVersion.objects.create(
                            report=rep,
                            version=1,
                            pdf_key=pdf_key,
                            generated_by=owner,
                        )
                        if s_idx < 2:
                            contact = PatientContact.objects.filter(
                                patient=inv.patient
                            ).first()
                            if contact is not None:
                                ReportDelivery.objects.create(
                                    report=rep,
                                    channel=ReportDelivery.Channel.WHATSAPP
                                    if s_idx == 0
                                    else ReportDelivery.Channel.EMAIL,
                                    idempotency_key=f"ahad-seed-del-{s_idx + 1}",
                                    contact=contact,
                                    status=ReportDelivery.Status.SENT,
                                    attempts=1,
                                    sent_at=rep_dt + timedelta(minutes=5),
                                )
                        counts["reports"][0] += 1

                    elif s_idx < 15:
                        # Rejected result
                        rej_dt = collected_dt + timedelta(minutes=45)
                        res = Result.objects.create(
                            sample=sample,
                            test=test_obj,
                            value="0.0",
                            unit=test_obj.unit or "mg/dL",
                            flag=Result.Flag.NORMAL,
                            status=Result.Status.REJECTED,
                            entered_by=owner,
                        )
                        Result.objects.filter(pk=res.pk).update(created_at=rej_dt)
                        app = ResultApproval.objects.create(
                            result=res,
                            pathologist=owner,
                            decision=ResultApproval.Decision.REJECTED,
                            note="Hemolyzed specimen — repeat required",
                        )
                        ResultApproval.objects.filter(pk=app.pk).update(
                            created_at=rej_dt + timedelta(minutes=10)
                        )
                        counts["results"][0] += 1

                    elif s_idx < 17:
                        # Amended: withdrawn original + superseding approved result
                        orig_dt = collected_dt + timedelta(minutes=40)
                        orig = Result.objects.create(
                            sample=sample,
                            test=test_obj,
                            value="11.0",
                            unit=test_obj.unit or "mg/dL",
                            flag=Result.Flag.NORMAL,
                            status=Result.Status.WITHDRAWN,
                            entered_by=owner,
                        )
                        Result.objects.filter(pk=orig.pk).update(created_at=orig_dt)
                        sup_dt = orig_dt + timedelta(minutes=30)
                        sup = Result.objects.create(
                            sample=sample,
                            test=test_obj,
                            value="13.8",
                            unit=test_obj.unit or "mg/dL",
                            flag=Result.Flag.NORMAL,
                            status=Result.Status.APPROVED,
                            entered_by=owner,
                            supersedes=orig,
                            amend_reason="Re-run on fresh aliquot confirmed value",
                        )
                        Result.objects.filter(pk=sup.pk).update(created_at=sup_dt)
                        app = ResultApproval.objects.create(
                            result=sup,
                            pathologist=owner,
                            decision=ResultApproval.Decision.APPROVED,
                            note="Amendment approved",
                        )
                        ResultApproval.objects.filter(pk=app.pk).update(
                            created_at=sup_dt + timedelta(minutes=10)
                        )
                        counts["results"][0] += 2

                    elif s_idx < 20:
                        # Entered (awaiting pathologist approval)
                        ent_dt = collected_dt + timedelta(minutes=35)
                        if test_obj.code == "ANA" or not test_obj.unit:
                            ent_val = "Negative"
                            ent_unit = ""
                        else:
                            ent_val = "14.5"
                            ent_unit = test_obj.unit
                        res = Result.objects.create(
                            sample=sample,
                            test=test_obj,
                            value=ent_val,
                            unit=ent_unit,
                            flag=Result.Flag.NORMAL,
                            status=Result.Status.ENTERED,
                            entered_by=owner,
                        )
                        Result.objects.filter(pk=res.pk).update(created_at=ent_dt)
                        counts["results"][0] += 1

        self.stdout.write(
            self.style.SUCCESS(
                "seed_ahad_tenant complete [SYNTHETIC TEST DATA] "
                f"({TARGET_SCHEMA}, {start_date} .. {today_pkt})"
            )
        )
        for key, (created_n, skipped_n) in counts.items():
            self.stdout.write(
                f"  {key:<10}: created={created_n}, "
                f"skipped: {skipped_n} already present"
            )
