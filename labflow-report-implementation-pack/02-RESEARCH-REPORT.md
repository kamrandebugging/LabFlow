# LabFlow Report UI/UX — Critical Research & Prototype

**Date:** 05 December 2026
**Prototype:** `LabFlow-Report-Prototype.pdf` (6 pages: cover, CBC with critical value,
chemistry + serology, single-test Anti-CCP hero, amended report, design specification)

## Verdict first

LabFlow's current report is not close to production standard, and the research shows
exactly why: it was designed like a software record page, not like a Pakistani lab report.
Real labs put a compact patient strip at the top, a department title, and the result table
immediately below. LabFlow stacks four metadata sections, repeats the same identifiers,
prints blank fields, and buries the single result under an amended-history wall.

The prototype fixes this with real conventions from 67 inspected reports — and beats the
market where the market is weak: **7 of 10 labs flag abnormal values not at all, 3 flag
red-only (invisible on a B/W photocopy), and 0 of 10 have a distinct critical-value style.**
LabFlow's flag system (bold + red + ▲H/▼L, critical tag + notified-whom footnote) is
therefore not copying the market; it is visibly better than it, in a way a lab owner or
doctor can see in five seconds.

## Honest research count

- **67 real report specimens** visually inspected (branding + table visible; search
  descriptions alone never counted; duplicates deduplicated).
- **18 Pakistani labs attempted; 14 yielded at least 1 specimen.**
- **9 labs reached 5+ reports** (Chughtai 9, IDC 8, Dow 7, Shifa 7, AKUH 6, Citilab 6,
  Dr. Essa 5, Excel 5, Al-Khidmat 5). Shaukat Khanum reached **4** — a 5th candidate was
  unattributable and was not counted.
- So the "minimum 50 reports" target is met (67) and "minimum 10 labs" is met (18
  attempted, 10 labs with 4+ specimens carrying the synthesis, 62 reports), but
  "5+ reports for 10 labs" is **not** met — it is 9. Liaquat National, Genome, South City
  and Al-Noor publish no public specimens at all (login-gated). That is itself a finding:
  report format is invisible until a patient pays, so LabFlow publishing a redacted sample
  report is a competitive opening.
- Specimens span roughly 2015–2026 and templates drift by branch/year; current-year
  format is unverified for some labs (noted per lab below). No patient names, MRNs,
  phones or exact patient values are recorded anywhere in this research.

## Current LabFlow report — critical defects (AHD2026120010, inspected directly)

1. Metadata eats ~55% of the page before the single result; the result is buried.
2. Four stacked sections (Report / Patient / Order / Sample), huge label column, dead
   white space — no compact patient strip like every real lab.
3. Duplicate identifiers: Report ID = Accession ID, repeated in the footer twice + QR.
4. Blank fields printed instead of hidden: "Phone:", empty Flag, empty Reference interval.
5. Age **and** full DOB both printed, DOB in ISO format.
6. Amended banner + full 4-version history dominates in red; no "what changed" line.
7. No department/test-group title, specimen type, method, or collected→received→reported
   timeline.
8. No lab address/contact in header; tenant name alone, no logo.
9. Verified-by date predates finalised/amended dates with no explanation.
10. A mostly-empty bordered box bottom-right with an Urdu line floating in it — looks broken.
11. No abnormal/critical flag system visible; comments column wastes width.
12. Oversized footer QR; unbalanced page furniture.

## What the prototype does differently

| Element | Real-lab pattern (research) | LabFlow prototype |
|---|---|---|
| Header | Logo + lab name + QR (5/10), bilingual name (6/10) | Tenant logo/name/Urdu/address/UAN/WhatsApp big; QR top-right, sane size |
| Patient block | Compact 2–4 columns, 6–16 fields | 3-column strip ≤25% of page + collected→received→verified→reported timeline |
| Table | Department title 10/10; previous-result columns 6/10 | Test \| Result \| Flag \| Unit \| Reference \| Previous (dated, collapses when empty) |
| Flagging | None 7/10, red-only 3/10, critical style 0/10 | Bold + red + ▲H/▼L; critical = tag + row bar + notified footnote; B/W-safe |
| Single test | 60–80% blank A4 (10/10); Chughtai hero is best | Hero value + category + scale + interpretation + easy-Urdu patient summary |
| Interpretation | Remarks/opinion, method on special tests | Remarks + method + specimen + rechecked notes + correlate-clinically |
| Verification | E-verified line 10/10; named verifier 1/10 | Named verifier + qualification + datetime + horizontal e-verified line |
| Amended | Rarely shown well | Compact what-changed banner, struck-through old value (version/distribution audit stays internal + on the verification page, never on the patient report face) |
| Footer | One-line contact, Page X of Y (7/10) | One line + Page X of Y + printed-on + tiny grey "Software by LabFlow" only |

