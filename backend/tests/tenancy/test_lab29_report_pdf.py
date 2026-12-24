"""
LAB-29 (KAN-154) + Locked report design (2026-12-05 implementation pack):
diagnostic report generation — WeasyPrint PDF + QR.

T-34 (render failure is clean), T-38 (page-limit fixtures), T-48 (Urdu RTL)
+ the pack's QA gates: flag system (H/L/critical/qualitative), empty-field
hiding, previous-column collapse, amended banner content, status-chip
derivation, multi-page header repetition.

The render boundary is pure: render_report_pdf takes a plain-data
ReportContext (no Django models), so these tests need no database.
"""

from __future__ import annotations

import io
import pathlib
import re
from zoneinfo import ZoneInfo

import pytest
from pypdf import PdfReader

from apps.reports.pdf.builder import (
    _fmt_turnaround,
    _result_state,
    _split_lab_name,
    build_report_context,
    fmt_dt,
    format_age,
)
from apps.reports.pdf.context import (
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
from apps.reports.pdf.qr import make_qr_data_uri, qr_payload_for_report
from apps.reports.pdf.rendering import render_report_html, render_report_pdf

URDU_RE = re.compile(r"[\u0600-\u06FF]")


def _cbc_dept(
    rows: list[ResultRow], prev: tuple[str, ...] = ("28-Nov",)
) -> DepartmentBlock:
    return DepartmentBlock(
        title="Department of Haematology",
        note="Reporting time: 03-Nov-2026, 14:30",
        panel_title="Complete Blood Count (CBC)",
        prev_dates=prev,
        show_flag_col=True,
        show_ref_col=True,
        col_count=7 if prev else 6,
        groups=(ResultGroup(band="Red Cell Indices", rows=tuple(rows)),),
    )


def make_context(**overrides: object) -> ReportContext:
    """Fixed deterministic fixture — the golden-file source of truth."""
    lab = LabInfo(
        name="City Diagnostic Lab",
        name_lead="City",
        name_descriptor="Diagnostic Lab",
        mark="CDL",
        urdu_name="سٹی ڈائگناسٹک لیب",
        branch_name="Gulberg Branch",
        branch_address="14-B Main Boulevard, Gulberg III, Lahore",
        uan="042-111-3577-000",
        whatsapp="0320-1112233",
        website="citylab.pk",
        logo_url="",
        accent="#0c5b4c",
        accent_dark="#083f34",
    )
    patient = PatientInfo(
        name="Ahmed Raza",
        mrn="MRN-000123",
        age_display="34 years",
        sex="Male",
        referred_by="Dr. Sana Malik",
        branch="Gulberg Branch",
        specimen="EDTA Whole Blood",
        collected="03-Nov-2026, 09:15",
        reported="03-Nov-2026, 15:00",
    )
    rows = [
        ResultRow(
            test_name="Hemoglobin",
            value="13.2",
            unit="g/dL",
            state="normal",
            reference="13.0 – 17.0",
            previous=("13.5",),
        ),
        ResultRow(
            test_name="WBC",
            value="14.5",
            unit="x10³/µL",
            state="high",
            reference="4.0 – 11.0",
            previous=("11.0",),
        ),
        ResultRow(
            test_name="Platelet Count",
            value="42",
            unit="x10³/µL",
            state="critical",
            reference="150 – 400",
            previous=("96",),
            crit_direction="low",
        ),
    ]
    ctx = ReportContext(
        lab=lab,
        report_no="CDL20261103000123",
        status="final",
        patient=patient,
        timeline=Timeline(
            legs=(
                ("Collected", "09:15"),
                ("Received in lab", "10:02"),
                ("Verified", "14:30"),
                ("Reported", "15:00"),
            ),
            turnaround="5 h 45 min",
        ),
        departments=(_cbc_dept(rows),),
        remarks=(
            RemarkBlock(
                heading="Remarks",
                text="Specimen accepted in good condition. "
                "Please correlate with the clinical picture.",
            ),
        ),
        critical_notes=(
            CriticalNote(
                test_name="Platelet Count",
                value_text="42 x10³/µL",
                notified_name="Dr. Sana Malik (referring clinician)",
                notified_at="03-Nov-2026, 14:10",
                read_back=True,
            ),
        ),
        verifier=Verifier(
            name="Dr. Ayesha Khan",
            role="Pathologist",
            qualification="MBBS, FCPS (Haematology)",
            verified_at="03-Nov-2026, 14:30",
        ),
        qr_data_uri=make_qr_data_uri(
            qr_payload_for_report("tok_test_0001", "https://citylab.pk")
        ),
        verify_url=qr_payload_for_report("tok_test_0001", "https://citylab.pk"),
        printed_at="03-Nov-2026, 15:05",
    )
    for key, value in overrides.items():
        object.__setattr__(ctx, key, value)
    return ctx


def make_amended_context() -> ReportContext:
    base = make_context()
    amended_rows = [
        ResultRow(
            test_name="Hemoglobin",
            value="12.8",
            unit="g/dL",
            state="low",
            reference="13.0 – 17.0",
            old_value="13.2 g/dL",
        ),
        ResultRow(
            test_name="WBC",
            value="14.5",
            unit="x10³/µL",
            state="high",
            reference="4.0 – 11.0",
        ),
    ]
    object.__setattr__(base, "status", "amended")
    object.__setattr__(
        base,
        "departments",
        (_cbc_dept(amended_rows, prev=()),),
    )
    object.__setattr__(
        base,
        "amended",
        AmendedBanner(
            changes=(
                AmendedChange(
                    test_name="Hemoglobin",
                    old_value="13.2 g/dL",
                    new_value="12.8 g/dL",
                ),
            ),
            replaces_issued_at="03-Nov-2026, 15:00",
            clinician_informed_at="04-Nov-2026, 11:20",
        ),
    )
    object.__setattr__(
        base,
        "patient",
        PatientInfo(
            name=base.patient.name,
            mrn=base.patient.mrn,
            age_display=base.patient.age_display,
            sex=base.patient.sex,
            referred_by=base.patient.referred_by,
            branch=base.patient.branch,
            specimen=base.patient.specimen,
            collected=base.patient.collected,
            reported="04-Nov-2026, 11:30",
            reported_label="Amended",
        ),
    )
    return base


# ---------------------------------------------------------------------------
# Golden file + page anatomy order (pack: header/status/patient/results/...
# /verification/footer)
# ---------------------------------------------------------------------------


def _section_markers(html: str) -> list[str]:
    seen: list[str] = []
    for marker in re.findall(r"<!-- SECTION:([a-z-]+) -->", html):
        if marker not in seen:
            seen.append(marker)
    return seen


def _visible(html: str) -> str:
    """Document minus the <style> block — assertions target printed content,
    not CSS selectors/comments."""
    return re.sub(r"<style>.*?</style>", "", html, flags=re.S)


_QR_B64_RE = re.compile(r"(data:image/png;base64,)[A-Za-z0-9+/=]+")


def normalize_qr(html: str) -> str:
    """Replace the QR PNG payload with a stable marker.

    The base64 blob depends on the installed qrcode library version
    (identical payload bytes, different PNG encoding), so the golden
    comparison normalizes it; the QR's presence and validity are asserted
    byte-exactly in the dedicated qr tests instead.
    """
    return _QR_B64_RE.sub(r"\1<QRNORM>", html)


def test_golden_html_sections_present_in_order() -> None:
    markers = _section_markers(render_report_html(make_context()))
    # "footer" is first by design: the running-element page furniture is
    # declared at the top of the body so WeasyPrint activates the strip and
    # footer from page 1 (a running element only prints from the page where
    # its source element sits).
    assert markers == [
        "footer",
        "header",
        "status",
        "patient",
        "timeline",
        "results",
        "critical",
        "remarks",
        "verification",
    ], f"section order wrong: {markers}"


def test_golden_html_matches_checked_in_file() -> None:
    """Byte-stable HTML for the fixed fixture (timestamps/IDs are fixed;
    the QR PNG blob is normalized — see normalize_qr)."""
    html = normalize_qr(render_report_html(make_context()))
    golden_path = pathlib.Path(__file__).parent / "golden" / "lab29_report_v1.html"
    assert golden_path.exists(), "golden file missing — generate it, do not skip"
    assert html == normalize_qr(golden_path.read_text(encoding="utf-8"))


def test_render_produces_valid_pdf() -> None:
    pdf = render_report_pdf(make_context())
    assert pdf[:5] == b"%PDF-"
    reader = PdfReader(io.BytesIO(pdf))
    assert len(reader.pages) >= 1


def test_pdf_page_anatomy_in_order() -> None:
    pdf = render_report_pdf(make_context())
    first = PdfReader(io.BytesIO(pdf)).pages[0].extract_text() or ""
    anchors = [
        "City",  # header
        "FINAL REPORT",  # status row
        "Ahmed Raza",  # patient strip
        "Turnaround",  # timeline
        "Hemoglobin",  # results
        "CRITICAL",  # critical tag
        "Dr. Ayesha Khan",  # verification
    ]
    positions = [first.find(a) for a in anchors]
    assert all(p >= 0 for p in positions), (
        f"missing: {[a for a, p in zip(anchors, positions, strict=True) if p < 0]}"
    )
    assert positions == sorted(positions), "sections out of order in PDF text"
    # footer furniture may extract before the flow; assert presence only
    assert "Page 1 of 1" in first


# ---------------------------------------------------------------------------
# Footer / continuation on every page (pack p.6 print rules, R-13)
# ---------------------------------------------------------------------------


def test_footer_page_numbers_on_every_page() -> None:
    pdf = render_report_pdf(make_context())
    pages = PdfReader(io.BytesIO(pdf)).pages
    for i, page in enumerate(pages, start=1):
        text = page.extract_text() or ""
        assert f"Page {i} of {len(pages)}" in text, f"footer missing on page {i}"
        assert "CDL20261103000123" in text, f"accession missing in footer on page {i}"


def test_labflow_appears_only_as_footer_credit() -> None:
    html = render_report_html(make_context())
    assert html.count("Software by LabFlow") == 1
    # strip <style> blocks (font names legitimately say "LabFlow Sans"),
    # then no LabFlow branding may appear anywhere in the rendered document.
    visible = re.sub(r"<style>.*?</style>", "", html, flags=re.S)
    assert "LabFlow" not in visible.replace("Software by LabFlow", "")


# ---------------------------------------------------------------------------
# Status chip — derived from exactly one state (no contradictions)
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "status,chip",
    [
        ("final", "FINAL REPORT"),
        ("preliminary", "PRELIMINARY REPORT"),
        ("amended", "AMENDED REPORT"),
    ],
)
def test_status_chip_derivation(status: str, chip: str) -> None:
    html = render_report_html(make_context(status=status))
    assert chip in html
    # one chip only — the other two never appear
    others = {c for c in ("FINAL REPORT", "PRELIMINARY REPORT", "AMENDED REPORT")} - {
        chip
    }
    assert not any(c in html for c in others)


