"""Patient Service Layer (Doc 03 §5.1, §6.2, Doc 04 §8.5).

Implements:
- Server-assigned MRN sequence per branch (Doc 02 §9, PT-1).
- Duplicate check PT-3 (exact phone, pg_trgm name similarity + DOB).
- Multi-branch scoping BS-1 to BS-4 (query-level scoping, BS-4 identifiers-only).
- Optimistic concurrency If-Match (T-37) & PT-4 identity edit gate.
- Soft delete PT-5 with in-flight sample guard.
- AuditLog emission within database transactions.
"""

import re
import uuid
from datetime import date
from typing import Any

from django.contrib.postgres.search import TrigramSimilarity
from django.db import connection, transaction
from django.db.models import OuterRef, Subquery
from django.utils import timezone

from apps.accounts.models import AuditLog, Role, StaffBranch, StaffUser
from apps.branches.models import Branch
from apps.patients.models import Patient, PatientConsent, PatientContact
from apps.reports.models import Report


class PossibleDuplicateError(Exception):
    def __init__(self, candidates: list[Patient]) -> None:
        super().__init__("One or more potential duplicate patient records found.")
        self.candidates = candidates


class VersionConflictError(Exception):
    pass


class IdentityEditForbiddenError(Exception):
    pass


class SamplesInFlightError(Exception):
    pass


class OpenInvoicesExistError(Exception):
    pass


class BranchScopeDeniedError(Exception):
    pass


class ReferralPartnersOffError(Exception):
    pass


class PatientNotFoundError(Exception):
    pass