## Implementation checklist (for building this into LabFlow)

1. Tenant settings: lab name, optional Urdu name, logo, branch address, UAN, WhatsApp,
   website, accent colour (validated so it cannot clash with abnormal red), verify domain.
2. Verifier roster per tenant: name, qualification, registration no. (optional), department.
   Report prints the actual approver — never a hardcoded role or an email as a name.
3. Per-test catalog fields: department, panel grouping/order, unit, age/sex reference
   bands, critical low/high, category bands, method, specimen, interpretation template.
   All clinical values pathologist-approved; prototype ranges are illustrative only.
4. Rendering rules: hide empty fields; collapse previous column when empty (max 2 dated
   previous columns); repeat compact patient strip + table header on continuation pages;
   never split a row; status chip from one state (FINAL/PRELIMINARY/AMENDED).
5. Flags computed server-side from reference + critical thresholds; qualitative
   Positive/Reactive/Detected boxed; critical requires notified-whom/when capture before
   finalisation (or an explicit "not yet notified" state — never silently absent).
6. Amended flow: what-changed text required, old value retained struck-through, superseded
   version reference, internal distribution audit (patient WhatsApp, clinician informed) kept off the report face; verification page shows the current report.
7. PDF: native text, A4, filename `<accession>.pdf`, QR encodes public verification URL,
   verification page always resolves to the latest version.
8. Privacy defaults: no CNIC, no full phone on the report face; age or DOB, not both;
   DD-MMM-YYYY dates.
9. QA gates before calling it done: render CBC (18+ rows), chemistry+serology, single-test,
   amended, preliminary, multi-page (40+ analytes), B/W print, and phone-width PDF;
   inspect every page visually. No page may overlap its footer.

## Limitations — stated plainly

- This is a design prototype with sample data, not implemented LabFlow code.
- Reference intervals, category bands (incl. Anti-CCP) and critical thresholds shown are
  illustrative and assay-dependent; pathologist sign-off is required before production.
- Research specimens are public copies spanning ~2015–2026; some labs' current templates
  may differ from the specimens inspected.
- Narrative reports (histopathology, culture sensitivity grids, radiology) are covered in
  the research patterns but not prototyped as pages yet — they are the next design step.

---

# LabFlow Report UI/UX — Raw Research (Pakistani labs)

Date: 2026-12-05. Method: one worker per lab, image-search + web search, candidates
downloaded and visually inspected (branding + report table visible) before counting.
Search descriptions alone never counted. Duplicates deduplicated. No patient names,
MRNs, phones, CNICs, addresses or exact patient values recorded anywhere in this file;
source URLs that contained a patient name in the slug have been redacted to the
document ID / domain.

## Honest counts (exactly as verified, never rounded up)

| Lab | Reports visually inspected |
|---|---:|
| Chughtai Lab | 9 |
| Islamabad Diagnostic Centre (IDC) | 8 |
| Dow Lab / DUHS | 7 |
| Shifa International Hospital Lab | 7 |
| Aga Khan University Hospital Lab (AKUH) | 6 |
| Citilab & Research Centre, Lahore | 6 |
| Dr. Essa Laboratory | 5 |
| Excel Labs | 5 |
| Al-Khidmat Diagnostic | 5 |
| Shaukat Khanum (SKMCH) | 4 |
| Indus Hospital Lab (alternate) | 2 |
| Ziauddin Hospital Lab (alternate) | 1 |
| TestZone Diagnostic Centre (alternate) | 1 |
| Fatima Memorial Hospital Lab (alternate) | 1 |
| Liaquat National Hospital Lab | 0 |
| Genome Lab, Lahore (alternate) | 0 |
| South City Hospital Lab (alternate) | 0 |
| Al-Noor Diagnostic Centre, Lahore (alternate) | 0 |
| **Total** | **67 specimens across 18 labs attempted** |

**Target check, honestly:** ≥50 reports — YES (67). ≥10 labs researched — YES
(18 attempted, 14 with ≥1 verified specimen). ≥5 reports for at least 10 labs —
**NO: 9 labs reached ≥5.** SKMCH reached 4 (a 5th candidate was unattributable and
not counted). Liaquat National, Genome, South City and Al-Noor publish no public
report specimens (login-gated portals, no sample reports); Ziauddin/TestZone/
Fatima Memorial yielded 1 each, Indus 2. This is a real finding, not a gap to pad:
most Pakistani labs do not publish sample reports, so report format is invisible
until a patient pays. LabFlow publishing a redacted sample report is a competitive
opening. The 10 labs with ≥4 specimens (62 reports) carry the synthesis below;
low-count labs are pattern corroboration only, labelled n=1/n=2.

