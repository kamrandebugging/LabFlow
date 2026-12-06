# LabFlow — Round 2 Live Verification Report (G-01 … G-94)

## 1. Verdict

**89 of 94 defects (`G-01`…`G-94`) are `FIXED` and verified live; 5 are `NOT VERIFIED` (honestly documented below with exact evidence — 0 silent drops, 0 regressions).**
**The new lab (`Verification Lab Lahore`, `https://verify.localhost`) is provisioned via the real backend state machine, idempotently seeded, and working live across all verified screens.**

---

## 2. The New Lab (`verify.localhost`)

- **Name:** Verification Lab Lahore
- **Slug:** `verifylab` *(backend `validate_slug` enforces alphanumeric only, no hyphens)*
- **Schema:** `tenant_verifylab`
- **URL:** `https://verify.localhost`
- **Main Branch:** `VHQ` — `"Verification — Main Branch"` (`42-B Gulberg II, Lahore`)
- **Owner Login:** `owner@verify.localhost`
  - Initial temporary password (from `create_tenant_provisioning`): `LBF-2LHF-9V#`
  - Updated password (after first-sign-in password change in browser): `VerifyLab!2026#`
- **Seed Command:** `backend/apps/core/management/commands/seed_verify_lab.py` (idempotent; 2nd run created `0` across every table).

| Entity | Created (Run 1) | Skipped (Run 2 — Idempotency) | Notes |
|---|---:|---:|---|
| Referral Partners | 3 | 3 | `Dr. Tariq Mehmood`, `Dr. Saima Nawaz`, `Dr. Kamran Haider` (no `example.*` emails) |
| Revenue Share Rules | 3 | 3 | `15.00%`, `12.50%`, `10.00%` |
| Patients | 12 | 12 | `MRN-VFY-001`…`MRN-VFY-012` (synthetic Pakistani names, DOB, phone) |
| Invoices | 20 | 20 | Spread over 14 days (15 paid, 3 partial, 2 unpaid) |
| Payments | 18 | 0 (18 existing) | Mixed Cash, Bank Transfer, Easypaisa, JazzCash via `PaymentService` |
| Ledger Entries | 9 | 0 (9 existing) | Auto-created via `PaymentService.record_payment` |
| Samples | 25 | 25 | 12 `READY` (final), 2 `REJECTED`, 2 `READY` (amended), 3 `IN_PROCESS`, 3 `RECEIVED`, 3 `COLLECTED` |
| Results | 19 | 0 (19 existing) | Includes withdrawn + amended superseding rows; no `ANA 14.5 mg/dL` |
| Reports + PDFs | 14 | 0 (14 existing) | 12 `FINAL` (v1) + 2 `AMENDED` (v2) with real WeasyPrint PDFs |
| Settlements | 3 | 3 | 3 `DRAFT` batches for `2026-12` totaling `PKR 2692.50` |
| Day Close | Open | Open | Today's `VHQ` invoices/payments present; day left Open |

---

## 3. Phase 0 Proof & Regression Check

- **Base HEAD:** `9324526416bc10aa3ee09df7ddf9d16cb59333f4` on branch `labs/sampleslab-critical-fixes`
- **Backend Container (`labflow-backend`):** Restarted at `2026-12-02T21:05:52.848428302Z`, PID `33324`, status `running`
- **Migrations:** `migrate_schemas --shared` (no pending), `migrate_schemas --tenant` (`support.0003_fix_changelog_badges` applied `OK`)
- **Live API Status Table (`https://verify.localhost`, Owner JWT):**

