"""Provision and idempotently seed the Verification Lab Lahore tenant
(verify.localhost).

Uses the real backend provisioning state machine (create_tenant_provisioning +
run_provisioning_state_machine) and seeds fresh, realistic synthetic test data
with zero dependency on Ahad's database rows.
"""

from __future__ import annotations

import uuid
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from typing import Any
from zoneinfo import ZoneInfo

from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone
from django_tenants.utils import schema_context

from apps.accounts.models import Role, StaffUser
from apps.billing.models import Invoice, InvoiceItem, Payment
from apps.billing.services import PaymentService
from apps.branches.models import Branch
from apps.catalog.models import Test, TestPrice
from apps.core.models import Domain, Plan, Tenant
from apps.partners.models import (
    ReferralPartner,
    RevenueShareRule,
    Settlement,
    SettlementLine,
    ShareLedgerEntry,
)
from apps.patients.models import Patient
from apps.platform.provisioning import (
    ProvisionTenantInput,
    create_tenant_provisioning,
    run_provisioning_state_machine,
)
from apps.reports.models import Report, ReportVersion
from apps.reports.pdf.builder import build_report_context
from apps.reports.pdf.rendering import render_report_pdf
from apps.reports.storage import ReportStorage, report_pdf_key
from apps.results.models import Result, ResultApproval
from apps.samples.models import Sample, SampleTest

PKT = ZoneInfo("Asia/Karachi")
TARGET_SLUG = "verifylab"
TARGET_SCHEMA = "tenant_verifylab"
TARGET_DOMAIN = "verify.localhost"
OWNER_EMAIL = "owner@verify.localhost"
OWNER_NAME = "Verification Owner"