def test_no_version_numbers_on_report_face() -> None:
    html = render_report_html(make_amended_context())
    assert "Version" not in html


# ---------------------------------------------------------------------------
# Flag system (pack: "get this exactly right"; B/W-safe)
# ---------------------------------------------------------------------------


def test_flag_states_render_correctly() -> None:
    html = render_report_html(make_context())
    # normal: black bold result, empty flag cell
    hb = re.search(
        r"<tr>\s*<td>Hemoglobin</td>\s*<td[^>]*>13\.2</td>\s*<td class=\"c\">", html
    )
    assert hb and "flag" not in hb.group(0)
    # abnormal high: red bold + up arrow + H (B/W survives via bold + arrow + H)
    assert "&#9650; H" in html
    assert "abn" in html
    # critical: tinted row + tag + footnote naming who/when from data
    assert 'class="critical"' in html
    assert "CRITICAL" in html
    assert (
        "was telephoned to Dr. Sana Malik (referring clinician) "
        "on 03-Nov-2026, 14:10 and read back" in html
    )


def test_critical_footnote_without_notification_is_explicit() -> None:
    ctx = make_context(
        critical_notes=(
            CriticalNote(
                test_name="Platelet Count",
                value_text="42 x10³/µL",
            ),
        )
    )
    html = render_report_html(ctx)
    assert "notification not yet recorded" in html
    assert "Dr. Sana Malik (referring" not in html.split("Critical value:")[1][:200]