Mockup vs real: counted specimens are overwhelmingly real issued reports
(photographed prints, forum uploads, Scribd scans, blank fields, recheck notes,
print timestamps). Exceptions flagged: 1 Al-Khidmat specimen is a pending/blank
template print (layout evidence only); 1 Chughtai CBC-trend page partially rendered;
1 SKMCH water-culture print photographed at distance (layout only); IDC COVID page
is an app screenshot of a real report. No marketing mockup was counted as a report.

---

## Per-lab summaries

### 1. Chughtai Lab — 9 reports
Types: TSH, HbA1c, HB electrophoresis, fasting glucose, CBC trend, COVID PCR,
cholesterol, PT/INR, CT chest (radiology).
- Header: logo top-left, "CHUGHTAI LAB" blue serif caps + "ONE NATION - ONE LAB",
  CAP seal + QR top-right. No branch address in header.
- Patient block: 4 compact columns (patient | registration | reference+consultant |
  patient/case numbers + QR), grey label above bold value. Empty Note/consultant
  fields still printed.
- Table: Test | Reference Value | Unit | Result (column headed by case no. +
  collection datetime; previous results appended as extra dated columns).
  Department band ("Department of Chemical Pathology") with collection/reporting
  times right-aligned. Hairline row rules, no zebra, airy.
- Single-analyte hero layout (glucose/HbA1c/cholesterol): giant number, category
  word (Normal/Borderline/Diabetes) coloured, band chart + traffic-light legend,
  plain-English explainer, interpretation paragraph (ADA-cited for HbA1c).
- Flagging: abnormal = bold red; hero category colour. No H/L, no arrows, no
  distinct critical style observed. **Colour-only = B/W-unsafe.**
- Reference: age-band lists printed in full ("See Below"), patient's own band NOT
  highlighted. Reference-change effective-date notes printed — quality discipline.
- Interpretation: OPINION line (electrophoresis), templated coagulation notes,
  radiology Clinical History/Findings/boxed IMPRESSION. Method/specimen only on PCR.
- Verification: no signatures; reporting consultant box + fixed 5-consultant roster
  with qualifications; vertical margin "Electronically verified… No signature
  required. Interpret by physician…" (effectively unreadable). No named verifier/time.
- Footer: one line — UAN, email, address, website with icons. No page numbers seen.
- Strengths: consistent template 2020–2026; previous-result columns; hero layout;
  QR on every report. Weaknesses: colour-only flags, dead white space on short
  reports, empty placeholders, vertical disclaimer, inconsistent CAP seal.

### 2. Aga Khan University Hospital Lab — 6 reports
Types: CBC+film, LFT, thyroid, urine culture, renal/electrolytes/liver, water micro.
- Header: red emblem top-left; Urdu hospital name above bold English name
  centre-right; collection-point address/phone under name. No QR; barcode at page
  bottom on printed copies. Gold CAP seal on newer prints.
- Patient block: 2 columns, ~11 fields incl. boxed Clinical Information/Comments
  (often empty, fixed height), Requested/Collected/Reported timestamps.
- Table: chemistry Test | Current Result | Previous Results & Date (2 sub-cols) |
  Unit | Ranges; CBC Test | Result+unit inline | Normal Ranges, dotted leaders;
  microbiology narrative with SOURCE + CULTURE [Prelim]/[Final] headings.
  Panel titles bracketed caps inside test column. No zebra.
- Flagging: **none at all** — no colour, bold, H/L or arrows. B/W-safe layout but
  abnormal values invisible at a glance.
- Reference: far right in parentheses; Male/Female sub-rows; full age-band table
  embedded under thyroid analyte; per-analyte range-change notices with dates.
- Interpretation: film morphology comment, eGFR block (threshold + equation +
  citation), method lines (analyser, manual method), prelim/final staging.
- Verification: "computer generated… does not require signature"; department
  consultant roster 4–9 names with titles; large grey watermark "electronic report
  & not to be used for legal purposes" across the data. No named verifier.
- Strengths: previous-result columns, inline sex/age ranges, range-change notes.
  Weaknesses: zero flagging, ALL-CAPS test names, empty previous columns reserve
  25% width, watermark over data, no QR.

### 3. Shaukat Khanum (SKMCH) — 4 reports (5th unattributable, not counted)
Types: lipids trend, ESR, beta-hCG endocrine, water culture.
- Header: hospital name large, "Department of Pathology", grey title band with
  report type + Page 1 of 1; crest top-right; address/phone/email/website lines.
  No QR/barcode.
- Patient block: 2 columns; MRNO, Age/Sex "NN Year(s)/Male", Phone (printed in
  full — privacy weakness), Ordered By, Referring Physician, In-house Consultant,
  Report Destination (collection centre), Requested/Received/Reported to the second.
  Blank fields printed.