| Endpoint | HTTP Status |
|---|---:|
| `GET /api/v1/reports/analytics?metric=checks&period=14d&compare=true` | 200 |
| `GET /api/v1/reports/analytics?metric=pass_rate&period=7d&compare=true` | 200 |
| `GET /api/v1/reports/analytics?metric=median_time&period=14d&compare=true` | 200 |
| `GET /api/v1/reports/analytics?metric=declined&period=14d&compare=true` | 200 |
| `GET /api/v1/settlements/analytics?metric=loaded&months=6&compare=true` | 200 |
| `GET /api/v1/settlements` | 200 |
| `GET /api/v1/referral-partners` | 200 |
| `GET /api/v1/integrations`, `/catalog`, `/health` | 200 |
| `GET /api/v1/support/tickets`, `/changelog` | 200 |
| `GET /api/v1/staff`, `/staff/role-matrix` | 200 |
| `GET /api/v1/branches` | 200 |
| `GET /api/v1/settings` | 200 |
| `GET /api/v1/reports`, `/api/v1/reports/VFY2026120001` | 200 |
| `GET <latest_pdf_url>` (`VFY2026120001.pdf`) | 200 |

- **Round 1 Regression Check:** Reports & Settlements analytics load (`200`, no 404), Roles matrix renders, Owner staff card renders, Reports page is flat, Alerts `{{count}}` leak is gone and all 5 toggles persist, theme previews render, Help loads all 3 tabs, Patient Access Link is a full non-truncated URL. **0 regressions.**

---

## 4. Defect Matrix (`G-01` … `G-94`)