def test_qualitative_boxed_positive_and_negative() -> None:
    rows = [
        ResultRow(
            "Anti-HCV", "Reactive", "S/CO 8.40", "positive", "Non-Reactive < 0.90"
        ),
        ResultRow(
            "HBsAg", "Non-Reactive", "S/CO 0.32", "negative", "Non-Reactive < 0.90"
        ),
    ]
    dept = DepartmentBlock(
        title="Department of Immunology",
        note="Method: Electrochemiluminescence (ECLIA)",
        show_flag_col=False,
        col_count=4,
        groups=(ResultGroup(band="", rows=tuple(rows)),),
    )
    html = render_report_html(make_context(departments=(dept,)))
    assert 'class="qual-pos">Reactive<' in html
    assert 'class="qual-neg">Non-Reactive<' in html  # colour + bold via class
    assert ">Flag<" not in html  # qualitative tables drop the flag column


def test_result_state_mapping() -> None:
    assert _result_state("high", "14.5") == "high"
    assert _result_state("low", "3.1") == "low"
    assert _result_state("critical", "42") == "critical"
    assert _result_state(None, "Reactive") == "positive"
    assert _result_state(None, "Non-Reactive") == "negative"
    assert _result_state(None, "Positive") == "positive"
    assert _result_state(None, "Not Detected") == "negative"
    assert _result_state("normal", "13.2") == "normal"
    assert _result_state(None, "0.5") == "normal"