- Table: TEST(s) | NORMAL | UNIT(s) | current result (dept-ref code + datetime
  header) | up to 3 previous dated columns. Grey zebra rows. Endocrine variant:
  TEST | RESULT+UNIT | REFERENCE RANGE with stratified table.
- Flagging: abnormal numeral red only (current and previous). No H/L/arrows/bold.
  **Fails B/W photocopy.**
- Interpretation: "correlate with clinical picture" + "ranges shown are for most
  recent results" honesty note; "*RECHECKED" note; Pathologist Comments with
  repeat advice (hCG). Specimen line shown; method not.
- Verification: grey band "Electronically verified report, no signature(s)
  required"; 8-consultant roster footer; technologist named bottom-right, no date.
- Strengths: trend columns flagship, range-before-result, audit timestamps,
  Report Destination field. Weaknesses: red-only flags, roster padding, phone on
  face, "NORMAL" dated heading, 60% blank single-analyte pages.

### 4. Dow Lab (DUHS) — 7 reports
Types: iron profile, CBC, glucose+insulin, PT/INR+TSH+stool, FSH/LH/prolactin/TSH,
urine culture, B12.
- Header: lab mark left, Urdu script above huge maroon "DOW LAB", subtitle
  "Diagnostic Reference & Research Laboratory", university crest right. No address
  in header (footer). Large QR in patient block right zone.
- Patient block: only 6 fields (MR No, Lab No, Name, Age/Gender exact y-m-d,
  Referred By, Sample Date), 2 columns between thick rules. Very legible; no
  collection/reporting times, branch or consultant.
- Table: TEST(s) | RESULT(s) | REFERENCE RANGE(s); unit inline after result;
  centred underlined caps panel title; multi-test = stacked sections repeating
  headers. No row lines/zebra; serif, all-caps test names.
- Flagging: **none** — out-of-range CBC values plain black. No critical style.
- Reference: widest column, extensive age/sex/phase lists reader must self-match;
  one iron-profile block misaligned/scrambled, one analyte missing a range.
  Diagnostic categories (Normal/Impaired/Diabetes) for glucose — good pattern.
- Interpretation: REMARKS morphology + "Clinical Correlation Advised"; culture
  Final Report + outcome + deposit remark. No method; specimen only on culture.
  No previous results.
- Verification: "Electronically verified on [datetime]. No Signature required."
  centred; **no consultant name anywhere**; Printed By often literally "User".
- Footer: centred tiny address/UAN/email/website, or dense collection-centre list;
  Page 1 of 1 always. No accreditation marks.
- Strengths: bilingual masthead, QR, clean 3-col table, phase-specific ranges.
  Weaknesses: zero flagging, anonymous verification, ~70% blank single-test pages,
  reference dumps, Lab No vs Invoice No inconsistency.

### 5. Dr. Essa Laboratory — 5 reports
Types: CBC/ESR 2023, CBC/ESR 2018, LFT, B12, COVID PCR + travel certificate.
- Header: monogram + "Dr. Essa Laboratory" white-on-blue bar, "& Diagnostic
  Centre" white-on-green, ISO 9001 line, UAN above; MR No top-right; branch only
  as opaque LOC code. 2023: QR + barcode under logo; empty Clinical
  Information/Comments rounded box centre.
- Patient block: bordered rounded box top-right ~40% width; MR, Lab No, Name,
  Gender, Age, Contact, CNIC/Passport, Ref By, Status, Collection datetime.
  Blank identifier fields printed on every page.
- Table: Test Name | Current Result | Unit | Normal Ranges; boxed header row;
  hairline row rules; bold results/units; one department/panel title per page,
  no CBC sub-grouping. 2018 had Previous Result column — dropped by 2023.
- Flagging: **none** (B12 "**" = result reconfirmed, not abnormal).
- Reference: Male/Female and Children/Adults stacked in-cell, irrelevant bands
  printed in full; Acceptable/Deficient thresholds for B12 — good pattern.
- Interpretation: short Remarks/morphology; method/analyser named in remarks
  (chemistry analyser, immunoassay platform, PCR principle + gene targets).
- Verification: "computer generated… does not require a signature"; 3–6 consultant
  roster by department; operator + print datetime + Page: 1. No named verifier.
- Strengths: recognisable header, QR+barcode, clean 4-col table, method lines.
  Weaknesses: zero flagging, CNIC/contact fields on face, all-bands clutter,
  LOC code, spelling drift (Haematology/Hematology), trend column removed.

