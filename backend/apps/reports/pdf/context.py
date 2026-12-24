"""
Locked patient-report design (2026-12-05 implementation pack): plain-data
report context.

The render boundary stays pure: render_report_pdf() takes a ReportContext,
never Django models. Every field here is real data assembled by builder.py
from tenant settings and ORM rows; fields the data model does not carry yet
(Urdu lab name settings aside) render only when non-empty and are cleanly
absent otherwise — the template never prints blank fields and the builder
never invents values.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass, field


@dataclass(frozen=True)
class LabInfo:
    """Tenant branding — the lab leads, LabFlow is only the footer credit."""

    name: str  # full display name, e.g. "Ahad Diagnostic Laboratory"
    name_lead: str = ""  # bold hero word, e.g. "Ahad"
    name_descriptor: str = ""  # lighter remainder, e.g. "Diagnostic Laboratory"
    mark: str = ""  # initials for the logo box when no logo image is set
    urdu_name: str = ""  # optional one-line Nastaliq name (brand_urdu_name)
    branch_name: str = ""
    branch_address: str = ""
    uan: str = ""  # brand_uan, falling back to the branch phone
    whatsapp: str = ""  # brand_whatsapp
    website: str = ""  # brand_website (host, no scheme)
    logo_url: str = ""  # brand_logo_url (https or data URI); "" = letter mark
    accent: str = "#0c5b4c"  # validated against clashing with abnormal red
    accent_dark: str = "#083f34"  # derived darker accent for table headers


@dataclass(frozen=True)
class PatientInfo:
    """Compact patient strip. Never CNIC, never the full phone number, never the
    referral partner: every role can open the PDF (Doc 05 RM-8)."""

    name: str
    mrn: str
    age_display: str = ""  # "39 years" | "8 months" | "12 days"; "" if unknown
    sex: str = ""  # "Male" | "Female" | "" if unknown
    dob_display: str = ""  # "12-Apr-1988" — only ever set when age is unknown
    branch: str = ""
    specimen: str = ""  # from Test.specimen_type when the catalog carries it
    collected: str = ""  # "05-Dec-2026, 09:14"
    reported: str = ""  # full datetime; label switches Reported/Amended
    reported_label: str = "Reported"


@dataclass(frozen=True)
class Timeline:
    """One collected → received → verified → reported line.

    `legs` are (label, "HH:MM") pairs for the stages that actually have
    data — a missing stage is absent, never blank.
    """

    legs: tuple[tuple[str, str], ...] = ()
    turnaround: str = ""  # "5 h 18 min"; "" hides the right-hand note


@dataclass(frozen=True)
class ResultRow:
    """One analyte line. `state` drives the whole flag system:

    normal    black bold result, empty flag cell
    high      red bold result + ▲ H
    low       red bold result + ▼ L
    critical  red-tinted row + left bar + CRITICAL tag + direction flag
              (▲ H / ▼ L per prototype) + footnote
    positive  qualitative boxed red (Positive/Reactive/Detected)
    negative  qualitative green bold (Negative/Non-Reactive/Not Detected)
    pending   preliminary report, result not yet released
    """

    test_name: str
    value: str  # exactly as entered — the template must never reformat
    unit: str = ""  # display unit (superscripts formatted; stored value never changes)
    state: str = "normal"
    reference: str = ""  # the patient's applicable band only (no unit)
    previous: tuple[str, ...] = ()  # aligned with the block's prev_dates
    old_value: str = ""  # amended: struck-through superseded value + unit
    crit_direction: str = ""  # critical rows only: "high" | "low" -> ▲ H / ▼ L


@dataclass(frozen=True)
class ResultGroup:
    """A small-caps group band inside one results table (e.g. panel name)."""

    band: str  # "" = rows print directly under the table header
    rows: tuple[ResultRow, ...] = ()


@dataclass(frozen=True)
class DepartmentBlock:
    """Department title + panel + its results table (prototype p.2/p.3)."""

    title: str  # "Department of Haematology"
    note: str = ""  # right-aligned: reporting time / method line
    panel_title: str = ""  # "Complete Blood Count (CBC)"
    panel_subtitle: str = ""  # e.g. "with ESR"; "" = none
    prev_dates: tuple[str, ...] = ()  # max 2, e.g. ("28-Nov",); "" = no column
    show_flag_col: bool = True  # qualitative-only tables drop the flag column
    show_ref_col: bool = True  # tables whose every row lacks a range drop it
    col_count: int = 6  # printed columns (for group-band colspan)
    groups: tuple[ResultGroup, ...] = ()


@dataclass(frozen=True)
class ScaleBand:
    """One tier of the hero interpretation scale (from TestCategoryBand)."""

    label: str  # "Negative"
    range_text: str  # "< 7 U/mL"
    width_pct: float  # share of the bar; bands sum to 100
    tone: str = "normal"  # "normal" | "watch" | "abnormal"


@dataclass(frozen=True)
class HeroBlock:
    """Single-test hero layout (prototype p.4). Builder emits it only when
    exactly one result is present AND the test has approved category bands;
    otherwise the report falls back to the normal table layout."""

    test_name: str
    department: str = ""  # printed department band for the hero page
    qualifier: str = ""  # e.g. "IgG antibody"
    value: str = ""
    unit: str = ""
    category: str = ""  # matched band label, e.g. "Positive"
    category_is_abnormal: bool = False
    bands: tuple[ScaleBand, ...] = ()
    marker_pct: float = 0.0  # position of the value along the scale bar
    marker_align: str = "left"  # "right" near the bar's right edge so the
    #   value label never clips behind the category chip
    interpretation: str = ""  # Test.interpretation_template; "" = block absent
    urdu_summary: str = ""  # approved Test.urdu_summary_template; "" = absent
    details: tuple[tuple[str, str], ...] = ()  # method/specimen/prev grid


@dataclass(frozen=True)
class RemarkBlock:
    heading: str  # "Remarks" | "Interpretation" | "Notes for the referring clinician"
    text: str


@dataclass(frozen=True)
class CriticalNote:
    """Critical-value footnote under the results table. notified_name/when
    come from CriticalNotification; when no notification is recorded the
    footnote says so explicitly — never a silently absent state."""

    test_name: str
    value_text: str  # "42 x10^9/L"
    notified_name: str = ""
    notified_at: str = ""
    read_back: bool = False


@dataclass(frozen=True)
class Verifier:
    """The actual approver — never a hardcoded name, role or email."""

    name: str
    role: str = ""  # staff role label, e.g. "Pathologist"
    qualification: str = ""  # not in the model yet; "" = line absent
    registration_no: str = ""  # not in the model yet; "" = segment absent
    verified_at: str = ""  # "05-Dec-2026, 14:28"


@dataclass(frozen=True)
class AmendedChange:
    test_name: str
    old_value: str  # rendered struck-through
    new_value: str


@dataclass(frozen=True)
class AmendedBanner:
    """Compact what-changed banner (prototype p.5). No version-history and
    no distribution/audit table ever print on the report face."""

    changes: tuple[AmendedChange, ...] = ()
    replaces_issued_at: str = ""  # when the superseded version was issued
    clinician_informed_at: str = ""  # from real notification data or ""


@dataclass(frozen=True)
class ReportContext:
    lab: LabInfo
    report_no: str  # accession number, e.g. "AHD2026120010"
    status: str = "final"  # "final" | "preliminary" | "amended" — one state
    patient: PatientInfo = field(default_factory=lambda: PatientInfo("", ""))
    timeline: Timeline = field(default_factory=Timeline)
    departments: tuple[DepartmentBlock, ...] = ()
    hero: HeroBlock | None = None
    remarks: tuple[RemarkBlock, ...] = ()
    critical_notes: tuple[CriticalNote, ...] = ()
    verifier: Verifier | None = None
    amended: AmendedBanner | None = None
    # Row id of the patient link inside the QR (never the token itself), so the
    # caller can audit it, or revoke it when the PDF is not released.
    access_token_id: uuid.UUID | None = None
    urdu_summary: str = ""  # easy-Urdu patient summary when an approved
    #   template exists for the (single) test; hero.urdu_summary mirrors it.
    qr_data_uri: str = ""
    verify_url: str = ""  # absolute public verification URL when known
    printed_at: str = ""  # "05-Dec-2026, 14:35" — footer "Printed <datetime>"

    @property
    def status_chip(self) -> str:
        return {
            "final": "FINAL REPORT",
            "preliminary": "PRELIMINARY REPORT",
            "amended": "AMENDED REPORT",
        }[self.status]