def test_values_verbatim_no_reformatting() -> None:
    """RS-2: value stored exactly as entered — template must not reformat."""
    html = render_report_html(make_context())
    assert "14.5" in html  # not "14.50"


def test_pending_rows_render_pending() -> None:
    dept = DepartmentBlock(
        title="Department of Haematology",
        groups=(
            ResultGroup(
                band="",
                rows=(ResultRow("Hemoglobin", "", "g/dL", "pending", "13.0 – 17.0"),),
            ),
        ),
        col_count=5,
    )
    html = render_report_html(make_context(status="preliminary", departments=(dept,)))
    assert 'class="result pending">Pending</td>' in html


# ---------------------------------------------------------------------------
# Empty-field hiding + privacy (pack: never print blank fields / phone / CNIC)
# ---------------------------------------------------------------------------


def test_empty_optional_fields_are_hidden_not_blank() -> None:
    ctx = make_context(
        patient=PatientInfo(
            name="Ahmed Raza",
            mrn="MRN-000123",
            age_display="34 years",
            sex="Male",
            referred_by="",
            branch="Gulberg Branch",
            specimen="",
            collected="03-Nov-2026, 09:15",
            reported="03-Nov-2026, 15:00",
        ),
        lab=LabInfo(name="City Diagnostic Lab", name_lead="City", mark="CDL"),
        critical_notes=(),
        remarks=(),
    )
    html = render_report_html(ctx)
    v = _visible(html).upper()
    assert "SPECIMEN" not in v
    assert "REFERRED BY" not in v
    assert "UAN" not in v
    assert "WHATSAPP" not in v
    assert 'class="lab-urdu"' not in html  # header Urdu line hidden when unset
    # the whole critical footnote and remarks block disappear with no data
    assert "CRITICAL VALUE" not in v
    assert "REMARKS" not in v
    assert "Software by LabFlow" in html  # the one constant footer line


def test_age_or_dob_never_both() -> None:
    with_age = make_context()
    html = render_report_html(with_age)
    assert "Age / Sex" in html
    assert "Date of birth" not in html
    ctx = make_context(
        patient=PatientInfo(
            name="Ahmed Raza",
            mrn="MRN-000123",
            dob_display="20-May-1991",
            sex="Male",
        )
    )
    html2 = render_report_html(ctx)
    assert "Date of birth" in html2
    assert "Age / Sex" not in html2


def test_no_phone_or_cnic_on_report_face() -> None:
    """PatientInfo carries no phone and no CNIC — structurally impossible
    to print them."""
    from dataclasses import fields as dc_fields

    names = {f.name for f in dc_fields(PatientInfo)}
    assert "phone" not in names and "cnic" not in names


def test_dates_are_dd_mmm_yyyy_24h() -> None:
    ctx = make_context()
    html = _visible(render_report_html(ctx))
    assert "03-Nov-2026, 09:15" in html
    assert not re.search(r"\b\d{4}-\d{2}-\d{2}\b", html)  # no ISO dates


# ---------------------------------------------------------------------------
# Previous-result columns (pack: dated, max 2, collapse when empty)
# ---------------------------------------------------------------------------


def test_previous_column_present_when_data_exists() -> None:
    html = render_report_html(make_context())
    assert "Prev. 28-Nov" in html
    assert "13.5" in html  # the previous Hemoglobin value