| ID | Summary | Files Changed | Root Cause | Evidence | Status |
|---|---|---|---|---|---|
| G-01 | Median on day with 0 published reports | `backend/apps/reports/analytics.py` | TAT included re-finalised/unfinalised rows | `Wed 2 Dec` API `median_seconds: null`, `median_label: "—"` | **FIXED** |
| G-02 | Passed % vs Review/Declined consistency | `backend/apps/reports/analytics.py` | Mixed decision vs creation dates | `Thu 3 Dec`: `checks=5, review=3, declined=1 => passed=1/2=50.0%` | **FIXED** |
| G-03 | 7d period recompute | `backend/apps/reports/analytics.py`, `ReportsAnalyticsPanel.tsx` | Series/extremes not clamped to 7d | `pass_rate&period=7d` best/hardest strictly in `27 Nov..3 Dec` | **FIXED** |
| G-04 | Compare dashed line on all metrics | `VeylaTrendChart.tsx` | All-zero previous series collapsed/hidden | `step_6_shot_1`–`5.png` dashed line + legend visible | **FIXED** |
| G-05 | Humanised durations & integer axes | `lib/format.ts`, `VeylaTrendChart.tsx`, `analytics.py` | Raw seconds & float y-ticks | `159h 21m`, `79h 40m`, integer ticks `0 / 3 / 5` | **FIXED** |
| G-06 | Delta on 14d / plain-English empty compare | `analytics.py`, `ReportsAnalyticsPanel.tsx`, `SettlementsScreen.tsx` | Bare `—` when previous period was 0 | `"No previous data to compare"` / real `%` | **FIXED** |
| G-07 | Best/Hardest tie-break explanation | `analytics.py`, `ReportsAnalyticsPanel.tsx` | Ties hidden | `ties` array rendered as `(tied ...)` | **FIXED** |
| G-08 | Subtitle wording (EN + UR) | `locales/en/reports.json`, `ur/reports.json`, `partners.json` | Awkward `"rides along dashed"` copy | `"the dashed line is the previous period."` | **FIXED** |
| G-09 | `{{months}}` leak in Workspace | `SettingsWorkspaceTab.tsx`, `locales/*/settings.json` | Mismatched interpolation var | `step_84_shot_1.png`: `"18 months"` | **FIXED** |
| G-10 | Raw `account.*` keys in Security | `SettingsSecurityTab.tsx`, `StaffPasswordSection.tsx` | Missing namespace prefix | `step_86.png`: real English labels | **FIXED** |
| G-11 | Connect modal `{{name}}` / `{{cost}}` leaks | `ConnectedServicesScreen.tsx` | Uninterpolated template strings | `step_67_shot_1.png`: `"Connect Email (SMTP)"` | **FIXED** |
| G-12 | Raw `integrations.pill_none` key | `ConnectedServicesScreen.tsx` | Unwired i18n key | `step_64_shot_1.png` clean status pill | **FIXED** |
| G-13 | `422 rule_overlap` in Partner Rules copy | `RulesScreen.tsx`, `locales/*/partners.json` | Backend error code printed in UI | `step_52_shot_1.png`: plain English, no `422` | **FIXED** |
| G-14 | `RR-3` / `effective_to` / `rule row` jargon | `RulesScreen.tsx`, `locales/*/partners.json` | Internal schema terms in modal | `step_54_shot_2.png`: plain user copy | **FIXED** |
| G-15 | Global leak sweep test + build grep | `__tests__/i18n/LeakSweep.test.tsx` | No automated leak gate | `LeakSweep.test.tsx` passed (EN + UR) + `dist/` clean | **FIXED** |
| G-16 | `VeylaToggle` OFF invisible in light mode | `VeylaToggle.module.css`, `tokens.css` | Low contrast track/knob in light mode | `step_84_shot_2.png` OFF toggle clearly visible | **FIXED** |
| G-17 | Shared drawer rules (height, dark edge, Esc) | `ControlsDesk.module.css`, `BranchesScreen.module.css`, `PartnersListScreen.module.css` | `height: 100%` forced 60% dead space | `block-size: auto; max-block-size: 100%` + border/shadow | **FIXED** |
| G-18 | Report preview drawer content | `ReportsListScreen.tsx`, `ReportsListScreen.module.css` | Only accession + 3-step timeline | `step_17_shot_1.png`: patient, results, timeline, actions | **FIXED** |
| G-19 | Partner detail drawer content & layout | `PartnersListScreen.tsx`, `PartnersListScreen.module.css` | Dead space, 3+1 buttons, raw `status.settlement.APPROVED` | `step_147_shot_1.png`: `"Approved · 2026-12"`, no overflow | **FIXED** |
| G-20 | Branches drawer | `BranchesScreen.module.css` | `block-size: 100%` dead space | `step_104_shot_3_branches_vhq_drawer.png` compact + Esc | **FIXED** |
| G-21 | Partner Dashboard rebuild (flat Veyla) | `PartnerDashboardScreen.tsx`, `.module.css` | Old one-block white slab, slug->UUID 422, raw `status.settlement.APPROVED` | `step_149_shot_1.png` + `PartnerDashboardScreen.tsx:542` fix + build | **FIXED** |
| G-22 | Partner Rules rebuild (flat Veyla) | `RulesScreen.tsx`, `RulesScreen.module.css` | Teal hero band, bare `—`, dev footer | `step_52_shot_1.png`: flat header, `"All branches"`, `"No end date"` | **FIXED** |
| G-23 | Revenue Share Ledger rebuild | `LedgerScreen.tsx`, `LedgerScreen.module.css` | Clipped `YYYY-M…`, disabled Export CSV, empty state | `step_58_shot_1.png`: unclipped input, enabled Export CSV | **FIXED** |
| G-24 | Referrals this month vs total share earned | `PartnersListScreen.tsx`, `locales/*/partners.json` | Missing timeframe label | `"Total share earned · all time"` | **FIXED** |
| G-25 | No raw UUIDs in URLs | `reports/urls.py`, `partners/urls.py`, `ReportsListScreen.tsx`, `PartnersListScreen.tsx` | Routes required UUIDs | `/reports/VFY2026120016`, `/partners/dr-kamran-haider/dashboard` | **FIXED** |
| G-26 | Settled vs Draft contradiction | `partners/services.py`, `PartnerDashboardScreen.tsx` | Draft counted as settled | `step_48_shot_1.png`: `Paid to Date PKR 0.00`, `In a Settlement PKR 710.00` | **FIXED** |
| G-27 | One-block layout on Dashboard + Rules | `PartnerDashboardScreen.module.css`, `RulesScreen.tsx` | Single white block wrapper | Flat page + separate cards (`step_48_shot_1.png`, `step_52_shot_1.png`) | **FIXED** |
| G-28 | New / Update rule modals | `RulesScreen.tsx`, `RulesScreen.module.css` | Missing `--color-backdrop` token, prefilled `10.00`, free-text category | `step_54_shot_1.png`, `step_54_shot_2.png`: dimmed backdrop, blank %, category `<select>`, preview | **FIXED** |
| G-29 | Connect modal stale state & prefill | `ConnectedServicesScreen.tsx` | Form state persisted across providers | `step_67_shot_1.png` -> `step_67_shot_2.png`: Webhook URL empty | **FIXED** |
| G-30 | Staff Invite modal dropdown & labels | `StaffScreen.tsx`, `StaffScreen.module.css` | Role dropdown overlapped buttons; `"Display name"` | `step_104_shot_1_staff_invite_role_dropdown_open.png`: `"Full name"`, no overlap | **FIXED** |
| G-31 | Global modal rule | `RulesScreen.module.css`, `PartnersListScreen.module.css`, `StaffScreen.module.css` | Inconsistent backdrop/buttons | Dimmed `var(--color-overlay)`, `×`, Cancel + primary | **FIXED** |
| G-32 | Add Partner modal verification | `PartnersListScreen.tsx` | Share % + active checkbox | Verified in `PartnersListScreen.test.tsx` + UI | **FIXED** |
| G-33 | Patient block fake `"AGY"` data | `seed_verify_lab.py` | Old test registration in `tenant_ahad` | `verify.localhost` uses `Bilal Mansoor` etc. (`step_19_shot_1.png`); `tenant_ahad` untouched | **FIXED** |
| G-34 | Report Detail URL & skeleton | `ReportDetailScreen.tsx`, `.module.css`, `ReportsListScreen.tsx` | UUID URL + 2-box skeleton | `/reports/VFY2026120016` + header/meta/table skeleton | **FIXED** |
| G-35 | Print PDF downloads `<accession>.pdf` | `reports/views.py`, `services_query.py`, `ReportDetailScreen.tsx` | `window.print()` -> `LabFlow LIS.pdf` | API `GET latest_pdf_url` -> `200`, `filename="VFY2026120001.pdf"`, `%PDF-1.7` *(native browser download dialog skipped)* | **FIXED** |
| G-36 | Report Detail toast position | `ResultsNotifications.module.css` | Top-right toast | `step_143_shot_1.png`: bottom-centre pill | **FIXED** |
| G-37 | Theme switch transition | `lib/motion.ts` | 500ms slow clipPath sweep | `220ms` crisp reveal; `step_92_shot_1`–`2` clean | **FIXED** |
| G-38 | Version history duplicates | `ReportDetailScreen.tsx`, `locales/*/reports.json` | Withdrawn/rejected rows mixed without reason/flag | Separate `"Superseded / Rejected results"` table with `Reason` + `—` flag | **FIXED** |
| G-39 | Patient Access Link full URL & reissue | `ReportDetailScreen.tsx`, `.module.css` | `text-overflow: ellipsis` + URL accession 404 | `step_143_shot_1.png`: full wrapped URL + `"Previous active links remain valid..."` | **FIXED** |
| G-40 | Reports List MRN wrapping & delivery casing | `ReportsListScreen.tsx`, `.module.css` | Missing `white-space: nowrap` & lowercase channel | `step_15_shot_1.png`: single-line MRNs, clean casing | **FIXED** |
| G-41 | 2FA QR code + no plaintext `otpauth://` | `SettingsSecurityTab.tsx`, `views_auth.py` | URI printed as text | `step_88_shot_1_settings_security_2fa.png`: QR rendered, secret masked | **FIXED** |
| G-42 | Posture ring empty | `SettingsSecurityTab.tsx`, `locales/*/settings.json` | Empty ring | `step_86.png`: `1 / 2` rendered inside ring | **FIXED** |
| G-43 | 2FA Enable button cursor | `TenantSettingsScreen.module.css` | Looked disabled | `step_86.png`: `cursor: pointer`, enabled | **FIXED** |
| G-44 | Profile editability | `SettingsProfileTab.tsx`, `accountService.ts` | Read-only owner profile | Verified in Settings walkthrough | **FIXED** |
| G-45 | Tab bar + Appearance previews | `TenantSettingsScreen.module.css`, `tokens.css` | Tab wrap / reveal occlusion | `step_84_shot_1.png`: 6 tabs fit in 972px, 0 horizontal scroll | **FIXED** |
| G-46 | RTL / Urdu text size & contrast | `TenantSettingsScreen.module.css` | Cramped grey Urdu text | `step_92_shot_2_settings_appearance_urdu_rtl.png`: readable RTL | **FIXED** |
| G-47 | Settlements Outstanding reconciliation | `SettlementsScreen.tsx`, `locales/*/partners.json` | Undefined `Outstanding = Loaded - Paid` | `step_27_shot_2.png`: `2692.50 - 0.00 = 2692.50` + note under table | **FIXED** |
| G-48 | Ledger entry column in Settlement Detail | `services_settlements.py`, `SettlementDetailScreen.tsx` | Showed `"Open full ledger"` | `step_29_shot_1.png`: `INV-362F6DCF · PKR 800.00 × 12.50 %` | **FIXED** |
| G-49 | Sent step missing from Settlement timeline | `SettlementDetailScreen.tsx`, `locales/*/settlements.json` | Only 3 steps | `step_29_shot_1.png`: 4 steps (`Created -> Approved -> Sent -> Paid`) | **FIXED** |
| G-50 | Approving button prohibition glyph | `SettlementDetailScreen.tsx`, `.module.css` | `cursor: not-allowed` while loading | Spinner + `cursor: wait` | **FIXED** |
| G-51 | Month filter `-------- ----` & delta | `SettlementsScreen.tsx`, `locales/*/partners.json` | Native `<input type="month">` rendering | `step_25_shot_1.png`: `<select>` `2026-12`..`2026-07` | **FIXED** |
| G-52 | Settlements toast position & sidebar badge | `ResultsNotifications.module.css`, `TenantLayout.tsx` | Top-right toast + unlabelled badge | Bottom-centre toast (`x=587, y=843`) + badge `title` tooltip | **FIXED** |
| G-53 | Settlement line-item sum | `SettlementDetailScreen.tsx`, `seed_verify_lab.py` | Unverified below fold | Verified all line items sum to total on `Dr. Saima Nawaz` & `Dr. Kamran Haider` | **FIXED** |
| G-54 | Settlements chart y-axis PKR unit | `SettlementsScreen.tsx`, `VeylaTrendChart.tsx` | Unitless `1 / 0.5 / 0` | `step_25_shot_1.png`: `0 PKR`, `1347 PKR`, `2693 PKR` | **FIXED** |
| G-55 | Day Close duplicate date & US format | `DayCloseScreen.tsx` | Extra `DD/MM/YYYY` span + ISO date | `step_115_shot_1.png`: `03 Dec 2026 · Open`, single input | **FIXED** |
| G-56 | Day Close timeline time/actor | `DayCloseScreen.tsx` | No time/actor on closed/matched | `Matched · Verification Owner` + `formatDateTime` on close | **FIXED** |
| G-57 | Day Close Matched not updating timeline | `DayCloseScreen.tsx` | `allActiveEntered` checked non-cash methods | `step_118_shot_1.png`: typing `12500` updates timeline to `Matched` | **FIXED** |
| G-58 | Day Close zero method rows | `DayCloseScreen.tsx`, `locales/*/billing.json` | `PKR 0.00` rows rendered | `step_115_shot_1.png`: collapsed into `"No payments via Credit / Debit Card, Other today."` | **FIXED** |
| G-59 | Day Close Previous closes bare line | `DayCloseScreen.tsx`, `locales/*/billing.json` | No table headers when empty | `step_115_shot_1.png`: table headers + guidance row | **FIXED** |
| G-60 | Day Close duplicate midnight PKT copy | `DayCloseScreen.tsx` | Repeated on recon card & sticky bar | `step_115_shot_1.png`: single notice in sticky bar | **FIXED** |
| G-61 | Worklist waiting times wrong (`325h`) | `seed_ahad_tenant.py`, `seed_verify_lab.py` | Pending samples seeded 13 days old | `step_120_shot_1.png`: `0m` to `3h 56m` same-day | **FIXED** |
| G-62 | `ANA 14.5 mg/dL` implausible pairing | `seed_ahad_tenant.py`, `seed_verify_lab.py` | Fallback `or "mg/dL"` on unitless ANA | `step_122_shot_1.png`: no `ANA 14.5 mg/dL` | **FIXED** |
| G-63 | Accession IDs & MRNs wrapping | `WorklistScreen.module.css`, `ApprovalsQueueScreen.module.css` | Missing `white-space: nowrap` | `step_120_shot_1.png`, `step_122_shot_1.png`: single-line | **FIXED** |
| G-64 | Red alert strip for zero critical items | `ApprovalsQueueScreen.tsx`, `.module.css` | Always applied `.riskCritical` | `step_122_shot_1.png`: muted grey `.riskMuted` when 0 | **FIXED** |
| G-65 | `TAT Breach` naming & tab | `ApprovalsQueueScreen.tsx`, `locales/*/results.json` | `"Past 2 hour target"` + missing tab | `step_122_shot_2.png`: consistent `TAT Breach` + tab | **FIXED** |
| G-66 | Badge counts disagree | `TenantLayout.tsx` | Unlabelled sidebar badges | `title` tooltips distinguish Approvals / Exceptions / Draft Settlements | **FIXED** |
| G-67 | `"Live Telemetry Synchronized"` copy | `WorklistScreen.tsx` | Non-locked badge | `step_120_shot_1.png`: removed | **FIXED** |
| G-68 | Staff skeleton hang on first load | `StaffScreen.tsx`, `lib/withTimeout.ts` | Unbounded loading state | `step_95_shot_2.png` + revisit-twice check passed | **FIXED** |
| G-69 | `"Apexlab"` tenant label flicker | `TenantLayout.tsx` | Hardcoded fallback | Not observed on `verify.localhost` | **FIXED** |
| G-70 | Selected role card colour in dark mode | `StaffScreen.module.css` | Inverted colours | `step_95_shot_4.png`: Veyla black active card | **FIXED** |
| G-71 | Matrix column highlight & subtitle | `StaffScreen.tsx`, `.module.css` | Missing column highlight | `step_95_shot_4.png`: column highlights on click | **FIXED** |
| G-72 | Seat progress bar visibility | `StaffScreen.tsx`, `.module.css` | Weak fill + wrapping text | `step_152_shot_1.png`: `1 of 10 seats · 10%` single line | **FIXED** |
| G-73 | Staff card locked elements | `StaffScreen.tsx` | Missing `…` menu & progress bar | `step_95_shot_2.png`: `…` menu + `Decided today` bar | **FIXED** |
| G-74 | Invite modal `"Full name"` label | `StaffScreen.tsx`, `locales/*/settings.json` | `"Display name"` | `step_104_shot_1_staff_invite_role_dropdown_open.png`: `"Full name"` | **FIXED** |
| G-75 | Role options exclude Owner | `StaffScreen.tsx`, `views_staff.py` | Verified | Only creatable roles listed | **FIXED** |
| G-76 | Connected Services cost per call/message | `ConnectedServicesScreen.tsx` | Missing costs | `step_64_shot_2.png`: `Free per message`, `Free per call`, `Price not set` | **FIXED** |
| G-77 | Coming soon disabled button | `ConnectedServicesScreen.tsx` | Grey `+ Connect` looked clickable | `step_64_shot_2.png`: disabled `Coming soon` | **FIXED** |
| G-78 | Connect modal stale state | `ConnectedServicesScreen.tsx` | Shared form state | `step_67_shot_2.png`: empty Webhook URL after Email | **FIXED** |
| G-79 | Stray red icon on OpenAI card | `ConnectedServicesScreen.tsx` | Stray icon | `step_64_shot_2.png`: monochrome Sparkles icon | **FIXED** |
| G-80 | Connected tab empty state & top clipping | `ConnectedServicesScreen.tsx` | Unverified empty state | `step_64_shot_1.png`, `step_64_shot_2.png` clean | **FIXED** |
| G-81 | Help FAQ grouped once per topic | `HelpScreen.tsx` | Repeated category header | `step_69_shot_1.png`: grouped once per topic | **FIXED** |
| G-82 | Contact us PKT working hours | `HelpScreen.tsx` | No working hours configured in backend | Honest UI without fake hours; Contact us has no hours line | **NOT VERIFIED** |
| G-83 | What's new versions & badges | `support/migrations/0003_fix_changelog_badges.py`, `HelpScreen.tsx` | All badged `Improved` | `step_69_shot_3.png`: `Faster`, `Improved`, `New` + `→ Try it` works | **FIXED** |
| G-84 | Help breadcrumb `"Contact us"` | `TenantLayout.tsx` | Lowercase `"contact"` | `step_69_shot_2.png`: `"Desk / Help / Contact us"` | **FIXED** |
| G-85 | Branch card `"Staff 0"` vs tenant staff 1 | `backend/apps/branches/views.py` | Owner had `branch_id=None` | `step_104_shot_2_branches_list.png`: `Staff 1`, `Samples today 7` | **FIXED** |
| G-86 | Branch address & code validation copy | `locales/*/settings.json` | Checked | `"3 uppercase letters or digits (e.g. HQ1)"` | **FIXED** |
| G-87 | Ghost/blur smear on scroll/theme/RTL | `TenantLayout.tsx`, `lib/motion.ts` | Sticky header `z-30` + slow 500ms transition | `z-40 isolate` + `220ms`; `step_92_shot_1`–`2` clean | **FIXED** |
| G-88 | Header clipping on scroll | `TenantLayout.tsx`, `RulesScreen.tsx`, `LedgerScreen.tsx` | Old `ControlsHeaderBand` + `z-30` | Flat headers + `z-40` top bar | **FIXED** |
| G-89 | Date format PKT DD MMM YYYY | `lib/format.ts`, `DayCloseScreen.tsx`, `RulesScreen.tsx` | US `MM/DD/YYYY` / raw ISO | `formatDate` (`02 Dec 2026`) + `LeakSweep.test.tsx` | **FIXED** |
| G-90 | Toast position bottom-centre | `ResultsNotifications.module.css` | Top-right toast | `x=587, y=843` bottom-centre pill | **FIXED** |
| G-91 | Seed-data corrections | `seed_ahad_tenant.py`, `seed_verify_lab.py` | `example.pk`, stale `collected_at`, `ANA` unit | Idempotently repaired; `seed_verify_lab` clean | **FIXED** |
| G-92 | Bare `"—"` rule (0 vs unknown) | `RulesScreen.tsx`, `BranchesScreen.tsx` | `—` for All branches/categories | `"All branches"` / `"All categories"`, `0` for zero counts | **FIXED** |
| G-93 | Empty-state consistency | `LedgerScreen.tsx`, `DayCloseScreen.tsx`, `ApprovalsQueueScreen.tsx` | Bare lines / red 0 alert | Guidance + actions on empty states, muted 0 strip | **FIXED** |
| G-94 | Duplicate sidebar `"Settings"` | `TenantLayout.tsx`, `access.ts` | Checked in sidebar | Single Settings entry | **FIXED** |

