# LabFlow — Implement the LOCKED Patient Report UI/UX (Production PDF)

You are implementing a locked design. This is not a design task and not an invitation to
improve, reinterpret, or "modernise" anything. The owner reviewed research on 67 real
Pakistani lab reports, approved the attached prototype, and locked it. Your job is to make
LabFlow's real generated report PDF look like the prototype — same layout, same hierarchy,
same flag system — populated with real tenant/patient/result data.

## Reference material (read before writing code)

1. `LabFlow-Report-Prototype.pdf` — the locked design, 6 pages:
   p.2 CBC with critical value · p.3 chemistry + serology · p.4 single-test hero ·
   p.5 amended report · p.6 design specification (tokens, type scale, flag system).
2. `prototype-page-2.png` … `prototype-page-6.png` — the same pages as images for
   side-by-side visual comparison while you work.
3. `prototype-source.html` — the exact HTML/CSS the prototype was rendered from.
   Reuse its colour tokens, sizes, spacing and structure as the source of truth.
4. `Kamran-Diagnostic-Lab-CBC-Report-Mock.pdf` — one clean CBC page, tenant-branded.
5. `LabFlow-Report-UIUX-Research-Report.md` — why every element exists. If you are tempted
   to drop or change an element, read its justification there first. Do not drop it.

## Where the code lives (verified on main)

- `backend/apps/reports/pdf/templates/report.html` — current template (replace its design)
- `backend/apps/reports/pdf/builder.py` — builds the report context/data
- `backend/apps/reports/pdf/context.py`, `rendering.py` (WeasyPrint), `qr.py`, `ur.py`
- `backend/apps/reports/pdf/fonts/` — shipped fonts: Noto Naskh Arabic (Regular/Bold),
  Noto Nastaliq Urdu. Keep using these for Urdu. For Latin text use a clean sans available
  in the render environment; if none is guaranteed, bundle one OFL sans the same way the
  Urdu fonts are bundled and register it with `@font-face`. Do not rely on system fonts
  that exist on your machine but not in Docker/CI.
- Report lifecycle/status logic lives in `backend/apps/reports/` (`services.py`,
  `models.py`, `tasks.py`). Touch it only where this prompt explicitly requires data the
  template needs; do not refactor unrelated report logic.

First read `builder.py` + `context.py` + `report.html` end to end and list, in your plan,
which prototype fields already exist in the context and which are missing. For missing
fields, extend the builder/context from existing models. If a field genuinely does not
exist in the data model (e.g. verifier registration number, critical-notified-whom/when,
previous-result history, tenant accent colour), do NOT invent fake values and do NOT
silently skip the design element: implement the template so the element renders when data
exists and is cleanly absent when it does not, and list every such gap explicitly in your
final report.

## Hard constraints

- **WeasyPrint, not Chrome.** The prototype was rendered in Chrome with flex/grid.
  WeasyPrint supports flex partially and grid poorly. Translate the layout to
  WeasyPrint-safe constructs: block layout + tables for the header, patient strip and
  result tables; `@page` margin boxes / CSS counters for "Page X of Y"; `thead` so the
  table header repeats on continuation pages; `page-break-inside: avoid` on rows,
  remarks and verification blocks. The visual result must match the prototype even though
  the CSS technique differs.
- A4 portrait, 12 mm side margins, native-text PDF (selectable text, never a rasterised
  page image), filename `<accession>.pdf`.
- Tenant branding leads: tenant lab name/logo/address/UAN/WhatsApp large in the header.
  "LabFlow" appears ONLY once, as the tiny grey footer credit "Software by LabFlow".
  Never put LabFlow in the header.
- No AI-slop tells: no gradients, glassmorphism, emoji icons, pill badges on every row,
  KPI tiles, stock artwork, fake accreditation/compliance claims, invented consultant
  rosters, or decorative colour. Red means abnormal/critical and nothing else; the tenant
  accent colour must be validated so it cannot clash with abnormal red `#B42318`.
- Never print blank fields. Hide empty Phone/Flag/Reference cells, empty patient fields,
  and the previous-result column when no previous result exists.
- Privacy defaults: never print CNIC or full phone number on the report face; age OR date
  of birth, not both; dates as DD-MMM-YYYY (e.g. 05-Dec-2026), 24-hour times.
- Clinical safety: reference intervals, category bands and critical thresholds come from
  the existing catalog data only. Do not hardcode the prototype's sample ranges into
  production code or seeds. Flags are computed from catalog reference + critical values.
- Do not change: invoice/receipt PDFs, partner statement PDFs, report delivery/WhatsApp
  logic, permissions, or tenant isolation. This task is the patient report PDF design
  plus the minimum context data it needs.
- Follow the repo's existing conventions (branch → PR → CI green → merge). Never push to
  main directly. Never edit `ci.yml`.

## The locked design — implement exactly

### Tokens (from prototype p.6)
- Ink `#17202A` · Tenant accent default `#0C5B4C` · Accent dark `#083F34` (table header)
- Abnormal/critical red `#B42318` · Amended amber `#8A5A00` · Soft surface `#F4F6F7`
- Type: lab name 17 pt bold · patient name 11.5 pt bold · department 11.5 pt / panel
  10 pt · result 9.7 pt bold, tabular numerals, right-aligned · test/body 9 pt ·
  labels 7.2 pt small-caps. Analyte names in sentence case, never ALL-CAPS walls.

### Page anatomy (every report)
1. **Header:** tenant logo mark + lab name (tenant word bold, descriptor lighter),
   optional one-line Urdu lab name (Nastaliq), branch address, UAN + WhatsApp.
   QR top-right (~14 mm) with "Scan to verify" caption; QR encodes the existing public
   verification URL for that report. Double rule under the header (accent + thin).