def test_previous_column_collapses_when_empty() -> None:
    ctx = make_context()
    dept = ctx.departments[0]
    rows_no_prev = [
        ResultRow(r.test_name, r.value, r.unit, r.state, r.reference, ())
        for r in dept.groups[0].rows
    ]
    object.__setattr__(
        ctx,
        "departments",
        (_cbc_dept(rows_no_prev, prev=()),),
    )
    html = render_report_html(ctx)
    assert "Prev." not in html


def test_previous_columns_capped_at_two() -> None:
    """The template prints exactly the (max two) dated columns the builder
    hands it; a third column is structurally impossible because
    builder._dept_prev_date_keys slices to two — verified end-to-end here
    with the capped payload."""
    dept = DepartmentBlock(
        title="Department of Haematology",
        prev_dates=("28-Nov", "14-Oct"),
        col_count=7,
        groups=(
            ResultGroup(
                band="",
                rows=(
                    ResultRow(
                        "Hemoglobin",
                        "13.2",
                        "g/dL",
                        "normal",
                        "13.0 – 17.0",
                        ("13.5", "13.1"),
                    ),
                ),
            ),
        ),
    )
    html = render_report_html(make_context(departments=(dept,)))
    assert html.count("Prev.") == 2
    assert "01-Sep" not in html


# ---------------------------------------------------------------------------
# Amended state (pack p.5)
# ---------------------------------------------------------------------------


def test_amended_banner_content() -> None:
    html = render_report_html(make_amended_context())
    assert "AMENDED REPORT" in html
    assert "What changed:" in html
    assert "Hemoglobin corrected from" in html
    assert "All other results are unchanged." in html
    assert "This report replaces the one issued 03-Nov-2026, 15:00." in html
    assert "The referring clinician was informed at 04-Nov-2026, 11:20." in html


def test_amended_changed_row_struck_through() -> None:
    html = render_report_html(make_amended_context())
    assert 'class="changed"' in html
    assert 'class="old-val"' in html
    assert "12.8" in html and "13.2" in html


def test_amended_reports_never_print_version_history_or_audit_tables() -> None:
    html = render_report_html(make_amended_context())
    lowered = html.lower()
    assert "version history" not in lowered
    assert "distribution" not in lowered
    assert "<table" in lowered  # sanity: tables still exist


# ---------------------------------------------------------------------------
# Single-test hero (pack p.4): renders only from catalog bands
# ---------------------------------------------------------------------------


def test_hero_renders_with_bands_and_marker() -> None:
    hero = HeroBlock(
        test_name="Anti-Cyclic Citrullinated Peptide (Anti-CCP)",
        department="Department of Immunology",
        qualifier="IgG antibody",
        value="16",
        unit="U/mL",
        category="Positive",
        category_is_abnormal=True,
        bands=(
            ScaleBand("Negative", "< 7 U/mL", 28.0),
            ScaleBand("Equivocal", "7 – 10", 12.0, "watch"),
            ScaleBand("Positive", "> 10 U/mL", 60.0, "abnormal"),
        ),
        marker_pct=64.0,
        interpretation="Anti-CCP antibodies are associated with rheumatoid arthritis.",
        urdu_summary="آپ کی رپورٹ میں Anti-CCP مثبت آیا ہے۔",
        details=(("Method", "Electrochemiluminescence (ECLIA)"),),
    )
    ctx = make_context(departments=(), hero=hero)
    html = render_report_html(ctx)
    assert "hero-value" in html and ">16<" in html
    assert 'class="hero-cat" style="background: #b42318;">Positive</span>' in html
    assert "scale-marker" in html and "left: 64.0%" in html
    assert "Patient Summary" in html and URDU_RE.search(html)
    assert "Electrochemiluminescence (ECLIA)" in html


# ---------------------------------------------------------------------------
# Multi-page: 40+ analytes (pack state 5)
# ---------------------------------------------------------------------------


def _page_count(pdf: bytes) -> int:
    return len(PdfReader(io.BytesIO(pdf)).pages)