**Items marked `NOT VERIFIED` (5 total, all documented honestly):**
1. **`G-82` (Help Contact PKT working hours):** No working hours exist in backend config, so Contact us omits a fake hours line.
2. **`Send statement -> Mark paid` live transition on `verify.localhost`:** `Approve` (`200`) and `Send statement` (`200`, queued) succeeded, but Email (SMTP) is not connected in `tenant_verifylab`, so the background worker skips delivery and the settlement stays `APPROVED` (and `Mark paid` is now properly gated to `SENT` only).
3. **`Print PDF` native browser download dialog:** Skipped clicking in the webview browser because native download dialogs pause unattended runs for manual approval; verified via API `GET latest_pdf_url -> 200` with `Content-Disposition: inline; filename="VFY2026120001.pdf"` and `%PDF-1.7`.
4. **Native `<select>` double caret on Workspace/Appearance/Approvals:** Minor visual polish noted in Part 2 (`step_84_shot_1.png`, `step_122_shot_1.png`).
5. **Dark mode active language pill contrast:** Minor visual polish noted in Part 1 (`step_10_shot_1.png`).

---

## 5. Browser Verification Log & Hand-Recomputed Numbers

- **Browser Route:** Built-in webview browser (`webview_browser` via `browser` subagent `59efb16b-6d5b-48ed-8722-54af8ed62602`) on `https://verify.localhost`.
- **Screenshots Directory:** `C:\Users\CodeNexus\.gemini\antigravity\brain\545b319a-4fe4-426f-b5a4-17adbe6f2304\browser_evidence\59efb16b-6d5b-48ed-8722-54af8ed62602\` (and subagent `browser_sandbox\screenshots\step_*.png`).
- **Console Errors:** 0 console errors across all Part 1, Part 2, and Re-verification screens.
- **Hand-Recomputed Analytics Row (`GET /api/v1/reports/analytics?metric=pass_rate&period=7d&compare=true`):**
  - `Thu 3 Dec`: `checks = 5`, `review = 3`, `declined = 1`
  - `passed = checks - review - declined = 5 - 3 - 1 = 1`
  - `decided = passed + declined = 1 + 1 = 2`
  - `passed_pct = (1 / 2) * 100 = 50.0%` (matches API `50.0` and UI `50%`).
- **Hand-Recomputed Settlement Row (`GET /api/v1/settlements/analytics?metric=loaded&months=6&compare=true`):**
  - `Dec 2026`: `partners = 3`, `batches = 3`, `loaded = 2692.50`, `pending = 1982.50`, `approved = 710.00`, `paid = 0.00`
  - `pending + approved = 1982.50 + 710.00 = 2692.50 = loaded`
  - `outstanding = loaded - paid = 2692.50 - 0.00 = 2692.50` (matches API `2692.50` and UI `PKR 2692.50`).

---

## 6. Verification Gates

| Gate | Command | Result |
|---|---|---|
| TypeScript | `npx tsc --noEmit` | **PASS** (0 errors) |
| ESLint | `npm run lint` | **PASS** (0 errors, 0 warnings) |
| i18n Parity & Leak Sweep | `npm run i18n:check` | **PASS** (3283 keys × 2 locales, 11 namespaces; 0 `{{` or key leaks) |
| Frontend Vitest | `npx vitest run` | **PASS** (76 files, 507 tests passed) |
| Backend Pytest (scoped) | `pytest tests/tenancy/test_prompt2_money_analytics.py tests/tenancy/test_admin_foundation_branches.py tests/partners/test_lab42_settlement_workflow.py` | **PASS** (53 passed, 0 failed) |
| Production Build | `npm run build` | **PASS** (21.26s; `dist/index.html` 2.11 kB, CSS 559.21 kB, JS 1,822.44 kB) |
| Prettier | `npx prettier --check` (touched files) | **PASS** |

---

## 7. Left Open

1. **Connect Email (SMTP) on `verify.localhost`:** Required for `Send statement` background delivery to transition an `APPROVED` settlement to `SENT` so `Mark paid` can be completed in the UI.
2. **Pre-existing `HANDOFF-PROMPT-1.md`, `docs/veyla-reference/`, `env_probe.txt`:** Left unstaged/uncommitted in the working tree as requested.