class PatientService:
    @staticmethod
    def get_caller_branch_scope(user: StaffUser) -> tuple[bool, set[uuid.UUID]]:
        """Return (is_tenant_wide, assigned_branch_ids) per BS-1, BS-2, and SB-3.

        Scope derives strictly from staff_branch join table on open branches.
        user.branch is a display default, never the scope source (Doc 04 §8.4 SB-3).
        """
        if user.role in (Role.OWNER, Role.PATHOLOGIST):
            return True, set()

        branch_ids = set(
            StaffBranch.objects.filter(
                staff_user=user,
                branch__deleted_at__isnull=True,
            ).values_list("branch_id", flat=True)
        )
        return False, branch_ids

    @staticmethod
    def generate_mrn(branch: Branch) -> str:
        """Mint sequential MRN-{branch_code:3}-{seq:06d} via safe DB sequence."""
        clean_code = re.sub(r"[^a-zA-Z0-9]", "", branch.code.lower())
        seq_name = f"seq_mrn_{clean_code}"
        with connection.cursor() as cursor:
            quoted_seq = connection.ops.quote_name(seq_name)
            cursor.execute(f"CREATE SEQUENCE IF NOT EXISTS {quoted_seq} START 1;")
            cursor.execute("SELECT nextval(%s);", [seq_name])
            seq = cursor.fetchone()[0]
        return f"MRN-{branch.code.upper()}-{seq:06d}"

    @classmethod
    def check_duplicates(
        cls,
        phone: str,
        name: str,
        date_of_birth: date | None = None,
    ) -> list[Patient]:
        """Check for duplicates: exact phone or trigram name + same DOB (PT-3)."""
        candidates: dict[uuid.UUID, Patient] = {}

        # 1. Exact phone match on active records
        phone_matches = Patient.objects.filter(
            phone=phone,
            deleted_at__isnull=True,
        )
        for p in phone_matches:
            candidates[p.id] = p

        # 2. pg_trgm name similarity (> 0.3) + same date_of_birth
        if date_of_birth:
            name_matches = (
                Patient.objects.filter(
                    date_of_birth=date_of_birth,
                    deleted_at__isnull=True,
                )
                .annotate(similarity=TrigramSimilarity("name", name))
                .filter(similarity__gt=0.3)
            )
            for p in name_matches:
                candidates[p.id] = p

        return list(candidates.values())

    @classmethod
    def register_patient(
        cls,
        actor: StaffUser,
        name: str,
        phone: str,
        sex: str,
        branch_id: uuid.UUID,
        date_of_birth: date | None = None,
        referral_partner_id: uuid.UUID | None = None,
        confirm_duplicate: bool = False,
        whatsapp_number: str | None = None,
        consent_reports: bool = False,
        ip: str | None = None,
        user_agent: str | None = None,
    ) -> Patient:
        """Register a patient, enforce PT-3, generate MRN, and log audit row.

        Digital delivery (PT-2): when the patient consents to report delivery,
        the WhatsApp destination and the consent grant are persisted here, in
        the same transaction as the patient row. Without both rows every later
        ``reports.deliver`` call fails its consent/contact checks, so the
        registration form's "Digital Delivery & Consent" section would be a
        no-op.
        """
        is_tenant_wide, assigned_branches = cls.get_caller_branch_scope(actor)
        if not is_tenant_wide and branch_id not in assigned_branches:
            raise BranchScopeDeniedError("Branch is outside caller scope.")

        try:
            branch = Branch.objects.get(id=branch_id, deleted_at__isnull=True)
        except Branch.DoesNotExist as exc:
            raise BranchScopeDeniedError("Invalid or inactive branch.") from exc

        # Duplicate check PT-3
        confirmed_candidate_mrns: list[str] = []
        if confirm_duplicate:
            candidates = cls.check_duplicates(
                phone=phone, name=name, date_of_birth=date_of_birth
            )
            confirmed_candidate_mrns = [c.mrn for c in candidates]
        else:
            candidates = cls.check_duplicates(
                phone=phone, name=name, date_of_birth=date_of_birth
            )
            if candidates:
                raise PossibleDuplicateError(candidates)

        partner = None
        if referral_partner_id is not None:
            from apps.partners.models import ReferralPartner
            from apps.platform.features import (
                REFERRAL_PARTNERS,
                feature_enabled_here,
                switched_off_message,
            )

            if not feature_enabled_here(REFERRAL_PARTNERS):
                raise ReferralPartnersOffError(switched_off_message(REFERRAL_PARTNERS))
            try:
                partner = ReferralPartner.objects.get(pk=referral_partner_id)
            except ReferralPartner.DoesNotExist as exc:
                raise BranchScopeDeniedError("Invalid referral partner.") from exc

        with transaction.atomic():
            mrn = cls.generate_mrn(branch)
            patient = Patient.objects.create(
                mrn=mrn,
                name=name,
                phone=phone,
                sex=sex,
                date_of_birth=date_of_birth,
                branch=branch,
                referral_partner=partner,
            )

            # Digital delivery destination. Only persisted when the operator
            # supplied a WhatsApp number or recorded delivery consent; the
            # registered phone is a valid WhatsApp destination when the
            # dedicated field is left blank.
            contact: PatientContact | None = None
            consent: PatientConsent | None = None
            if consent_reports or whatsapp_number:
                contact = PatientContact.objects.create(
                    patient=patient,
                    kind=PatientContact.Kind.WHATSAPP,
                    value=whatsapp_number or phone,
                    is_primary=True,
                )
            if consent_reports:
                consent = PatientConsent.objects.create(
                    patient=patient,
                    channel=PatientConsent.Channel.WHATSAPP,
                    granted_at=timezone.now(),
                    granted_by=actor,
                )

            cls._whatsapp_numbers_changed(phone, whatsapp_number)

            # Audit log row
            AuditLog.objects.create(
                actor_id=actor.id,
                action="patient.registered",
                entity_type="patient",
                entity_id=patient.id,
                before_jsonb=None,
                after_jsonb={
                    "mrn": patient.mrn,
                    "name": patient.name,
                    "phone": patient.phone,
                    "sex": patient.sex,
                    "branch_id": str(patient.branch_id),
                    "duplicate_confirmed": confirm_duplicate,
                    "confirmed_duplicate_mrns": confirmed_candidate_mrns,
                    "whatsapp_contact_id": str(contact.id) if contact else None,
                    "report_delivery_consent": consent is not None,
                    "consent_channel": consent.channel if consent else None,
                },
                ip=ip or "",
                user_agent=user_agent or "",
            )

        return patient

    @classmethod
    def list_patients(
        cls,
        actor: StaffUser,
        q: str | None = None,
        branch_id: uuid.UUID | None = None,
        ip: str | None = None,
        user_agent: str | None = None,
    ) -> list[Patient]:
        """List/search patients respecting BS-1 to BS-4 multi-branch scoping."""
        is_tenant_wide, assigned_branches = cls.get_caller_branch_scope(actor)

        # BS-2: Unassigned staff gets empty list
        if not is_tenant_wide and not assigned_branches:
            return []

        if (
            branch_id is not None
            and not is_tenant_wide
            and branch_id not in assigned_branches
        ):
            return []

        filters: dict[str, Any] = {"deleted_at__isnull": True}
        if branch_id is not None:
            filters["branch_id"] = branch_id

        from apps.billing.models import Invoice

        last_visit_qs = Invoice.objects.filter(patient=OuterRef("pk")).exclude(
            status__in=[Invoice.Status.CANCELLED, Invoice.Status.VOIDED]
        )
        if not is_tenant_wide:
            last_visit_qs = last_visit_qs.filter(branch_id__in=assigned_branches)
        last_visit_subquery = last_visit_qs.order_by("-created_at").values(
            "created_at"
        )[:1]

        # Case 1: Search query provided (BS-4 applies — the one method
        # allowed to cross branch scope; deliberately NOT routed through
        # scoped_to).
        if q:
            clean_q = q.strip()[:120]
            annotated_qs = (
                Patient.objects.filter(**filters)
                .select_related("branch")
                .annotate(
                    similarity=TrigramSimilarity("name", clean_q),
                    last_visit_at=Subquery(last_visit_subquery),
                )
                .filter(models_q_filter(clean_q))
                .order_by("-similarity", "-created_at")
            )
            patients: list[Patient] = [p for p in annotated_qs[:100]]

            cross_branch_hit = False
            for p in patients:
                if is_tenant_wide or p.branch_id in assigned_branches:
                    p._is_cross_branch = False
                else:
                    p._is_cross_branch = True
                    cross_branch_hit = True

            # Audit cross-branch search hits if occurred
            if cross_branch_hit:
                AuditLog.objects.create(
                    actor_id=actor.id,
                    action="patient.cross_branch_searched",
                    entity_type="patient",
                    entity_id=uuid.UUID(int=0),
                    before_jsonb=None,
                    after_jsonb={"query": clean_q},
                    ip=ip or "",
                    user_agent=user_agent or "",
                )

            return patients

        # Case 2: Listing without search query — canonical §8.5 Layer-1
        # scope: the manager-level scoped_to() keeps the BranchScopedQuerySet
        # type through chaining (django-stubs resolves chained .filter() to
        # the plain QuerySet).
        qs = (
            Patient.objects.scoped_to(actor)
            .select_related("branch")
            .annotate(last_visit_at=Subquery(last_visit_subquery))
            .filter(**filters)
        )

        listed_patients: list[Patient] = [p for p in qs.order_by("-created_at")[:100]]
        for p in listed_patients:
            p._is_cross_branch = False
        return listed_patients

    @classmethod
    def get_patient_detail(
        cls,
        actor: StaffUser,
        patient_id: uuid.UUID,
        ip: str | None = None,
        user_agent: str | None = None,
    ) -> Patient:
        """Fetch patient detail enforcing BS-3 / P-7 anti-oracle 404."""
        try:
            patient = Patient.objects.get(id=patient_id, deleted_at__isnull=True)
        except Patient.DoesNotExist as exc:
            raise PatientNotFoundError() from exc

        is_tenant_wide, assigned_branches = cls.get_caller_branch_scope(actor)

        # P-7 & BS-3: Return 404 if out of branch scope for non-tenant-wide staff
        if not is_tenant_wide and patient.branch_id not in assigned_branches:
            raise PatientNotFoundError()

        # Audit cross-branch detail view if tenant-wide staff accesses another branch
        if is_tenant_wide and actor.branch_id and actor.branch_id != patient.branch_id:
            AuditLog.objects.create(
                actor_id=actor.id,
                action="patient.cross_branch_viewed",
                entity_type="patient",
                entity_id=patient.id,
                before_jsonb=None,
                after_jsonb={"branch_id": str(patient.branch_id)},
                ip=ip or "",
                user_agent=user_agent or "",
            )

        return patient

    @classmethod
    def update_patient(
        cls,
        actor: StaffUser,
        patient_id: uuid.UUID,
        data: dict[str, Any],
        if_match: str | None = None,
        ip: str | None = None,
        user_agent: str | None = None,
    ) -> Patient:
        """Update patient with If-Match check (T-37) and PT-4 identity edit rules."""
        patient = cls.get_patient_detail(actor, patient_id)

        # Optimistic concurrency check (T-37)
        if if_match:
            clean_if_match = if_match.strip().strip('"').strip("'")
            patient_updated = patient.updated_at.isoformat()
            if clean_if_match not in (patient_updated, str(patient.updated_at)):
                raise VersionConflictError("Resource modified since last fetch.")

        # PT-4 identity edit gate
        identity_fields = {"name", "sex", "date_of_birth"}
        # The edit form sends every field, so compare: correcting only the phone
        # is not an identity edit.
        touches_identity = any(
            k in data and data[k] != getattr(patient, k) for k in identity_fields
        )

        if touches_identity:
            has_finalised_report = (
                Report.objects.filter(
                    sample__invoice__patient=patient,
                    status__in=[Report.Status.FINAL, Report.Status.AMENDED],
                ).exists()
                or Report.objects.filter(
                    sample__invoice__patient=patient,
                    finalised_at__isnull=False,
                ).exists()
            )
            if has_finalised_report and actor.role not in (Role.OWNER, Role.MANAGER):
                raise IdentityEditForbiddenError(
                    "Identity edits after finalised report require Owner or Manager."
                )

        before_values: dict[str, Any] = {}
        after_values: dict[str, Any] = {}

        with transaction.atomic():
            # Serialises with opt-in changes made from the Inbox.
            Patient.objects.select_for_update().get(pk=patient.pk)
            reach_before = cls._whatsapp_reach(patient)
            for field in ("name", "phone", "sex", "date_of_birth"):
                if field in data:
                    old_val = getattr(patient, field)
                    new_val = data[field]
                    if old_val != new_val:
                        before_values[field] = (
                            str(old_val) if old_val is not None else None
                        )
                        after_values[field] = (
                            str(new_val) if new_val is not None else None
                        )
                        setattr(patient, field, new_val)

            patient.save()

            moved = cls._update_whatsapp_number(
                patient, data, old_phone=before_values.get("phone")
            )
            if moved is not None:
                before_values["whatsapp_number"], after_values["whatsapp_number"] = (
                    moved
                )
            reach_after = cls._whatsapp_reach(patient)
            cls._update_whatsapp_consent(
                patient,
                actor,
                wanted=data.get("consent_reports"),
                ip=ip,
                user_agent=user_agent,
            )
            cls._whatsapp_numbers_changed(*(reach_before ^ reach_after))

            if after_values:
                AuditLog.objects.create(
                    actor_id=actor.id,
                    action="patient.updated",
                    entity_type="patient",
                    entity_id=patient.id,
                    before_jsonb=before_values,
                    after_jsonb=after_values,
                    ip=ip or "",
                    user_agent=user_agent or "",
                )

        return patient

    @staticmethod
    def _whatsapp_numbers_changed(*numbers: str | None) -> None:
        from apps.whatsapp.services import patient_numbers_changed

        patient_numbers_changed(*numbers)

    @staticmethod
    def _whatsapp_reach(patient: Patient) -> set[str]:
        """Every number that may ask the WhatsApp bot about this patient."""
        from apps.whatsapp.phone import canonical_number

        contacts = patient.contacts.filter(kind=PatientContact.Kind.WHATSAPP)
        values = [patient.phone, *contacts.values_list("value", flat=True)]
        return {canonical_number(v) for v in values} - {""}

    @classmethod
    def _update_whatsapp_number(
        cls, patient: Patient, data: dict[str, Any], *, old_phone: str | None
    ) -> tuple[str, str] | None:
        """Apply a WhatsApp number edit. (before, after) for the audit, masked.

        A contact copied from the old phone follows a corrected phone: left
        behind, it would keep giving a wrong phone this patient's reports.
        """
        from apps.whatsapp.phone import canonical_number

        contacts = list(
            patient.contacts.filter(kind=PatientContact.Kind.WHATSAPP).order_by(
                "-is_primary", "created_at"
            )
        )
        before = [c.value for c in contacts]
        if "whatsapp_number" in data:
            new = data["whatsapp_number"]
            outdated = contacts
            wanted = {canonical_number(new)} - {""}
            if {canonical_number(v) for v in before} == wanted:
                return None
        elif old_phone is not None:
            new = patient.phone
            outdated = [
                c
                for c in contacts
                if canonical_number(c.value) == canonical_number(old_phone)
            ]
            if not outdated or canonical_number(new) == canonical_number(old_phone):
                return None
        else:
            return None

        for contact in outdated:
            cls._retire_whatsapp_contact(contact)
        if new:
            PatientContact.objects.create(
                patient=patient,
                kind=PatientContact.Kind.WHATSAPP,
                value=new,
                is_primary=True,
            )
        kept = [c.value for c in contacts if c not in outdated]
        after = [*kept, *([new] if new else [])]
        return _mask_numbers(before), _mask_numbers(after)

    @staticmethod
    def _retire_whatsapp_contact(contact: PatientContact) -> None:
        """Take a number's access away without rewriting where reports went."""
        from apps.reports.models import ReportDelivery

        deliveries = ReportDelivery.objects.filter(contact=contact)
        if not deliveries.exists():
            contact.delete()
            return
        # A plain phone contact grants nothing and cannot carry WhatsApp.
        contact.kind = PatientContact.Kind.PHONE
        contact.is_primary = False
        contact.save(update_fields=["kind", "is_primary", "updated_at"])
        now = timezone.now()
        deliveries.filter(
            status__in=[ReportDelivery.Status.PENDING, ReportDelivery.Status.FAILED]
        ).update(
            status=ReportDelivery.Status.FAILED,
            next_attempt_at=None,
            last_error="contact_changed",
            updated_at=now,
        )
        # The stored click-to-send link opens a chat with the old number.
        deliveries.update(whatsapp_url=None, updated_at=now)

    @staticmethod
    def _update_whatsapp_consent(
        patient: Patient,
        actor: StaffUser,
        *,
        wanted: bool | None,
        ip: str | None,
        user_agent: str | None,
    ) -> None:
        """Record or withdraw consent, only when staff say so.

        Consent belongs to the patient, not to a number (owner decision,
        24 Dec 2026): correcting a number never touches it.
        """
        live = PatientConsent.objects.filter(
            patient=patient,
            channel=PatientConsent.Channel.WHATSAPP,
            revoked_at__isnull=True,
        )

        def audit(action: str) -> None:
            AuditLog.objects.create(
                actor_id=actor.id,
                action=action,
                entity_type="patient",
                entity_id=patient.id,
                after_jsonb={"reason": "patient_edit"},
                ip=ip or "",
                user_agent=user_agent or "",
            )

        if wanted is False and live.update(revoked_at=timezone.now()):
            audit("patient.whatsapp_opt_out")
        if wanted and not live.exists():
            PatientConsent.objects.create(
                patient=patient,
                channel=PatientConsent.Channel.WHATSAPP,
                granted_at=timezone.now(),
                granted_by=actor,
            )
            audit("patient.whatsapp_opt_in")

    @classmethod
    def soft_delete_patient(
        cls,
        actor: StaffUser,
        patient_id: uuid.UUID,
        ip: str | None = None,
        user_agent: str | None = None,
    ) -> None:
        """Soft delete patient per PT-5 with sample guard and idempotent 204."""
        if actor.role not in (Role.OWNER, Role.MANAGER):
            raise BranchScopeDeniedError("Only Owner or Manager may delete patients.")

        try:
            patient = Patient.objects.get(id=patient_id)
        except Patient.DoesNotExist as exc:
            raise PatientNotFoundError() from exc

        is_tenant_wide, assigned_branches = cls.get_caller_branch_scope(actor)
        if not is_tenant_wide and patient.branch_id not in assigned_branches:
            raise PatientNotFoundError()

        # Idempotent second delete returns 204
        if patient.deleted_at is not None:
            return

        # PT-5 sample guard runs first: a sample actually in the lab is the
        # more specific and more urgent reason to refuse the delete (the
        # legacy LAB-15 contract answers 409 samples_in_flight).
        from apps.samples.models import Sample

        in_flight = Sample.objects.filter(
            invoice__patient=patient,
            status__in=["collected", "received", "in_process"],
        ).exists()
        if in_flight:
            raise SamplesInFlightError("Cannot delete patient with samples in flight.")

        # Phase 8 Rule 4: Open invoice guard (unpaid or partial invoices)
        from apps.billing.models import Invoice

        has_open_invoices = Invoice.objects.filter(
            patient=patient,
            status__in=[Invoice.Status.UNPAID, Invoice.Status.PARTIAL],
        ).exists()
        if has_open_invoices:
            raise OpenInvoicesExistError(
                "Cannot delete patient with unpaid or partially paid invoices."
            )

        with transaction.atomic():
            now = timezone.now()
            patient.deleted_at = now
            patient.save(update_fields=["deleted_at", "updated_at"])
            cls._whatsapp_numbers_changed(
                patient.phone, *patient.contacts.values_list("value", flat=True)
            )

            AuditLog.objects.create(
                actor_id=actor.id,
                action="patient.soft_deleted",
                entity_type="patient",
                entity_id=patient.id,
                before_jsonb={"deleted_at": None},
                after_jsonb={"deleted_at": now.isoformat()},
                ip=ip or "",
                user_agent=user_agent or "",
            )

    @classmethod
    def get_patient_history(
        cls,
        *,
        actor: StaffUser,
        patient_id: uuid.UUID,
        ip: str | None = None,
        user_agent: str | None = None,
    ) -> dict[str, Any]:
        """Return chronological patient visits with invoices, samples, reports."""
        patient = cls.get_patient_detail(
            actor=actor,
            patient_id=patient_id,
            ip=ip,
            user_agent=user_agent,
        )
        from apps.billing.models import Invoice

        is_tenant_wide, assigned_branches = cls.get_caller_branch_scope(actor)
        if not is_tenant_wide and not assigned_branches:
            return {
                "patient_id": str(patient.id),
                "mrn": patient.mrn,
                "visits": [],
            }
        invoice_qs = (
            Invoice.objects.filter(patient=patient)
            .select_related("branch")
            .prefetch_related("samples__reports")
            .order_by("-created_at")
        )
        if not is_tenant_wide:
            invoice_qs = invoice_qs.filter(branch_id__in=assigned_branches)

        hide_prices = False
        if actor.role == Role.TECHNICIAN:
            from apps.platform.settings_accessor import get_setting

            hide_prices = bool(get_setting("hide_prices_for_technicians"))

        visits: list[dict[str, Any]] = []
        for inv in invoice_qs[:50]:
            samples_list = sorted(
                inv.samples.all(),
                key=lambda s: s.created_at,
                reverse=True,
            )
            reports_list: list[dict[str, Any]] = []
            samples_payload: list[dict[str, Any]] = []
            for s in samples_list:
                samples_payload.append(
                    {
                        "id": str(s.id),
                        "accession_id": s.accession_id,
                        "status": s.status,
                        "collected_at": (
                            s.collected_at.isoformat() if s.collected_at else None
                        ),
                        "created_at": s.created_at.isoformat(),
                    }
                )
                for r in sorted(
                    s.reports.all(), key=lambda r_item: r_item.created_at, reverse=True
                ):
                    reports_list.append(
                        {
                            "id": str(r.id),
                            "sample_id": str(s.id),
                            "accession_id": s.accession_id,
                            "status": r.status,
                            "current_version": r.current_version,
                            "finalised_at": (
                                r.finalised_at.isoformat() if r.finalised_at else None
                            ),
                        }
                    )

            visits.append(
                {
                    "invoice_id": str(inv.id),
                    "invoice_number": f"INV-{str(inv.id)[:8].upper()}",
                    "branch_id": str(inv.branch_id),
                    "branch_name": inv.branch.name,
                    "status": inv.status,
                    "total": None if hide_prices else f"{inv.total:.2f}",
                    "created_at": inv.created_at.isoformat(),
                    "samples": samples_payload,
                    "reports": reports_list,
                }
            )

        return {
            "patient_id": str(patient.id),
            "mrn": patient.mrn,
            "visits": visits,
        }


def _mask_numbers(numbers: list[str]) -> str:
    """Enough to recognise a number in the audit log, not enough to call it."""
    return ", ".join(f"…{number[-4:]}" for number in numbers)


def models_q_filter(query: str) -> Any:
    """Build Q filter searching MRN, phone digits, or name trigram/icontains."""
    from django.db.models import Q

    return (
        Q(mrn__iexact=query)
        | Q(phone__icontains=query)
        | Q(name__icontains=query)
        | Q(similarity__gt=0.2)
    )