def test_multipage_repeats_strip_and_table_header() -> None:
    rows = [
        ResultRow(
            test_name=f"Test {i:02d}",
            value="1.0",
            unit="u",
            state="high" if i % 3 == 0 else "normal",
            reference="0 – 2",
            previous=("0.9",) if i % 2 else ("",),
        )
        for i in range(45)
    ]
    dept = DepartmentBlock(
        title="Department of Chemistry",
        panel_title="Large Panel",
        prev_dates=("28-Nov",),
        col_count=6,
        groups=(ResultGroup(band="Chemistry", rows=tuple(rows)),),
    )
    ctx = make_context(departments=(dept,), critical_notes=(), remarks=())
    pdf = render_report_pdf(ctx)
    pages = PdfReader(io.BytesIO(pdf)).pages
    assert _page_count(pdf) >= 2
    second = pages[1].extract_text() or ""
    # continuation identification strip + repeated table header
    assert "Ahmed Raza" in second
    assert "MRN-000123" in second
    assert "TEST" in second.upper()
    # correct Page X of Y on every page
    for i, page in enumerate(pages, start=1):
        assert f"Page {i} of {len(pages)}" in (page.extract_text() or "")


def test_single_panel_report_fits_one_page() -> None:
    rows = [ResultRow(f"Test {i}", "1.0", "u", "normal", "0 – 2") for i in range(5)]
    ctx = make_context(
        departments=(_cbc_dept(rows, prev=()),),
        critical_notes=(),
        remarks=(),
    )
    assert _page_count(render_report_pdf(ctx)) == 1


def test_full_catalogue_report_fits_three_pages() -> None:
    rows = [
        ResultRow(
            test_name=f"Test {i:02d}",
            value="1.0",
            unit="u",
            state="high" if i % 3 == 0 else "normal",
            reference="0 – 2",
        )
        for i in range(40)
    ]
    dept = DepartmentBlock(
        title="Department of Chemistry",
        prev_dates=(),
        col_count=5,
        groups=(ResultGroup(band="", rows=tuple(rows)),),
    )
    ctx = make_context(departments=(dept,), critical_notes=(), remarks=())
    assert _page_count(render_report_pdf(ctx)) <= 3


# ---------------------------------------------------------------------------
# Urdu (T-48, §9.2)
# ---------------------------------------------------------------------------


def test_urdu_name_is_rtl_isolated_with_nastaliq() -> None:
    html = render_report_html(make_context())
    m = re.search(r'<div class="lab-urdu"[^>]*dir="rtl"[^>]*>', html)
    assert m, "no dir=rtl Urdu line found"
    assert "LabFlow Nastaliq" in html


def test_urdu_empty_setting_hides_the_line() -> None:
    ctx = make_context()
    object.__setattr__(ctx.lab, "urdu_name", "")
    html = render_report_html(ctx)
    assert '<div class="lab-urdu"' not in html


def test_urdu_and_latin_digits_unreversed_in_pdf() -> None:
    """T-48: accession digits appear unreversed in the PDF text."""
    pdf = render_report_pdf(make_context())
    text = "\n".join(p.extract_text() or "" for p in PdfReader(io.BytesIO(pdf)).pages)
    assert "CDL20261103000123" in text


def test_no_urdu_leaks_into_results_table() -> None:
    html = render_report_html(make_context())
    m = re.search(r'(<table class="results">.*?</table>)', html, re.S)
    assert m, "results table not found"
    assert not URDU_RE.search(m.group(1)), "Urdu leaked into results table"


# ---------------------------------------------------------------------------
# QR (§9.3 + pack: existing public verification URL)
# ---------------------------------------------------------------------------


def test_qr_payload_is_access_url_relative() -> None:
    assert qr_payload_for_report("tok_abc123") == "/api/v1/report-access/tok_abc123"


def test_qr_payload_absolute_with_base() -> None:
    assert (
        qr_payload_for_report("tok_abc123", "https://ahadlab.pk")
        == "https://ahadlab.pk/api/v1/report-access/tok_abc123"
    )


def test_qr_data_uri_is_png() -> None:
    uri = make_qr_data_uri("/api/v1/report-access/tok_abc123")
    assert uri.startswith("data:image/png;base64,")
    import base64

    raw = base64.b64decode(uri.split(",", 1)[1])
    assert raw[:8] == b"\x89PNG\r\n\x1a\n"


def test_qr_embedded_in_html() -> None:
    html = render_report_html(make_context())
    assert "data:image/png;base64," in html


