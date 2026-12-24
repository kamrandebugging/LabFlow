> Converted from `docs/LabFlow Doc 03_ Core Lab Modules.html` (LabFlow repo, `main`) on 2026-12-03.
> Inline SVG diagrams in the original are shown as their text labels —
> see the original HTML file for the visual diagram.

# LabFlow — Doc 03: Core Lab Modules

Doc 03 of 10 · v1.3 · 2026-10-20 · Depends on Doc 01 v2.1 and Doc 02 v1.3

Modules: patients, catalog, billing, samples, results, reports — behaviour and API.
Audience: the developer building LabFlow v1. Stack and schema are not re-decided here; they come from Doc 01 and Doc 02.

**Changes in this version (v1.3)** — a small fix pass only. Six fixes; no other section was touched.

- **1 — Rejection-notice language (§5.4, Celery tasks).** `samples.notify_rejection` no longer uses "the patient's language". It now uses "the tenant default language — the `tenant_setting` key `report_default_language` (Doc 04 §10.2)", and states that Doc 02 has no per-patient language column, so the tenant default is used until a per-patient language exists (OQ-30, Doc 07). Same wording as §5.6 RP-6, so the two sections agree. This resolves the item flagged in the v1.2 changelog.
- **2 — Workflow 3 caption (§7.3).** "Status stays collected while in transit" replaced with: "Status does not change while the transfer is open — a sample transferred from `received` stays `received` until the destination confirms receipt. Exactly one branch holds the sample at any time." The diagram body is unchanged. This resolves the second item flagged in the v1.2 changelog.
- **3 — Inputs version (§1.3).** "Doc 01 — Architecture Overview v2" now reads "Doc 01 — Architecture Overview v2.1".
- **4 — Reject endpoint error (§6.5).** `409 transfer_already_open` added to the `POST /api/v1/samples/{id}/reject` error list. SM-7 and §10 already said an open transfer blocks rejection.
- **5 — Result-entry endpoint error (§6.6).** `409 transfer_already_open` added to the `POST /api/v1/samples/{id}/results` error list, for the same reason.
- **6 — Transfer test scenarios (§12).** Two scenarios added: T-50 (transfer cancel) and T-51 (transfer mark-lost). The §12 intro count is updated from 49 to 51 named scenarios.

**Nothing else changed.** No other section was touched; the v1.2 changes are accepted and stay as written, including the v1.2 changelog below.

**Changes in this version (v1.2)** — this version syncs Doc 03 with Doc 02 v1.3, which accepted amendments A-7, A-8, A-9, A-10 and A-14 (revised) after v1.1 was written. OQ-25 is resolved in Doc 02 v1.3.

- **1 — Proposed labels removed (§1.4, §4.2 BS-5, §5.1, §5.2, §5.4, §5.6).** `sample_test`, `staff_branch`, `patient_contact`, `patient_consent`, `test_price` and `sample_transfer` are no longer marked "(Proposed in Doc 02)"; references now read "Doc 02 v1.3".
- **2 — `sample_transfer` status and times (§2 R-6, §5.4 SM-7).** Rewritten to Doc 02 v1.3 (A-9): `status` is `open | received | cancelled | lost` (application-enforced); `dispatched_at` is set when the transfer is created — the moment the sending branch hands the sample to the courier; `received_at` is set at receipt. A lost transfer does **not** change `sample.status`: the sample is resolved through reject-sample (SM-8) and recollect (SM-9).
- **3 — Transfer state rule (§5.4 SM-7, §5.4 state machine caption, §6.5).** Transfer is allowed only from `collected` or `received`. An `in_process` sample cannot transfer; the §6.5 transfer endpoint returns `409 invalid_state_transition`.
- **4 — Delivery language (§5.6 RP-6).** The delivery message no longer uses "the patient's language" — Doc 02 has no patient language column. It uses the tenant default from the `tenant_setting` key `report_default_language` (Doc 04 §10.2) until a per-patient language exists (OQ-30, Doc 07).
- **5 — Token validity from a setting (§5.6 RP-8).** New tokens take `expires_at` from the `tenant_setting` key `report_link_validity_days`, with the platform default of 7 days when the row is absent. Tokens already issued are unchanged: `expires_at` is stored per row in `report_access_token` (Doc 02 §5.7). The hard-coded `REPORT_LINK_TTL_DAYS = 7` sentence is removed.
- **6 — Doc 04 transfer endpoints (§5 intro, §5.4 SM-7, §6.5).** `POST /api/v1/transfers/{id}/cancel` and `POST /api/v1/transfers/{id}/mark-lost` (Doc 04 §15.2) are added to the §6.5 Samples table with roles O M, sending-branch scope; SM-7 points to Doc 04 §9.2 for cancellation and loss. A note in §5 states that branch CRUD, `staff_branch`, tenant-status, settings and export endpoints live in Doc 04 §15.2, not in this document.
- **7 — Result entry at collection centres (§5.5 RS-3).** Added: at a branch where `branch.is_collection_centre = true` and `branch.result_entry_enabled = false` (Doc 02 v1.3, A-8), result entry is refused with `403 result_entry_disabled_at_branch`, regardless of the sample state. RS-3's sample-state rule is unchanged.
- **8 — Billing hold key named (§5.3 BL-9, §5.6 RP-7).** "Per-tenant setting" wording replaced with the concrete key: `tenant_setting` key `billing_hold_enabled` (Doc 04 §10.2), default `false`. No other change.
- **9 — Resolved items recorded (§13.1).** The OQ-25 row now cross-references its resolution in Doc 02 v1.3 §20, and a note records that Doc 02 v1.3 accepted A-7, A-8, A-9, A-10 and A-14 — so A-4, A-5 and A-6 are the only Doc 03 amendments still Proposed.
- **10 — Amendments register refreshed (§14).** Status column now states: A-1 to A-3 accepted in Doc 02 v1.2; A-7 to A-10 and A-14 (revised) accepted in Doc 02 v1.3; A-11, A-12, A-13 accepted in Doc 01 and this document. A-4, A-5, A-6 remain Proposed in Doc 03 only.

**Deliberately not changed, and why.**

- §8 (result engine), §9 (PDF spec), §10 (concurrency), §11 (TAT), §15 (NOT built), §16 (talking points) and §17 (glossary) are untouched — no numbered change names them. §12 (test plan) is also untouched: no change above names a §12 edit, so existing scenarios (for example T-24 on transfers) stand as written.
- §7 workflow diagrams and captions are untouched (§7 is not named above). Two captions are now shorthand rather than exact: workflow 3 says "status stays collected while in transit" (a sample transferred from `received` also stays in its state while in transit), and workflow 7 shows the token life as "7 days" (now the default from change 5, not a fixed value). Flagged here instead of silently rewritten.
- §5.4 (Celery tasks) still says the rejection notice uses "the patient's language". Change 4 names RP-6 only, and Doc 04 §10.2 defines `report_default_language` for delivery messages and the report summary block — not for rejection notices. The line is left as written and flagged for the author, rather than fixed by guessing a key.

## 1. Purpose, scope, inputs and assumptions

### 1.1 Purpose

Doc 01 fixed the architecture. Doc 02 fixed the data model. This document fixes the **behaviour** of the six core lab modules: what each module does, which rules it enforces, which API it exposes, which states it moves through, and what happens when something goes wrong. After reading it, a developer should be able to build these modules without inventing rules, and defend every rule in review.

### 1.2 Scope

| In scope (this document) | Out of scope (owner document) |
| --- | --- |
| Patients: registration, search, duplicate handling, soft delete | Revenue share, partner statements (Doc 05) |
| Catalog: tests, panels, prices, reference ranges | n8n workflow internals (Doc 06) |
| Billing: invoices, payments, refunds, discounts, cancellation | Screen layouts and frontend behaviour (Doc 07) |
| Samples: collection, labels, transfer, receipt, rejection, recollection | Auth design, token policy, threat model (Doc 08) |
| Results: entry, flags, verification, approval, amendment | Multi-branch tenancy mechanics (Doc 04) — this document only states the branch rules the modules need |
| Reports: PDF generation, versioning, delivery, patient access link | Platform (public schema) endpoints — out of scope except by reference |

### 1.3 Inputs

- **Doc 01 — Architecture Overview v2.1.** Stack: Django 5 + DRF, PostgreSQL 16, django-tenants (schema-per-tenant), Redis + Celery, WeasyPrint with Noto Nastaliq, Caddy on-demand TLS. PKR only. English + Urdu UI. Flows in Doc 01 §12 (Flow A registration to sample, Flow B results to delivery, Flow C revenue share). Queues and retry policy in Doc 01 §13. Patient report link in Doc 01 §14. Goals G1 (PDF p95 ≤ 60 s after approval), G2 (delivery attempt p95 ≤ 2 min), G3 (common reads p95 ≤ 300 ms), G6 (patient opens report in ≤ 2 clicks).
- **Doc 02 — Database Schema v1.3.** Ground truth for every table, column, status value and constraint named here. Where this document needs something Doc 02 does not have, it is marked **Proposed** and listed in §14. Nothing in Doc 01 or Doc 02 is silently changed.
- **Research report for Doc 03** (2026-10-20): sourced findings on lab practice, standards and products, summarised in §2 with citations.

### 1.4 Consistency check against Doc 01 and Doc 02

Result: PASS — no conflicts. All required items were confirmed in Doc 02 before this document was written:

| # | Item checked | Result | Where in Doc 02 |
| --- | --- | --- | --- |
| 1 | Partial unique index on settlement (partner, period) `WHERE status <> 'CANCELLED'` | Present — `uq_settlement_partner_id_period` on `(referral_partner_id, period)` | §5.8, §7, §18 |
| 2 | `sample_test` table links a sample to its ordered tests | Present (Doc 02 v1.3) — `sample_id`, `invoice_item_id`, `test_id`; `UNIQUE (sample_id, test_id)`. A result is expected exactly when a `sample_test` row exists; pending results are `sample_test` rows with no approved result | §5.5, §20 |
| 3 | `staff_branch` table for branch assignment | Present (Doc 02 v1.3) — composite PK `(staff_user_id, branch_id)`, pure join. Tenant-wide roles (`owner`, `pathologist`) have `branch_id` NULL on `staff_user` and no `staff_branch` requirement; branch-scoped roles (`manager`, `reception`, `technician`) need at least one `staff_branch` row | §5.1, §20 |
| 4 | Consistent table naming | Consistent — singular snake\_case tables, singular columns, Django `Meta.db_table` | §2 |
| 5 | `share_ledger_entry` immutable, status derived | Confirmed — fully immutable (`REVOKE UPDATE/DELETE`), no `status` or `settlement_id` column; entry status is derived from `settlement_line → settlement.status` | §5.8, §6 (OQ-22 resolved) |
| 6 | `payment.kind` separate from `payment.method` | Confirmed — `kind` is `payment | refund` (CHECK), `method` is `cash | card | bank_transfer | easypaisa | jazzcash | other` (CHECK); `amount` is always positive, `kind` supplies the sign | §5.4, §12 (OQ-23 resolved) |
| 7 | Complete seed data with component tests | Confirmed — idempotent seed (`get_or_create` on natural keys): roles; starter catalogue CBC, LFT, RFT, HbA1c, Lipid Profile, Blood Sugar, Urine R/E, TSH; four starter panels with component tests via `panel_test`; each component test has `reference_range` rows (at least adult-M and adult-F); `notification_template` rows in `en` and `ur` | §16 |
| 8 | Known limitation: one report per sample | Confirmed as a stated limitation — one `report` row per sample; corrections are new `report_version` rows; several PDFs per visit are accepted for v1 | §11 (OQ-15 resolved) |

### 1.5 Assumptions

- **AS-1.** One tenant is one lab organisation; a branch is a physical site of that lab, including collection centres. A collection centre is a branch row with `is_collection_centre = true` that can collect and transfer, and cannot enter results unless the owner enables it (OQ-27 resolved, §13).
- **AS-2 (Assumption).** A bilingual (English + Urdu) report is a product differentiator, not a verified legal requirement. No source found requires Urdu lab reports in Pakistan (§2, R-17). v1 ships English reports with an Urdu patient-summary block (§9); the legal position is **Unverified**.
- **AS-3 (Unverified).** Punjab Healthcare Commission (PHC) MSDS wording: the MSDS text available to this project is the Khyber Pakhtunkhwa HCC edition, which states it adopts the PHC standards. It is used as a strong proxy. Verbatim Punjab wording must be confirmed from PHC before any compliance claim.
- **AS-4.** CAP checklist item numbers cited in §2 come from 2019 CAP training material. They show the expected practice; they are not re-verified against the current CAP checklists.
- **AS-5.** ISO 15189 report-content detail in §2 and §9 derives from an accreditation checklist based on the 2012 edition. ISO 15189:2022 is the current edition; its full text is paid and was not read. LabFlow does not claim ISO 15189 compliance.
- **AS-6.** Healthwire's lab software feature set could not be verified beyond one marketing sentence (§2, R-16). It is treated as a marketplace channel, not a documented LIS competitor.
- **AS-7.** Staff authenticate as `staff_user` rows; how login works is Doc 08. This document only states which roles may call which endpoints.

## 2. Research findings

Each finding is paraphrased from the cited source. The last column states the design change it caused in this document. Items marked **Assumption** or **Unverified** are not treated as facts anywhere else in this document.