2. **Status row:** one status chip only — `FINAL REPORT`, `PRELIMINARY REPORT`, or
   `AMENDED REPORT` (amber). Never "AMENDED — FINAL", never two statuses, never a
   contradiction. Status derives from the single report state. Report No. on the right.
   No version numbers on the report face.
3. **Patient strip:** soft-surface 3-column block, ≤25% of page height: patient name,
   Age/Sex, MR No. · Referred by, Branch, Specimen · Accession, Collected, Reported.
   Under it, one timeline line: Collected → Received in lab → Verified → Reported
   (+ turnaround, fasting status where relevant). Hide any field that has no data.
4. **Department + panel:** department title with accent bar and reporting time on the
   right; panel title below it; results grouped under small-caps group bands
   (e.g. RED CELL INDICES / PLATELETS / WHITE CELL COUNT & DIFFERENTIAL).
5. **Result table:** columns `Test | Result | Flag | Unit | Reference Range | Prev. <date>`.
   Previous column: dated, muted, max 2 previous columns, collapses entirely when empty.
   Reference range shows the patient's applicable age/sex band, not every band.
6. **Remarks/interpretation block:** accent left bar, small-caps heading; remarks,
   method, specimen, rechecked notes, "correlate with the clinical picture" where the
   existing data supports it. Never fabricate interpretation text.
7. **Verification block:** left — "Electronically verified report — no signature
   required." + how to verify (QR / report number / URL), horizontal and readable;
   right — actual approver's name, qualification, "Verified: <datetime>".
   The verifier is whoever approved the report — never a hardcoded name, role, or email.
8. **Footer:** one line — tenant lab · address · UAN — and right-aligned
   "Page X of Y · Printed <datetime>" with tiny grey "Software by LabFlow" under it.
   The footer must never overlap content on any page.

### Flag system (the market-beating part — get this exactly right)
- Normal: black bold result, empty flag cell.
- Abnormal: red bold result + `▲ H` / `▼ L` in the flag column.
- Critical: red-tinted row + red left bar + `CRITICAL` tag next to the test name +
  a critical-value footnote under the table stating the value and who was notified and
  when (from real data; if notification data does not exist yet, render the footnote
  without inventing a name/time and report the gap — see above).
- Qualitative: Positive/Reactive/Detected boxed in red; Negative/Non-Reactive in green
  bold. S/CO index shown in the unit column where the assay provides it.
- Amended value: amber row + struck-through old value next to the new value.
- Colour is reinforcement, never the only signal: every state must survive a
  black-and-white photocopy (bold + H/L + arrow / tag / box / strikethrough).

### Report states that must all render correctly
1. **Multi-panel final** (prototype p.2/p.3): grouped panels, multiple departments on one
   report, abnormal + critical + qualitative results together.
2. **Single-test** (prototype p.4): hero value + category word + interpretation scale
   with marker + interpretation + method/specimen/previous details + easy-Urdu patient
   summary when an approved Urdu summary template exists for that test. The page must
   never look mostly blank. Category bands come from catalog data; if a test has no
   category bands configured, fall back to the normal table layout — do not invent bands.
3. **Amended** (prototype p.5): amber `AMENDED REPORT` chip, compact what-changed banner
   ("<Test> corrected from <old> to <new>. All other results are unchanged. This report
   replaces the one issued <datetime>."), full panel reissued, changed row highlighted
   with struck-through old value. NO version-history table and NO distribution/audit
   table on the report face — audit stays internal and on the verification page.
4. **Preliminary / partial:** chip reads `PRELIMINARY REPORT`; pending tests are shown
   as pending (not blank, not omitted silently) if the data model supports it.
5. **Multi-page (40+ analytes):** continuation pages repeat a compact patient
   identification strip + table header; no split rows; correct Page X of Y; footer on
   every page; verification block only at the end.

## Verification — "done" means rendered and looked at

Code compiling is not done. Tests passing is not done. Done is: real PDFs generated
through LabFlow's own pipeline, rendered to images, and visually compared against the
prototype pages. Specifically:

1. Seed/use a test tenant and generate, through the real builder + WeasyPrint path:
   (a) CBC with abnormal + critical platelet, (b) chemistry + serology with a Reactive
   result, (c) single-test Anti-CCP-style report, (d) amended CBC, (e) preliminary
   report, (f) a 40+ analyte multi-page report, (g) a report with no previous results
   and several empty optional fields.
2. Render every generated PDF page to PNG and inspect each one: no footer overlap, no
   clipped columns, no blank fields printed, flags correct against the seeded values,
   Urdu renders correctly (not tofu, not reversed), QR present and scannable-sized,
   tenant branding correct, LabFlow only in the footer credit.
3. Grayscale-check the CBC page: abnormal/critical meaning must survive without colour.
4. Compare side by side with `prototype-page-2.png` … `prototype-page-5.png`. Any visual
   deviation from the locked design must be either fixed or explicitly listed with a
   reason in your final report. "Close enough" is not accepted silently.
5. Run the existing report test suite (including
   `tests/tenancy/test_lab29_report_pdf.py` or its current equivalent) plus lint/type
   checks the repo requires; add/extend tests for: flag computation (H/L/critical/
   qualitative), empty-field hiding, previous-column collapse, amended banner content,
   status chip derivation, and multi-page header repetition. All green before PR.
6. Attach the generated sample PDFs/PNGs to the PR description so the owner can see the
   actual output without running anything.

## Final report back to the owner

- What was implemented, file by file.
- The generated sample PDFs (all states above) — attach them, do not just describe them.
- Every data gap found (fields the design needs that the model does not have yet) and
  exactly how each renders today.
- Any deviation from the prototype and why.
- Test results with real counts. If something is unverified, say "unverified" — never
  claim a visual check you did not perform.