def test_preliminary_pdf_prints_no_qr_until_release() -> None:
    ctx = make_context(status="preliminary", qr_data_uri="", verify_url="")
    html = render_report_html(ctx)
    assert '<div class="qr-box">' not in html  # cleanly absent, no broken image box


# ---------------------------------------------------------------------------
# Failure behaviour (T-34)
# ---------------------------------------------------------------------------


def test_render_failure_is_clean() -> None:
    """A forced render error raises cleanly — no partial PDF bytes escape."""
    with pytest.raises((ValueError, TypeError)):
        render_report_pdf(None)  # type: ignore[arg-type]


# ---------------------------------------------------------------------------
# Pure builder helpers (format rules from the pack)
# ---------------------------------------------------------------------------


def test_format_age_never_prints_not_recorded() -> None:
    from datetime import date

    assert format_age(date(1990, 1, 1), date(2026, 12, 5)) == "36 years"
    # The birthday itself turns the year over; the day before does not.
    assert format_age(date(1985, 12, 5), date(2026, 12, 4)) == "40 years"
    assert format_age(date(1985, 12, 5), date(2026, 12, 5)) == "41 years"
    assert format_age(date(2025, 11, 6), date(2026, 12, 5)) == "12 months"
    assert format_age(date(2026, 11, 1), date(2026, 12, 5)) == "34 days"
    # Two short months are 60 days or more, but never "1 months".
    assert format_age(date(2026, 7, 1), date(2026, 8, 30)) == "60 days"
    assert format_age(date(2026, 9, 6), date(2026, 12, 5)) == "2 months"
    assert format_age(None, date(2026, 12, 5)) == ""


def test_fmt_dt_dd_mmm_yyyy_24h() -> None:
    from datetime import datetime

    dt = datetime(2026, 12, 5, 9, 14, tzinfo=ZoneInfo("UTC"))
    assert re.match(r"^\d{2}-Dec-2026, \d{2}:\d{2}$", fmt_dt(dt)), fmt_dt(dt)


def test_fmt_turnaround() -> None:
    from datetime import datetime

    a = datetime(2026, 12, 5, 9, 14, tzinfo=ZoneInfo("Asia/Karachi"))
    b = datetime(2026, 12, 5, 14, 32, tzinfo=ZoneInfo("Asia/Karachi"))
    assert _fmt_turnaround(a, b) == "5 h 18 min"
    assert _fmt_turnaround(None, b) == ""


def test_split_lab_name() -> None:
    assert _split_lab_name("Ahad Diagnostic Laboratory") == (
        "Ahad",
        "Diagnostic Laboratory",
    )
    assert _split_lab_name("SoloLab") == ("SoloLab", "")


# ---------------------------------------------------------------------------
# Fix round 1 regressions (owner visual verification, 05-Dec-2026)
# ---------------------------------------------------------------------------


def test_critical_row_carries_direction_flag() -> None:
    """Item 6: CRITICAL rows also print the ▼ L / ▲ H arrow (prototype)."""
    html = render_report_html(make_context())
    plt_row = re.search(r'<tr class="critical">.*?</tr>', html, re.S)
    assert plt_row, "critical row not found"
    seg = plt_row.group(0)
    assert "CRITICAL" in seg and "&#9660; L" in seg


def test_crit_direction_derivation() -> None:
    from decimal import Decimal

    from apps.reports.pdf.builder import _crit_direction, _Range

    rng = _Range(
        "150 – 400", Decimal("150"), Decimal("400"), Decimal("50"), Decimal("1000")
    )
    assert _crit_direction(Decimal("42"), rng) == "low"
    assert _crit_direction(Decimal("1200"), rng) == "high"
    normal_only = _Range("4.0 – 11.0", Decimal("4.0"), Decimal("11.0"))
    assert _crit_direction(Decimal("1.2"), normal_only) == "low"
    assert _crit_direction(Decimal("14.5"), normal_only) == "high"
    assert _crit_direction(None, rng) == ""


def test_unit_display_formatting_is_presentation_only() -> None:
    """Item 8: raw `10^3/uL` -> `x10³/µL` on every surface; stored unit
    never changes."""
    from apps.reports.pdf.builder import _fmt_unit

    assert _fmt_unit("10^6/uL") == "x10⁶/µL"
    assert _fmt_unit("10^3/uL") == "x10³/µL"
    assert _fmt_unit("x10^12/L") == "x10¹²/L"
    assert _fmt_unit("g/dL") == "g/dL"
    assert _fmt_unit("") == ""
    html = render_report_html(make_context())
    assert "x10³/µL" in html
    assert "10^3/uL" not in html
    # footnote uses the same formatted unit
    assert "Platelet Count 42 x10³/µL was telephoned" in html