class Command(BaseCommand):
    help = (
        "Provision Verification Lab Lahore (verify.localhost) and "
        "seed idempotent synthetic test data."
    )

    def handle(self, *args: Any, **options: Any) -> None:
        tenant = Tenant.objects.filter(slug=TARGET_SLUG).first()
        if tenant is None:
            plan = (
                Plan.objects.filter(is_active=True, max_staff__gte=10)
                .order_by("max_staff")
                .first()
                or Plan.objects.filter(is_active=True).first()
            )
            if plan is None:
                raise RuntimeError("No active Plan found in public schema.")

            prov_result = create_tenant_provisioning(
                ProvisionTenantInput(
                    name="Verification Lab Lahore",
                    slug=TARGET_SLUG,
                    plan_id=plan.id,
                    owner_email=OWNER_EMAIL,
                    owner_name=OWNER_NAME,
                    city="Lahore",
                    province="Punjab",
                    owner_phone="+923004220000",
                    staff_seats=max(10, plan.max_staff or 10),
                    branch_count=1,
                    idempotency_key=f"seed-verify-lab-{TARGET_SLUG}",
                )
            )
            tenant = prov_result.tenant
            # Ensure domain is verify.localhost
            Domain.objects.filter(tenant=tenant, is_primary=True).update(
                domain=TARGET_DOMAIN
            )
            run_provisioning_state_machine(tenant_slug=TARGET_SLUG)
            tenant.refresh_from_db()
            self.stdout.write(
                self.style.SUCCESS(
                    f"Provisioned tenant {tenant.name} ({TARGET_SCHEMA}) "
                    f"— domain={TARGET_DOMAIN} — Owner is pending; a one-time "
                    f"enrollment link was emailed (see the console email "
                    f"backend output in dev)."
                )
            )
        else:
            Domain.objects.get_or_create(
                domain=TARGET_DOMAIN,
                defaults={"tenant": tenant, "is_primary": True},
            )
            self.stdout.write(
                f"Tenant {TARGET_SLUG} already exists (skipped provisioning)."
            )

        with schema_context(tenant.schema_name):
            # Ensure main branch code is VHQ / Verification — Main Branch
            branch = (
                Branch.objects.filter(code="VHQ").first()
                or Branch.objects.order_by("created_at").first()
            )
            if branch is None:
                branch = Branch.objects.create(
                    code="VHQ",
                    name="Verification — Main Branch",
                    address="42-B Gulberg II, Lahore",
                    phone="+924235760000",
                )
            elif branch.code != "VHQ" and not Sample.objects.exists():
                branch.code = "VHQ"
                branch.name = "Verification — Main Branch"
                branch.address = "42-B Gulberg II, Lahore"
                branch.phone = "+924235760000"
                branch.save(
                    update_fields=["code", "name", "address", "phone", "updated_at"]
                )

            owner = (
                StaffUser.objects.filter(email=OWNER_EMAIL).first()
                or StaffUser.objects.filter(role=Role.OWNER).first()
            )
            if owner is None:
                raise RuntimeError("Owner user not found after provisioning.")

            tests = list(Test.objects.filter(is_active=True).order_by("code")[:12])
            if not tests:
                raise RuntimeError("No active diagnostic tests in tenant_verify_lab.")

            price_map: dict[uuid.UUID, Decimal] = {}
            for tp in TestPrice.objects.filter(test__in=tests).order_by(
                "-effective_from"
            ):
                if tp.test_id is None or tp.test_id in price_map:
                    continue
                price_map[tp.test_id] = tp.price

            now_pkt = timezone.now().astimezone(PKT)
            today_pkt = now_pkt.date()
            counts: dict[str, list[int]] = {
                "partners": [0, 0],
                "rules": [0, 0],
                "patients": [0, 0],
                "invoices": [0, 0],
                "payments": [0, 0],
                "samples": [0, 0],
                "results": [0, 0],
                "reports": [0, 0],
                "ledger": [0, 0],
                "settlements": [0, 0],
            }

            # 1. Referral Partners (3) + Rules (3)
            partner_defs = [
                (
                    "Dr. Tariq Mehmood",
                    "Gulberg Diagnostics Centre, Lahore",
                    "+923004221100",
                    "tariq@verify.localhost",
                    Decimal("15.00"),
                ),
                (
                    "Dr. Saima Nawaz",
                    "Model Town Medical Clinic, Lahore",
                    "+923214222200",
                    "saima@verify.localhost",
                    Decimal("12.50"),
                ),
                (
                    "Dr. Kamran Haider",
                    "Johar Town Care Hospital, Lahore",
                    "+923334223300",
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
                counts["partners"][0 if p_created else 1] += 1
                partners.append(p_obj)
                if not RevenueShareRule.objects.filter(
                    referral_partner=p_obj, effective_to__isnull=True
                ).exists():
                    RevenueShareRule.objects.create(
                        referral_partner=p_obj,
                        percent=pct,
                        effective_from=today_pkt - timedelta(days=30),
                    )
                    counts["rules"][0] += 1
                else:
                    counts["rules"][1] += 1

            # 2. Patients (12)
            patient_defs = [
                (
                    "MRN-VFY-001",
                    "Zainab Tariq",
                    "+923002220001",
                    Patient.Sex.FEMALE,
                    date(1991, 3, 14),
                ),
                (
                    "MRN-VFY-002",
                    "Hassan Raza",
                    "+923002220002",
                    Patient.Sex.MALE,
                    date(1985, 7, 22),
                ),
                (
                    "MRN-VFY-003",
                    "Ayesha Nadeem",
                    "+923002220003",
                    Patient.Sex.FEMALE,
                    date(1996, 11, 5),
                ),
                (
                    "MRN-VFY-004",
                    "Bilal Mansoor",
                    "+923002220004",
                    Patient.Sex.MALE,
                    date(1978, 1, 19),
                ),
                (
                    "MRN-VFY-005",
                    "Sana Farooq",
                    "+923002220005",
                    Patient.Sex.FEMALE,
                    date(1994, 6, 8),
                ),
                (
                    "MRN-VFY-006",
                    "Usman Akram",
                    "+923002220006",
                    Patient.Sex.MALE,
                    date(1982, 9, 30),
                ),
                (
                    "MRN-VFY-007",
                    "Mahnoor Siddiqui",
                    "+923002220007",
                    Patient.Sex.FEMALE,
                    date(2001, 4, 17),
                ),
                (
                    "MRN-VFY-008",
                    "Faisal Qureshi",
                    "+923002220008",
                    Patient.Sex.MALE,
                    date(1974, 12, 2),
                ),
                (
                    "MRN-VFY-009",
                    "Hina Javed",
                    "+923002220009",
                    Patient.Sex.FEMALE,
                    date(1989, 8, 25),
                ),
                (
                    "MRN-VFY-010",
                    "Kamran Butt",
                    "+923002220010",
                    Patient.Sex.MALE,
                    date(1993, 2, 11),
                ),
                (
                    "MRN-VFY-011",
                    "Nadia Iqbal",
                    "+923002220011",
                    Patient.Sex.FEMALE,
                    date(1987, 5, 29),
                ),
                (
                    "MRN-VFY-012",
                    "Omar Sheikh",
                    "+923002220012",
                    Patient.Sex.MALE,
                    date(1976, 10, 13),
                ),
            ]
            patients: list[Patient] = []
            for mrn, name, phone, sex, dob in patient_defs:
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
                patients.append(pat)

            # 3. Invoices (20 over 14 days, including 5 today for Day
            # Close) + Payments + Ledger
            day_offsets = [
                13,
                12,
                11,
                10,
                9,
                8,
                7,
                6,
                5,
                4,
                3,
                2,
                2,
                1,
                1,
                0,
                0,
                0,
                0,
                0,
            ]
            methods = [
                Payment.Method.CASH,
                Payment.Method.BANK_TRANSFER,
                Payment.Method.EASYPAISA,
                Payment.Method.JAZZCASH,
            ]
            invoices: list[tuple[Invoice, InvoiceItem, datetime]] = []
            for idx in range(20):
                idem_key = f"vfy-inv-{idx + 1:03d}"
                inv_day = today_pkt - timedelta(days=day_offsets[idx])
                inv_dt_pkt = datetime.combine(
                    inv_day, time(10 + (idx % 6), 15), tzinfo=PKT
                )
                inv_dt_utc = inv_dt_pkt.astimezone(UTC)
                pat = patients[idx % len(patients)]
                test_obj = tests[idx % len(tests)]
                unit_price = price_map.get(test_obj.id, Decimal("1800.00"))
                partner = partners[idx % len(partners)] if idx < 9 else None

                existing_inv = Invoice.objects.filter(idempotency_key=idem_key).first()
                if existing_inv:
                    item = existing_inv.items.first()
                    if item is not None:
                        invoices.append((existing_inv, item, existing_inv.created_at))
                    counts["invoices"][1] += 1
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
                        quantity=1,
                        unit_price=unit_price,
                        line_total=unit_price,
                    )
                    counts["invoices"][0] += 1

                    if idx < 15:
                        paid_amt = unit_price
                    elif idx < 18:
                        paid_amt = (unit_price / Decimal("2")).quantize(Decimal("0.01"))
                    else:
                        paid_amt = Decimal("0.00")

                    if paid_amt > Decimal("0.00"):
                        method = methods[idx % len(methods)]
                        ledger_before = ShareLedgerEntry.objects.count()
                        pmt, pmt_created = PaymentService.record_payment(
                            invoice_id=inv.id,
                            kind=Payment.Kind.PAYMENT,
                            method=method,
                            amount=paid_amt,
                            reference=f"REF-VFY-{idx + 1:03d}"
                            if method != Payment.Method.CASH
                            else None,
                            idempotency_key=f"vfy-pmt-{idx + 1:03d}",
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

            # 4. Samples (25) + Results + Approvals + Reports + PDFs
            storage = ReportStorage()
            for s_idx in range(25):
                inv, item, inv_dt_utc = invoices[s_idx % len(invoices)]
                test_obj = item.test or tests[s_idx % len(tests)]
                acc_id = f"VFY202612{s_idx + 1:04d}"

                existing_sample = Sample.objects.filter(accession_id=acc_id).first()
                if existing_sample is not None:
                    # G-61: keep all non-ready worklist samples (pending + rejected)
                    # relative to run time so waits stay same-day across re-runs.
                    if (
                        s_idx in (12, 13, 16, 17, 18, 19, 20, 21, 22, 23, 24)
                        and existing_sample.status != Sample.Status.READY
                        and existing_sample.collected_at
                        and existing_sample.collected_at
                        < timezone.now() - timedelta(hours=24)
                    ):
                        fresh_dt = timezone.now() - timedelta(
                            minutes=30 + (s_idx - 12) * 15
                        )
                        Sample.objects.filter(pk=existing_sample.pk).update(
                            collected_at=fresh_dt, created_at=fresh_dt
                        )
                    counts["samples"][1] += 1
                    continue

                if s_idx in (12, 13) or s_idx >= 16:
                    collected_dt = timezone.now() - timedelta(
                        minutes=30 + (s_idx - 12) * 15
                    )
                else:
                    collected_dt = inv_dt_utc + timedelta(minutes=15)

                if s_idx < 12:
                    s_status = Sample.Status.READY
                elif s_idx < 14:
                    s_status = Sample.Status.REJECTED
                elif s_idx < 16:
                    s_status = Sample.Status.READY
                elif s_idx < 19:
                    s_status = Sample.Status.IN_PROCESS
                elif s_idx < 22:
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

                    if s_idx < 12:
                        ent_dt = collected_dt + timedelta(minutes=30)
                        fin_dt = collected_dt + timedelta(minutes=75 + (s_idx % 4) * 20)
                        res = Result.objects.create(
                            sample=sample,
                            test=test_obj,
                            value="Negative" if not test_obj.unit else "13.8",
                            unit=test_obj.unit or "",
                            flag=Result.Flag.NORMAL,
                            status=Result.Status.APPROVED,
                            entered_by=owner,
                        )
                        Result.objects.filter(pk=res.pk).update(created_at=ent_dt)
                        app = ResultApproval.objects.create(
                            result=res,
                            pathologist=owner,
                            decision=ResultApproval.Decision.APPROVED,
                            note="Verified and approved",
                        )
                        ResultApproval.objects.filter(pk=app.pk).update(
                            created_at=fin_dt
                        )
                        rep = Report.objects.create(
                            sample=sample,
                            status=Report.Status.FINAL,
                            current_version=1,
                            generation_status=Report.GenerationStatus.IDLE,
                            finalised_at=fin_dt,
                        )
                        Report.objects.filter(pk=rep.pk).update(created_at=ent_dt)
                        pdf_key = report_pdf_key(rep.id, 1)
                        ctx = build_report_context(rep, version=1)
                        storage.save_pdf(pdf_key, render_report_pdf(ctx))
                        ReportVersion.objects.create(
                            report=rep,
                            version=1,
                            pdf_key=pdf_key,
                            generated_by=owner,
                        )
                        counts["results"][0] += 1
                        counts["reports"][0] += 1

                    elif 14 <= s_idx < 16:
                        ent_dt = collected_dt + timedelta(minutes=25)
                        sup_dt = collected_dt + timedelta(minutes=110)
                        orig = Result.objects.create(
                            sample=sample,
                            test=test_obj,
                            value="12.1",
                            unit=test_obj.unit or "mg/dL",
                            flag=Result.Flag.NORMAL,
                            status=Result.Status.WITHDRAWN,
                            entered_by=owner,
                        )
                        Result.objects.filter(pk=orig.pk).update(created_at=ent_dt)
                        sup = Result.objects.create(
                            sample=sample,
                            test=test_obj,
                            value="14.2",
                            unit=test_obj.unit or "mg/dL",
                            flag=Result.Flag.HIGH,
                            status=Result.Status.AMENDED,
                            entered_by=owner,
                            supersedes=orig,
                            amend_reason="Corrected after repeat assay",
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
                        rep = Report.objects.create(
                            sample=sample,
                            status=Report.Status.AMENDED,
                            current_version=2,
                            generation_status=Report.GenerationStatus.IDLE,
                            finalised_at=sup_dt + timedelta(minutes=12),
                        )
                        Report.objects.filter(pk=rep.pk).update(created_at=ent_dt)
                        for v_num in (1, 2):
                            pdf_key = report_pdf_key(rep.id, v_num)
                            ctx = build_report_context(rep, version=v_num)
                            storage.save_pdf(pdf_key, render_report_pdf(ctx))
                            ReportVersion.objects.create(
                                report=rep,
                                version=v_num,
                                pdf_key=pdf_key,
                                generated_by=owner,
                            )
                        counts["results"][0] += 2
                        counts["reports"][0] += 1

                    elif 16 <= s_idx < 19:
                        ent_dt = collected_dt + timedelta(minutes=20)
                        res = Result.objects.create(
                            sample=sample,
                            test=test_obj,
                            value="Negative"
                            if (test_obj.code == "ANA" or not test_obj.unit)
                            else "14.5",
                            unit=""
                            if (test_obj.code == "ANA" or not test_obj.unit)
                            else test_obj.unit,
                            flag=Result.Flag.NORMAL,
                            status=Result.Status.ENTERED,
                            entered_by=owner,
                        )
                        Result.objects.filter(pk=res.pk).update(created_at=ent_dt)
                        counts["results"][0] += 1

            # 5. Draft Settlements for current period (so Settlements UI
            # has real rows to approve/send/pay)
            cur_period = today_pkt.strftime("%Y-%m")
            for p_obj in partners:
                if Settlement.objects.filter(
                    referral_partner=p_obj, period=cur_period
                ).exists():
                    counts["settlements"][1] += 1
                    continue
                unsettled_entries = list(
                    ShareLedgerEntry.objects.filter(
                        referral_partner=p_obj,
                        period=cur_period,
                        settlement_lines__isnull=True,
                    )
                )
                if not unsettled_entries:
                    continue
                total_comm = sum((e.amount for e in unsettled_entries), Decimal("0.00"))
                if total_comm <= Decimal("0.00"):
                    continue
                with transaction.atomic():
                    sett = Settlement.objects.create(
                        referral_partner=p_obj,
                        period=cur_period,
                        status=Settlement.Status.DRAFT,
                        total=total_comm,
                    )
                    for e in unsettled_entries:
                        SettlementLine.objects.create(
                            settlement=sett,
                            share_ledger_entry=e,
                            amount=e.amount,
                        )
                    counts["settlements"][0] += 1

        self.stdout.write(
            self.style.SUCCESS(
                "seed_verify_lab complete [SYNTHETIC TEST DATA] "
                f"({TARGET_SCHEMA}, {today_pkt})"
            )
        )
        for key, (created_n, skipped_n) in counts.items():
            self.stdout.write(f"  {key:<12}: created={created_n}, skipped={skipped_n}")