### 6. Excel Labs — 5 reports
Types: urinary opiates, LFT, CBC, 75g OGTT, vitamin D + B12 (2015–2020; newer
pages located but not retrievable, not counted).
- Header: full-width solid blue banner, lowercase white "excel labs", Main Lab
  pill, CAP participation text right; FINAL REPORT / EMAIL REPORT large top-right
  under banner. No QR. Address/phones in footer.
- Patient block: sparse 2 columns (Acc No, Patient ID, Name, Sex, Doctor, Age,
  Specimen Received at). Letterhead variant: consultant directory sidebar steals
  left third of page, narrowing results.
- Table: Test Name | Results | Reference Range; units inline after result, ranges
  unitless; department > panel > analyte bold hierarchy; no rules/zebra; huge
  gutter before reference column. OGTT timed values awkwardly nested.
- Flagging: **none** — above-range enzyme and deficient vitamin D plain black.
- Reference: single adult ranges; vitamin D tiered categories
  (deficiency/insufficiency/desirable/intoxication); drug-screen cut-off;
  OGTT matrix separates Adults/Pediatric/Pregnant.
- Interpretation: strongest element — OGTT matrix + gestational guidance, vitamin
  D tiers + note, cut-off wording + sample-integrity disclaimer, Pathologist
  Comments, "discuss with treating physician" line.
