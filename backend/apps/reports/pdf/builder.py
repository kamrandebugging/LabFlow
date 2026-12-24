"""
Locked patient-report design (2026-12-05 pack): assemble a ReportContext
from Django models.

The builder is the only place that touches the ORM. Everything downstream
(rendering, QR, template) works on plain dataclasses, which keeps the
golden-file test deterministic and DB-free.

Rules honoured here (pack §"Hard constraints"):
- Reference intervals and critical thresholds come from the catalog only
  (LAB-24 select_range at the sample's collection date — the same rule the
  entry path used). Prototype ranges are never hardcoded.
- Flags come from the stored catalog-derived Result.flag; qualitative
  Positive/Reactive/Detected words are detected from the verbatim value.
- Nothing is invented: a design element whose data does not exist yet
  simply produces an empty context field, and the template omits it.
- Privacy: no CNIC field exists; the patient phone never enters the
  context at all; age OR date of birth, never both.
"""

from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from typing import TYPE_CHECKING, Any, Protocol
from uuid import UUID
from zoneinfo import ZoneInfo

from .context import (
    AmendedBanner,
    AmendedChange,
    CriticalNote,
    DepartmentBlock,
    HeroBlock,
    LabInfo,
    PatientInfo,
    RemarkBlock,
    ReportContext,
    ResultGroup,
    ResultRow,
    ScaleBand,
    Timeline,
    Verifier,
)
from .qr import make_qr_data_uri

if TYPE_CHECKING:
    from apps.billing.models import Invoice
    from apps.reports.models import Report

KARACHI = ZoneInfo("Asia/Karachi")

ABNORMAL_RED = "#b42318"  # design token - read-only reference for accent checks

# `10^3/uL`, `x10^9/L`, `10^12/L` -> display superscripts.
_UNIT_POW_RE = re.compile(r"^(?:x)?10\^(\d+)\s*/\s*(uL|μL|µL|L)$")

# Qualitative result words (stored verbatim in Result.value). Positive-class
# words print boxed red; negative-class words print green bold.
QUALITATIVE_POSITIVE = {"positive", "reactive", "detected", "present"}
QUALITATIVE_NEGATIVE = {
    "negative",
    "non-reactive",
    "not detected",
    "undetected",
    "absent",
    "not detected.",
}

DEPARTMENT_TITLES = {
    # Test.category (free text, seeded values) -> printed department band.
    "haematology": "Department of Haematology",
    "chemical pathology": "Department of Chemical Pathology",
    "clinical pathology": "Department of Chemical Pathology",
    "immunology": "Department of Immunology",
    "serology": "Department of Immunology",
    "microbiology": "Department of Microbiology",
    "hormones": "Department of Endocrinology",
    "endocrinology": "Department of Endocrinology",
}


# --------------------------------------------------------------------------
# Formatting helpers (locked design: DD-MMM-YYYY, 24-hour, PKT)
# --------------------------------------------------------------------------


def fmt_dt(dt: datetime | None) -> str:
    """Format an aware datetime as "05-Dec-2026, 14:32" (Asia/Karachi)."""
    if dt is None:
        return ""
    return dt.astimezone(KARACHI).strftime("%d-%b-%Y, %H:%M")


def fmt_date(d: date | None) -> str:
    """Format a date as "12-Apr-1988"."""
    if d is None:
        return ""
    return d.strftime("%d-%b-%Y")


def _fmt_prev_label(d: date) -> str:
    """Previous-column header date: "28-Nov"."""
    return d.strftime("%d-%b")


def _fmt_unit(unit: str) -> str:
    """Display-only unit cosmetics (locked design): `10^6/uL` -> `x10⁶/µL`.

    Stored units/values are never changed — this is presentation only,
    applied in the builder so every surface (table, footnote, banner, hero)
    formats the unit identically.
    """
    if not unit:
        return unit
    _SUP = str.maketrans("0123456789", "⁰¹²³⁴⁵⁶⁷⁸⁹")
    m = _UNIT_POW_RE.match(unit.strip())
    if m is not None:
        power, denom = m.group(1), m.group(2)
        d = "µL" if denom in ("uL", "uL", "μL") else denom
        return f"x10{power.translate(_SUP)}/{d}"
    return unit


def _fmt_num(value: Decimal | None) -> str:
    """Trim trailing zeros: 13.500 -> 13.5, 40.000 -> 40."""
    if value is None:
        return ""
    text = format(value, "f")
    if "." in text:
        text = text.rstrip("0").rstrip(".")
    return text