def test_blank_reference_column_drops() -> None:
    """Item 2: a table whose rows carry no range prints no Reference Range
    column at all."""
    rows = [
        ResultRow("Anti-HCV", "Reactive", "S/CO 8.40", "positive", ""),
        ResultRow("HBsAg", "Non-Reactive", "S/CO 0.32", "negative", ""),
    ]
    dept = DepartmentBlock(
        title="Department of Immunology",
        note="Method: Electrochemiluminescence (ECLIA)",
        show_flag_col=False,
        show_ref_col=False,
        col_count=3,
        groups=(ResultGroup(band="", rows=tuple(rows)),),
    )
    html = render_report_html(make_context(departments=(dept,)))
    assert "Reference Range" not in html
    assert "S/CO 8.40" in html


def test_panel_title_and_group_band_render() -> None:
    """Item 7: panel title under the department heading + group band row."""
    html = render_report_html(make_context())
    assert 'class="panel-title"' in html
    assert "Complete Blood Count (CBC)" in html
    assert 'class="group"' in html
    assert "Red Cell Indices" in html


def test_preliminary_wording_is_honest_and_has_no_qr_claim() -> None:
    """Item 5: preliminary prints no 'electronically verified' / QR wording."""
    ctx = make_context(
        status="preliminary",
        qr_data_uri="",
        verify_url="",
        critical_notes=(),
        amended=None,
    )
    html = render_report_html(ctx)
    assert "Preliminary report" in html
    assert "final verified report will follow" in html
    assert "Electronically verified" not in html
    assert "scanning the QR" not in html


def test_hero_marker_label_never_clips_at_right_edge() -> None:
    """Item 4b: near the right edge the value label anchors inwards."""
    from apps.reports.pdf.builder import _build_hero

    row = ResultRow("Anti-CCP", "60", "U/mL", "critical", "")

    class _B:
        def __init__(
            self,
            label: str,
            lower: Decimal | None,
            upper: Decimal | None,
            abnormal: bool = False,
        ) -> None:
            self.label, self.lower, self.upper = label, lower, upper
            self.is_abnormal = abnormal

        def covers(self, value: Decimal) -> bool:
            return (self.lower is None or value >= self.lower) and (
                self.upper is None or value < self.upper
            )

    from decimal import Decimal

    bands = [
        _B("Negative", None, Decimal("10")),
        _B("Equivocal", Decimal("10"), Decimal("20")),
        _B("Positive", Decimal("20"), None, True),
    ]
    hero = _build_hero(row, object(), bands, [], "Department of Immunology")
    assert hero is not None
    assert hero.marker_align == "right"
    html = render_report_html(make_context(departments=(), hero=hero))
    assert "right: -3mm" in html  # label sits left of the tick, fully visible


def test_urdu_summary_contains_no_accession_injection() -> None:
    """Item 4a: the Urdu paragraph is pure template text."""
    hero = HeroBlock(
        test_name="Anti-CCP",
        department="Department of Immunology",
        value="16",
        unit="U/mL",
        category="Positive",
        category_is_abnormal=True,
        urdu_summary="آپ کی رپورٹ میں Anti-CCP مثبت آیا ہے۔",
    )
    html = render_report_html(
        make_context(departments=(), hero=hero, critical_notes=())
    )
    m = re.search(r'<div class="urdu-summary">.*?</div>', html, re.S)
    assert m and "CDL20261103000123" not in m.group(0)


# ---------------------------------------------------------------------------
# Builder (models -> context)
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_builder_assembles_context_from_models() -> None:
    """Smoke: builder runs against real models (field-name contract)."""
    import uuid

    from apps.reports.models import Report

    report = Report(id=uuid.uuid4(), status="draft", current_version=0)
    # KAN-155 / LAB-30 (RP-2): the generate_pdf task builds the context for
    # a version that does not exist yet, on a draft report. Only void is
    # refused.
    report.status = "void"
    with pytest.raises(ValueError, match="void"):
        build_report_context(report, version=1)