| # | Finding | Source | Design change in LabFlow v1 |
| --- | --- | --- | --- |
| R-1 | Standard specimen rejection reasons are consistent across sources: unlabelled, mislabelled, haemolysed, insufficient volume, wrong tube or container, clotted, lipemic, damaged or delayed transport, missing barcode. A 12-month study of 453,171 samples reported a 6% overall rejection rate, with fibrin clots and inadequate volume the most frequent causes for biochemistry tests. | [Specimen rejection in laboratory medicine: Necessary for patient safety?](https://pmc.ncbi.nlm.nih.gov/articles/PMC4622196/) (PMC) | Rejection is a coded reason, not free text (§5.4). Reason codes follow this list. Rejection rate is a tracked quality metric (§11). The reason code is stored in `sample.rejection_reason_code` with `sample.rejection_note` (Doc 02 v1.2, amendment A-2 accepted, §14). |
| R-2 | WHO guidance: a lab must set rejection criteria and enforce them. On rejection it records the reason, informs the requester promptly, and requests recollection. The rejected specimen record is kept pending a final disposition decision — rejection is not deletion. | [WHO Laboratory Quality Management System, Module 5 — Sample Management](https://extranet.who.int/hslp/who-hslp-download/package/501/material/179) | `sample.status = rejected` is a terminal, auditable state (§5.4). A rejection fires a notification task, and a recollection action creates a new sample; the rejected row is never deleted. |
| R-3 | Patient identification uses at least two identifiers (for example full name plus date of birth, or name plus MRN). Room or bed number, initials and diagnosis are not acceptable identifiers. Containers are labelled at the time of collection, in the presence of the patient. | [Patient Identifiers Guide: The 2-Identifier Rule & NPG Standards](https://www.hipaaexams.com/blog/patient-identifiers) (secondary summary of Joint Commission goals) | The sample label carries two identifiers (name + MRN, plus date of birth where known) (§7, workflow 2). Collection requires the patient record to exist first — no sample without a patient (§5.4). |
| R-4 | WHO label content for a sample: patient first and last name, a unique identification number, the test requested, date and time of collection, and the initials of the person collecting. | [WHO LQMS Module 5 — Sample Management](https://extranet.who.int/hslp/who-hslp-download/package/501/material/179) | Label payload in §7 workflow 2: accession ID (Code128), patient name, MRN, collection date-time, collector. All are fields Doc 02 already stores (`accession_id`, `collected_at`, `collected_by`). |
| R-5 | PHC-origin MSDS for clinical laboratories: sample transport between sites must be recorded; collection centres linked to a lab must appear on its Registration Certificate / Licence; referral of specialised tests to another lab needs a signed MOU. | [MSDS for Clinical Laboratories (PHC-origin, KP HCC edition — Punjab wording Unverified, AS-3)](https://hcc.kp.gov.pk/wp-content/uploads/2024/01/MSDS-for-Clinical-Laboratories.pdf) | Every inter-branch movement is a `sample_transfer` row plus `TRANSFERRED_OUT` / `TRANSFERRED_IN` events (§5.4). Chain of custody is reconstructable from `sample_event` alone. |
| R-6 | Transport must protect sample integrity: temperature control, time limits, sealed packaging. Full dangerous-goods packaging rules (triple packaging, UN categories) exist for infectious substances in transit. | [WHO LQMS Module 5 — Sample Management](https://extranet.who.int/hslp/who-hslp-download/package/501/material/179) | v1 records dispatch and receipt times on `sample_transfer` (Doc 02 v1.3, A-9): `dispatched_at` is set when the transfer is created — the moment the sending branch hands the sample to the courier — and `received_at` is set at receipt; the row also carries `status` (`open | received | cancelled | lost`, application-enforced). Late receipt is flagged at the bench. Full transport-condition compliance (temperature logs, UN packaging) is NOT built in v1 (§15). |
| R-7 | Two-person verification is the established pattern: one person enters results, a second person validates them (OpenELIS logbook entry then supervisor validation; SENAITE moves a sample to "To be verified" and requires verification by someone other than the analyst). | [Capabilities — OpenELIS Global](https://openelis-global.org/features-and-functionality/); [SENAITE — Open Source LIMS](https://www.senaite.com/) | Result entry and approval are separate endpoints with separate roles (§5.5, §6). Approval writes an append-only `result_approval` row. Self-approval is restricted by rule RS-6 (§5.5). |
| R-8 | Critical (panic) values need immediate notification of the responsible clinician, with the notification recorded: date, time, who notified, who was notified (a first name alone is not enough), and the result. Phone notification requires read-back, recorded. Electronic transmission with confirmed receipt needs no read-back. | [CAP — How to Properly Format Result Reports, Report Elements Part 2 (2019 training material, AS-4)](https://documents-cloud.cap.org/appsuite/learning/AP3/LMD/GoodLabDecisions/04_FrmtRsltRprts/story_content/external_files/Report%20Elements%20Part%202_2019_Proof.pdf) — items COM.30000, COM.30100 | Critical values are real behaviour in Doc 02 v1.2 (amendments A-1 and A-3 accepted, §14): `reference_range` carries `critical_low` / `critical_high`, `result.flag` includes `critical`, and the notification is recorded in `critical_notification` with read-back (§8.5). |
| R-9 | A delta check compares a current result with the same patient's previous result to catch misidentification or interference. CLSI AUTO-10 / AUTO-15 frame it as one rule inside autoverification, with lab-set thresholds validated on local data. | [Designing and validating an autoverification system (PMC)](https://pmc.ncbi.nlm.nih.gov/articles/PMC9344865/) | v1 shows a delta warning to the pathologist at approval time, computed at read time from the previous approved result (§8.6). Full autoverification is NOT built in v1 (§15) — no result is ever auto-approved. |
| R-10 | Reference intervals vary by age and sex (for example haemoglobin and creatinine differ by sex; alkaline phosphatase shifts in adolescents). Accreditation checklists expect the interval quoted on the report to be relevant to the patient's age and sex. | [ISO 15189 Assessment Worksheet (NATA)](https://nata.com.au/files/2021/05/ISO-15189-Assessment-Worksheet-For-Laboratory-use.pdf) | Range selection uses patient sex and age *at collection* against `reference_range` rows, exactly as Doc 02 §10 specifies (§8.2). The range actually used is printed on the report (§9). |
| R-11 | Results are quantitative (number + unit), semi-quantitative (trace, 1+, titre) or qualitative (positive / negative, narrative). Validation differs by type: range checks apply only to numeric results. | [Some Principles of Laboratory Testing (NurseKey)](https://nursekey.com/2-some-principles-of-laboratory-testing/) | `result.value` stays `text` (OQ-25 resolution, §8.1). The engine parses to Decimal only when the matched range is numeric; qualitative values are matched against an expected set (Proposed column, §14, A-4). |
| R-12 | Corrected reports must be identified as corrected, show original and corrected data in sequence, and the original must be retained (paper) or electronically linked. Errors are notified promptly to the ordering clinician. Multiple corrections are referenced in order. | [CAP Report Elements Part 2 (2019)](https://documents-cloud.cap.org/appsuite/learning/AP3/LMD/GoodLabDecisions/04_FrmtRsltRprts/story_content/external_files/Report%20Elements%20Part%202_2019_Proof.pdf) — items GEN.41307, GEN.41310, GEN.41312; also CLIA 42 CFR §493.1291(k) | Reports are never edited. An amended result produces a new `report_version`, `report.status = amended`, and the PDF carries an amended notice naming the changed test, the old value and the new value (§5.6, §9.4). |
| R-13 | Report content expected by ISO 15189 accreditation checklists: identification of the examination and method where appropriate; issuing lab; patient identification on every page; requester; date of primary sample collection; sample type; results with units; biological reference intervals; interpretation or comments where appropriate (including sample-quality caveats); and the person who reviewed and authorised release. | [LASF10 Checklist for ISO 15189 (checklist based on the 2012 edition, AS-5)](https://formsphilippines.com/viewform/2764/checklist-for-iso-15189); current edition: [ISO 15189:2022 (ISO product page)](https://www.iso.org/standard/15189?browse=ics) | The PDF specification in §9 makes every one of these a printed field, including page X of Y and patient ID in every page footer. |
| R-14 | CAP report elements: lab name and address; patient name and ID number; ordering physician; collection date and time; report release date; specimen source where applicable; results with units; reference intervals; specimen conditions that limit adequacy; name and address of any referral laboratory used. | [CAP — Regulatory and Accreditation Resources](https://documents-cloud.cap.org/appsuite/learning/AP3/LMD/Regulatory/01_Orientation/story_content/external_files/LMD_Resources.pdf) — item GEN.41096 | §9 header block includes lab name and branch address, ordering / referral partner where present, and a specimen-condition note when the sample carried a caveat. Referral-lab reporting is NOT built in v1 (§15) because v1 has no referral-out workflow. |
| R-15 | There is no single TAT definition: most labs measure receipt-to-report, physicians expect order-to-report. One published outpatient workflow timestamps sampling start/end, sorting, analyser scan, result entry, verification and reporting; the pre-analytical phase is the largest TAT contributor. SENAITE shows per-analysis due times with late analyses highlighted. | [Factors Affecting Turnaround Time in the Clinical Laboratory (PMC)](https://pmc.ncbi.nlm.nih.gov/articles/PMC6416806/); [Strategies to shorten turnaround time in outpatient laboratory (PMC)](https://pmc.ncbi.nlm.nih.gov/articles/PMC9550964/) | LabFlow records every milestone timestamp (`sample_event`, `report.finalised_at`) and defines v1 TAT explicitly as collected → finalised, with the definition stated wherever TAT is shown (§11). Per-test TAT targets are a Proposed amendment (§14, A-5). |
| R-16 | OpenELIS Global (MPL 2.0, Java/Spring + React, FHIR R4) is the closest open-source analogue: registration with duplicate prevention, barcode sample tracking, two-phase result entry/validation, TAT and rejection dashboards. Its costs are a Java stack and community support. SENAITE (GPLv2) enforces second-person verification but sits on the legacy Plone/Zope stack. Bahmni embeds OpenELIS inside a full hospital system — heavy for a standalone small lab. Healthwire (Pakistan) sells an H-Cloud "Laboratory Management Software", but only one marketing sentence about it is verifiable; its verifiable lab activity is a consumer test-booking marketplace with home sampling and cash / card / JazzCash payment. **Healthwire LIS features: Unverified.** | [Capabilities — OpenELIS Global](https://openelis-global.org/features-and-functionality/); [SENAITE](https://www.senaite.com/); [Laboratory — Bahmni](https://www.bahmni.org/laboratory); [Healthwire H-Cloud — More Efficiency, Better Care](https://www.healthwireapp.com/home-page.html) | Workflow ideas are borrowed (two-person verification, worklists, rejection KPI); the products are not. LabFlow stays a focused LIS on Django; no HIS features in v1 (§15). Healthwire is noted only as a possible future booking channel (Doc 06). |
| R-17 | PHC (Punjab Healthcare Commission Act 2010) registers and licenses labs against MSDS. PHC-origin MSDS indicators relevant here: every lab record has a unique ID; electronic patient records; only authorised persons make entries; every entry is dated, timed and attributable; a computerised reporting system; critical results and notifiable diseases are reported; a minimum reporting time per test is documented; patients access reports through a specific code. **No source found requires Urdu-language reports** (AS-2). | [MSDS for Clinical Laboratories (PHC-origin, KP HCC edition)](https://hcc.kp.gov.pk/wp-content/uploads/2024/01/MSDS-for-Clinical-Laboratories.pdf); [Punjab Healthcare Commission (Wikipedia)](https://en.wikipedia.org/wiki/Punjab_Healthcare_Commission) | These indicators map to existing design: unique MRN and accession IDs (Doc 02 §9), append-only audit (§3, P-3), the 7-day patient access token (§5.6), per-test reporting-time targets (Proposed, A-5). LabFlow does not claim "PHC compliant" anywhere — compliance is assessed by inspection. |
| R-18 | Payment methods in routine use in Pakistan: cash (still the default at small labs), Easypaisa and JazzCash mobile wallets, bank transfer via 1LINK IBFT, and Raast — the State Bank of Pakistan's instant payment system, launched January 2021, where a Raast ID is typically the customer's mobile number. The "cash is dominant" claim comes from payments guides, not an official statistic. | [Raast — State Bank of Pakistan](https://www.sbp.org.pk/our-subsidiaries/raast); [Top payment methods in Pakistan (Wise)](https://wise.com/gb/hub/payment-methods/pakistan); [Pakistan Payment Guide: Raast, JazzCash & Easypaisa (Help2Pay)](https://www.help2pay.com/article-pakistan-payment-guide.html) | Doc 02's `payment.method` enum (`cash | card | bank_transfer | easypaisa | jazzcash | other`) already covers this; Raast payments are recorded as `bank_transfer` with the Raast ID in `payment.reference` (§5.3). No gateway integration in v1 (§15) — payments are recorded, not processed. |

Full research notes: internal research report for Doc 03, 2026-10-20 (25 sources). Caveats AS-2 to AS-6 apply to R-8, R-13, R-16, R-17 and R-18 wherever they are used later in this document.

## 3. Design principles for these modules

Every rule in §5 and §6 traces back to one of these principles. When a new case is not covered by a rule, decide by the principles in this order — P-1 outranks all others.

| # | Principle | What it means in these modules |
| --- | --- | --- |
| P-1 | **Patient safety first.** | A wrong result on the wrong patient is the worst failure this system can produce. Two identifiers on labels (R-3), no sample without a patient, no flag ever guessed (§8.1), no silent merge of duplicate patients (§5.1). When safety and convenience conflict, safety wins and the friction is documented, not hidden. |
| P-2 | **Nothing clinical is edited in place.** | Results, approvals, payments, sample events and report versions are append-only or superseded by new rows. A correction creates a new row and moves the old row to a terminal state (`amended`). The database enforces this where Doc 02 says so (`REVOKE UPDATE/DELETE`); the API never exposes an update path for these rows. |
| P-3 | **Every write is audited.** | Every create, state change and sensitive read writes an `audit_log` row in the same transaction: actor, role, branch, action, object, before/after for state fields, timestamp. PHC-origin MSDS expects entries to be dated, timed and attributable (R-17); the audit log is how LabFlow answers "who did this, when". |
| P-4 | **Every retryable action is idempotent.** | Invoice creation and payment recording take an `Idempotency-Key`. Celery tasks are safe to run twice (§10). A retried request returns the original result; it never creates a second invoice, a second payment or a second PDF version. |
| P-5 | **Money is Decimal, end to end.** | `Decimal` in Python, `numeric(12,2)` in PostgreSQL, strings on the wire (`"1250.00"`). Never float, anywhere. Invoice totals are recomputed on the server from stored rows, never trusted from the client. |
| P-6 | **The server owns state transitions.** | Clients request actions (`receive`, `reject`, `approve`); they never PATCH a `status` field directly. Each action checks the current state and returns `409 invalid_state_transition` when the move is not legal. State machines in §5 are the contract. |
| P-7 | **Branch scope is enforced in the query, not the UI.** | Every list and detail query for branch-scoped roles is filtered by the caller's `staff_branch` rows on the server. Hiding a button is not access control. A cross-branch object is indistinguishable from a missing one (`404`), except where §4 explicitly grants visibility. |
| P-8 | **Snapshots over live references for anything printed or charged.** | Invoice items snapshot `description` and `unit_price` at billing time. The PDF prints the reference range selected at approval time. Later catalog edits never change what a patient was charged or what a report said. |
| P-9 | **Fail loud, recover by retry, never guess.** | Unparseable result value → flag NULL + mandatory pathologist review, not a guessed flag (§8.1). PDF failure → visible failed state + retry, not a silent missing report (§10). Unknown reference range → flag NULL, not the nearest range. |
| P-10 | **Boring technology, explicit trade-offs.** | One PostgreSQL database, one Celery setup, server-rendered PDF. Each "NOT built" item in §15 names what was given up and why. If a rule cannot be explained in two sentences, it does not ship. |

## 4. Roles and permission matrix

### 4.1 Roles

Roles are the `staff_user.role` values from Doc 02. Short codes are used in §5 and §6: **O** = Owner (`owner`), **M** = Branch Manager (`manager`), **R** = Receptionist (`reception`), **T** = Technician (`technician`), **P** = Pathologist (`pathologist`).

| Role | Scope | One-line job in these modules |
| --- | --- | --- |
| Owner (O) | Tenant-wide | Owns the lab: catalog, prices, ranges, all branches, refunds, report voiding. |
| Branch Manager (M) | Assigned branches (`staff_branch`) | Runs a branch day to day: discounts, refunds, sample oversight, delivery retries. |
| Receptionist (R) | Assigned branches | Front desk: patient registration, billing, payments, sample collection, labels. |
| Technician (T) | Assigned branches | Bench work: sample receipt and processing, result entry, sample rejection at the bench. |
| Pathologist (P) | Tenant-wide | Clinical authority: result approval and rejection, amendments, range overrides, report sign-off. |

### 4.2 Branch scoping rules

- **BS-1.** `owner` and `pathologist` are tenant-wide (Doc 02 §5.1): `branch_id` is NULL on their `staff_user` row and they need no `staff_branch` rows. They can read and act in every branch of the tenant.
- **BS-2.** `manager`, `reception` and `technician` act only in branches where a `staff_branch` row exists for them. An account with zero `staff_branch` rows can log in but every branch query returns empty and every branch write returns `403 branch_scope_denied`.
- **BS-3.** Object scope follows the object, not the caller: a patient is scoped by `patient.branch_id` (registering branch), an invoice by `invoice.branch_id`, a sample by its current holding branch (`sample.branch_id`, updated on transfer receipt). Results and reports inherit the scope of their sample.
- **BS-4.** Patient search is the one deliberate exception: a receptionist may *search* patients across the tenant by exact phone or MRN to prevent duplicate registration, but the response shows only name, MRN, sex and year of birth for out-of-branch matches — no clinical or billing history. Full detail requires branch scope. (Duplicate prevention is a patient-safety feature, R-16; the data exposure is minimised to identifiers.) Managers get the same identifiers-only exception (OQ-26 resolved, §13).
- **BS-5.** Catalog (tests, panels, prices, ranges) is tenant-wide reference data: readable per the matrix in §4.3, writable only by Owner, plus Pathologist for reference ranges. Prices live in `test_price` (Doc 02 v1.3) and are tenant-wide, so there is no per-branch price editing in v1.
- **BS-6.** A transfer moves scope: after `TRANSFERRED_IN`, the sending branch keeps read access to the sample's history via `sample_event`, but only the receiving branch can act on it.

### 4.3 Permission matrix by endpoint group

Key: **C** create, **R** read, **U** update/action, **—** no access. Branch rules BS-1 to BS-6 apply on top of every cell.

| Endpoint group | O | M | R | T | P |
| --- | --- | --- | --- | --- | --- |
| Patients (register, search, edit, soft delete) | CRUD | CRU | CRU | R | R |
| Catalog: tests and panels | CRUD | R | R | R | R |
| Catalog: prices (`test_price`) | CRUD | R | R | — | R |
| Catalog: reference ranges | CRUD | R | — | R | CRU |
| Invoices (create, read, cancel) | CRUD | CRU | CRU | R | R |
| Payments (`kind = payment`) | CR | CR | CR | — | — |
| Refunds (`kind = refund`) | CR | CR | — | — | — |
| Samples (collect, label) | CRU | CRU | CRU | R | R |
| Samples (receive, start processing) | CRU | CRU | R | CRU | R |
| Samples (transfer out / receive transfer) | CRU | CRU | CRU | CRU | R |
| Samples (reject) | CRU | CRU | CRU | CRU | R |
| Results (enter) | R | R | — | CRU | CR |
| Results (approve / reject approval) | R | — | — | — | CRU |
| Critical notifications (record) | — | C | — | — | C |
| Results (amend) | R | — | — | C | CRU |
| Reports (read, regenerate) | CRU | CRU | R | R | CRU |
| Reports (deliver, issue / revoke access token) | CRU | CRU | CRU | — | R |
| Reports (void) | CRU | — | — | — | CRU |
| Patient report access (public link, no login) | Token holder only — see §5.6 and §6.7. No staff role is involved. | | | | |

Three cells deserve a note. Reference ranges: the Pathologist can create and update ranges because ranges are a clinical decision (R-10); every range change is effective-dated and audited (P-3, P-8). Refunds: Receptionist is excluded — money leaving the till needs Manager or Owner, and the refund ceiling question is OQ-31 (§13). Critical notifications may be recorded only by a Pathologist or a Branch Manager — the two roles who own the clinician conversation (§8.5).

## 5. Modules

Each module below follows the same shape: responsibility, tables used (Doc 02 only), business rules, validation rules, state machine where the module has states, events emitted, Celery tasks, audit points, and edge cases with the chosen behaviour. Rule IDs (for example `BL-3`) are stable references for code reviews and tests.

**Branch and tenant administration is not in this document.** Branch CRUD, `staff_branch` assignment, tenant-status, tenant settings and data-export endpoints live in Doc 04 §15.2. This document lists only the two transfer endpoints from Doc 04 §15.2 that the samples module depends on (§6.5).

### 5.1 Patients

**Responsibility.** One durable identity per real person per tenant: registration, identity fields, search, duplicate prevention, contact and consent records, soft delete. Every other module points at this identity; nothing else in the system stores patient name or phone.

**Tables used.** `patient`; `patient_contact` (Doc 02 v1.3); `patient_consent` (Doc 02 v1.3); reads `branch` for `branch_code` (MRN format, Doc 02 §9).

#### Business rules

- **PT-1.** MRN is assigned by the server at registration: `MRN-{branch_code:3}-{seq:06d}` (Doc 02 §9), unique per tenant, never reused, never editable. The registering branch is stored in `patient.branch_id`.
- **PT-2.** A patient is identified by two identifiers wherever a human confirms identity: name + MRN, or name + date of birth (R-3). Phone alone is a search key, never proof of identity.
- **PT-3.** Registration checks for duplicates before insert: exact phone match, or `pg_trgm` name similarity plus same date of birth. A possible duplicate returns `409 possible_duplicate` with the candidate list (identifiers only, per BS-4); the receptionist must explicitly confirm "register anyway" to proceed. The system never merges two patients automatically — a wrong merge is a patient-safety incident (P-1).
- **PT-4.** Name, phone, sex and date of birth are editable while the patient has no finalised report. After the first finalised report, identity edits (name, sex, date of birth) require Owner or Manager and are written to `audit_log` with before/after values; already-issued PDFs are never regenerated to match — a wrong identity on an issued report is fixed by voiding and reissuing (§5.6).
- **PT-5.** Delete is soft only: `deleted_at` is set. Soft-deleted patients disappear from search but their invoices, samples, results and reports remain readable by ID for audit. Hard delete does not exist in v1.
- **PT-6.** `date_of_birth` may be NULL (patient does not know it). Age-dependent behaviour degrades explicitly: reference-range selection falls back per §8.2 and the report prints "Age: not recorded" instead of an age.
- **PT-7.** Contacts and consents (WhatsApp number, report-delivery consent) live in `patient_contact` / `patient_consent` (both in Doc 02 v1.3). Delivery to a contact with no consent row is refused by the reports module (§5.6, RP-6).

#### Validation rules

- **PT-V1.** `name`: required, 2–120 characters after trim. `phone`: required, normalised to digits with country code stripped of spaces and dashes; must be 10–15 digits. `sex`: `M | F` only (Doc 02). `date_of_birth`: a valid date, not in the future, not more than 120 years ago.
- **PT-V2.** A second patient with the same phone is allowed only through the PT-3 confirm path (families share phones).

**State machine.** None — a patient has no lifecycle states, only the `deleted_at` soft-delete marker.

**Events emitted.** `patient.registered`, `patient.updated`, `patient.soft_deleted`.

**Celery tasks.** None.

**Audit points.** Registration, every update (field-level before/after), duplicate-confirm override (with the candidate MRN shown), soft delete, and every cross-branch detail view under BS-4.

#### Edge cases

- **Same phone, different people (family).** PT-3 confirm path; both records keep the shared phone. Search by phone returns both.
- **Patient registered at branch A presents at branch B.** BS-4 search finds the record; branch B can bill against it (the invoice carries branch B), but the patient row keeps `branch_id = A`. Patient detail history remains scoped per BS-3; managers get the same identifiers-only cross-branch search as BS-4 (OQ-26 resolved, §13).
- **Newborn with no name yet.** Register under the mother's name plus "baby of" convention is a lab SOP matter, not a schema feature; the system requires a non-empty name (PT-V1). No special-case code in v1.
- **Typo in MRN on a printed label.** MRN is server-generated (PT-1) and labels are printed from stored data (§7 workflow 2), so this cannot occur from manual typing.

### 5.2 Catalog

**Responsibility.** What the lab sells and how results are judged: tests, panels and their component tests, per-branch-effective prices, and reference ranges. The catalog is configuration, not clinical data — but it is snapshotted into billing and reports (P-8) so history never moves.

**Tables used.** `test`, `panel`, `panel_test`, `test_price` (Doc 02 v1.3), `reference_range`. Seeded per Doc 02 §16.

#### Business rules

- **CT-1.** A panel is a priced bundle of component tests (`panel_test`). Ordering a panel creates one `invoice_item` for the panel and, at sample creation, one `sample_test` row per component test. Panels never nest.
- **CT-2.** Prices are effective-dated rows in `test_price`. The price charged is the row effective on the invoice date. Changing a price closes the old row and opens a new one; existing invoices are unaffected because `invoice_item.unit_price` is a snapshot (P-8).
- **CT-3.** A test with no effective price cannot be added to an invoice: `422 test_not_priced`. The lab fixes its price list instead of billing 0.00 by accident.
- **CT-4.** Reference ranges are effective-dated (`effective_from` / `effective_to`) and keyed by test, sex (`M | F | B`) and age band in days (`age_min_days` / `age_max_days`), per Doc 02 §10. Editing a range closes the current row and opens a new one; overlapping bands for the same test + sex are rejected (`422 overlapping_range`) so selection in §8.2 is deterministic.
- **CT-5.** A test may be deactivated (not orderable) but never deleted once it appears on any `invoice_item` or `result`. Deactivation does not affect samples already in flight.
- **CT-6.** Each test declares its result kind implicitly: a test is *numeric* if any effective `reference_range` row has `low` or `high` NOT NULL; otherwise it is *qualitative* (§8.4). There is no separate type flag to drift out of sync.

#### Validation rules

- **CT-V1.** Prices: Decimal string, `≥ 0`, at most 2 decimal places; a price of exactly 0 is allowed only with the test flagged free by Owner action and is still an explicit row (CT-3 still applies — the row must exist).
- **CT-V2.** Ranges: `low < high` when both are present; `unit` is required on every range row (Doc 02: `unit NOT NULL`); `age_min_days ≥ 0`; `age_max_days` NULL means "no upper bound". Adult bands start at 6570 days (18 years).
- **CT-V3.** A panel must contain at least one component test and cannot contain a deactivated test at save time.

**State machine.** None. Tests and panels have an active/inactive flag only.

**Events emitted.** `catalog.test_created`, `catalog.price_changed`, `catalog.range_changed`, `catalog.panel_changed`.

**Celery tasks.** None.

**Audit points.** Every catalog write, with before/after for price and range rows (who changed a range, and when, is a clinical-governance question — R-10).

#### Edge cases

- **Price changes between billing and payment.** Irrelevant by design: the invoice holds snapshots (CT-2).
- **Panel price vs sum of components.** The panel's own price is charged; component prices are not summed. If the panel price is missing, CT-3 blocks the panel too.
- **A range row effective in the future.** Allowed (scheduled change). Selection in §8.2 uses the sample's collection date, so a future range never rewrites a past result's flag.
- **Test in two panels.** Allowed. `sample_test` uniqueness is per sample + test, so ordering both panels for one sample produces one `sample_test` row per distinct test, linked to the first invoice item that introduced it; the second panel's overlapping component is billed (it was ordered) but tested once. This is stated behaviour, tested in §12 (T-14).

### 5.3 Billing

**Responsibility.** The money record of a visit: invoice creation with price snapshots, discounts, payments, refunds, cancellation, and the derived invoice status. Billing never touches clinical data; samples module reads the invoice to know what was ordered.

**Tables used.** `invoice`, `invoice_item`, `payment` (append-only); reads `patient`, `test`, `panel`, `test_price`, `referral_partner` (partner attribution only — share calculation is Doc 05).

#### Business rules

- **BL-1.** An invoice belongs to one patient and one branch. `referral_partner_id` is NULL for walk-ins. Items reference a `test_id` XOR a `panel_id`; `description` and `unit_price` are snapshots taken at creation (Doc 02, P-8).
- **BL-2.** Totals are server-computed: `subtotal = Σ unit_price × qty`; `total = subtotal − discount_amount` (Doc 02). The client sends items and a discount, never totals. Any client-sent total is ignored.
- **BL-3.** `discount_amount > 0` requires `discount_reason` (Doc 02) and a Manager or Owner role. Receptionists cannot discount (`403 discount_not_permitted`).
- **BL-4.** Invoice creation requires an `Idempotency-Key` header. The key is stored in `invoice.idempotency_key` (UNIQUE, partial — Doc 02). A replay with the same key and the same payload returns the original invoice with `200`; the same key with a different payload returns `409 idempotency_key_reused` (§10).
- **BL-5.** Payments are append-only rows in `payment`. `kind` says whether money moved in (`payment`) or out (`refund`); `amount` is always positive; `kind` supplies the sign (Doc 02 §5.4, OQ-23 resolved). A payment row is never updated or deleted — a mistake is corrected by a compensating refund row.
- **BL-6.** Invoice status is *derived*, never set directly: let `net = Σ payments − Σ refunds`. `net = 0` and no payment ever recorded → `unpaid`; `0 < net < total` → `partial`; `net = total` → `paid`; `net = 0` and at least one payment and one refund exist → `refunded`; `cancelled` is the only status set by an explicit action (BL-8). The stored `invoice.status` is updated in the same transaction as each payment insert, from this formula, so the two can never disagree.
- **BL-7.** A payment is rejected when it would make `net > total` (`422 overpayment`), and a refund is rejected when cumulative refunds would exceed cumulative payments (`422 refund_exceeds_payments`). Refunds also require `reference` or a reason note for non-cash methods, and Manager or Owner role (§4.3). A refund fires the revenue-share reversal hook for Doc 05 (an event, §7 workflow 8 — the ledger write itself is Doc 05's).
- **BL-8.** Cancellation: an invoice may be cancelled only while `status = unpaid` and no sample has been collected against it. Cancelling is a status change with an audit row, not a delete. A paid or partial invoice is never cancelled — it is refunded (BL-7), which keeps the money trail complete.
- **BL-9.** Sample collection is blocked while the invoice is `cancelled`. Collection against `unpaid` or `partial` invoices is allowed — labs routinely collect before full payment; the *report release* is what billing can hold (RP-7, §5.6). The hold is the `tenant_setting` key `billing_hold_enabled` (Doc 04 §10.2), default `false` (OQ-33 resolved, §13).
- **BL-10.** Payment `method` is one of `cash | card | bank_transfer | easypaisa | jazzcash | other` (Doc 02). Raast transfers are recorded as `bank_transfer` with the Raast ID (sender mobile number) in `reference` (R-18). Easypaisa / JazzCash payments record the wallet transaction ID in `reference`; `reference` is required for every non-cash method (`422 reference_required`).

#### Validation rules

- **BL-V1.** Money fields are Decimal strings with at most 2 decimal places, `≥ "0.01"` for payments and refunds, `≥ "0.00"` for discounts. Floats in JSON are rejected by the serializer (`422 money_must_be_string`) — a JSON number for money is a bug, not input.
- **BL-V2.** `qty` is an integer ≥ 1. Duplicate test or panel lines on one invoice are merged by summing `qty` only when they are the same item kind; a test and a panel containing that test may coexist (CT edge case, §5.2).
- **BL-V3.** `received_by` is the authenticated staff user; it is never taken from the request body.

#### State machine — invoice

```
stateDiagram-v2
  [*] --> unpaid: invoice created
  unpaid --> partial: part payment recorded
  unpaid --> paid: full payment recorded
  partial --> paid: balance recorded
  unpaid --> cancelled: cancelled before any payment
  partial --> refunded: refunds equal amount paid and total not reached
  paid --> refunded: refunds equal amount paid
  paid --> partial: partial refund recorded
  partial --> partial: partial refund recorded
```

Invoice states (Doc 02 CHECK: unpaid, partial, paid, refunded, cancelled). All transitions except cancel are derived from payment rows by rule BL-6.

**Events emitted.** `invoice.created`, `invoice.cancelled`, `payment.recorded`, `payment.refunded`, `invoice.status_changed` (with from/to).

**Celery tasks.** None in this module. The refund event is consumed by Doc 05's share-reversal logic; the notification of a refund receipt, if the tenant enables it, is a Doc 06 workflow.

**Audit points.** Invoice create (including idempotency key), discount (with reason), every payment and refund row, cancellation, and every derived status change.

#### Edge cases

- **Double-tap "Pay" on a slow connection.** Same `Idempotency-Key` → the original payment is returned; no double charge (BL-4 pattern applied to payments, §6.4).
- **Refund after the report was delivered.** Allowed. Money and clinical records are independent; the refund does not void the report. Doc 05 reverses the share.
- **Partial refund then another partial refund.** Each is a new `payment` row with `kind = refund`; status recomputed by BL-6 after each.
- **Invoice with a panel whose price changed after creation.** Snapshot wins (CT-2). The patient pays what was quoted.
- **Zero-total invoice (full discount).** `total = "0.00"` with `discount_amount = subtotal` and a reason (BL-3). Status derivation: `net = 0 = total` and no payments — BL-6 is applied with the special case that a zero-total invoice is created directly in `paid` status, because there is nothing to collect. This exception is deliberate and tested (T-09, §12).

### 5.4 Samples

**Responsibility.** The physical specimen's digital twin: collection, accessioning, labelling, movement between branches, bench receipt, processing, rejection and recollection. If it happened to the tube, it is an event here.

**Tables used.** `sample`, `sample_test` (Doc 02 v1.3), `sample_event` (append-only), `sample_transfer` (Doc 02 v1.3); reads `invoice` / `invoice_item` (what was ordered), `patient` (label identity).

#### Business rules

- **SM-1.** One sample is created per collection event against one invoice. Creating the sample generates the accession ID server-side: `{tenant_prefix:3}{YYYYMMDD}{seq:06d}`, for example `CIT20261019000042` (Doc 02 §9). The client never supplies it.
- **SM-2.** At creation, one `sample_test` row is inserted per distinct ordered test (panels expanded via `panel_test`, §5.2). `sample_test` is the worklist contract: a result is expected exactly when a row exists (Doc 02 §5.5).
- **SM-3.** Collection records `collected_at` (server time, Asia/Karachi) and `collected_by` (authenticated user), sets `status = collected`, `branch_id` = collecting branch, and writes the first `sample_event` (`COLLECTED`) in the same transaction.
- **SM-4.** The label is printed from stored data only: accession ID as Code128 barcode payload, patient name, MRN, date of birth if recorded, collection date-time, collector (R-4). Two identifiers are always on the label (R-3). There is no free-text label endpoint — a hand-typed label defeats the barcode.
- **SM-5.** Every status change writes a `sample_event` row in the same transaction as the status update. `sample_event` is append-only; the pair (status, event) can never disagree. The timeline endpoint (§6.5) reads events only.
- **SM-6.** Receipt at the bench (`collected → received`) is a deliberate scan or confirm action by Technician or Manager at the holding branch. Receipt checks are the rejection gate: identity matches the label, tube type correct, volume sufficient (R-1, R-2).
- **SM-7.** Transfer: a sample may be transferred only while its status is `collected` or `received`. An `in_process` sample cannot be transferred — bench work has started on it, and receipt at the other branch would move it backwards to `received`. Transfer out creates a `sample_transfer` row (Doc 02 v1.3) with `status = open` and `dispatched_at` set — `dispatched_at` is the moment the sending branch hands the sample to the courier, and it is set when the transfer is created — plus a `TRANSFERRED_OUT` event; the sample's own status does not change while the transfer is open. Receipt at branch B sets the transfer's `status = received` and `received_at`, writes `TRANSFERRED_IN`, moves `sample.branch_id` to B, and sets the sample status to `received`. `sample_transfer.status` is one of `open | received | cancelled | lost`, enforced by the application (Doc 02 v1.3, A-9). A lost transfer does **not** change `sample.status`: marking a transfer lost closes the transfer only, and the sample is then resolved through reject-sample (SM-8) and recollect (SM-9) — a developer must not assume that lost auto-closes the sample. Cancellation and loss are Doc 04 §9.2 behaviour, exposed by the endpoints in §6.5. A sample with an open transfer cannot be transferred again, rejected, or resulted until the transfer is received or cancelled by the sender (§10). Custody is never ambiguous: exactly one branch holds the sample at any time (R-5).
- **SM-8.** Rejection requires a reason code from the v1 list: `unlabelled`, `mislabelled`, `hemolyzed`, `insufficient_volume`, `wrong_tube`, `clotted`, `lipemic`, `damaged_transport`, `barcode_issue`, `other` (with a mandatory note). The code list follows R-1. The code is stored in `sample.rejection_reason_code` and the note in `sample.rejection_note` (Doc 02 v1.2, amendment A-2 accepted, §14), and is also carried in the `REJECTED` event payload and the audit row.
- **SM-9.** Rejection is terminal for that sample but not for the order: a *recollect* action creates a new sample against the same invoice, copies the still-untested `sample_test` rows, and links the two samples in `audit_log` (old accession → new accession). The patient is not billed again for a lab-caused rejection; a patient-caused recollection (for example non-fasting for a fasting test) is a new invoice — that distinction is a Manager decision recorded in the audit note, not an automatic rule.
- **SM-10.** A sample becomes `ready` automatically when every `sample_test` row has an approved result (§5.5). No user sets `ready` by hand. `ready` is the trigger for report generation (§5.6).
- **SM-11.** Cancellation of a sample is allowed only from `collected` or `received`, by Manager or Owner, with a reason. Once any result exists (even `entered`), the sample cannot be cancelled — the clinical trail must be resolved through result rejection instead.

#### Validation rules

- **SM-V1.** The invoice must exist, belong to the caller's branch scope (or be tenant-visible to Owner), and not be `cancelled` (BL-9).
- **SM-V2.** `collected_at` is server time. A client-supplied collection time (home sampling) is accepted only as a separate note field and never overwrites the server timestamp in v1 — backdating a collection time corrupts TAT (§11) and range ageing (§8.2). No backdating is allowed, and home collection is not built in v1 (OQ-34 resolved, §13).
- **SM-V3.** Reject and cancel actions require a non-empty reason; reject requires a code from SM-8.

#### State machine — sample

```
stateDiagram-v2
  [*] --> collected: sample collected and labelled
  collected --> received: received at bench
  collected --> rejected: rejected at collection point
  received --> in_process: analysis started
  received --> rejected: rejected on receipt checks
  in_process --> ready: all results approved
  in_process --> rejected: rejected during processing
  collected --> cancelled: order cancelled
  received --> cancelled: order cancelled
```

Sample states (Doc 02 CHECK: collected, received, in\_process, ready, rejected, cancelled). A transfer does not change the sample's status while it is open, and transfer is allowed only from collected or received — an in\_process sample cannot transfer (SM-7). On receipt the sample becomes received at the destination branch.

**Events emitted.** `sample.collected`, `sample.received`, `sample.in_process`, `sample.transferred_out`, `sample.transferred_in`, `sample.rejected`, `sample.ready`, `sample.cancelled`, `sample.recollected`. Domain events mirror `sample_event` types one-to-one.

**Celery tasks.** `samples.notify_rejection` (notifications queue, Doc 01 §13) — tells the patient and the collecting branch that a recollection is needed, using `notification_template` in the tenant default language — the `tenant_setting` key `report_default_language` (Doc 04 §10.2). Doc 02 has no per-patient language column, so the tenant default is used until a per-patient language exists (OQ-30, Doc 07). No other tasks; state changes are synchronous.

**Audit points.** Collection, every event (the event row itself is the audit), transfer create and receive, rejection (actor, code, note), recollection link, cancellation.

#### Edge cases

- **Two samples for one invoice (split tubes).** Allowed: CBC and LFT drawn into two tubes is two sample rows, two accession IDs, each with its own `sample_test` subset. The create endpoint accepts an explicit list of invoice items per sample; without a list it takes all untested items.
- **Sample scanned at the wrong branch.** Receipt by a branch that does not hold the sample returns `409 sample_not_here` with the holding branch named — a custody error is surfaced, not silently accepted (SM-7).
- **Transfer never received (lost in transit).** The transfer stays open; the sample appears on the sender's "in transit over 24 h" exception list (§11). There is no auto-receive and no auto-loss state in v1 — a human resolves it, and the resolution is audited.
- **Rejection after a result was entered.** Refused (`409 sample_has_results`). The entered result must be rejected through the results flow first; the sample record must not strand a live result (SM-11 logic).
- **Barcode will not scan (damaged label).** Reprint from stored data (SM-4) — same accession ID, event `barcode_issue` noted in audit. A sample never gets a second accession ID for the same tube.

### 5.5 Results

**Responsibility.** The clinical record: entry of values against `sample_test` rows, flag computation, two-person verification, approval, rejection, and amendment. This module is where patient safety is won or lost, so its rules are the strictest in the document.

**Tables used.** `result`, `result_approval` (append-only), `critical_notification` (append-only, Doc 02 v1.2); reads `sample_test` (what is expected), `reference_range` (flag computation), `sample` and `patient` (age/sex at collection).

#### Business rules

- **RS-1.** A result can be created only for an existing `sample_test` row (sample + test). Entering a result for a test that was not ordered returns `422 test_not_ordered`. This is the guard against results appearing for work nobody billed or consented to.
- **RS-2.** `result.value` is stored exactly as entered (`text`, Doc 02). The engine computes `flag` and stores the parsed form separately in the response, never by rewriting `value` (§8.1). `unit` defaults to the matched range's `unit` and is stored on the result.
- **RS-3.** Entry requires the sample in `received` or `in_process`. The first entry moves `received` to `in_process` (with the `IN_PROCESS` event) — bench reality is that entry *is* the start of processing. One branch-level rule applies on top of this state rule: at a branch where `branch.is_collection_centre = true` and `branch.result_entry_enabled = false` (Doc 02 v1.3, A-8), result entry is refused with `403 result_entry_disabled_at_branch`, regardless of the sample state.
- **RS-4.** A result in `entered` state may be corrected by its author only by superseding: the old row is marked `rejected` by a pathologist decision, or withdrawn by the author before any approval decision exists. Author withdrawal sets `result.status = withdrawn`, writes **no** `result_approval` row, and is recorded in `audit_log` only. There is no UPDATE of `value` on a saved result row (P-2).
- **RS-5.** Approval is a separate act by a Pathologist, recorded as a `result_approval` row: `decision` (`approved | rejected`), `note`, `range_override` flag, pathologist, timestamp. Approval and rejection are the only ways out of `entered` besides RS-4 withdrawal. A rejected result returns the `sample_test` row to the pending worklist; the rejected result row is kept read-only.
- **RS-6.** Self-approval: a Pathologist who entered a result may not approve it, *unless* the tenant has exactly one active pathologist account, in which case self-approval is permitted and the `result_approval` row records `range_override = false` plus the audit note `single_pathologist_self_approval`. Small labs are the market (R-7's two-person pattern assumes staff LabFlow's customers may not have). The exception is visible in audit, never silent.
- **RS-7.** Range override: a Pathologist may approve a result whose computed flag they judge clinically misleading (for example a haemolysed sample known to skew potassium). That approval must set `range_override = true` and a non-empty `note` (`422 override_note_required` otherwise). The computed flag stays on the result; the override is shown on the internal view, and the report prints the flag with the pathologist's comment (§9).
- **RS-8.** When every `sample_test` row of a sample has an approved result, the sample moves to `ready` (SM-10) and the reports module is triggered. Partial approval is a normal, stable state — the sample waits in `in_process` (§10).
- **RS-9.** Amendment: an approved result is never changed. A correction creates a new `result` row for the same `sample_test` (status `entered`), and when the new row is approved, the old row's status becomes `amended` in the same transaction. If the sample already has a final report, the amendment triggers a new report version (§5.6, RP-4). The amendment requires a reason note on the new row's approval.
- **RS-10.** Results with flag NULL (unparseable value, no matching range, qualitative) can be approved, but the approval screen marks them "no auto flag" and — for numeric tests with unparseable values — approval requires a note (P-9, §8.1).

#### Validation rules

- **RS-V1.** `value`: required, non-empty after trim, max 500 characters. Stored verbatim (only leading/trailing whitespace trimmed).
- **RS-V2.** Batch entry (§6.6) is all-or-nothing per sample: if any row fails validation, no rows are saved and the error lists every failing test. A bench batch half-saved is a wrong-results incident waiting to happen.
- **RS-V3.** `entered_by` is the authenticated user. A Technician entering results must have branch scope on the sample's holding branch (BS-3).

#### State machine — result

```
stateDiagram-v2
  [*] --> entered: value saved by technician or pathologist
  entered --> approved: pathologist approves
  entered --> rejected: pathologist rejects
  entered --> withdrawn: author withdraws before any approval decision
  approved --> amended: superseded by an approved correction
  rejected --> [*]: kept read only, sample test returns to worklist
  withdrawn --> [*]: kept read only, no approval row, audit only
```

Result states (Doc 02 v1.2 CHECK: entered, approved, rejected, amended, withdrawn). Withdrawal writes no `result_approval` row — audit only. A correction is always a new row; no state moves backwards.

**Events emitted.** `result.entered`, `result.approved`, `result.rejected`, `result.amended`, `result.withdrawn`, `result.critical_flagged` (fires when a result is flagged `critical`, §8.5), `sample.ready` (via samples module).

**Celery tasks.** `reports.generate_pdf` is enqueued when a sample becomes `ready` and when an amendment completes (§5.6). `results.notify_critical` (notifications queue) fires on approval of a critical-flagged result and prompts for the notification to be recorded in `critical_notification` (Doc 02 v1.2, §8.5); a Pathologist or a Branch Manager records it.

**Audit points.** Entry (author, value), every approval decision (pathologist, decision, note, override), withdrawal, amendment chain (old result ID → new result ID), and every approval of a flag-NULL result.

#### Edge cases

- **Two technicians enter the same test.** The second save finds an existing `entered` result for that `sample_test` and returns `409 result_already_entered` with the existing result ID and author. No silent overwrite (§10).
- **Pathologist rejects a result the patient is waiting for.** Normal flow: the test returns to the worklist with the rejection note visible to technicians. The sample stays `in_process`; no patient-facing message is sent for an internal rejection.
- **Result entered against the wrong sample.** Caught by RS-4/RS-5 (withdraw or reject before approval). If already approved, only the amendment path (RS-9) fixes it, and if a report was issued, RP-4's amended-report notice applies. There is no "move result to another sample" operation — that is exactly how wrong-patient results happen (P-1).
- **Value with a comparator, for example "<0.1".** Parsed per §8.1: the comparator is kept as a qualifier, the numeric part drives the flag.
- **All results approved but one test was cancelled by the lab.** There is no per-test cancel in v1; the pathologist rejects the entered placeholder is not allowed either. Chosen behaviour: a `sample_test` row can only leave the pending set via an approved result or sample rejection. A test the lab cannot perform means the sample (or that tube) is rejected with reason `other` and a note, and billing issues a refund for the untested item (Manager action, BL-7). Resolved in OQ-35 (§13): v1 uses reject-sample plus refund; per-test cancel is post-v1.

### 5.6 Reports

**Responsibility.** The patient-facing artefact: turning approved results into a versioned PDF, delivering it, and controlling patient access to it. One report per sample in v1 (Doc 02 §11, known limitation).

**Tables used.** `report`, `report_version` (append-only), `report_delivery`, `report_access_token`; reads `sample`, `result`, `reference_range`, `patient`, `patient_contact` / `patient_consent` (Doc 02 v1.3), `notification_template`.

#### Business rules

- **RP-1.** A `report` row is created when a sample first becomes `ready`: `status = draft`, `current_version = 0`. PDF generation is a Celery task (`reports.generate_pdf`, reports queue — Doc 01 §13), never a synchronous request: G1 allows 60 s at p95 and the request must not wait for WeasyPrint.
- **RP-2.** Successful generation inserts a `report_version` row (`version = current_version + 1`, `pdf_key = reports/{report_id}/{version}.pdf`), sets `report.current_version`, `status = final` (first version) and `finalised_at`. The PDF bytes are immutable once written; object storage versioning is not relied on — the key itself is versioned.
- **RP-3.** The PDF content is frozen at generation time from approved results and the ranges selected for them (P-8). Later catalog or range edits never change an existing version.
- **RP-4.** Amendment: when an approved result is amended (RS-9) on a sample whose report is `final`, a new version is generated; `report.status` becomes `amended` and the new PDF carries the amended notice (§9.4) listing each changed test with old and new values (R-12). The old version stays downloadable by staff; patient links always resolve to the *current* version (§5.6 RP-8), so a patient who reopens an old link sees the corrected report, with the notice explaining why it changed.
- **RP-5.** Voiding (`status = void`) is Owner or Pathologist only, with a reason, and only makes sense before delivery or when the wrong patient was reported. Voiding revokes all access tokens immediately (RP-8) and blocks delivery. A voided report is never deleted; reissue means a new sample/report flow, not un-voiding.
- **RP-6.** Delivery creates `report_delivery` rows per channel (`email | whatsapp`) with status `PENDING → SENT | FAILED | BOUNCED`, and `OPENED` when the patient link is first used. Sending is a Celery task (`reports.deliver`, notifications queue); failed deliveries retry via the Beat sweep every 15 minutes using `attempts` / `next_attempt_at` (Doc 02). WhatsApp delivery stores the `whatsapp_url` hand-off; the message body comes from `notification_template` in the tenant default language — the `tenant_setting` key `report_default_language` (Doc 04 §10.2). Doc 02 has no per-patient language column, so the tenant default is used until a per-patient language exists (OQ-30, Doc 07). No delivery without a consent row (PT-7).
- **RP-7.** Billing hold (tenant setting, default off in v1): if enabled, delivery is blocked while the sample's invoice is not `paid`; the report still generates and staff can view it. The hold never blocks the pathologist or the PDF — only patient delivery. The setting is the `tenant_setting` key `billing_hold_enabled` (Doc 04 §10.2), default `false` (OQ-33 resolved, §13).
- **RP-8.** Patient access: issuing a link creates a `report_access_token` row storing only `token_hash` (argon2 hash of 32 random bytes); the plain token exists once, inside the delivery message. For a new token, `expires_at` is counted from issue using the `tenant_setting` key `report_link_validity_days` (Doc 04 §10.2); when the tenant has no row for that key, the platform default of 7 days applies. `expires_at` is stored on each `report_access_token` row (Doc 02 §5.7), so changing the setting later never changes tokens already issued. Opening the link validates hash, expiry and `revoked_at`, sets `last_accessed_at`, marks delivery `OPENED`, and redirects (302) to a pre-signed storage URL for the current version's `pdf_key`, valid about 15 minutes (Doc 01 §14). The token is reusable inside its validity period (patients reopen reports; a one-time token would fail G6's two-click goal on the second open). Revocation is instant and per report.
- **RP-9.** An expired or revoked token returns a plain "link expired" page (`410`) with the lab's phone number — never a login wall and never the PDF. Staff reissue from the report screen, which mints a fresh token row; old rows remain for audit.

#### Validation rules

- **RP-V1.** Generation requires at least one approved result and `report.status` in `draft | final | amended`. Generating against a `void` report returns `409 report_void`.
- **RP-V2.** Delivery requires `report.status` in `final | amended` and `current_version ≥ 1`: no patient ever receives a draft (`409 report_not_final`).
- **RP-V3.** The public access endpoint takes only the token. No patient ID, MRN or report ID is accepted as an alternative credential.

#### State machine — report

```
stateDiagram-v2
  [*] --> draft: sample ready, report created
  draft --> final: first PDF version generated
  final --> amended: amended result approved, new version generated
  amended --> amended: further amendment, new version
  final --> void: voided by owner or pathologist
  amended --> void: voided by owner or pathologist
  draft --> void: voided before generation
```

Report states (Doc 02: draft, final, amended, void). Versions only ever increase; a version number is never reused.

**Events emitted.** `report.created`, `report.version_generated`, `report.finalised`, `report.amended`, `report.voided`, `report.delivery_sent`, `report.delivery_failed`, `report.accessed`, `report.token_revoked`.

**Celery tasks.** `reports.generate_pdf` (reports queue: 5 retries, backoff 10 s–5 min, Doc 01 §13); `reports.deliver` (notifications queue: 5 retries, 30 s–30 min); `reports.retry_deliveries` Beat sweep every 15 minutes picking up `report_delivery` rows with `status = FAILED` and `next_attempt_at ≤ now` (Doc 02).

**Audit points.** Generation (trigger: automatic or named user for manual regenerate), every version, delivery attempts and outcomes, token issue/revoke, every patient access (token ID, time, IP — security detail in Doc 08), void with reason.

#### Edge cases

- **PDF generation keeps failing (bad template data).** After the queue's retries the report stays `draft` (or keeps its previous version) with a visible failure state on the report screen and an alert event; staff can retry manually. A failed generation never produces a partial `report_version` row (§10).
- **Patient opens the link after an amendment.** They get the current (amended) version with the amended notice (RP-4). The token does not pin a version — pinning would let a patient keep acting on a wrong result (P-1).
- **Two deliveries race (email + WhatsApp).** Independent `report_delivery` rows; `OPENED` is set by whichever link is used first; the second channel is not cancelled (patients lose messages).
- **Report for a sample whose invoice was refunded.** The report stands (BL edge case). Delivery rules unchanged.
- **Storage upload succeeds but the DB write fails.** The orphaned object is harmless: its key is deterministic and the retry overwrites the same key before inserting the version row (§10).

## 6. API reference

### 6.1 Conventions

- **Base path and tenancy.** All endpoints are under `/api/v1`. The tenant is resolved from the request host by django-tenants (Doc 01); no endpoint accepts a tenant identifier in the path or body. A request to the wrong tenant's host simply sees that tenant's data — schema isolation does the work (tested in §12).
- **Authentication.** Staff endpoints require an authenticated `staff_user` (mechanism: Doc 08). Unauthenticated → `401`. The only unauthenticated endpoint is the patient report link (§6.8), which is authorised by the token itself.
- **Role codes.** O, M, R, T, P as defined in §4.1. Branch scoping (BS-1 to BS-6) applies to every endpoint.
- **Pagination.** Cursor pagination on every list: query params `cursor` (opaque, from the previous response) and `limit` (default 50, max 200). Response: `{ "results": [...], "next_cursor": "..." | null }`. Ordering is stable: `created_at DESC, id DESC` unless an endpoint says otherwise. Offset pagination is not offered — worklists change while staff page through them, and a cursor does not skip or repeat rows.
- **Filtering.** Query parameters only, named after fields: `status`, `branch_id`, `patient_id`, `q` (search text where defined), `created_after` / `created_before` (ISO 8601). Unknown filter parameters are ignored; unknown *values* for enum filters return `422`.
- **Errors.** All errors are `application/problem+json` (RFC 9457 shape):

  ```
  {
    "type": "https://labflow.example/problems/invalid-state-transition",
    "title": "Invalid state transition",
    "status": 409,
    "detail": "Sample is already received; it cannot be received again.",
    "code": "invalid_state_transition",
    "errors": { "status": ["already received"] }
  }
  ```

  `code` is the machine-stable field; clients branch on `code`, never on `detail`. Standard codes: `validation_error` (422), `not_found` (404), `forbidden` (403), `branch_scope_denied` (403), `invalid_state_transition` (409), `version_conflict` (409), `idempotency_key_reused` (409), plus the endpoint-specific codes named in the tables.
- **Money.** Always strings with 2 decimal places: `"1250.00"`. Currency is PKR for every tenant in v1 (Doc 01) and is not repeated per field. JSON numbers for money are rejected (`422 money_must_be_string`, BL-V1).
- **Times.** ISO 8601 with offset, Asia/Karachi: `"2026-10-20T11:46:59+05:00"`. Dates (date of birth, effective dates) are plain `YYYY-MM-DD`. The server stores UTC; the offset shown is always +05:00 in v1.
- **Idempotency.** `POST /invoices` and `POST /invoices/{id}/payments` *require* an `Idempotency-Key` header (a client-generated UUID). All other action endpoints are naturally idempotent or state-guarded: repeating them returns the current state or `409 invalid_state_transition`, never a duplicate effect. Celery-triggering actions deduplicate per §10.
- **Optimistic concurrency.** Detail responses carry `updated_at`. `PATCH` endpoints and action endpoints accept `If-Match: <updated_at value>`; if the row changed since, the response is `409 version_conflict` and nothing is written. This is how two staff editing one patient or one sample is resolved (§10) without locking anyone out of reads.
- **Audit.** Every non-GET endpoint writes an `audit_log` row (P-3); the tables below name the audit action. Sensitive GETs (patient detail, report PDF download by staff) are audited too and say so.

### 6.2 Patients

| Endpoint | Roles | Request → Response | Errors · Idempotency · Audit / Events |
| --- | --- | --- | --- |
| `GET /api/v1/patients` | O M R T P | Filters: `q` (name / phone trigram search), `branch_id`. → cursor page of patient summaries. Out-of-branch matches per BS-4 show identifiers only. | 422 invalid filter. Read-only. Audit: none (search), except cross-branch hits logged. |
| `POST /api/v1/patients` | O M R | Body: `name`, `phone`, `sex`, `date_of_birth` (nullable), `branch_id` (must be in caller scope). → `201` patient with server-assigned `mrn`. | 422 validation (PT-V1); `409 possible_duplicate` with candidates (PT-3) unless body carries `confirm_duplicate: true`. Idempotency: duplicate check is the guard; no key required. Audit: `patient.registered`. Event: `patient.registered`. |
| `GET /api/v1/patients/{id}` | O M R T P | → patient detail + recent invoices/samples summary. | 404 when out of branch scope (BS-3, P-7). Audit: detail view logged for cross-branch access. |
| `PATCH /api/v1/patients/{id}` | O M R | Body: any of `name`, `phone`, `sex`, `date_of_birth`. Supports `If-Match`. → updated patient. | 422 validation; `409 version_conflict`; identity fields after first final report require O or M (PT-4) else 403. Audit: field-level before/after. Event: `patient.updated`. |
| `DELETE /api/v1/patients/{id}` | O M | Soft delete: sets `deleted_at`. → `204`. | 409 if the patient has samples in flight (`collected | received | in_process`). Idempotent: second DELETE returns 204. Audit: `patient.soft_deleted`. Event: `patient.soft_deleted`. |
| `GET /api/v1/patients/{id}/history` | O M R T P | → chronological visits: invoices, samples (accession, status), reports (status, current version). Branch-scoped per BS-3. | 404 out of scope. Read-only. |

### 6.3 Catalog

| Endpoint | Roles | Request → Response | Errors · Idempotency · Audit / Events |
| --- | --- | --- | --- |
| `GET /api/v1/tests` · `GET /api/v1/panels` | O M R T P | Filters: `q`, `active`. Panels include component test IDs. → cursor page. | Read-only reference data (BS-5). |
| `POST /api/v1/tests` · `PATCH /api/v1/tests/{id}` | O | Body: `name`, `code`, `active`. → test. | 422 validation; deactivation only once referenced (CT-5). Audit: all writes. Events: `catalog.test_created` / panel equivalents. |
| `POST /api/v1/panels` · `PATCH /api/v1/panels/{id}` | O | Body: `name`, `test_ids` (component tests via `panel_test`). → panel with components. | 422 `empty_panel`, `inactive_component` (CT-V3). Audit: all writes. Event: `catalog.panel_changed`. |
| `GET /api/v1/tests/{id}/prices` · `POST /api/v1/tests/{id}/prices` | GET: O M R P · POST: O | POST body: `amount` (Decimal string), `effective_from` (date). Closes the current `test_price` row and opens the new one (CT-2). → price row. Panel prices use `/api/v1/panels/{id}/prices` with the same shape. | 422 validation (CT-V1), `money_must_be_string`. Audit: before/after amount. Event: `catalog.price_changed`. |
| `GET /api/v1/tests/{id}/reference-ranges` · `POST /api/v1/tests/{id}/reference-ranges` · `PATCH /api/v1/reference-ranges/{id}` | GET: O M T P · POST/PATCH: O P | Body: `sex` (`M | F | B`), `age_min_days`, `age_max_days` (nullable), `low`, `high` (numeric strings, nullable), `critical_low`, `critical_high` (numeric strings, nullable), `unit`, `effective_from`, `effective_to` (nullable). → range row. | 422 `low_not_below_high`, `overlapping_range` (CT-4, CT-V2). Effective-dated: PATCH closes and reopens rather than rewriting history. Audit: full before/after. Event: `catalog.range_changed`. |

### 6.4 Billing

| Endpoint | Roles | Request → Response | Errors · Idempotency · Audit / Events |
| --- | --- | --- | --- |
| `POST /api/v1/invoices` | O M R | Header: `Idempotency-Key` (required). Body: `patient_id`, `branch_id`, `referral_partner_id` (nullable), `items` [{`test_id` XOR `panel_id`, `qty`}], `discount_amount`, `discount_reason`. → `201` invoice with snapshot items and server totals (BL-2). | 422 `test_not_priced` (CT-3), `discount_reason_required`, validation; 403 `discount_not_permitted` (BL-3); `409 idempotency_key_reused`. Idempotency: key stored on the invoice; replay returns the original with 200 (BL-4). Audit: `invoice.created`. Event: `invoice.created`. |
| `GET /api/v1/invoices` · `GET /api/v1/invoices/{id}` | O M R T P | Filters: `patient_id`, `status`, `branch_id`, dates. Detail includes items and all payment rows with a computed `net_paid`. | 404 out of scope. Read-only. |
| `POST /api/v1/invoices/{id}/payments` | O M R (refund: O M) | Header: `Idempotency-Key` (required). Body: `kind` (`payment | refund`), `method`, `amount` (positive Decimal string), `reference` (required for non-cash and for refunds, BL-10). → `201` payment row + updated invoice status (BL-6). | 422 `overpayment`, `refund_exceeds_payments`, `reference_required`; 403 for refund by R; `409 idempotency_key_reused`. Idempotency: key stored on the payment row. Audit: `payment.recorded` / `payment.refunded`. Events: same names; refund also emits the Doc 05 reversal hook event. |
| `POST /api/v1/invoices/{id}/cancel` | O M R | Body: `reason`. → invoice with `status = cancelled`. | `409 invalid_state_transition` unless `unpaid` with no collected sample (BL-8). Idempotent by state guard: repeat returns 409, no double effect. Audit: `invoice.cancelled`. Event: `invoice.cancelled`. |

### 6.5 Samples

| Endpoint | Roles | Request → Response | Errors · Idempotency · Audit / Events |
| --- | --- | --- | --- |
| `POST /api/v1/samples` | O M R | Body: `invoice_id`, optional `invoice_item_ids` (subset for split tubes; default all untested items). → `201` sample with `accession_id`, `sample_test` rows, label payload. | 422 `no_untested_items`; `409` invoice cancelled (BL-9). Idempotency: natural guard — items already on a live sample cannot be re-added; a retried create with the same items returns `409 items_already_collected` naming the existing accession. Audit: `sample.collected` + COLLECTED event row. Event: `sample.collected`. |
| `GET /api/v1/samples` · `GET /api/v1/samples/{id}` | O M R T P | Filters: `status`, `branch_id`, `patient_id`, `accession_id` (exact, for barcode scan), dates. Detail includes `sample_test` rows with per-test result status. | 404 out of scope. The accession filter is the scan path: exact match only, no partial search on accession. |
| `GET /api/v1/samples/{id}/label` | O M R T | → label payload: `accession_id`, patient name, `mrn`, date of birth (nullable), `collected_at`, collector name, barcode symbology `code128` over the accession ID (SM-4). | 404 out of scope. Audit: label print and reprint are logged (reprints matter in mislabelling investigations, R-3). |
| `POST /api/v1/samples/{id}/receive` | O M T | No body. → sample with `status = received`. | `409 invalid_state_transition`; `409 sample_not_here` when the caller branch does not hold the sample (SM-7) — except the transfer-receive path below. Audit + RECEIVED event. Event: `sample.received`. |
| `POST /api/v1/samples/{id}/start-processing` | O M T | No body. Moves `received → in_process` explicitly; result entry also does this implicitly (RS-3). → sample. | 409 from any other state. Audit + IN\_PROCESS event. Event: `sample.in_process`. |
| `POST /api/v1/samples/{id}/transfer` | O M R T | Body: `to_branch_id`. Creates the `sample_transfer` row + TRANSFERRED\_OUT event. → transfer row. | `409 transfer_already_open`; `409 invalid_state_transition` from any state other than `collected | received` — an `in_process` sample cannot transfer (SM-7). Audit: transfer create. Event: `sample.transferred_out`. |
| `POST /api/v1/transfers/{id}/receive` | O M R T | No body. Caller must be scoped to the destination branch. Sets TRANSFERRED\_IN + RECEIVED events, moves `sample.branch_id`, `status = received` (SM-7). → sample. | `409 invalid_state_transition` if already received or cancelled. Audit: transfer receive. Events: `sample.transferred_in`, `sample.received`. |
| `POST /api/v1/transfers/{id}/cancel` | O M | Sending-branch scope only (Doc 04 §15.2). Cancels an open transfer; the sample stays at the sending branch (Doc 04 §9.2). → transfer with `status = cancelled`. | `409 invalid_state_transition` if the transfer is already received or closed; 404 when the caller is not scoped to the sending branch. Audit + `TRANSFER_CANCELLED` event. |
| `POST /api/v1/transfers/{id}/mark-lost` | O M | Sending-branch scope only (Doc 04 §15.2). Body: `note` (required). Declares an open transfer lost (Doc 04 §9.2). The transfer closes as `status = lost`; `sample.status` is **not** changed (SM-7) — the sample is resolved through reject (SM-8) and recollect (SM-9). → transfer row. | `409 invalid_state_transition` if the transfer is already received or closed; 404 when the caller is not scoped to the sending branch. Audit + `TRANSFER_LOST` event. |
| `POST /api/v1/samples/{id}/reject` | O M R T | Body: `reason_code` (SM-8 list), `note` (required when code is `other`). → sample `status = rejected`. Enqueues `samples.notify_rejection`. | 409 from `ready | cancelled`; `409 sample_has_results` (§5.4 edge case); `409 transfer_already_open` when an open transfer exists (SM-7). Audit + REJECTED event with code. Event: `sample.rejected`. |
| `POST /api/v1/samples/{id}/recollect` | O M R | Only on a `rejected` sample. Creates the replacement sample (SM-9). → `201` new sample with new accession ID. | 409 from any other state. Audit: link old → new accession. Events: `sample.recollected`, `sample.collected`. |
| `POST /api/v1/samples/{id}/cancel` | O M | Body: `reason`. → sample `status = cancelled`. | 409 once any result exists (SM-11). Audit + CANCELLED event. Event: `sample.cancelled`. |
| `GET /api/v1/samples/{id}/events` | O M R T P | → full `sample_event` timeline: event type, actor, branch, timestamp, payload (rejection code, transfer branches). This is the chain-of-custody view (R-5). | 404 out of scope. Read-only; events are append-only, no write endpoint exists. |

### 6.6 Results

| Endpoint | Roles | Request → Response | Errors · Idempotency · Audit / Events |
| --- | --- | --- | --- |
| `GET /api/v1/worklist` | O M T P | Pending work: `sample_test` rows with no approved result, for samples in caller scope. Filters: `branch_id`, `status` of sample, `test_id`. Ordered oldest collection first — the bench works FIFO so nothing ages silently (R-15). → rows with sample, patient identifiers, test, sample status. | Read-only. This is also the "pending verification" queue when filtered to tests having an `entered` result. |
| `POST /api/v1/samples/{id}/results` | T P | Body: `results` [{`test_id`, `value`, `unit` (optional)}]. All-or-nothing per sample (RS-V2). → `201` created results, each with computed `flag`, matched range summary, and parse qualifier (§8). | 422 `test_not_ordered` (RS-1), per-row validation errors; `409 result_already_entered` (§5.5); `409 transfer_already_open` when an open transfer exists (SM-7). Moves sample to `in_process` on first entry (RS-3). Audit: each result row's entry. Event: `result.entered` per row. |
| `GET /api/v1/results/{id}` · `GET /api/v1/samples/{id}/results` | O M T P | → result(s) with value as entered, flag, unit, status, approval history (`result_approval` rows), delta warning data (§8.6) for approvers. | 404 out of scope. Read-only. |
| `POST /api/v1/results/{id}/approve` | P | Body: `decision` (`approved | rejected`), `note` (required for rejection and for range override), `range_override` (bool). → result with new status; when this completes the sample, also `sample_status: ready` and the report trigger. | 422 `override_note_required` (RS-7), `note_required_for_rejection`; `409 invalid_state_transition` when already decided — double approval is impossible (§10); 403 `self_approval_not_permitted` (RS-6 exception aside). Audit: full approval row. Events: `result.approved` / `result.rejected`; possibly `sample.ready` and report events. |
| `POST /api/v1/results/{id}/withdraw` | T P (author only) | Withdraws an `entered` result before any approval decision (RS-4). → result `status = withdrawn`. Writes **no** `result_approval` row — audit only. | 403 when the caller is not the author; 409 once an approval decision exists. Audit: withdrawal in `audit_log` only, no `result_approval` row. Event: `result.withdrawn`. |
| `POST /api/v1/results/{id}/amend` | T P | Only on an `approved` result. Body: `value`, `unit` (optional), `reason` (required). Creates the new `entered` result for the same `sample_test` (RS-9); the old row becomes `amended` only when the new one is approved. → `201` new result. | 409 from non-approved states; `409 amendment_already_pending` if an unapproved amendment exists for the same test. Audit: amendment chain. Event: `result.entered` (new row); `result.amended` fires at its approval. |
| `POST /api/v1/results/{id}/critical-notifications` | M P | Only on a result flagged `critical`. Body: `notified_name`, `notified_at`, `read_back` (boolean). The caller is stored as `recorded_by`. → `201` `critical_notification` row (append-only, Doc 02 v1.2). | 403 for any role other than Manager or Pathologist; 409 when the result is not flagged `critical`. Audit: notification recorded. Event: `result.critical_notified`. |

### 6.7 Reports

| Endpoint | Roles | Request → Response | Errors · Idempotency · Audit / Events |
| --- | --- | --- | --- |
| `GET /api/v1/reports` · `GET /api/v1/reports/{id}` | O M R T P | Filters: `status`, `branch_id` (via sample), `patient_id`. Detail: status, `current_version`, versions list, deliveries, token state (never the token or its hash). | 404 out of scope. Read-only. |
| `POST /api/v1/reports/{id}/regenerate` | O M P | Enqueues `reports.generate_pdf` for a new version from current approved results. → `202` with report state. | `409 report_void`; `409 generation_already_running` when a task for this report is in flight (§10). Audit: named user as `generated_by` trigger. Event on completion: `report.version_generated`. |
| `POST /api/v1/reports/{id}/deliver` | O M R | Body: `channel` (`email | whatsapp`), `contact_id` (a `patient_contact` row). Creates the `report_delivery` row, mints an access token (RP-8), enqueues `reports.deliver`. → `202` delivery row. | `409 report_not_final` (RP-V2); 422 `no_consent` (PT-7); `409 billing_hold` when RP-7 hold is on. Idempotency: a second deliver call for the same channel + contact within 10 minutes returns the existing PENDING delivery instead of a duplicate message. Audit: delivery create. Event: `report.delivery_sent` on success (from the task). |
| `POST /api/v1/reports/{id}/access-token` | O M R | Mints a fresh patient link without sending (for phone read-out or manual WhatsApp). → `201` with the plain link **once**; only the hash is stored (RP-8). | `409 report_not_final`, `report_void`. Audit: token issue (token row ID, not the token). Event: none (the delivery/access events cover use). |
| `POST /api/v1/reports/{id}/revoke-token` | O M | Body: `token_id` or `all: true`. Sets `revoked_at`. → `200`. | Idempotent: revoking twice returns 200. Audit: revocation. Event: `report.token_revoked`. |
| `GET /api/v1/reports/{id}/versions/{version}/pdf` | O M R T P | Staff download of a specific version's PDF (pre-signed storage URL, short-lived). → `302` to storage. | 404 unknown version. Audit: staff PDF access is logged (clinical document access is sensitive). |
| `POST /api/v1/reports/{id}/void` | O P | Body: `reason` (required). Sets `status = void`, revokes all tokens (RP-5). → report. | 409 if already void. Audit: void with reason. Event: `report.voided`. |

### 6.8 Patient report access (public)

| Endpoint | Auth | Behaviour | Errors · Audit |
| --- | --- | --- | --- |
| `GET /api/v1/report-access/{token}` | The token is the credential | Verifies the presented token against the stored `token_hash` (argon2); the plain token is never stored. On success: sets `last_accessed_at`, marks the delivery `OPENED`, and returns `302` to a pre-signed URL for the *current* version's PDF, valid about 15 minutes (RP-8, Doc 01 §14). This is the whole patient flow: tap link → PDF (G6, ≤ 2 clicks). | Unknown token → `404` (no distinction between unknown, expired and revoked beyond the response page); expired or revoked → `410` with the lab contact page (RP-9). Audit: every access attempt, success and failure. Event: `report.accessed` on success. |

QR codes on printed reports (§9.3) encode this same access URL, so the printed and the messaged link are one mechanism, not two.

## 7. Key workflows

The eight workflows that cover a normal day and the painful days. Each maps to endpoints in §6 and rules in §5; Doc 01 §12 Flow A covers workflows 1–2, Flow B covers workflows 4, 6 and 7.

### 7.1 Register patient and bill

```
sequenceDiagram
  participant REC as Receptionist
  participant API as LabFlow API
  participant DB as PostgreSQL
  REC->>API: POST patients with name, phone, sex, date of birth
  API->>DB: duplicate check by phone and similar name
  DB-->>API: no blocking duplicate
  API->>DB: insert patient with generated MRN
  API-->>REC: 201 patient with MRN
  REC->>API: POST invoices with Idempotency-Key and item list
  API->>DB: read current test_price rows
  API->>DB: insert invoice and items with price snapshots
  API-->>REC: 201 invoice with total as money string
  REC->>API: POST payment kind payment, method cash, with Idempotency-Key
  API->>DB: insert payment row, derive invoice status paid
  API-->>REC: 201 payment and invoice status
```

Workflow 1 — Registration, billing, payment (PT-1, PT-3, BL-2, BL-4, BL-6). If the duplicate check finds a candidate, the API returns 409 possible\_duplicate and the flow stops until the receptionist confirms.

### 7.2 Collect sample and print Code128 label

```
sequenceDiagram
  participant REC as Receptionist
  participant API as LabFlow API
  participant DB as PostgreSQL
  REC->>API: POST samples with invoice id
  API->>DB: insert sample with generated accession id
  API->>DB: insert sample_test rows from invoice items, panels expanded
  API->>DB: insert sample_event COLLECTED
  API-->>REC: 201 sample with accession id
  REC->>API: GET sample label
  API-->>REC: label payload with name, MRN, accession id, collection time, collector
  Note over REC: Label printed and applied to the tube at collection, in the presence of the patient
```

Workflow 2 — Collection and labelling (SM-1 to SM-5, R-3, R-4). The barcode payload is the accession ID; nothing on the label is typed by hand.

### 7.3 Transfer sample between branches

```
sequenceDiagram
  participant SRC as Sending branch staff
  participant API as LabFlow API
  participant DB as PostgreSQL
  participant DST as Receiving branch staff
  SRC->>API: POST sample transfer with destination branch id
  API->>DB: insert sample_transfer row, transfer open
  API->>DB: insert sample_event TRANSFERRED_OUT
  API-->>SRC: 201 transfer
  Note over SRC, DST: Physical transport happens outside the system and custody stays with the sender until receipt
  DST->>API: POST transfer receive
  API->>DB: close transfer, sample branch becomes destination
  API->>DB: insert sample_event TRANSFERRED_IN and RECEIVED
  API-->>DST: 200 sample with status received
```

Workflow 3 — Inter-branch transfer (SM-7, R-5). Status does not change while the transfer is open — a sample transferred from `received` stays `received` until the destination confirms receipt. Exactly one branch holds the sample at any time.

### 7.4 Result entry, verification and approval

```
sequenceDiagram
  participant TECH as Technician
  participant API as LabFlow API
  participant DB as PostgreSQL
  participant PATH as Pathologist
  participant CEL as Celery
  TECH->>API: GET worklist for holding branch
  API-->>TECH: pending sample_test rows, oldest first
  TECH->>API: POST sample results with values for each test
  API->>DB: insert result rows status entered, flags computed
  API-->>TECH: 201 results with flags and matched ranges
  PATH->>API: GET sample results pending approval
  API-->>PATH: entered results with ranges, flags and delta warnings
  PATH->>API: POST result approve with decision approved
  API->>DB: insert result_approval row, result status approved
  API->>DB: when all tests approved, sample status ready
  API->>CEL: enqueue reports generate_pdf
  API-->>PATH: 200 result approved, sample ready
```

Workflow 4 — Two-person verification (RS-1 to RS-8, R-7). Entry and approval are different people and different endpoints; the approval row is the evidence.

### 7.5 Sample rejection and recollection

```
sequenceDiagram
  participant TECH as Technician
  participant API as LabFlow API
  participant DB as PostgreSQL
  participant CEL as Celery
  participant REC as Receptionist
  TECH->>API: POST sample reject with reason code hemolyzed and note
  API->>DB: sample status rejected
  API->>DB: insert sample_event REJECTED with reason code
  API->>CEL: enqueue samples notify_rejection
  API-->>TECH: 200 sample rejected
  CEL-->>REC: rejection notice for the collecting branch and patient
  REC->>API: POST sample recollect on the rejected sample
  API->>DB: insert new sample with new accession id, sample_test rows copied
  API-->>REC: 201 new sample ready for collection
```

Workflow 5 — Rejection and recollection (SM-8, SM-9, R-1, R-2). The rejected sample is kept and auditable; the recollection is a new sample against the same invoice, not a resurrection.

### 7.6 Amended result and new report version

```
sequenceDiagram
  participant PATH as Pathologist
  participant API as LabFlow API
  participant DB as PostgreSQL
  participant CEL as Celery
  PATH->>API: POST result amend with corrected value and reason
  API->>DB: insert new result row status entered, linked to the approved original
  API-->>PATH: 201 new result pending approval
  PATH->>API: POST result approve with decision approved and note
  API->>DB: insert result_approval row, new result approved
  API->>DB: original result status amended
  API->>CEL: enqueue reports generate_pdf for a new version
  CEL->>DB: insert report_version with next version number
  CEL->>DB: report status amended, current_version increased
  API-->>PATH: 200 amendment complete
```

Workflow 6 — Amendment (RS-9, RP-4, R-12). The patient link now serves the amended version, whose PDF shows the old and new values.

### 7.7 Report generation and patient link opening

```
sequenceDiagram
  participant CEL as Celery worker
  participant API as LabFlow API
  participant DB as PostgreSQL
  participant STORE as Object storage
  participant PAT as Patient
  API->>CEL: last result approved, generate_pdf enqueued
  CEL->>API: render report HTML and build PDF with WeasyPrint
  CEL->>STORE: upload PDF at the versioned pdf_key
  CEL->>DB: insert report_version, report final, finalised_at set
  API->>DB: insert report_delivery row and access token hash, expiry 7 days
  API->>CEL: enqueue reports deliver with the plain link, sent once
  PAT->>API: GET report-access with token from the message
  API->>DB: verify token hash, expiry and revoked status
  API->>STORE: create pre-signed URL for current version, valid 15 minutes
  API-->>PAT: 302 redirect to the pre-signed URL
```

Workflow 7 — Generation, delivery and patient access (RP-1, RP-2, RP-6, RP-8; G1, G2, G6). The token lives 7 days; the storage URL lives 15 minutes; the plain token is never stored.

### 7.8 Refund and its effect on billing

```
sequenceDiagram
  participant MGR as Branch Manager
  participant API as LabFlow API
  participant DB as PostgreSQL
  participant CEL as Celery
  MGR->>API: POST invoice payment with kind refund, method cash, amount, Idempotency-Key
  API->>DB: sum payments and refunds, check refund does not exceed payments
  API->>DB: insert payment row kind refund, amount positive
  API->>DB: derive invoice status from net paid
  API->>CEL: emit revenue share reversal event for Doc 05
  API-->>MGR: 201 refund row and new invoice status
```

Workflow 8 — Refund (BL-5, BL-6, BL-7). The original payment row is untouched; the refund is a new row and the status is re-derived. The ledger reversal itself is Doc 05's job — this module only emits the event.

## 8. Result engine rules

The result engine is the small pure function set that turns an entered `value` into a `flag`. It runs at entry time (§6.6) and its inputs are only: the value text, the patient, the sample, and the `reference_range` rows. It has no side effects. This section resolves Doc 02's OQ-25; the resolution is also recorded in §13.

### 8.1 Parsing `result.value` (OQ-25 resolution)

**Decision: `result.value` stays `text`, stored exactly as entered.** Labs receive comparators ("< 0.1"), semi-quantitative grades ("2+") and words ("Positive") from real benches; a numeric column would reject real results or force staff to lie to the form. Parsing happens at flag-computation time, by these rules, in this order:

1. **Trim** leading and trailing whitespace. The trimmed text is what is stored.
2. **Comparator:** if the text starts with `<=`, `>=`, `<` or `>`, that prefix is the *qualifier* and the rest is the *body*. The qualifier is not stored separately — it is part of `value` and is re-derived on every read, so display and flag logic can never disagree about it.
3. **Test kind:** find the matched range row (§8.2). If it has `low` or `high` NOT NULL, the result is treated as *numeric*. Otherwise it is *qualitative* (§8.4).
4. **Numeric parse:** for a numeric result, remove spaces and comma thousands separators from the body, then parse with `Decimal`. Scientific notation is not accepted. Success gives the numeric value *n*. Failure — empty body (a bare "<"), letters, "trace", multiple decimal points — gives **no number**.
5. **Flag from a number:** `n < low → low`; `n > high → high`; otherwise `normal`. If the matched row defines `critical_low` / `critical_high` and `n` is beyond them, the flag is `critical` instead (§8.3, §8.5). Bounds are inclusive: a value exactly on `low` or `high` is `normal`. A missing bound is not checked (a range may define only `high`). The flag is computed from the numeric part; the qualifier is displayed beside the value ("< 5.0") and the pathologist sees both at approval.
6. **No number:** if parsing fails for a numeric test, `flag = NULL` and the result is marked `needs_review` in API responses. It can still be approved, but only with a pathologist note (RS-10). **The engine never guesses a flag** (P-9): a guessed "normal" on an unparseable critical value is the exact failure this rule exists to prevent.
7. **No matched range:** if §8.2 selects no row, `flag = NULL`. The value, unit (as entered, may be NULL) and the absence of a flag are shown plainly; approval proceeds under RS-10.

### 8.2 Picking the reference range

Exactly the selection Doc 02 §10 specifies, made deterministic:

1. Candidate rows: `reference_range.test_id` = the result's test, and the row is effective on the sample's collection date: `effective_from ≤ date(collected_at)` and (`effective_to` IS NULL or `effective_to ≥ date(collected_at)`). Collection date — not entry date, not today — so a range edited later never re-flags yesterday's sample.
2. Sex: the row's `sex` equals the patient's `sex`, or the row's `sex = B` (both).
3. Age: patient age in days at collection, from `patient.date_of_birth` and `sample.collected_at` (Doc 02 v1.2). The row matches when `age_min_days ≤ age_in_days` and (`age_max_days` IS NULL or `age_in_days ≤ age_max_days`). Adult bands start at 6570 days (18 years), so newborn and infant bands work. Age is shown to users in years, months or days, whichever fits the age — the stored and matched unit is always days.
4. If `date_of_birth` is NULL, age is unknown: a row can be selected only if it is a catch-all band (`age_min_days = 0` and `age_max_days` IS NULL). If only age-banded rows exist, no row is selected and the flag is NULL (§8.1 step 7). The report prints "Age: not recorded" (PT-6).
5. Tie-break: CT-4 forbids overlapping bands for the same test + sex, so at most one sex-specific row and one `B` row can match. The sex-specific row wins. The selection is a pure function of stored data, so the approval screen and the PDF always compute the same range (RP-3).
6. Governance guard: the API rejects a range row whose `effective_from` is in the past (`422 effective_from_in_past`), except on the seed path. Retroactive ranges would silently re-flag history; ranges take effect today or later.

### 8.3 Flags in v1

| Flag | Meaning | Set when |
| --- | --- | --- |
| `low` | Below the reference interval | Parsed number < matched `low` |
| `normal` | Inside the reference interval (bounds inclusive) | Parsed number within the matched bounds |
| `high` | Above the reference interval | Parsed number > matched `high` |
| NULL | No judgement made — not "normal" | Qualitative test, no matched range, unknown age with only banded rows, or unparseable value (§8.1) |
| `critical` | Beyond a critical threshold; triggers the notification workflow (§8.5) | Parsed number beyond the matched row's `critical_low` / `critical_high` (Doc 02 v1.2) |

Doc 02 v1.2 defines `flag` as `low | normal | high | critical`, application-enforced. NULL is a first-class outcome, displayed as "—", never as "normal".

### 8.4 Qualitative results

- A qualitative result always has `flag = NULL`. The engine does not map "Positive" to "high" or any other flag — words are not severities.
- If the test defines an expected value set (**Proposed** column `test.qualitative_values`, amendment A-4), the entered value is matched case-insensitively after trim ("positive", "POSITIVE" and " Positive " are the same value). A value outside the set is still saved (the bench may have a real, unusual finding) but is marked `needs_review` and needs a pathologist note at approval.
- If the test defines no set, the value is free text with no flag and no review mark. This is the v1 behaviour for every qualitative test until A-4 lands; the seeded Urine R/E components are the first candidates for defined sets (OQ-29, §13).
- Semi-quantitative values ("trace", "1+", "2+", a titre like "1:160") are qualitative text in v1 (R-11). They are never parsed as numbers, even when they start with a digit — §8.1 step 3 decides kind from the *range row*, not from the value's shape, so a "1+" on a qualitative test cannot be misread as the number 1.

### 8.5 Critical values

Research is unambiguous that critical values need immediate, recorded notification with read-back (R-8). Doc 02 v1.2 carries the schema for it — amendments A-1 and A-3 accepted (§14): `reference_range.critical_low` / `critical_high`, `result.flag` including `critical`, and the append-only `critical_notification` table. The behaviour is:

- At entry, a value beyond the matched row's critical bounds gets `flag = critical` (it replaces `low`/`high` for display; the direction is derivable from the value and bounds).
- At approval of a critical result, `results.notify_critical` fires immediately (notifications queue). The report is generated in parallel — notification never waits for the PDF, and the PDF never waits for the notification.
- A Pathologist or a Branch Manager records the notification — no other role may (§4.3, §6.6): full name of the person notified (`notified_name`), time (`notified_at`), result read back (`read_back`, yes/no), with the caller stored as `recorded_by`, into `critical_notification`. A critical result with no notification record after 30 minutes appears on the exceptions list (§11) until it is recorded. Read-back is required for phone notification; confirmed electronic receipt does not need it (R-8).

A critical result is not complete at approval: it is complete when the notification is recorded. Until then it stays on the exceptions list (§11).

### 8.6 Delta check (display only in v1)

At approval time the API returns, beside each numeric result, the patient's most recent previous *approved* result for the same test (any earlier sample): its value, collection date, and the change (absolute and percentage) when both values parse as numbers. Rules: no previous result → nothing shown; either value unparseable or qualitative → no delta shown; the delta never blocks approval and never changes the flag in v1. Threshold-based holds and autoverification are post-v1 (R-9, §15): thresholds must be validated on a lab's own data before they may hold a result, and v1 has no such data yet.

### 8.7 Pathologist override

The computed flag is data, not a verdict. A pathologist may approve against it only via `range_override = true` with a note (RS-7). The stored flag is not rewritten — the override lives on the `result_approval` row, so a reviewer can always see what the engine said and what the pathologist decided. On the PDF, an overridden result prints its computed flag plus the pathologist's comment in the comments column (§9.1). Overrides are counted as a quality metric (§11): a test whose results are overridden often has a wrong range, and the catalog should be fixed, not the results.

## 9. Report PDF specification

### 9.1 Layout and sections

One PDF per report version, A4, generated by WeasyPrint from a fixed HTML template. Sections, in order:

1. **Header:** lab (tenant) name, branch name and address, lab phone. (CAP GEN.41096 lab identity, R-14.)
2. **Report meta line:** report ID, version ("Version 1" / "Version 2 — Amended report"), report status (`Final` / `Amended`), finalised date-time (Asia/Karachi).
3. **Patient block:** full name, MRN, age shown in years, months or days as fits the age (or "Age: not recorded", PT-6) and sex, date of birth when recorded. Two identifiers minimum (R-3, R-13).
4. **Order block:** invoice number. The referral partner is not printed: every role can open the PDF, and partner names are for the Owner and Manager only (Doc 05 RM-8).
5. **Sample block:** accession ID, collection date-time, receipt date-time (from `sample_event`), sample status notes — including any specimen-condition caveat recorded at receipt (R-14).
6. **Amended notice** (amended versions only — §9.4).
7. **Results table:** test name; result value exactly as entered, with unit; flag shown as `L` / `H` / `CRITICAL` beside abnormal values and blank for normal; the reference interval actually used, with its unit (§8.2); comments column carrying pathologist notes and override comments (§8.7). Panel components are grouped under the panel name.
8. **Signatory block:** "Verified and authorised by" — each approving pathologist's name once, with role and their approval date-time (from `result_approval`). A report with results approved by two pathologists names both (R-13: the person authorising release must be identifiable).
9. **Urdu patient summary** (§9.2).
10. **Footer on every page:** patient name + MRN, accession ID, "Page X of Y", report ID + version, and the verification QR (§9.3). Patient identification on every page is an ISO-checklist expectation (R-13), not decoration.

### 9.2 Bilingual layout and Urdu rules

- English is the primary, clinical language of the report (AS-2: no verified rule requires Urdu reports; the Urdu block is a patient-usability feature).
- The Urdu block is a short patient summary only: lab name, patient name, accession ID, a fixed sentence that the report is ready, and the lab phone for questions. Strings come from the tenant's `notification_template`-style fixed texts (`ur`), never from free-typed clinical content.
- Typography: Noto Nastaliq Urdu (Doc 01), the block is a single `dir="rtl"` container, isolated so RTL cannot leak into the English layout. Accession IDs, MRN and phone numbers inside the Urdu block stay in Latin digits, wrapped so the bidi algorithm cannot reorder them into the Urdu text.
- No Urdu in the results table in v1: test names, values, units and ranges are English. Translating clinical terms without a verified glossary would risk patient harm, the opposite of P-1.

### 9.3 QR verification payload

The QR code encodes the report's patient access URL — the same `/api/v1/report-access/{token}` link that delivery sends (§6.8). One mechanism, not two. Scanning the printed report opens the current version's PDF. Consequences, chosen deliberately: the paper already contains the full results, so the QR grants no new exposure; and if the token is revoked (RP-5, RP-8), the printed QR stops working and returns the `410` page — a voided report's QR must not keep serving the PDF. The token printed is the token current at generation time; an amended version's PDF carries the then-current token.

### 9.4 Versioning and the amended-report notice

- Every version is a separate immutable PDF at `reports/{report_id}/{version}.pdf` (RP-2). A reprint is the stored bytes, never a re-render (P-8) — a reprint of version 1 after version 2 exists still shows version 1, labelled as such.
- An amended version's notice box (before the results table) states: "Amended report — this version corrects version N." Then one line per changed test: test name, previous value with unit, corrected value with unit, amendment date, approving pathologist. Then a compact version history: every version with its status and finalised time, in order (R-12: original and corrected data identifiable, corrections referenced in sequence).
- The changed rows in the results table are marked with a dagger (†) pointing at the notice, so a reader who skips the box still sees which values moved.

### 9.5 WeasyPrint constraints

- The template uses only what WeasyPrint renders deterministically: block layout and tables for structure, `@page` rules with margin boxes for the running footer, CSS counters for "Page X of Y". No JavaScript, no web fonts loaded at render time (fonts are installed with the app), no external images — the logo and QR are local assets, the QR generated server-side as a PNG.
- The results table header row repeats on every page (`thead`), and a result row never splits across pages (`break-inside: avoid`).
- Generation runs in the reports queue with the Doc 01 §13 retry policy and a task time limit sized to G1 (p95 ≤ 60 s). A render exception fails the task cleanly — no partial PDF object is kept (§10).

### 9.6 Page limits

Design target: a single-panel report fits 1 page; the full starter catalogue on one sample fits ≤ 3 pages. This is a layout budget verified by fixture tests (§12, T-38), not a runtime rule — a legitimately long report renders as many pages as it needs, with footer and repeated headers keeping every page identifiable.

## 10. Concurrency and failure handling

Every failure below was chosen by asking "what does the second click, the retry, or the crash leave behind?" The answer must always be: a consistent state a human can see and fix.

| Scenario | Mechanism | Chosen behaviour |
| --- | --- | --- |
| Duplicate invoice or payment submission (double click, client retry, network replay) | `Idempotency-Key` stored in a UNIQUE partial index on `invoice.idempotency_key` / `payment.idempotency_key` (Doc 02) | Same key + same payload → the original row and response, `200`. The database index, not application goodwill, is the guarantee: even two simultaneous requests cannot both insert. |
| Same idempotency key, different payload (client bug) | Payload hash compared on replay | `409 idempotency_key_reused`. Never silently return an invoice for different items — that is how a patient gets billed for the wrong tests. |
| Double approval (two pathologists open the same result; one approves, one rejects) | Approval runs in one transaction: `SELECT ... FOR UPDATE` on the `result` row, status checked inside the lock | First decision wins and is recorded. The second gets `409 invalid_state_transition` with the winning decision and pathologist named, so the loser phones a colleague instead of wondering. Exactly one live `result_approval` decision per result. |
| Two staff editing one patient or one sample action race (receive vs reject) | `If-Match` optimistic concurrency on PATCH (§6.1); state-machine actions check current status inside the write transaction | Stale writer gets `409 version_conflict` / `invalid_state_transition` and re-reads. Reads are never locked; only the losing write is refused. |
| Two technicians enter a result for the same test | Existence check for a live (`entered`) result on that `sample_test` inside the entry transaction | Second save: `409 result_already_entered` with the existing result's author (§5.5). Enforced in the application transaction — Doc 02 defines no partial unique index for this, and §14 does not propose one; the transaction is the control, and T-28 (§12) tests it under concurrency. |
| Result entry races a sample transfer | Both actions lock the `sample` row and check state + open transfer | Whoever commits first wins; the other gets `409` (`transfer_already_open` or `invalid_state_transition`). A sample in transit can never gain results at the branch it just left (SM-7). |
| Celery task delivered twice (broker redelivery, worker restart) | Tasks are written idempotently and check before acting | `generate_pdf`: deterministic `pdf_key` + existence check for the target version — a repeat run that finds the version row exits as success. `deliver`: claims the `report_delivery` row with a locked status check; a row already `SENT` is never re-sent. `notify_rejection`: keyed on the `REJECTED` event ID; a second run for the same event exits. |
| PDF generation failure (WeasyPrint error, bad data) | Reports queue policy: 5 retries, backoff 10 s–5 min (Doc 01 §13) | No `report_version` row is written until the PDF object exists and its upload is confirmed; a failed attempt leaves the report at its previous state. After retries are exhausted the report screen shows a named failure state with the error, and a Manager/Owner/Pathologist can re-enqueue (§6.7). G1 is measured on successes (§11), failures are counted separately — a hidden retry loop must not launder the p95. |
| Object storage failure during generation | Upload-then-insert ordering (RP-2) | Task fails before any DB write; retry uploads to the same deterministic key. Orphaned objects (upload succeeded, process died before insert) are overwritten by the retry at the same key — never served, because serving resolves through `report_version.pdf_key` rows only. |
| Delivery provider failure (email/WhatsApp send fails) | `report_delivery` row: `status = FAILED`, `attempts` incremented, `next_attempt_at` set, `last_error` kept (Doc 02) | Beat sweep retries every 15 minutes up to the queue policy. The patient link itself is unaffected — a patient with the link from another channel can still open the report. After final failure the delivery shows FAILED on the report screen; staff re-deliver manually. Nothing is silently dropped. |
| Partial approvals (3 of 5 tests approved, pathologist goes home) | Derived state, not counters | Normal stable state: sample stays `in_process`, worklist shows the remaining `sample_test` rows as pending verification, TAT keeps running (§11). Any pathologist can pick it up — approvals belong to results, not to a session. |
| Amendment while a PDF generation is in flight | Per-report generation guard (`409 generation_already_running` on manual regenerate; task-level check on enqueue) | The in-flight generation completes for the version it started; the amendment enqueues a follow-up generation for the next version. Versions are strictly sequential because each generation reads `current_version` under a row lock at insert time. |
| Server clock and timezone errors | All timestamps from the database/server clock (UTC stored, +05:00 displayed); Celery Beat scheduled in Asia/Karachi (Doc 01 §13) | Clients never set clinical timestamps (SM-V2). A mis-set client clock can confuse a user; it cannot corrupt TAT, ageing or range selection. |

## 11. Observability and TAT

### 11.1 What is recorded

Three layers, three jobs. `audit_log` answers "who did what" (P-3). `sample_event` answers "what happened to this specimen" (SM-5). Metrics answer "is the lab healthy today". No layer substitutes for another: metrics are never the audit trail, and the audit trail is never queried for dashboards.

| Signal | Source | Used for |
| --- | --- | --- |
| API latency per endpoint, error counts by `code` | Request middleware / structured logs | G3 (common reads p95 ≤ 300 ms); spotting a broken client release by `version_conflict` spikes |
| `generate_pdf` duration and failure count | Task start/finish events | G1 (PDF p95 ≤ 60 s after approval), measured from last-approval time to `report_version` insert, successes only (§10) |
| Delivery attempt latency and outcome by channel | `report_delivery` rows | G2 (delivery attempt p95 ≤ 2 min from enqueue); FAILED/BOUNCED rates per channel expose a bad provider early |
| Queue depths: samples by status; pending-verification count and age of oldest unapproved result | Derived from `sample`, `sample_test`, `result` | The bench and the pathologist see work ageing before patients phone to ask (R-15) |
| Rejection count and rate by reason code and branch | `sample_event` REJECTED payloads (SM-8) | Quality KPI (R-1, R-2): rate = rejected ÷ collected per branch per month; a spike in `hemolyzed` or `wrong_tube` at one collection point is a training problem, and now it is visible |
| Range-override count per test | `result_approval.range_override` | Catalog governance (§8.7): frequent overrides mean a wrong range, not careless pathologists |
| Critical notifications outstanding | `critical_notification` | Patient-safety exception list: critical result approved, no notification recorded after 30 minutes (§8.5) |
| Transfers open over 24 h | `sample_transfer` | Lost-in-transit exception list (§5.4) |
| Token issues, accesses, revocations | `report_access_token`, audit | Delivery funnel (issued → opened) and abuse detection (Doc 08 owns thresholds) |
| Idempotency replays and `409` counts | Audit + error logs | A rising replay rate means a client is retrying blindly; a rising `result_already_entered` rate means a worklist UX problem |

### 11.2 TAT calculation

- **Definition (v1, stated wherever TAT is shown):** sample TAT = `report.finalised_at − sample.collected_at` for samples that reached a final report. Research shows labs and physicians define TAT differently (R-15), so LabFlow prints its definition next to every TAT figure instead of pretending there is one true number.
- **Stage durations** (from `sample_event` timestamps): collection → receipt (transport and bench wait), receipt → in-process, in-process → ready (analysis plus verification wait), ready → finalised (PDF wait; the G1 window). The stage split exists because the fix for a slow stage depends on which stage is slow — pre-analytical delay is the largest contributor in the literature (R-15), and LabFlow's own data should confirm or refute that per tenant.
- **Aggregates:** median and p90 per branch per week, and per sample overall. Per-*test* TAT targets and breach alerts need a target to breach against — that is Proposed amendment A-5 (`test.tat_target_minutes`, matching the MSDS expectation of a documented minimum reporting time per test, R-17). Until A-5 lands, LabFlow shows durations and ageing, and claims no breaches.
- **Exclusions, stated on the report:** rejected and cancelled samples are excluded from TAT and counted separately. A recollected sample's TAT runs from the *replacement* sample's collection; the patient's full journey (first collection → final report, including the rejection delay) is reported as a second figure, so recollection cannot be used to launder a slow lab.
- **Samples still in flight** are not in TAT at all — they appear as ageing work-in-progress, oldest first, which is the operationally honest view.

## 12. Test plan

51 named scenarios. Every edge case in §5, every mechanism in §10 and both OQ resolutions in §13 map to at least one scenario. Types: **U** unit, **I** integration (API + database), **X** tenant/branch isolation, **E** end-to-end.

| ID | Scenario | Type | What it proves |
| --- | --- | --- | --- |
| T-01 | Flag boundaries: below low → `low`; exactly on low and on high → `normal`; above high → `high` | U | §8.1 step 5, inclusive bounds |
| T-02 | Comparator values: "<0.1" parses to 0.1 with qualifier; a bare "<" → flag NULL + needs\_review | U | §8.1 steps 2, 4, 6 |
| T-03 | Non-numeric text on a numeric test ("trace" for a chemistry test) → flag NULL, never guessed | U | P-9, §8.1 step 6 |
| T-04 | Number cleanup: "1,200" and "1 200" parse to Decimal 1200; "1.2.3" does not parse | U | §8.1 step 4 |
| T-05 | Semi-quantitative "1+" on a qualitative test is not parsed as the number 1 | U | §8.4 — kind comes from the range row, not the value shape |
| T-06 | Qualitative matching is case-insensitive after trim; a value outside the expected set (Proposed A-4) is saved but marked needs\_review | U | §8.4 |
| T-07 | Range selection: sex-specific row beats the `B` row for the same band | U | §8.2 step 5 |
| T-08 | Age is taken at collection: patient has a birthday between collection and entry; the collection-age band is used | U | §8.2 step 3 (Doc 02 §10) |
| T-09 | DOB unknown: catch-all band (`age_min_days = 0`, `age_max_days` NULL) is selected; banded-only ranges → no range, flag NULL, "Age: not recorded" | U | §8.2 step 4, PT-6 |
| T-10 | A range row effective after the collection date is never selected for that sample; a past-dated range write via API → 422 | U | §8.2 steps 1, 6 |
| T-11 | Invoice math: items × qty − discount, all Decimal, totals as strings; a 0.10 + 0.20 case that breaks float arithmetic | U | BL-2, P-5 |
| T-12 | Money input as a JSON number, or with 3 decimal places → 422 `money_must_be_string` / validation | U | BL-V1 |
| T-13 | Status derivation across a scripted sequence: unpaid → partial → paid → partial refund → refunded; zero-total invoice starts `paid` | U | BL-6 and its stated exception (§5.3) |
| T-14 | MRN matches `MRN-{branch:3}-{seq:06d}`; accession matches `{prefix:3}{YYYYMMDD}{seq:06d}` (Doc 02 §9) | U | PT-1, SM-1 |
| T-15 | Two panels sharing a component test on one invoice → one `sample_test` row for the shared test, both panel items billed | I | §5.2 edge case, SM-2 |
| T-16 | Invoice with an unpriced test → 422 `test_not_priced`; after pricing, the same request succeeds | I | CT-3 |
| T-17 | Discount without reason → 422; discount attempted by Receptionist → 403; by Manager with reason → succeeds | I | BL-3 |
| T-18 | Overpayment → 422 `overpayment`; refund above total payments → 422 `refund_exceeds_payments` | I | BL-7 |
| T-19 | Non-cash payment without `reference` → 422; Raast recorded as `bank_transfer` with the Raast ID in `reference` | I | BL-10, R-18 |
| T-20 | Invoice create replayed with same key + payload → same invoice, 200, one row; same key + changed items → 409 `idempotency_key_reused` | I | BL-4, §10 |
| T-21 | Payment submitted twice concurrently with one key → exactly one `payment` row, invoice status correct | I | §10 — database index is the guarantee |
| T-22 | Sample create expands panels into `sample_test` rows; a repeat create for the same items → 409 naming the existing accession | I | SM-1, SM-2, §6.5 |
| T-23 | State guards: receive an already `ready` sample → 409; reject a sample that has results → 409 `sample_has_results`; cancel a sample with an entered result → 409 | I | SM-11, §5.4 |
| T-24 | Transfer: second transfer while one is open → 409; result entry while in transit → 409; receipt at the wrong branch → 409 `sample_not_here`; proper receipt moves branch + status and writes both events | I | SM-7, §10 |
| T-25 | Reject with code `hemolyzed` → status rejected, event carries the code, notification task enqueued once; recollect → new accession, untested `sample_test` rows copied, old sample untouched | I | SM-8, SM-9 |
| T-26 | Result for a test not on the sample → 422 `test_not_ordered` | I | RS-1 |
| T-27 | Batch entry with one invalid row → no rows saved at all, error lists the failing test | I | RS-V2 |
| T-28 | Two technicians submit the same test concurrently → one 201, one 409 `result_already_entered`, one result row | I | §5.5, §10 |
| T-29 | Approval by a Technician → 403; approval of own entered result by a Pathologist → 403; in a single-pathologist tenant → allowed, approval row + audit carry the self-approval marker | I | RS-5, RS-6 |
| T-30 | Range override without note → 422; with note → approved, stored flag unchanged, override visible on the result | I | RS-7, §8.7 |
| T-31 | Two pathologists decide the same result concurrently → exactly one decision recorded; the loser gets 409 naming the winner | I | §10 double approval |
| T-32 | Partial approval leaves the sample `in_process` and the report uncreated; approving the last pending test → sample `ready`, report created, exactly one `generate_pdf` enqueued even if the approval is retried | I | RS-8, SM-10, §10 |
| T-33 | Amendment: amend an approved result → new row `entered`, original still `approved`; approve the amendment → original becomes `amended`, new report version generated with the change listed | I | RS-9, RP-4 |
| T-34 | PDF failure (forced render error) → no `report_version` row, report stays `draft`, failure visible; regenerate while one is running → 409; manual retry after fixing data → version 1 generated | I | RP-1, RP-2, §10 |
| T-35 | Delivery: no consent row → 422 `no_consent`; billing hold on + unpaid invoice → 409 `billing_hold`; a FAILED delivery is retried by the sweep only after `next_attempt_at` | I | PT-7, RP-6, RP-7 |
| T-36 | Access token: expired → 410; revoked → 410; unknown → 404; valid token after an amendment serves the *current* version; the database contains no plain token anywhere | I | RP-8, RP-9, §6.8 |
| T-37 | Patient PATCH with a stale `If-Match` → 409 `version_conflict` and no write; with the current value → succeeds | I | §6.1, §10 |
| T-38 | PDF fixtures: full starter-catalogue report renders ≤ 3 pages with header, two identifiers, ranges used, signatory, Urdu block and "Page X of Y" footer; amended fixture shows the notice box and dagger marks | I | §9.1, §9.4, §9.6 |
| T-39 | Tenant isolation: tenant A's access token presented on tenant B's host → 404; tenant A's staff token never returns tenant B rows on any list endpoint | X | §6.1 — schema isolation (Doc 01) |
| T-40 | Numbering isolation: two tenants generate MRNs and accession IDs independently; identical accession strings in two tenants never collide in queries | X | Doc 02 §9 (per-tenant sequences) |
| T-41 | Branch scope: branch A receptionist gets 404 on a branch B patient detail, identifiers-only on BS-4 search, and an empty worklist for branch B; pathologist (tenant-wide) sees both | X | BS-1 to BS-4, P-7 |
| T-42 | Happy path: register → invoice → cash payment → collect → label → receive → enter → approve → PDF → deliver → patient opens the link and reaches the PDF in 2 clicks | E | Workflows 1, 2, 4, 7; G6 |
| T-43 | Rejection journey: collect → reject (`insufficient_volume`) → notification sent → recollect → process → report delivered | E | Workflow 5 |
| T-44 | Amendment journey: final report delivered → result amended → version 2 PDF carries the amended notice → the patient's original link now serves version 2 | E | Workflow 6, RP-4, R-12 |
| T-45 | Refund journey: full payment → partial refund → status `partial` → remaining refund → status `refunded`; original payment row byte-identical throughout; reversal event emitted for Doc 05 | E | Workflow 8, BL-5, BL-6 |
| T-46 | Transfer journey: collect at branch A → transfer → receive at branch B → enter and approve at B → report shows collection at A, and the events endpoint shows the full custody chain | E | Workflow 3, R-5 |
| T-47 | Critical path: value beyond `critical_low` / `critical_high` → `critical` flag; notification task fires at approval; a Pathologist or Manager records the notification in `critical_notification` with read-back; a Technician attempt → 403; a missing notification record appears on the exceptions list after 30 minutes | E | §8.5, §4.3, §6.6 |
| T-48 | Urdu rendering: report PDF's Urdu block is RTL Nastaliq, the accession ID and phone digits appear unreversed, and the English results table is byte-identical to the no-Urdu fixture | E | §9.2 |
| T-49 | Author withdrawal: the author withdraws an `entered` result before any approval decision → `status = withdrawn`, no `result_approval` row exists, one `audit_log` row records the withdrawal; withdrawal after an approval decision → 409; withdrawal by a non-author → 403 | I | RS-4, §5.5 state machine, §6.6 |
| T-50 | Transfer cancel: a sending-branch Manager cancels an open transfer → transfer `status = cancelled`, the sample stays at the sender in its prior status, a `TRANSFER_CANCELLED` event is written; a second cancel → 409; the receiver cannot cancel (404); the cancelled transfer is terminal — no receive, no mark-lost | I | SM-7, §6.5 |
| T-51 | Transfer mark-lost: a Manager (sending branch) marks an open transfer lost with a note → transfer `status = lost`, `sample.status` unchanged, a `TRANSFER_LOST` event is written; subsequent reject + recollect succeed on the same invoice; the lost transfer is terminal — no cancel, no receive | I | SM-7, §6.5 |

## 13. Resolved and open questions

### 13.1 Resolved here

| ID | Question | Resolution |
| --- | --- | --- |
| OQ-23 | How are refunds represented — a negative payment, a flag, or a separate kind? (from Doc 02) | **Already resolved in Doc 02 §20; recorded here, not re-opened.** `payment.kind` is `payment | refund`, separate from `method`; `amount` is always positive and `kind` supplies the sign (Doc 02 §5.4). Doc 03 adds only the API behaviour: one endpoint (`POST /invoices/{id}/payments`) takes `kind` in the body, refunds are role-restricted (O/M), capped at total payments (BL-7), and invoice status is re-derived after each row (BL-6). See §5.3 and §6.4. |
| OQ-25 | How is `result.value` (text) interpreted — parsed, flagged, compared? (from Doc 02) | **Resolved in §8.1.** `value` stays `text` and is stored as entered. A leading comparator is a qualifier; the body is Decimal-parsed only when the matched `reference_range` row is numeric; flags are `low | normal | high | critical` from the parsed number with inclusive bounds; unparseable values, missing ranges and unknown-age cases give flag NULL plus a review mark — never a guessed flag; qualitative tests get flag NULL and optional expected-set matching (§8.4). The critical tier follows §8.5: Doc 02 v1.2 defines `critical_low` / `critical_high` on `reference_range` and `critical` in `result.flag` (A-1 accepted). Doc 02 v1.3 §20 records OQ-25 as resolved on this basis, pointing to §8.1. |
| OQ-26 | Does the BS-4 cross-branch patient search exception extend to Managers? | **Resolved.** Managers get identifiers-only cross-branch search — the same BS-4 exception as receptionists. Full patient detail still requires branch scope or a tenant-wide role (§4.2). |
| OQ-27 | Is a collection centre a full branch or a collection point under a branch? | **Resolved.** A collection centre is a `branch` row with `is_collection_centre = true`. It can collect and transfer, and cannot enter results unless the owner enables it (§1.5, AS-1). |
| OQ-33 | Billing hold on report delivery (RP-7): default on or off for new tenants? | **Resolved.** Default OFF. It is a per-tenant setting (§5.3 BL-9, §5.6 RP-7). |
| OQ-34 | How is the true collection time captured for home collection without allowing backdating? | **Resolved.** No backdating. Home collection is not built in v1 (§5.4 SM-V2). |
| OQ-35 | Per-test cancellation in v1, or the reject-plus-refund workaround? | **Resolved.** v1 uses reject-sample plus refund. Per-test cancel is post-v1 (§5.5, §15). |

**Amendments accepted since v1.1.** Doc 02 v1.3 accepted A-7 (`tenant_setting` table), A-8 (`branch.result_entry_enabled`), A-9 (`sample_transfer.status` / `dispatched_at` / `received_at`), A-10 (0% `revenue_share_rule` seed removed) and A-14 revised (`password_reset_token.purpose`, no separate activation table). The Doc 03 amendments A-4, A-5 and A-6 are therefore the only ones still Proposed (§14).

### 13.2 New open questions

| ID | Question | Owner doc | Needed by |
| --- | --- | --- | --- |
| OQ-28 | With A-1/A-3: what is the critical-notification channel and escalation if no notification is recorded in 30 minutes — and who is "the person notified" when the referral partner has no recorded contact? | Doc 06 | Doc 06 |
| OQ-29 | Which seeded qualitative tests get expected value sets under A-4 (Urine R/E components first), and who signs the sets off clinically? | Doc 09 | Catalog seed finalisation |
| OQ-30 | Is the Urdu patient-summary block on the PDF by default for every tenant, per-tenant setting, or per-patient language preference? | Doc 07 | Doc 07 |
| OQ-31 | Refund ceiling: may a Branch Manager refund any amount, or is Owner approval required above a PKR threshold? | Doc 05 | Doc 05 |
| OQ-32 | Retention periods: rejected sample records, superseded report versions, and audit\_log rows — how long, and is archival (not deletion) the mechanism? | Doc 08 | Doc 08 |

## 14. Proposed amendments to Doc 01 and Doc 02

Amendments A-1, A-2 and A-3 were **accepted into Doc 02 v1.2** and are no longer Proposed — the behaviour that referenced them (§5.4, §5.5, §8.5, §11) is now built on Doc 02 v1.2 ground truth. Amendments A-7 to A-10 and A-14 (revised) were **accepted into Doc 02 v1.3**; A-11, A-12 and A-13 were accepted in Doc 01 and this document. Only A-4, A-5 and A-6 remain **Proposed**, in Doc 03 only: each is marked Proposed wherever it is used above, and until one is accepted into Doc 02, the interim behaviour stated in the referencing section is what gets built.

| ID | Status | Amendment | Reason | Affects |
| --- | --- | --- | --- | --- |
| A-1 | **Accepted — Doc 02 v1.2** | Add `critical_low` and `critical_high` (`numeric(10,3)`, NULL) to `reference_range`, and extend the application-enforced `result.flag` values with `critical` | Critical-value practice (R-8) cannot be expressed with `low | normal | high` alone; thresholds belong on the range row, beside the bounds they extend | Doc 02 §5.6, §10 · Doc 03 §8.5 |
| A-2 | **Accepted — Doc 02 v1.2** | Add `rejection_reason_code` and `rejection_note` to `sample`, mirroring the `REJECTED` event payload | Coded rejection reasons (R-1) and the rejection-rate KPI (§11) should not require parsing event payloads; the sample row is where staff look | Doc 02 §5.5 · Doc 03 §5.4, §11 |
| A-3 | **Accepted — Doc 02 v1.2** | New table `critical_notification`: `result_id`, `notified_name`, `notified_at`, `read_back` (boolean), `recorded_by`, `created_at` | Recorded notification with read-back is the auditable core of critical-value handling (R-8) | Doc 02 (new table) · Doc 03 §8.5, §11 |
| A-4 | **Proposed** | Add `qualitative_values` (jsonb list of expected values) to `test` | The qualitative half of the OQ-25 resolution (§8.4) needs a defined expected set per test; without a column there is nowhere governed to put it | Doc 02 §5.3 · Doc 03 §8.4 |
| A-5 | **Proposed** | Add `tat_target_minutes` (int, NULL) to `test` | MSDS expects a documented minimum reporting time per test (R-17); TAT breach reporting (§11) needs a stored target, and NULL honestly means "no target set" | Doc 02 §5.3 · Doc 03 §11 |
| A-6 | **Proposed** | Add `template_version` to `report_version` | When the PDF template changes, support must know which template produced a stored version; the version row is the only durable place to record it | Doc 02 §5.7 · Doc 03 §9 |
| A-7 | **Accepted — Doc 02 v1.3** | New table `tenant_setting` (`key` UNIQUE, `value` text, `updated_by`) | OQ-33 made billing hold a per-tenant setting and no settings store existed in Doc 02; proposed in Doc 04 §10 | Doc 02 §5.12 · Doc 03 §5.3 BL-9, §5.6 RP-7, RP-8 · Doc 04 §10 |
| A-8 | **Accepted — Doc 02 v1.3** | Add `result_entry_enabled` (boolean NOT NULL DEFAULT false) to `branch` | OQ-27 lets the owner enable result entry at a collection centre; the switch had no column | Doc 02 §5.1 · Doc 03 §5.5 RS-3 · Doc 04 §8 |
| A-9 | **Accepted — Doc 02 v1.3** | Add `status` (`open | received | cancelled | lost`, application-enforced), `dispatched_at` and `received_at` to `sample_transfer` | Transfer state and dispatch / receipt times were inferred from `received_by` and events; the custody rules need them stored on the row | Doc 02 §5.5 · Doc 03 §2 R-6, §5.4 SM-7 · Doc 04 §9.2 |
| A-10 | **Accepted — Doc 02 v1.3** | Doc 02 §16: remove the tenant-level 0% `revenue_share_rule` seed row; the 0% default applies by rule resolution when no rule matches, and the owner creates the first real rule per partner | The seed row could not be inserted: `referral_partner_id` is NOT NULL and no partner exists at provisioning | Doc 02 §5.8, §16 · Doc 05 inherits |
| A-11 | **Accepted — Doc 01 and this document** | Doc 01 §9 ERDs: tenant status gains `deleted`; branch type becomes the `is_collection_centre` boolean | The Doc 01 diagrams lagged Doc 02 | Doc 01 §9 |
| A-12 | **Accepted — Doc 01 and this document** | Doc 01 §15 Caddyfile: add `interval` and `burst` to the `on_demand_tls` block | With `ask` configured, Caddy's built-in issuance limits do not apply (Doc 04 §2, F-8) | Doc 01 §15 · Doc 04 §6.4 |
| A-13 | **Accepted — Doc 01 and this document** | Doc 03 §2 / §5.4: replace "(Proposed in Doc 02)" on transfer times with a reference to A-9 | Done in this version (v1.2): R-6 and SM-7 now cite Doc 02 v1.3 | Doc 03 §2, §5.4 |
| A-14 | **Accepted (revised) — Doc 02 v1.3** | Add a `purpose` text column to `password_reset_token`: CHECK `purpose IN ('password_reset','email_verification','activation')`, default `'password_reset'`; the table name is kept and no new token table is created | Token rules (single-use, expiring, stored hashed — OWASP) are the same for every purpose; one table with a purpose column avoids a second table with duplicate cleanup logic | Doc 02 §5.11, §8, §14 · Doc 04 §5 |

Doc 03 itself proposes no amendment to Doc 01: A-11 and A-12 above originated in Doc 04 and are recorded here as accepted in Doc 01, and Doc 01's flows (§12), queues (§13) and link design (§14) already carry everything these modules need.

## 15. What is NOT built in v1 and why

| Not built | Why not |
| --- | --- |
| Autoverification — no result is ever auto-approved | It is a rules engine that must be validated on a lab's own data (R-9). Shipping it unvalidated trades the core safety property (a human approved this) for speed v1 does not need. |
| Analyser / instrument integration (ASTM, HL7 feeds) | OpenELIS and SENAITE do this well and it still takes them significant per-device work. v1's labs enter results manually; the result-entry API is shaped so an importer can call it later without schema change. |
| EMR / FHIR integration (Bahmni-style order feeds) | v1 has no hospital customer. Clean module APIs now; an integration layer later (Doc 06 territory). |
| Referral-out workflow (sending tests to an external lab, MOU tracking) | PHC-origin MSDS expects MOUs for referred tests (R-5), but v1's `referral_partner` is inbound (doctors who send patients in). Send-outs add a second custody chain; they wait until the internal chain is proven. |
| Payment gateway processing (Easypaisa / JazzCash / Raast APIs, online checkout) | v1 records payments taken at the desk (R-18). Processing money online is a separate risk and compliance surface; the `payment.reference` field already anticipates gateway transaction IDs. |
| Patient accounts or a patient portal | The 7-day link meets the actual need (G6: report in ≤ 2 clicks, no password to forget). Accounts are Doc 07+ scope if patients ever ask for history. |
| One combined PDF per visit (all samples on one report) | Doc 02 §11 known limitation: one report per sample. Accepted for v1; the data model (one `report` per `sample`) is the constraint, and changing it is a Doc 02 decision, not a Doc 03 workaround. |
| Delta-check thresholds that hold results | Display only in v1 (§8.6). Thresholds set without local data would hold good results and train pathologists to ignore the warning. |
| Transport condition logging (temperature, packaging checks) | v1 records transfer times and custody (R-5); condition logging (R-6) is a quality-system feature for a later phase, once tenants actually run multi-site transport at volume. |
| Per-test cancellation | Resolved in OQ-35 (§13): v1 uses reject-sample plus refund. A proper per-test cancel touches billing, worklists and reports at once; it is post-v1. |
| Inventory, QC programmes (Westgard, Levey-Jennings), HR and rostering | Real LIS products carry these (R-16); LabFlow v1 is the order-to-report chain only. Depth in one chain beats breadth across five. |
| SMS as a delivery channel | Doc 02 fixes `report_delivery.channel` as `email | whatsapp`. SMS would be a Doc 02 amendment, and WhatsApp coverage makes it low-value for v1. |

## 16. Interview talking points

The ten decisions in this document worth being able to defend out loud. Each states the decision, the defence, and the alternative that was rejected.

1. **Result values are stored as text, with strict parse rules (§8.1).** Real benches produce "< 0.1", "2+" and "Positive"; a numeric column would reject true results or teach staff to falsify entries. So the value is stored verbatim and the *flag* is computed by explicit rules, with NULL — never a guess — when parsing fails. *Rejected:* a `numeric` value column with separate text column (two sources of truth), and free-text-with-no-parsing (no flags at all).
2. **Two-person verification, with an honest single-pathologist exception (RS-5, RS-6).** Entry and approval are different endpoints and different roles, matching OpenELIS and SENAITE practice, because the second pair of eyes is the cheapest error-catcher in the system. But the target customer may employ exactly one pathologist, so the exception exists — recorded in the approval row and audit, not smuggled in. *Rejected:* hard two-person rule (unusable for the smallest labs) and silent self-approval (destroys the audit story).
3. **Nothing clinical or financial is ever edited in place (P-2).** Corrections are new rows; the old row moves to `amended` or stays as the compensated payment. That is what makes "what did the report say on Tuesday?" answerable, and it is how CAP expects corrected reports to work. *Rejected:* in-place edits with an audit log of changes — the audit says a value changed, but no artefact can reproduce the old report.
4. **Idempotency is enforced by database unique indexes, not by careful code (BL-4, §10).** A double-clicked payment is a when, not an if. Storing the key on the invoice/payment row under a UNIQUE partial index means even racing requests cannot both succeed — the guarantee survives framework bugs. *Rejected:* client-side button disabling (theatrical) and a Redis dedupe cache (a second system that can be flushed).
5. **Invoice status is derived from payment rows, never set (BL-6).** Status is a pure function of the append-only money rows, recomputed in the same transaction as each insert, so the status can never disagree with the money. Refunds and partial refunds follow from that formula. The zero-total invoice does not: it is a deliberate exception to BL-6, created directly in `paid` status because there is nothing to collect (§5.3). *Rejected:* status set by endpoint handlers (five code paths, five chances to drift).
6. **Prices and ranges are snapshotted into anything charged or printed (P-8, CT-2, RP-3).** A price change next month must not alter last month's invoice, and a range change must not re-flag a reported result. Snapshots cost a few columns and buy total historical stability. *Rejected:* joining live catalog data at read time — the classic bug where old reports silently change.
7. **Reports are versioned PDFs; the patient link always serves the current version (RP-2, RP-4).** Amending a result mints a new immutable PDF with a notice showing old and new values, and old links upgrade automatically — a patient must never keep acting on a corrected result. *Rejected:* regenerating the same PDF in place (destroys the original) and pinning links to a version (strands the patient on wrong data).
8. **Patient access is a two-layer token design (RP-8).** A 7-day token that is stored only as an argon2 hash opens the door; a 15-minute pre-signed URL serves the file. Each layer's lifetime matches its exposure: links get forwarded and screenshotted, storage URLs should not outlive the tap. *Rejected:* a long-lived direct file URL (unrevocable) and patient accounts with passwords (fails the two-click goal and the support desk).
9. **Branch scope lives in the query layer, with one deliberate exception (BS-1 to BS-6).** Every query for a branch-scoped role is filtered by `staff_branch` on the server, and out-of-scope objects answer 404, so the API cannot leak existence. The single exception — identifiers-only cross-branch patient search — exists to stop duplicate registrations, a safety feature, and its narrowness is the point. *Rejected:* UI-level hiding (not access control) and tenant-wide patient visibility (convenient, and a privacy incident waiting for a date).
10. **Rejection is a coded, terminal, auditable state — never a delete (SM-8, SM-9).** WHO practice and the MSDS both treat rejection as a recorded event with a reason and a recollection path. Coding the reason turns a daily frustration into a quality metric that can show a branch its haemolysis rate. *Rejected:* deleting rejected samples (destroys the custody chain) and free-text reasons (unmeasurable).

## 17. Glossary

**Accession ID** the unique sample identifier, printed as a Code128 barcode; format in Doc 02 §9 · **MRN** medical record number, the patient's unique ID per tenant · **Worklist** the pending set: `sample_test` rows with no approved result · **Flag** the engine's judgement on a result (`low | normal | high | critical`, NULL = no judgement) · **Qualifier** a leading comparator in a result value (<, >, ≤, ≥) · **Range override** a pathologist approval recorded against the computed flag, with a mandatory note · **Delta check** comparison of a result with the patient's previous result for the same test · **Critical (panic) value** a result beyond a critical threshold requiring immediate, recorded notification · **Amended report** a new report version correcting an earlier one, showing old and new values · **Chain of custody** the reconstructable sequence of who held a sample, from `sample_event` · **Idempotency key** a client-generated key that makes a retried write return the original result instead of duplicating it · **Problem+json** the RFC 9457 error format used by every endpoint · **TAT** turnaround time; in v1, collection to final report, as defined in §11 · **Referral partner** a doctor or facility that sends patients to the lab (revenue share: Doc 05) · **Pre-signed URL** a short-lived storage URL minted after token validation · **Proposed** anything beyond Doc 01 / Doc 02 as written — listed in §14 and not yet ground truth.

End of Doc 03. Next: Doc 04 — Multi-Branch and Tenancy, which implements the resolved OQ-26, OQ-27, OQ-33, OQ-34 and OQ-35 decisions from §13.