def format_age(dob: date | None, on: date) -> str:
    """PT-6: age in years, months or days as fits; "" when unknown (the
    strip then prints DOB instead — never both, never "Age: not recorded")."""
    if dob is None:
        return ""
    days = (on - dob).days
    if days < 0:
        return ""
    if days < 90:  # Doc 07 §10, the same band the screens use
        return f"{days} days"
    # Calendar months, not 30-day blocks: those add a year by about age 36.
    months = (on.year - dob.year) * 12 + on.month - dob.month - (on.day < dob.day)
    if months < 24:
        return f"{months} months"
    return f"{months // 12} years"


def _fmt_turnaround(start: datetime | None, end: datetime | None) -> str:
    """ "5 h 18 min" style elapsed; "" when either side is missing."""
    if start is None or end is None:
        return ""
    total_min = int((end - start).total_seconds() // 60)
    if total_min < 0:
        return ""
    if total_min >= 24 * 60:
        return f"{total_min // (24 * 60)} d {(total_min % (24 * 60)) // 60} h"
    hours, minutes = divmod(total_min, 60)
    if hours == 0:
        return f"{minutes} min"
    return f"{hours} h {minutes} min"


def _split_lab_name(name: str) -> tuple[str, str]:
    """(bold hero word, lighter remainder) for the header lockup."""
    parts = name.split(" ", 1)
    return parts[0], (parts[1] if len(parts) > 1 else "")


def _initials(name: str) -> str:
    words = [w for w in name.split() if w.isalnum() or w[0].isalnum()]
    return "".join(w[0].upper() for w in words[:3]) or name[:3].upper()


def _accent_dark(accent: str) -> str:
    """Darken the tenant accent for table headers. 0.69 reproduces the
    locked #0C5B4C -> #083F34 pair; the registry validator has already
    ensured the accent itself cannot be an abnormal-red clash."""
    try:
        r = int(accent[1:3], 16)
        g = int(accent[3:5], 16)
        b = int(accent[5:7], 16)
    except (ValueError, IndexError):
        return "#083f34"
    return f"#{round(r * 0.69):02x}{round(g * 0.69):02x}{round(b * 0.69):02x}"


# --------------------------------------------------------------------------
# Catalog-derived lookups (batched — no N+1)
# --------------------------------------------------------------------------


@dataclass(frozen=True)
class _Range:
    """The patient's applicable reference band resolved by the LAB-24 engine."""

    text: str  # display band without unit: "13.5 – 17.5" | "< 5.7" | "≥ 60"
    low: Decimal | None
    high: Decimal | None
    crit_low: Decimal | None = None
    crit_high: Decimal | None = None


def _build_range_lookup(
    test_ids: list[UUID],
    collected_on: date,
    patient_sex: str,
    age_days: int | None,
    released_on: date | None = None,
) -> dict[UUID, _Range]:
    """
    Batch the reference-interval lookup for all tests (avoids N+1).

    Returns {test_id: _Range} via the LAB-24 pure engine (select_range) —
    the patient's applicable age/sex band only, never the full band dump.

    Released-report rule (fix round 1, item 3): the interval is the one in
    effect at the sample's collection date; when no interval was effective
    then (e.g. a back-dated collection against newly governed ranges), fall
    back to the interval in effect at the report's release date — a released
    report must render the ranges it was released with, never a blank one.
    """
    from apps.catalog.models import ReferenceRange
    from apps.results.engine import RangeRow, select_range

    empty = _Range("", None, None)
    ranges_by_test: dict[UUID, list[ReferenceRange]] = {}
    for r in ReferenceRange.objects.filter(test_id__in=test_ids):
        ranges_by_test.setdefault(r.test_id, []).append(r)

    out: dict[UUID, _Range] = {}
    for tid in test_ids:
        models = ranges_by_test.get(tid, [])
        if not models:
            out[tid] = empty
            continue
        row_by_id: dict[int, ReferenceRange] = {}
        rows: list[RangeRow] = []
        for r in models:
            rr = RangeRow(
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
            row_by_id[id(rr)] = r
            rows.append(rr)
        picked = select_range(
            rows,
            patient_sex=patient_sex,
            age_in_days=age_days,
            collection_date=collected_on,
        )
        if picked is None and released_on is not None and released_on != collected_on:
            picked = select_range(
                rows,
                patient_sex=patient_sex,
                age_in_days=age_days,
                collection_date=released_on,
            )
        if picked is None or (picked.low is None and picked.high is None):
            out[tid] = empty
            continue
        low_txt = _fmt_num(picked.low)
        high_txt = _fmt_num(picked.high)
        if low_txt and high_txt:
            # A degenerate band (low == high, e.g. a placeholder 0–0 row on
            # a qualitative assay) is not an interval — never print it.
            text = "" if picked.low == picked.high else f"{low_txt} – {high_txt}"
        elif high_txt:
            text = f"< {high_txt}"
        else:
            text = f"≥ {low_txt}"
        out[tid] = _Range(
            text, picked.low, picked.high, picked.critical_low, picked.critical_high
        )
    return out


def _build_panel_lookup(test_ids: list[UUID], invoice: Invoice) -> dict[UUID, str]:
    """
    Batch the panel-name lookup for all tests (avoids N+1).

    Returns {test_id: panel_name} for tests in a panel on the invoice.
    """
    from apps.billing.models import InvoiceItem
    from apps.catalog.models import PanelTest

    panel_ids = set(
        InvoiceItem.objects.filter(invoice=invoice)
        .exclude(panel_id__isnull=True)
        .values_list("panel_id", flat=True)
    )
    if not panel_ids:
        return {}
    out: dict[UUID, str] = {}
    for link in PanelTest.objects.filter(
        test_id__in=test_ids, panel_id__in=panel_ids
    ).select_related("panel"):
        out.setdefault(link.test_id, link.panel.name)
    return out


@dataclass(frozen=True)
class _Prev:
    value: str
    collected: date


def _build_previous_lookup(
    patient_id: UUID,
    test_ids: list[UUID],
    before: datetime,
    exclude_sample_id: UUID,
) -> dict[UUID, list[_Prev]]:
    """
    Up to two earlier released results per test for the SAME patient
    (prototype "Prev." columns; collapse entirely when none exist).

    Newest-first by collection date; one entry per collection day.
    """
    from apps.results.models import Result

    out: dict[UUID, list[_Prev]] = {tid: [] for tid in test_ids}
    qs = (
        Result.objects.filter(
            sample__invoice__patient_id=patient_id,
            test_id__in=test_ids,
            status__in=["approved", "amended"],
            sample__collected_at__lt=before,
        )
        .exclude(sample_id=exclude_sample_id)
        .select_related("sample")
        .order_by("test_id", "-sample__collected_at", "-created_at")
    )
    for r in qs:
        bucket = out.setdefault(r.test_id, [])
        if len(bucket) >= 2:
            continue
        collected = r.sample.collected_at.astimezone(KARACHI).date()
        if any(p.collected == collected for p in bucket):
            continue
        bucket.append(_Prev(value=r.value, collected=collected))
    return out


# --------------------------------------------------------------------------
# Row classification
# --------------------------------------------------------------------------


def _dept_title(category: str) -> str:
    """Printed department band for a Test.category value (unknown categories
    still print a real band derived from the catalog, never a fake one)."""
    key = (category or "").strip().lower()
    if key in DEPARTMENT_TITLES:
        return DEPARTMENT_TITLES[key]
    if key:
        return f"Department of {category.strip()}"
    return "Department of Pathology"


def _result_state(flag: str | None, value: str) -> str:
    """Map the stored catalog-derived flag (and qualitative wording) onto
    the locked flag-system states."""
    if flag == "critical":
        return "critical"
    if flag == "high":
        return "high"
    if flag == "low":
        return "low"
    word = value.strip().lower().rstrip(".")
    if word in QUALITATIVE_POSITIVE or value.strip().lower() in QUALITATIVE_POSITIVE:
        return "positive"
    if word in QUALITATIVE_NEGATIVE or value.strip().lower() in QUALITATIVE_NEGATIVE:
        return "negative"
    return "normal"


def _parse_decimal(value: str) -> Decimal | None:
    try:
        return Decimal(value.strip())
    except (InvalidOperation, ValueError):
        return None


def _crit_direction(value: Decimal | None, rng: _Range) -> str:
    """Direction of a critical result (prototype: CRITICAL rows also carry
    the ▼ L / ▲ H arrow). Critical bound first, normal bound as fallback;
    "" only when no bound exists to compare against."""
    if value is None:
        return ""
    if rng.crit_low is not None and value < rng.crit_low:
        return "low"
    if rng.crit_high is not None and value > rng.crit_high:
        return "high"
    if rng.crit_low is None and rng.crit_high is None:
        if rng.low is not None and value < rng.low:
            return "low"
        if rng.high is not None and value > rng.high:
            return "high"
    return ""


# --------------------------------------------------------------------------
# Hero (single-test) support
# --------------------------------------------------------------------------


class _Band(Protocol):
    """Structural type for catalog TestCategoryBand rows in the hero scale."""

    label: str
    lower: Decimal | None
    upper: Decimal | None
    is_abnormal: bool

    def covers(self, value: Decimal) -> bool: ...


def _band_range_text(band: _Band, unit: str) -> str:
    suffix = f" {unit}" if unit else ""
    if band.lower is not None and band.upper is not None:
        return f"{_fmt_num(band.lower)} – {_fmt_num(band.upper)}{suffix}"
    if band.upper is not None:
        return f"< {_fmt_num(band.upper)}{suffix}"
    if band.lower is not None:
        return f"≥ {_fmt_num(band.lower)}{suffix}"
    return ""


def _build_hero(
    row: ResultRow,
    test_obj: Any,
    bands: Sequence[_Band],
    previous: list[_Prev],
    department: str,
) -> HeroBlock | None:
    """
    Single-test hero (prototype p.4) — only from catalog-approved bands.

    Requires exactly one result whose numeric value can be placed on the
    band scale. When a test has no category bands configured, the caller
    falls back to the normal table layout; bands are never invented.
    """
    value = _parse_decimal(row.value)
    if value is None or len(bands) < 2:
        return None
    matched: _Band | None = None
    for band in bands:
        if band.covers(value):
            matched = band
            break

    # Tile the scale: finite spans proportional, open ends sized to the
    # average finite span so the bar always sums to 100%.
    spans: list[float] = []
    for band in bands:
        if band.lower is not None and band.upper is not None:
            spans.append(max(float(band.upper) - float(band.lower), 0.001))
        else:
            spans.append(0.0)
    finite = [s for s in spans if s > 0]
    open_size = sum(finite) / len(finite) if finite else 1.0
    spans = [open_size if s == 0 else s for s in spans]
    total = sum(spans)
    widths = [s / total * 100.0 for s in spans]

    marker_pct = 0.0
    acc = 0.0
    for i, band in enumerate(bands):
        if matched is band:
            if band.lower is not None and band.upper is not None:
                frac = min(max(float(value - band.lower) / spans[i], 0.02), 0.98)
            elif band.upper is not None:
                frac = min(max(float(value) / float(band.upper), 0.02), 0.90)
            else:  # open right end: place by excess over lower bound
                base = float(band.lower) if band.lower is not None else 0.0
                frac = min(max((float(value) - base) / spans[i], 0.10), 0.90)
            marker_pct = acc + frac * widths[i]
            break
        acc += widths[i]

    scale_bands = tuple(
        ScaleBand(
            label=band.label,
            range_text=_band_range_text(band, row.unit),
            width_pct=round(w, 2),
            tone="abnormal" if band.is_abnormal else "normal",
        )
        for band, w in zip(bands, widths, strict=True)
    )

    details: list[tuple[str, str]] = []
    method = getattr(test_obj, "method", None)
    specimen = getattr(test_obj, "specimen_type", None)
    if method:
        details.append(("Method", str(method)))
    if specimen:
        details.append(("Specimen", str(specimen)))
    if row.reference:
        details.append(("Reference range", row.reference))
    if previous:
        prev = previous[0]
        details.append(
            (
                "Previous result",
                f"{prev.value} {row.unit}".strip() + f" on {fmt_date(prev.collected)}",
            )
        )
        prev_num = _parse_decimal(prev.value)
        if prev_num is not None:
            delta = value - prev_num
            sign = "+" if delta >= 0 else "−"
            details.append(
                (
                    "Change since previous",
                    f"{sign}{_fmt_num(abs(delta))} {row.unit}".strip(),
                )
            )

    return HeroBlock(
        test_name=row.test_name,
        department=department,
        value=row.value,
        unit=row.unit,
        category=matched.label if matched is not None else "",
        category_is_abnormal=bool(matched is not None and matched.is_abnormal),
        bands=scale_bands,
        marker_pct=round(min(max(marker_pct, 1.0), 99.0), 2),
        marker_align="right" if min(max(marker_pct, 1.0), 99.0) > 78.0 else "left",
        interpretation=str(getattr(test_obj, "interpretation_template", "") or ""),
        urdu_summary=str(getattr(test_obj, "urdu_summary_template", "") or ""),
        details=tuple(details),
    )


# --------------------------------------------------------------------------
# Main assembly
# --------------------------------------------------------------------------


def build_report_context(
    report: Report,
    version: int,
    *,
    finalised_at: datetime | None = None,
    releasing: bool = False,
) -> ReportContext:
    """
    Assemble the render context for one report version.

    KAN-155 / LAB-30: the version being built does NOT need to exist yet —
    the generate_pdf task builds the context BEFORE inserting the
    report_version row (upload-then-insert, §10). A draft report builds fine
    (the chip then reads PRELIMINARY REPORT); only a void report is refused.

    ``releasing=True`` is the generate_pdf task saying this build becomes the
    released version. The row is still ``draft`` at that moment, but RP-2 makes
    version 1 the final report, so it must not print PRELIMINARY.

    Raises ValueError for a void report (T-34: a failed generation leaves no
    report_version row and the report stays draft).
    """
    from django.utils import timezone

    from apps.results.models import CriticalNotification, Result, ResultApproval
    from apps.samples.models import SampleEvent, SampleTest

    if report.status == "void":
        raise ValueError(f"Report {report.id} is void; refusing to render.")
    finalised_at = finalised_at or timezone.now()

    sample = report.sample
    invoice = sample.invoice
    patient = invoice.patient
    branch = sample.branch

    # --- Tenant branding (settings registry; empty setting = element absent)
    from apps.platform.settings_accessor import get_setting

    lab_name = get_setting("brand_display_name")
    lead, descriptor = _split_lab_name(lab_name)
    accent = get_setting("brand_accent_colour")
    lab = LabInfo(
        name=lab_name,
        name_lead=lead,
        name_descriptor=descriptor,
        mark=_initials(lab_name),
        urdu_name=get_setting("brand_urdu_name"),
        branch_name=branch.name,
        branch_address=branch.address or "",
        uan=get_setting("brand_uan") or (branch.phone or ""),
        whatsapp=get_setting("brand_whatsapp"),
        website=get_setting("brand_website"),
        logo_url=get_setting("brand_logo_url"),
        accent=accent,
        accent_dark=_accent_dark(accent),
    )

    # --- One report state -> one status chip (no contradictions)
    if report.status == "draft" and not releasing:
        status = "preliminary"
    elif report.status == "amended" or version > 1:
        status = "amended"
    else:
        status = "final"

    received_event = (
        SampleEvent.objects.filter(sample=sample, event="RECEIVED")
        .order_by("created_at")
        .first()
    )

    # Approved/amended results for this sample (withdrawn/rejected rows are
    # excluded; the live set is status in {approved, amended}).
    results = list(
        Result.objects.filter(sample=sample, status__in=["approved", "amended"])
        .select_related("test", "supersedes")
        .order_by("created_at")
    )

    approvals = list(
        ResultApproval.objects.filter(result__sample=sample, decision="approved")
        .select_related("pathologist", "result")
        .order_by("created_at")
    )

    # --- Rows with panel/department grouping (batched lookups — no N+1)
    test_ids = [r.test_id for r in results]
    dob = patient.date_of_birth
    collected_local = sample.collected_at.astimezone(KARACHI)
    age_days = (collected_local.date() - dob).days if dob else None
    ranges = _build_range_lookup(
        test_ids,
        collected_local.date(),
        patient.sex,
        age_days,
        released_on=finalised_at.astimezone(KARACHI).date(),
    )
    panels = _build_panel_lookup(test_ids, invoice)
    previous = _build_previous_lookup(
        patient.id, test_ids, sample.collected_at, sample.id
    )

    notifications = CriticalNotification.objects.filter(result__in=results).order_by(
        "created_at"
    )
    notif_by_result: dict[UUID, CriticalNotification] = {}
    for _notif in notifications:
        notif_by_result[_notif.result_id] = _notif  # keep the latest

    rows: list[ResultRow] = []
    row_meta: list[tuple[str | None, str | None, UUID]] = []  # dept, panel, test_id
    remarks_notes: list[str] = []
    critical_notes: list[CriticalNote] = []
    specimen_types: set[str] = set()
    methods: set[str] = set()
    for r in results:
        rng = ranges[r.test_id]
        state = _result_state(r.flag, r.value)
        unit = _fmt_unit(r.unit or (r.test.unit or ""))
        # Qualitative rows never print a numeric interval — the reference
        # column would carry assay text the model does not have (gap), and
        # degenerate seeded ranges (e.g. 0 – 0) must not appear.
        ref_text = "" if state in {"positive", "negative"} else rng.text
        crit_direction = (
            _crit_direction(_parse_decimal(r.value), rng) if state == "critical" else ""
        )
        prev_vals = tuple(p.value for p in previous.get(r.test_id, []))
        old_value = ""
        if r.supersedes_id and r.supersedes is not None:
            prev_unit = _fmt_unit(r.supersedes.unit or unit)
            old_value = f"{r.supersedes.value} {prev_unit}".strip()
        rows.append(
            ResultRow(
                test_name=r.test.name,
                value=r.value,
                unit=unit,
                state=state,
                reference=ref_text,
                previous=prev_vals,
                old_value=old_value,
                crit_direction=crit_direction,
            )
        )
        row_meta.append((r.test.category or "", panels.get(r.test_id), r.test_id))
        if r.test.specimen_type:
            specimen_types.add(r.test.specimen_type)
        if r.test.method:
            methods.add(r.test.method)
        if state == "critical":
            notif = notif_by_result.get(r.id)
            value_text = f"{r.value} {unit}".strip()
            if notif is not None:
                critical_notes.append(
                    CriticalNote(
                        test_name=r.test.name,
                        value_text=value_text,
                        notified_name=notif.notified_name,
                        notified_at=fmt_dt(notif.notified_at),
                        read_back=notif.read_back,
                    )
                )
            else:
                critical_notes.append(
                    CriticalNote(
                        test_name=r.test.name,
                        value_text=value_text,
                        notified_name="",  # explicit "not yet recorded" state
                    )
                )
    # Approval notes and amendment reasons feed the remarks block; the
    # template never fabricates interpretation beyond that real text.
    seen_notes: set[str] = set()
    for ap in approvals:
        if ap.note and ap.note not in seen_notes:
            seen_notes.add(ap.note)
            remarks_notes.append(ap.note)
        if ap.range_override:
            note = "Reference range override applied by the reporting pathologist."
            if note not in seen_notes:
                seen_notes.add(note)
                remarks_notes.append(note)
    for r in results:
        if r.supersedes_id and r.amend_reason and r.amend_reason not in seen_notes:
            seen_notes.add(r.amend_reason)
            remarks_notes.append(f"Amendment note: {r.amend_reason}")

    # Pending tests only exist on a preliminary (draft) report.
    pending_rows: list[tuple[str, str | None, ResultRow]] = []
    if status == "preliminary":
        approved_test_ids = {r.test_id for r in results}
        ordered_sample_tests = list(
            SampleTest.objects.filter(sample=sample).select_related("test")
        )
        pending_ids = [
            st.test_id
            for st in ordered_sample_tests
            if st.test_id not in approved_test_ids
        ]
        # Resolve reference bands for pending tests as well (same rule).
        for rng_tid, rng_val in _build_range_lookup(
            pending_ids,
            collected_local.date(),
            patient.sex,
            age_days,
            released_on=finalised_at.astimezone(KARACHI).date(),
        ).items():
            ranges.setdefault(rng_tid, rng_val)
        for st in ordered_sample_tests:
            if st.test_id in approved_test_ids:
                continue
            pending_rows.append(
                (
                    st.test.category or "",
                    panels.get(st.test_id),
                    ResultRow(
                        test_name=st.test.name,
                        value="",
                        unit=_fmt_unit(st.test.unit or ""),
                        state="pending",
                        reference=ranges.get(st.test_id, _Range("", None, None)).text,
                    ),
                )
            )

    # --- Department blocks (first-seen order), panel bands inside
    has_abnormal = any(
        row.state in {"high", "low", "critical", "positive"} for row in rows
    )

    dept_order: list[str] = []
    dept_rows: dict[str, list[tuple[int, str | None, ResultRow]]] = {}
    for i, row in enumerate(rows):
        dept_key = _dept_title(row_meta[i][0] or "")
        if dept_key not in dept_order:
            dept_order.append(dept_key)
        dept_rows.setdefault(dept_key, []).append((i, row_meta[i][1], row))
    for category, panel_name, row in pending_rows:
        dept_key = _dept_title(category or "")
        if dept_key not in dept_order:
            dept_order.append(dept_key)
        dept_rows.setdefault(dept_key, []).append((-1, panel_name, row))

    # Previous-column keys per department: max 2 dated columns, newest first.
    prev_by_testid = {tid: ps for tid, ps in previous.items()}

    def _dept_prev_date_keys(
        dept_items: list[tuple[int, str | None, ResultRow]],
    ) -> list[date]:
        return sorted(
            {
                p.collected
                for (i, _, _row) in dept_items
                if i >= 0
                for p in prev_by_testid.get(row_meta[i][2], [])
            },
            reverse=True,
        )[:2]

    departments: list[DepartmentBlock] = []
    for dept_key in dept_order:
        items = dept_rows[dept_key]
        prev_date_keys = _dept_prev_date_keys(items)
        prev_dates = tuple(_fmt_prev_label(d) for d in prev_date_keys)

        # Align each row's previous values to the block's column dates.
        aligned_rows: list[ResultRow] = []
        for i, _panel_name, row in items:
            if i >= 0:
                tlist = prev_by_testid.get(row_meta[i][2], [])
                aligned_vals = []
                for d in prev_date_keys:
                    match = next((p for p in tlist if p.collected == d), None)
                    aligned_vals.append(match.value if match else "—")
            else:
                aligned_vals = [""] * len(prev_date_keys)
            aligned_rows.append(
                ResultRow(
                    test_name=row.test_name,
                    value=row.value,
                    unit=row.unit,
                    state=row.state,
                    reference=row.reference,
                    previous=tuple(aligned_vals),
                    old_value=row.old_value,
                    crit_direction=row.crit_direction,
                )
            )

        # Panel bands in first-seen order within the department.
        panel_order: list[str | None] = []
        panel_rows: dict[str | None, list[ResultRow]] = {}
        for (_i, panel_name, _row), aligned_row in zip(
            items, aligned_rows, strict=True
        ):
            if panel_name not in panel_order:
                panel_order.append(panel_name)
            panel_rows.setdefault(panel_name, []).append(aligned_row)
        groups = tuple(
            ResultGroup(
                band="" if panel_name is None else str(panel_name),
                rows=tuple(panel_rows[panel_name]),
            )
            for panel_name in panel_order
        )

        block_states = {r.state for r in aligned_rows}
        show_flag = any(
            s in {"normal", "high", "low", "critical", "pending"} for s in block_states
        )
        # Blank columns must never print: the Reference Range column drops
        # when no row in the table carries a range (e.g. qualitative tables).
        show_ref = any(r.reference for r in aligned_rows)
        note = ""
        if (
            methods
            and len(methods) == 1
            and all(row_meta[i][0] for (i, _, _) in items if i >= 0)
        ):
            note = f"Method: {next(iter(methods))}"
        if not note:
            note = f"Reporting time: {fmt_dt(finalised_at)}"
        if status == "amended":
            note = f"Amended reporting time: {fmt_dt(finalised_at)}"

        panel_title = ""
        panel_subtitle = ""
        named = [p for p in panel_order if p]
        if named and not any(p is None for p in panel_order):
            if len(named) == 1:
                # Single panel ordered: print the panel TITLE under the
                # department heading and drop the redundant same-name band.
                panel_title = str(named[0])
                groups = tuple(ResultGroup(band="", rows=g.rows) for g in groups)
            panel_subtitle = "full panel reissued" if status == "amended" else ""

        departments.append(
            DepartmentBlock(
                title=dept_key,
                note=note,
                panel_title=panel_title,
                panel_subtitle=panel_subtitle,
                prev_dates=prev_dates,
                show_flag_col=show_flag,
                show_ref_col=show_ref,
                col_count=3
                + (1 if show_flag else 0)
                + (1 if show_ref else 0)
                + len(prev_dates),
                groups=groups,
            )
        )

    # --- Hero (single test) only from catalog bands; else table fallback
    hero: HeroBlock | None = None
    urdu_summary = ""
    if status != "preliminary" and len(rows) == 1:
        from apps.catalog.models import TestCategoryBand

        single_test_id = row_meta[0][2]
        bands = list(
            TestCategoryBand.objects.filter(test_id=single_test_id).order_by(
                "position", "created_at"
            )
        )
        if len(bands) >= 2:
            from apps.catalog.models import Test

            test_obj = Test.objects.get(pk=single_test_id)
            # Align the single row to its own prev list for the details grid.
            hero = _build_hero(
                rows[0],
                test_obj,
                bands,
                prev_by_testid.get(single_test_id, []),
                _dept_title(row_meta[0][0] or ""),
            )
            if hero is not None:
                departments = []
                urdu_summary = hero.urdu_summary

    # --- Remarks
    remarks: list[RemarkBlock] = []
    remark_parts = list(remarks_notes)
    if has_abnormal and not any("correlate" in n.lower() for n in remark_parts):
        remark_parts.append("Please correlate with the clinical picture.")
    if remark_parts:
        remarks.append(RemarkBlock(heading="Remarks", text=" ".join(remark_parts)))

    # --- Verifier: the actual approver, never a roster. For amended
    # versions the issue timestamp of THIS version (report.finalised_at,
    # a lifecycle record) is what "Amended & verified" must print — never
    # PDF generation time and never the superseded release stamp.
    verifier: Verifier | None = None
    if approvals:
        from apps.accounts.role_config import role_label

        last_ap = approvals[-1]
        approver = last_ap.pathologist
        verified_at = finalised_at if status == "amended" else last_ap.created_at
        verifier = Verifier(
            name=(approver.display_name or "").strip() or approver.email,
            role=role_label(approver.role),
            verified_at=fmt_dt(verified_at),
        )

    # --- Amended banner (what changed; no version-history on the face)
    amended: AmendedBanner | None = None
    if status == "amended":
        changes = tuple(
            AmendedChange(
                test_name=row.test_name,
                old_value=row.old_value,
                new_value=f"{row.value} {row.unit}".strip(),
            )
            for row in rows
            if row.old_value
        )
        replaced = (
            report.versions.filter(version=max(version - 1, 1))
            .order_by("-created_at")
            .first()
        )
        issued_at = fmt_dt(
            replaced.created_at if replaced is not None else report.finalised_at
        )
        informed_at = ""
        for cn in critical_notes:
            if cn.notified_at:
                informed_at = cn.notified_at
                break
        amended = AmendedBanner(
            changes=changes,
            replaces_issued_at=issued_at,
            clinician_informed_at=informed_at,
        )

    # --- QR: the existing public verification URL (§9.3 one mechanism).
    # Real tokens are argon2-hashed at rest, so the QR embeds a freshly
    # minted patient link — the same mint delivery uses — only for a
    # released (final/amended) report; a preliminary PDF prints no QR.
    qr_data_uri = ""
    verify_url = ""
    access_token_id = None
    if status in {"final", "amended"}:
        from django.urls import reverse

        from apps.reports.services import _mint_access_token_core
        from apps.reports.tasks import _patient_link_base

        token_row, plain = _mint_access_token_core(report)
        access_token_id = token_row.id
        path = reverse("report-access", kwargs={"token": plain})
        from django.db import connection

        schema_name = getattr(connection, "schema_name", "")
        base, _lab_name = _patient_link_base(schema_name) if schema_name else ("", "")
        verify_url = f"{base}{path}" if base else path
        qr_data_uri = make_qr_data_uri(verify_url)

    patient_info = PatientInfo(
        name=patient.name,
        mrn=patient.mrn,
        age_display=format_age(dob, collected_local.date()),
        sex=patient.get_sex_display(),
        # Age OR DOB — never both, never ISO: DOB prints only when age is
        # unknown, in DD-MMM-YYYY.
        dob_display=""
        if dob is None or format_age(dob, collected_local.date())
        else fmt_date(dob),
        referred_by=(
            invoice.referral_partner.name
            if invoice.referral_partner is not None
            else "Walk-in"
        ),
        branch=branch.name,
        specimen=next(iter(specimen_types)) if len(specimen_types) == 1 else "",
        collected=fmt_dt(sample.collected_at),
        reported=fmt_dt(finalised_at),
        reported_label="Amended" if status == "amended" else "Reported",
    )

    def _time_only(dt: datetime | None) -> str:
        return dt.astimezone(KARACHI).strftime("%H:%M") if dt else ""

    legs: list[tuple[str, str]] = []
    if sample.collected_at is not None:
        legs.append(("Collected", _time_only(sample.collected_at)))
    if received_event is not None:
        legs.append(("Received in lab", _time_only(received_event.created_at)))
    if approvals:
        # Verified leg = the ORIGINAL release verification (approvals on
        # results that were not superseded); the amendment itself is the
        # Amended leg below. Never the PDF generation time.
        if status == "amended":
            original_aps = [
                ap
                for ap in approvals
                if getattr(ap.result, "supersedes_id", None) is None
            ]
            ver_ap = original_aps[-1] if original_aps else approvals[0]
        else:
            ver_ap = approvals[-1]
        legs.append(("Verified", _time_only(ver_ap.created_at)))
    legs.append(
        ("Reported" if status != "amended" else "Amended", _time_only(finalised_at))
    )

    turnaround = _fmt_turnaround(
        sample.collected_at.astimezone(KARACHI), finalised_at.astimezone(KARACHI)
    )
    timeline = Timeline(legs=tuple(legs), turnaround=turnaround)

    return ReportContext(
        lab=lab,
        report_no=sample.accession_id,
        status=status,
        access_token_id=access_token_id,
        patient=patient_info,
        timeline=timeline,
        departments=tuple(departments),
        hero=hero,
        remarks=tuple(remarks),
        critical_notes=tuple(critical_notes),
        verifier=verifier,
        amended=amended,
        urdu_summary=urdu_summary,
        qr_data_uri=qr_data_uri,
        verify_url=verify_url,
        printed_at=fmt_dt(timezone.now()),
    )


# Re-exported for scripts/tests that referenced the previous helper name.
_fmt_dt = fmt_dt