- Verification: scanned signature image; "Electronically signed & verified by
  Dr. … (PMDC#…)" — **only lab with named verifier + registration number**;
  Init + specimen-received + tests-performed + report timestamps.
- Footer: main-lab address/phones, Lahore/Multan numbers, ISO 9001 mark.
  Page numbers mostly absent. Typos ("Recieved", "out side").
- Strengths: confident banner, status label, interpretation matrices, named
  sign-off audit trail. Weaknesses: zero flagging, sidebar, blank pages, no QR.

### 7. Islamabad Diagnostic Centre (IDC) — 8 reports
Types: urine RE trend, COVID antigen, ESR preliminary, HbA1c, lipid trend,
hepatitis B/C serology, NCS/EMG narrative, semen analysis.
- Header: logo top-left; older full name navy caps, newer large "IDC" + blue bar
  "IMAGING & LAB SERVICES" + Urdu name; branch address + UAN under logo.
  QR top-right (newer); older asterisk barcode text + "ONLINE COPY" box.
- Patient block: branding left ~60%, patient right ~40% (MRN/PIN, Age/Gender,
  CNIC/PP often blank, Ref By); full-width strip: Visit Date | Final Report –
  Page x of y | Report Date.
- Table: Test Name | Results (date+accession sub-line) | Last Results (1–2 dated
  columns) | Unit (older) | Reference Ranges (unit stranded far right, newer).
  Department > grey panel bar > underlined sub-sections; dotted leaders older.
- Flagging: red bold abnormal (lipids, semen), red up-arrow once (hepatitis);
  newest urine abnormal bold black only; semen over-flags metadata in red.
  No H/L, no critical tier; "**" = rechecked.
- Reference: tiered bands (Desirable/Borderline/High; Negative/Borderline/
  Positive S/CO; ADA bands); both-sex ranges printed for ESR.
- Interpretation: COVID limitations, HbA1c mean-glucose conversion table + ADA
  note, NCS Clinical Info/Conclusion/Impression, analyser footnote (Roche cobas),
  specimen rows (semen). Preliminary note contradicts "Final Report" strip on ESR.
- Verification: "digitally verified… does not require manual signature";
  System Verified / Printed By: SYSTEM timestamp; named consultant on older,
  absent on newer system reports; NCS roster footer.
- Strengths: Last Results columns, tiered references, hierarchy, QR, status strip.
  Weaknesses: template drift, over/under-flagging, blank CNIC fields, app-store
  badges inside clinical document, 60–80% blank single-test pages.

### 8. Citilab & Research Centre, Lahore — 6 reports
Types: Coombs+LFT, LFT+lipids, CBC, sputum culture+sensitivity, HbA1c+thyroid,
HBV DNA PCR quantitative.
- Header: red CRC logo + Urdu name top-left; centre block head-office address,
  landlines, UAN, website, email; QR + ISO 9001:2015 badge top-right; pale-pink
  vertical watermark down right margin.
- Patient block: 2 columns, ~16 fields (Patient #, F/H Name, NIC, Phone, Address,
  Lab #, Registration/Reporting datetime+location, Reference, Consultant, Sample
  Location) — dense, many blank, phone printed.
- Table: TEST | REFERENCE VALUE | UNIT | Result far right bold **with no header
  label** (boxed STATUS cell with lab no.+date above results instead). Bold caps
  section titles, each section repeats header row; CBC shaded DLC sub-band;
  microbiology antibiotic-class subheads, S/R boxed answers. No zebra/rules.
- Flagging: **none** in tables; criticality only in free-text Note ("critically
  reduced"); red "DETECTED" on PCR is the only colour result.
- Reference: centre column same row; age/sex/pregnancy sub-lists indented under
  analyte; HbA1c ADA categories under row with "(See Below)".
- Interpretation: repeat/lipemic/clinical-correlation notes per section; HbA1c ADA
  paragraph incl. unreliable-conditions; PCR Methodologies/Suggestions/
  Interpretation + amplification curve; culture organism/incubation + S/I/R legend.
- Verification: "Electronically verified report. No signature(s) required" centred
  above fixed ~9-consultant roster grid. No named verifier/timestamp.
- Footer: solid red award-marketing banner (15189 award claim). Page numbers only
  multi-page. Spelling slips ("Brought from out side").
- Strengths: consistent template, sub-ranges, assay interpretation blocks, QR.
  Weaknesses: zero flagging, unlabelled result column, roster accountability
  dilution, marketing banner + watermark, no previous results.

### 9. Shifa International Hospital Lab — 7 reports
Types: COVID PCR, CBC diff, TSH/ALT/CRP, Gamma GT, free light chains,
histopathology+IHC, blood culture+sensitivity.
- Header: emblem + bold underlined hospital name, large Urdu name beneath,
  letterspaced "PATHOLOGY", department bold left; H-8/4 address/phone/fax,
  ISO/JCI small text. **No QR/barcode anywhere.**
- Patient block: narrow right column ~1/3 width, dotted leaders, OUT-PATIENT chip;
  MR No, Age/Gender exact y-m-d, Ordered By/On, Specimen No, Received in Lab,
  **Verified On bold** — full turnaround trail.
- Table: TEST | RESULTS (+unit sub-col) | HISTORY | REFERENCE RANGE; grey header
  bar, dotted leaders, no zebra/rules. HISTORY column blank in every specimen.
  Culture = boxed antibiotic×organism grid; histopath = grey section bars,
  Diagnosis first.
- Flagging: **none** visual; panic value documented as small footnote (telephoned
  to doctor, time + staff ID) — process evidence, not visual flag.
- Reference: far right parenthesised with unit repeated; "Male upto/Female upto";
  age-banded stacks, own band not highlighted.
- Interpretation: strong Comments/Remarks — interpretation, suggested follow-ups,
  correlate clinically, method-comparability + unit warnings, guideline citations;
  PCR platform/specimen/targets/controls; immunology reagent/analyser named.
- Verification: vertical edge computer-generated/no-signature/not-for-legal text;
  tiny consultant roster grid (up to 12) with extensions; responsible consultant +
  technologist named above roster; Printed On/By + Page 1/1 baseline.
- Strengths: audit timestamps, comments quality, method transparency, panic-note.
  Weaknesses: zero flagging, empty HISTORY, result–reference eye travel, roster
  clutter, no QR, dated dotted leaders.

### 10. Al-Khidmat Diagnostic — 5 reports (1 pending template, layout only)
Types: PSA, pending template (Multan), CBC, pelvic ultrasound, serology (partial).
- Header: branch-variable logo position; large caps lab name, branch city;
  locality/landmark address + landlines centred. No QR/barcode.
- Patient block: 2 columns, Medical Record #, Visit #, Lab #, Sampled, Result
  Reported, Center, Consultant (blank), **contact number printed in full**.
- Table: Test | Result | Reference Range | Units (CBC) but Units/Reference swapped
  on Special Chemistry same branch — inconsistency. Centred department title,
  panel subheading row. No rules/zebra. Black-on-white body.
- Flagging: **none**. Reference: M=/F=, Adult=/Newborn= inline bands.
- Interpretation: none on lab sheets; ultrasound organ narrative + IMPRESSION.
  No method/specimen/trend.
- Verification: bold "Electronically verified report, signature(s) not required"
  above 3–4 consultant credentials row; printed-at branch + timestamp +
  "Not for Medicolegal/Court use". No named verifier.
- Footer: Karachi dark Urdu service banner; PCR price promo line on CBC —
  marketing inside clinical document. ISO strip Karachi only.
- B/W safety excellent (pure black body); phone readability good (large type),
  wrapped reference bands misalign at small size, no QR for WhatsApp copies.

### Low-count corroboration (not in frequency base)
- **SKMCH** counted in base above at n=4. **Indus (n=2, PCR only):** department-in-
  title "Investigation Result (MOLECULAR BIOLOGY)", large centred QR, APPROVED
  RESULT stamp, Parameter|Result (Unit)|Normal Values, remarks with false-negative
  caveats; no contact/sign-off/footer, blank fields, purple NEGATIVE/black POSITIVE.
- **Ziauddin (n=1, bone marrow):** verdict-first boxed Conclusion + Comments before
  detail, clinical history, previous CBCs in prose, DUPLICATE badge, Page 1 of 2,
  multi-campus footer; no ranges/flags/QR.
- **TestZone (n=1, LFT):** clean airy layout, TEST|REFERENCE|UNIT|RESULT (range
  before result), red-bold abnormal only, QR bottom-right, grey electronically-
  verified band, 6-consultant block, EQA logos footer; blank CNIC/MR printed.
- **Fatima Memorial (n=1, uric acid):** SKMCH-like template — Department of
  Pathology, TEST|NORMAL|UNIT|accession-headed result, zebra, requested/received/
  reported trio, Report Destination, electronically-verified band, named Sr.
  Medical Technologist, 10-consultant roster; no QR, flagging unobservable.
- **Zero-specimen labs** (Liaquat National, Genome, South City, Al-Noor): reports
  login-gated, no public sample. Genome/Al-Noor brand assets are gradient-heavy
  and B/W-unsafe; expired accreditation copies displayed (Genome) — do not copy.

---

## Cross-lab synthesis (base = 10 labs with ≥4 specimens, 62 reports)

### Pattern frequency
| Pattern | Labs |
|---|---:|
| Department/panel title above table | 10/10 |
| Electronically-verified / computer-generated / e-signed line | 10/10 |
| Age/sex/phase-specific reference bands printed | 9/10 |
| Blank/empty fields printed instead of hidden | 9/10 |
| Single-test report leaves most of A4 blank | 10/10 |
| Consultant roster footer (3–12 names) | 7/10 |
| Page X of Y somewhere | 7/10 |
| Bilingual Urdu + English lab name | 6/10 |
| Previous/trend result columns in table design | 6/10 (populated 4/10) |
| QR code on report | 5/10 |
| Red abnormal flagging | 3/10 |
| **No abnormal flagging at all** | **7/10** |
| Systematic H/L letters or arrows | 0/10 (one arrow, IDC) |
| Distinct critical/panic visual style | **0/10** |
| Named individual verifier (+registration no.) | 1/10 (Excel; SKMCH/FMH technologist) |
| Method/analyser stated | selective, mostly special tests |
| Patient phone/CNIC fields on report face | 6/10 |

### Best-in-class per element
- **Header:** Chughtai (logo, name, tagline, QR, accreditation seal, one skeleton
  across departments/years) + Dow bilingual masthead. Branch address+UAN in header
  (IDC/Citilab) beats footer-only.
- **Patient strip:** Dow's sparse 6-field legibility + Shifa/SKMCH timestamp trio
  (ordered/collected-or-received/reported-or-verified) + SKMCH Report Destination.
  Compact 2–4 columns, never stacked full-width sections.
- **Table:** Chughtai/IDC/SKMCH dated result columns (current + previous);
  department band with times; grey panel bar + sub-sections (IDC urine/semen);
  Test widest, Result bold and emphasised, Unit narrow, Reference adjacent.
- **Flagging:** nobody is good. Chughtai/IDC/SKMCH red-bold is the ceiling and it
  fails B/W. LabFlow must beat the market: red + bold + H/L + arrow, critical =
  distinct treatment (boxed/inverted + "CRITICAL" tag), never colour alone.
- **Single-analyte:** Chughtai hero (giant value, category word, band chart,
  legend, plain-English explainer) — adapt without traffic-light slop; keep
  category bands clinically sourced.
- **Interpretation:** Shifa comments (follow-ups, correlate, method warnings),
  Excel OGTT/vitamin-D matrices, Citilab HbA1c/PCR blocks, Chughtai OPINION /
  boxed IMPRESSION, Ziauddin verdict-first conclusion for narrative reports.
- **Verification:** Excel named e-signatory + PMDC# + audit timestamps, plus the
  universal electronically-verified line (horizontal, readable — not vertical).
  Roster optional small; accountable verifier mandatory.
- **Footer:** Chughtai one-line contact; Shifa printed-on/by/page baseline;
  "Software by LabFlow" tiny grey (locked rule) — no real lab brands the software.

### Common Pakistani-lab weaknesses LabFlow must NOT copy
1. Zero or colour-only abnormal flagging; no critical tier (7/10 + 3/10).
2. Printing blank fields, full phone/CNIC, both-sex/all-age reference dumps
   without highlighting the patient's band.
3. Half-to-80%-blank single-test A4 pages; footer pinned far from the result.
4. Consultant-roster prestige walls (5–12 names) with no accountable verifier.
5. Vertical margin disclaimers, watermarks over data, marketing/award/app-store
   banners inside the clinical document.
6. Template drift by branch/year/department; spelling errors in fixed text;
   inconsistent column order and identifier names (Lab No vs Invoice No).
7. Unlabelled result column (Citilab), accession-as-header (SKMCH/FMH),
   "Printed By: User", Final-vs-Preliminary contradictions (IDC).
8. No QR/verification route (5/10) — fatal for WhatsApp-forwarded PDFs.
9. ALL-CAPS analyte names, dotted leaders, tiny footer type — phone-hostile.
10. Login-gated reports with no public sample (4 labs at zero specimens).

### AI-slop / generic-SaaS patterns to avoid vs authentic PK conventions to keep
Avoid: gradients/glassmorphism/rounded-card-per-analyte, emoji/icon rows, pill
badges on every row, KPI tiles/health-score gauges/sparklines, stock doctor/flask
art, DNA watermarks, fake QR/accreditation/signature script, invented consultant
rosters, traffic-light decoration, perfectly-filled demo data, dashboard squeezed
onto A4, tenant colour used decoratively near results (red must mean abnormal).
Keep: Department of Pathology / department + panel titles; MR No / Lab No / Case
No / Accession dual IDs; Age/Gender combined; Referred By / Consultant / SELF;
Sampled/Collected, Received, Reported, Verified timestamps; TEST | RESULT | UNIT |
REFERENCE RANGE order doctors expect; previous-result dated columns; M=/F= bands
(with own band highlighted); "Electronically verified report, no signature(s)
required"; consultant name + MBBS/FCPS/M.Phil + specialty; "correlate with clinical
picture"; *RECHECKED / result-reconfirmed notes; Page X of Y + printed-on;
branch locality + landmark address + UAN/WhatsApp number; one restrained Urdu line
where tenant uses it; ISO/PHC/PNAC line only while actually held and current.

### B/W-print and phone/WhatsApp readability
B/W: most bodies are black-on-white and photocopy well (Al-Khidmat, Shifa, Dow,
AKUH layouts); the failure is semantic — red-only flags (Chughtai, IDC, SKMCH,
TestZone) vanish, gradient logos (Genome, Al-Noor) turn to mud, dark banners
print as heavy blocks. LabFlow flags must survive mono laser: bold + H/L + arrow
+ critical box, colour as reinforcement only.
Phone/WhatsApp: A4 portrait PDFs are readable zoomed, but tiny roster/footer type,
4-column trend tables, far-right results and blank-half pages force pinch-zoom and
look empty in thumbnail preview. Keep result numerals large, ≤2 previous columns
on patient copy, QR + short verification code for forwarded copies, native text
PDF (not photo), result column scannable at small size.

## Ranked design rules for the LabFlow prototype
1. Result is the hero: compact patient strip (≤25% page), department/panel title,
   table starts high; metadata never eats half the page (current LabFlow defect #1).
2. Flagging beats the market: abnormal = bold + red + H/L + arrow; critical =
   boxed/inverted + CRITICAL tag + notified-whom/when footnote (Shifa panic note);
   qualitative Positive/Reactive/Detected boxed. All B/W-safe.
3. Table: Test | Result | Flag | Unit | Reference Range | Previous (dated, ≤2,
   collapse when empty — AKUH/Shifa empty-column lesson). Repeat patient strip +
   header on continuation pages.
4. Patient strip: name, Age/Sex, MRN, accession/case no., referred by, branch;
   collected → received → reported/verified timeline; hide empty fields; never
   print CNIC/full phone by default; age OR DOB, PK date format DD-MMM-YYYY.
5. Header: tenant logo + lab name (Urdu line optional) + branch address + UAN/
   WhatsApp big; QR top-right sized sanely; FINAL/PRELIMINARY/AMENDED status chip
   derived from one state (no IDC-style contradiction).
6. Reference ranges: patient's applicable age/sex band only, highlighted;
   full band table only for genuinely stratified tests (hCG/TSH) with own band
   marked; tiered category bands (lipids, vitamin D, HbA1c, Anti-CCP scale)
   clinically sourced, illustrative ranges labelled for pathologist sign-off.
7. Single-test state: Chughtai-style hero value + category + scale + 2-line
   interpretation + method/specimen — page must not look 70% empty.
8. Interpretation block: remarks/opinion/pathologist comments, method + specimen
   type, repeat/rechecked notes, correlate-clinically line; narrative reports
   verdict-first (Diagnosis/Impression boxed before detail).
9. Amended state: compact banner + what-changed line + superseded version ref;
   never a red 4-version history dominating the page.
10. Verification: named verifier + qualification (+reg. no. if held) + verified
    datetime, electronically-verified line horizontal; consultant roster small
    and department-filtered or omitted; one-line footer contact + Page X of Y +
    printed-on + tiny grey "Software by LabFlow" only.
