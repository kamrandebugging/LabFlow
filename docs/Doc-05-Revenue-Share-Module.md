> Converted from `docs/LabFlow Doc 05_ Revenue-Share Module.html` (LabFlow repo, `main`) on 2026-12-03.
> Inline SVG diagrams in the original are shown as their text labels —
> see the original HTML file for the visual diagram.

# LabFlow — Doc 05: Revenue-Share Module

Doc 05 of 10 · v1.0 · 2026-10-20 · Depends on Doc 01 v2.2, Doc 02 v1.3, Doc 03 v1.3, Doc 04 v1.1

Referral partners, revenue-share rules, the share ledger, monthly settlements, the statement PDF and its delivery.
Audience: the developer building LabFlow v1. Stack comes from Doc 01, the schema from Doc 02, billing behaviour from Doc 03, tenancy behaviour from Doc 04 — none is re-decided here.

## 1. Purpose, scope, inputs, consistency check

### 1.1 Purpose

Doc 01 fixed the architecture. Doc 02 fixed the data model. Doc 03 fixed billing behaviour. Doc 04 fixed tenancy. This document fixes the revenue-share module: how a partner earns a share of what patients actually pay, how that share is recorded, how it is settled each month, and how the partner is told.

After reading it, a developer should be able to build this module without inventing rules. Every money rule here is decided. Anything this document needs that Doc 01 or Doc 02 does not have is marked **Proposed** and listed in §14.

**Reports and settlements are different things.** One report per sample (Doc 02 §11, OQ-15 resolved) is about `report_version`: a corrected report is a new version row. Settlement versioning does not exist. A settlement is drafted once. If it is wrong, it is cancelled and re-drafted as a **new** `settlement` row. Do not confuse the two.

### 1.2 Scope

| In scope here | Owned elsewhere |
| --- | --- |
| Referral partner records and revenue-share rules (§5) | Invoice and payment creation, refund recording (Doc 03 §5.3) |
| The share ledger: creation, reversal, rounding (§6) | Tables, columns, constraints (Doc 02 §5.8, §12) |
| Monthly settlement lifecycle (§7) | n8n workflow internals (Doc 06) |
| Statement PDF content and layout (§8) | Tenant settings store and registry (Doc 04 §10) |
| Statement delivery behaviour (§9) | Subscription states and read-only mode (Doc 04 §11) |
| Refund ceiling answer, OQ-31 (§13) | Retention of statements and ledger exports (Doc 08) |
| Past-due settlement behaviour, OQ-36 (§13) | Capacity and launch decisions (Doc 10) |

### 1.3 Inputs

**Doc 01 — Architecture Overview v2.2.** §12 Flow C (the money path), §13 (queues, Beat schedule, signed n8n webhook protocol, retry policy), §14 (security and audit). ADR-013: neutral naming — the module is called *referral partners / revenue share*, never “commission”.

**Doc 02 — Database Schema v1.3.** The only source of truth for tables, columns and status values. §5.8 (the five revenue-share tables), §5.4 (`payment`, `invoice`), §5.9 (`notification`, `webhook_delivery`), §5.12 (`tenant_setting`), §6 (append-only REVOKE list), §9 (object keys), §12 (revenue-share model, OQ-16 resolved), §13 (audit log).

**Doc 03 — Core Lab Modules v1.3.** §4.1 (roles), §5.3 BL-7 (refund caps and the revenue-share reversal event), §6.1 (API conventions), §7 workflow 8 (refund), §9 (report PDF and WeasyPrint rules).

**Doc 04 — Multi-Branch and Tenancy v1.1.** §10 (tenant settings), §11.2 (subscription states and read-only mode), §13.2 (Celery tenant context and per-tenant fan-out, TP-5).

### 1.4 Consistency check against Docs 01, 02, 03 and 04

Result: PASS. No conflict with Docs 01–04.

Every column named in this document was checked against Doc 02 v1.3. The tables below are the ground truth this document builds on.

| Table (Doc 02) | Columns used here | Key constraint |
| --- | --- | --- |
| `referral_partner` (§5.8) | `id`, `name`, `organisation` NULL, `phone` NULL, `email` NULL (statement recipient), `is_active` default `true`, `created_at`/`updated_at`, `deleted_at` (soft delete) | Record only — no login in v1 |
| `revenue_share_rule` (§5.8) | `id`, `referral_partner_id` NOT NULL FK RESTRICT, `test_category` NULL (= all categories), `branch_id` NULL FK (= all branches), `percent` numeric(5,2) CHECK 0–100, `effective_from` date NOT NULL, `effective_to` date NULL, `created_at`/`updated_at` | Supersede via `effective_to`; never rewrite |
| `share_ledger_entry` (§5.8) | `id`, `payment_id` NOT NULL, `referral_partner_id` NOT NULL, `rule_id` NULL, `amount` numeric(12,2), `percent_applied` numeric(5,2), `basis_amount` numeric(12,2), `period` text `YYYY-MM`, `created_at` only | UNIQUE `payment_id` (`uq_share_ledger_entry_payment_id`). **No** status column. **No** `settlement_id` column. UPDATE and DELETE revoked (§6) |
| `settlement` (§5.8) | `id`, `referral_partner_id` NOT NULL, `period` text CHECK `^\d{4}-\d{2}$`, `status`, `total` numeric(12,2) default 0, `statement_pdf_key` NULL, `approved_by` NULL FK → `staff_user`, `approved_at` NULL, `created_at`/`updated_at` | `status` CHECK: `DRAFT | APPROVED | SENT | PAID | CANCELLED`. Partial UNIQUE (`referral_partner_id`, `period`) WHERE `status <> 'CANCELLED'` (`uq_settlement_partner_id_period`) |
| `settlement_line` (§5.8) | `id`, `settlement_id` NOT NULL, `share_ledger_entry_id` NOT NULL, `amount` numeric(12,2) (snapshot), `created_at` only | UNIQUE `share_ledger_entry_id` — an entry appears in exactly one settlement |
| `payment` (§5.4) | `kind`, `method`, `amount`, `invoice_id`, `idempotency_key` | `kind`: `payment | refund`. `method`: `cash | card | bank_transfer | easypaisa | jazzcash | other`. `amount` always > 0 — `kind` supplies the sign. Append-only |
| `invoice` (§5.4) | `referral_partner_id` NULL, `branch_id` | `referral_partner_id` NULL = walk-in |
| `tenant_setting` (§5.12) | `key` UNIQUE, `value` text, `updated_by` FK → `staff_user` RESTRICT | Table exists (A-7, accepted). New *keys* are registry additions, not schema changes |
| `notification` (§5.9) | `template_key`, `recipient_type`, `recipient_id`, `channel`, `status`, `attempts`, `next_attempt_at`, `last_error`, `idempotency_key` | `status`: `PENDING | SENT | FAILED`. Template key `settlement_ready` already exists |

**Two gaps found.** Both are small. Both are listed as Proposed amendments in §14. Neither blocks the design.

| # | Gap | Amendment | Interim behaviour |
| --- | --- | --- | --- |
| 1 | The refund ceiling (OQ-31) needs a per-tenant threshold. The `tenant_setting` table exists, but no key for it exists in Doc 04 §10.2's registry. | A-17 (Proposed): new key `refund_owner_approval_threshold_pkr` | Platform constant `5000` in code, read through the same settings accessor (§13, OQ-31) |
| 2 | `settlement` has no column that records which statement template rendered its PDF. | A-18 (Proposed): `settlement.template_version` text NULL | Template version is written into the PDF metadata and into the approval `audit_log` row. A re-render always uses the current template (§8) |

**Nothing else is missing.** Rule-overlap rejection is application behaviour (`422 rule_overlap`); it needs no column. The partner dashboard (§10) is computed from existing tables; it needs no column. Derived entry status needs no column — that is the point of the design (§6.7).

### 1.5 Assumptions

- **AS-1.** A referral partner is a doctor or a facility. The partner never logs in. The partner receives one statement PDF by email each month (Doc 01 OQ-07).
- **AS-2.** The lab and the partner have their own arrangement outside LabFlow. LabFlow records the percent the Owner enters. LabFlow does not judge the arrangement and gives no legal advice (§2, F-1).
- **AS-3.** All money is PKR. There is one currency and no tax engine in v1 (§15).
- **AS-4.** The Owner pays the partner outside LabFlow (cash or bank transfer). LabFlow records that payment happened. It does not move money (§7.5, §15).
- **AS-5.** Dates and periods use Asia/Karachi. A payment's period is the `YYYY-MM` of its date in Asia/Karachi (Doc 02 §9).

## 2. Research findings

Each finding states what was found, the source, and what it changes here. Percentages reported in press coverage could not be verified and are marked Unverified. Three topics are covered by earlier documents and are referenced, not re-researched: multi-tenant billing races (Doc 04 §2, §13), WeasyPrint determinism (Doc 03 §9), and audit requirements for financial records (Doc 02 §13, Doc 01 §14).

| # | Finding | Effect here |
| --- | --- | --- |
| F-1 | **Referral commissions are prohibited by the medical code of ethics.** §40 of the PMDC Code of Ethics, “Rebates and Commission”, prohibits giving, soliciting or receiving a commission for referring a patient. Source: [PMDC Code of Ethics (reproduction), §40](https://www.scribd.com/document/362266996/PMDC-Code-of-Ethics). | LabFlow keeps the neutral naming from Doc 01 ADR-013: *referral partner* and *revenue share*, never “commission”. Every arrangement is recorded in the open, with a full audit trail (§5, §6). Whether a given arrangement is lawful is the lab's own responsibility, with its own advisers. LabFlow gives no legal advice. |
| F-2 | **Referral payments are widely reported in Pakistan's private lab sector.** Reporting describes private clinics and labs growing on referral payments from doctors. Any percentage figure in that reporting is **Unverified** — it is not used anywhere in this document. Source: [Private clinics, labs thrive on ailing public health sector — The Free Library](https://www.thefreelibrary.com/Private+clinics%2c+labs+thrive+on+ailing+public+health+sector.-a0361122930). | The feature exists because labs ask for it. The design answer is transparency, not concealment: named partners, written rules, an immutable ledger, and a monthly statement the partner can check (§5–§8). |
| F-3 | **Closed periods are corrected with reversing entries, never by editing them.** Standard accounting practice corrects a closed period with a new entry that reverses the old one, so both entries stay visible and the closed period stays intact. Source: [Reversing entries — My Accounting Course](https://www.myaccountingcourse.com/accounting-dictionary/reversing-entries). | Confirms Doc 02 §12: a refund writes a new negative `share_ledger_entry`. The original row is never edited. If the original period is closed, the new row lands in the current open period (§6.5). |
| F-4 | **A bank statement has a fixed shape: statement identity, period, one line per entry with references, and totals.** ISO 20022 `camt.053` is the standard electronic bank statement format. LabFlow does not implement ISO 20022; it borrows the shape. Sources: [Business account statements — Adyen Docs](https://docs.adyen.com/business-accounts/business-account-statement); [Electronic bank statement formats — Ordway](https://ordwaylabs.com/blog/electronic-bank-statement-formats/). | The statement PDF (§8) follows that shape: statement ID, partner, period, one line per ledger entry with its payment and invoice references, then the total. |
| F-5 | **Money rounding must use Decimal, not float.** Python `Decimal.quantize` with `ROUND_HALF_UP` rounds half away from zero, exactly and repeatably. Float `round()` uses banker's rounding on a binary approximation and is unsafe for money. Source: [Python decimal module — Runebook](https://runebook.dev/en/docs/python/library/decimal). | All share arithmetic is `Decimal`, quantized to `0.01` with `ROUND_HALF_UP` (P-2, §3). The same rule is in Doc 02 §12. |
| F-6 | **A partial unique index enforces uniqueness on a subset of rows only.** PostgreSQL partial indexes cover only the rows that match their `WHERE` clause. Source: [Partial indexes — PostgreSQL documentation](https://www.postgresql.org/docs/9.4/indexes-partial.html). | This is the mechanism behind `uq_settlement_partner_id_period` (WHERE `status <> 'CANCELLED'`): one live settlement per partner per month, and a cancelled one never blocks its replacement (§7.6). |
| F-7 | **Celery Beat is a single scheduler that sends due tasks to the queues.** Periodic work is declared with crontab schedules, and only one Beat process may run. Source: [Periodic tasks — Celery documentation](https://docs.celeryq.dev/en/v5.2.5/userguide/periodic-tasks.html). | Monthly generation is one Beat schedule (1st, 01:00 Asia/Karachi) that fans out to per-tenant, per-partner tasks (§7.2, §12). Beat never loops over schemas itself (Doc 04 TP-5). |

## 3. Design principles

Doc 03's principles P-1 to P-10 govern the lab modules. These govern revenue share. Where they meet, Doc 03's P-1 (patient safety first) still outranks everything.

| # | Principle | What it means here |
| --- | --- | --- |
| RS-1 | **The ledger is the truth.** | `share_ledger_entry` rows are facts. They are never updated and never deleted (Doc 02 §6). Everything else — status, totals, statements — is derived from them or snapshotted from them. |
| RS-2 | **Share follows cash, not paper.** | Share is computed per payment, on the amount paid — never on the invoice total (Doc 02 §12). A discount, a part payment and a refund all follow from that one choice. No special cases. |
| RS-3 | **Corrections are new rows.** | A refund never edits a ledger row. It writes a new negative row. Both rows stay visible. An auditor can replay the whole history. |
| RS-4 | **One entry per payment.** | UNIQUE (`payment_id`) is the idempotency guarantee. A retried task, a double event or a replayed sweep cannot pay a partner twice for the same payment. |
| RS-5 | **State is derived, not stored, where it can be.** | A ledger entry has no status column. Its status is read from `settlement_line` → `settlement.status`. One fact, one place. Nothing to keep in sync. |
| RS-6 | **Rules are history.** | A rule change closes the old row (`effective_to`) and opens a new one. Past payments keep the percent that was applied to them, stored on the ledger row as `percent_applied`. |
| RS-7 | **Money is Decimal, always.** | Every computation uses Python `Decimal`. Every stored or printed amount is quantized with `Decimal.quantize(Decimal('0.01'), ROUND_HALF_UP)`. Money crosses the API as a string (Doc 03 §6.1). No float touches money, ever. |
| RS-8 | **Money is the Owner's surface.** | Only the Owner manages partners, rules and settlements. Staff who handle patients and samples never see money owed to partners (§4). |

## 4. Roles and permission matrix

Roles are the `staff_user.role` values from Doc 02, with the short codes from Doc 03 §4.1: O = Owner (`owner`), M = Branch Manager (`manager`), R = Receptionist (`reception`), T = Technician (`technician`), P = Pathologist (`pathologist`).

This module is money owed to third parties. Access is narrow on purpose. Only the Owner runs it. The Branch Manager can look at settlements, because a manager answers a partner's phone call. Nobody else sees any of it.

| Surface | O | M | R | T | P |
| --- | --- | --- | --- | --- | --- |
| Referral partners — create, read, update, soft delete | CRUD | — | — | — | — |
| Referral partner names — name only (RM-8) | R | R | — | — | — |
| Revenue-share rules — create, read, close and replace | CRUD | — | — | — | — |
| Share ledger — read (`GET /share-ledger`) | R | — | — | — | — |
| Settlements — list and detail | R | R | — | — | — |
| Statement PDF — view and staff download | R | R | — | — | — |
| Settlement — approve, cancel, re-send, mark paid | Action | — | — | — | — |
| Partner dashboard (YTD totals, last 6 settlements) | R | — | — | — | — |
| Record a payment (`kind = payment`) — Doc 03 §4.3, unchanged | CR | CR | CR | — | — |
| Record a refund (`kind = refund`) — Doc 03 §4.3, plus the OQ-31 ceiling in §13 | CR | CR, up to the ceiling | — | — | — |

**Key:** C create, R read, U update/action, — no access. A “—” cell returns `403 forbidden` from the API, and the module does not appear in that role's navigation at all. Hiding the menu is not the control. The API check is the control.

- **RM-1.** Only the Owner manages `referral_partner` records and `revenue_share_rule` rows. A percent is a commercial agreement. It is not branch business.
- **RM-2.** Only the Owner approves, cancels, re-sends or marks a settlement paid. Approval is the moment the lab commits to a number it will pay.
- **RM-3.** Only the Owner reads the ledger and the partner dashboard. The ledger shows every partner's earnings. That is the most sensitive money view in the product.
- **RM-4.** The Branch Manager's read access is settlements (list, detail, statement download) and partner names (RM-8). No other partner data, no rules, no ledger, no dashboard, no actions. A manager can answer “your March statement total is PKR 42,500.00”. A manager cannot change it, and cannot browse what other partners earn.
- **RM-5.** Receptionist, Technician and Pathologist have no access to this module. They handle patients, samples and results. Money owed to partners is not part of their work, so they never see it.
- **RM-6.** Branch scope (Doc 03 BS-1 to BS-6) does not widen this matrix. Settlements and partners are tenant-wide objects. The Owner is tenant-wide. The Manager's settlement read is tenant-wide too, because a partner's patients may attend any branch. No other branch rule applies here.
- **RM-7.** The Super Admin has no access to this module. Partners, rules, ledger rows and statements are tenant data (Doc 04 §12.2). Platform staff never see them.
- **RM-8.** Partner **names** are visible to the Owner and the Manager only. They use them in the “Referred by” picker on the patient and invoice forms, on patients and invoices, and on settlements. No response to a Receptionist, Technician or Pathologist carries a partner name: name fields are `null`, a referral discount's reason is `null` because it names the partner, and the names list returns `403`. The patient report PDF does not print the partner, because every role can open it. A patient's existing partner still carries onto an invoice that Reception creates, by id. Names only: shares, rates, contact details and settlements stay as set out above.

## 5. Referral partners and rules

### 5.1 Referral partners

**Responsibility.** One durable record per referring doctor or facility, per tenant. The record holds who the partner is and where the monthly statement goes. Nothing else in the system stores partner identity.

**Tables used.** `referral_partner` (Doc 02 §5.8). The table name is fixed. The UI label for the module is tenant-renamable (Doc 01 §7); the table name is not.

#### referral\_partner — fields as used here

`name` text NOT NULL — the doctor's or facility's name, printed on the statement. · `organisation` text NULL — clinic or hospital name, printed under the name when present. · `phone` text NULL — contact number for the lab's own use; never used for statement delivery in v1. · `email` text NULL — the statement recipient. A partner with no email still gets settlements; delivery fails visibly (§7.7). · `is_active` boolean NOT NULL DEFAULT `true` — an inactive partner receives no new patients' attribution in the SPA pickers, but history is untouched. · `deleted_at` — soft delete (RP-5). · `created_at` / `updated_at`.

- **RP-1.** Create, read and update are Owner only (§4). `name` is required. `email`, when present, must be a valid email address (`422 validation_error`).
- **RP-2.** Setting `is_active = false` is the normal way to end a relationship. The record stays. The ledger stays. Past settlements stay. The partner simply stops appearing where staff attribute new invoices.
- **RP-3.** Attribution happens on the invoice: `invoice.referral_partner_id` (Doc 02 §5.4). This module does not decide attribution. It consumes it.
- **RP-4.** A partner's identity fields may be edited at any time. An edit changes future statements. It never rewrites a stored statement PDF or a ledger row.
- **RP-5.** Soft delete sets `deleted_at`. It is refused while any `share_ledger_entry` row points at the partner: `409 partner_has_ledger_entries`. Ledger rows hold a RESTRICT foreign key to the partner (Doc 02 §5.8), and they are immutable — they can never be re-pointed. So a partner with ledger history can never be deleted, only deactivated (RP-2). Soft delete exists for the case Doc 02 §5.8 names: a duplicate record created in error, before it earned anything, which must be recoverable. The API offers no “reassign ledger entries” action, because the immutable ledger makes reassigning impossible. A duplicate with history is merged by deactivating one record and keeping both histories.
- **RP-6.** Every create, update, deactivation and soft delete writes one `audit_log` row (Doc 02 §13).

### 5.2 Revenue-share rules

**Responsibility.** The percent a partner earns, effective-dated, resolvable by partner, branch and test category. Rules are the commercial history of the relationship. They are never rewritten.

#### revenue\_share\_rule — fields as used here (Doc 02 §5.8)

`referral_partner_id` uuid NOT NULL FK → `referral_partner(id)` RESTRICT. · `test_category` text NULL — NULL means all categories. · `branch_id` uuid NULL FK → `branch(id)` RESTRICT — NULL means all branches. · `percent` numeric(5,2) NOT NULL, CHECK `percent BETWEEN 0 AND 100`. · `effective_from` date NOT NULL. · `effective_to` date NULL — NULL means still in force. · `created_at` / `updated_at`.

- **RR-1.** Rules are Owner only (§4). `percent` outside 0–100 is refused by the database CHECK and by the API (`422 validation_error`).
- **RR-2.** A rule applies on a date `d` when `effective_from <= d` and (`effective_to` IS NULL or `d <= effective_to`). Both bounds are inclusive. Dates are Asia/Karachi dates.
- **RR-3.** Editing a rule never updates `percent` or `effective_from` on an existing row. An edit is one transaction: set `effective_to` on the old row to the day before the new rule starts, then insert a new row. The only update this module ever makes to a rule row is setting `effective_to` — the supersede Doc 02 §5.8 allows. History stays readable: anyone can answer “what was the percent on 14 March?” from the rows alone.
- **RR-4.** There are no retroactive rule edits. A new rule's `effective_from` may not be earlier than the latest `effective_from` already in its bucket (RR-6) unless the Owner first closes the later rule. Payments already recorded keep the `percent_applied` stored on their ledger rows (§6). Nothing recomputes the past.
- **RR-5.** The Owner creates the first real rule for each partner. No rule is seeded at tenant provisioning. See §5.4.

### 5.3 Specificity order and overlap

Several rules can match one payment: one for the branch, one for the category, one general. Resolution must pick exactly one, the same way every time. The order is fixed here. Branch beats category.

| Rank | Bucket | Matches when |
| --- | --- | --- |
| 1 — most specific | (partner, branch, category) | `branch_id` = the invoice's branch, and `test_category` = the invoice's category |
| 2 | (partner, branch, NULL) | `branch_id` = the invoice's branch, `test_category` IS NULL |
| 3 | (partner, NULL, category) | `branch_id` IS NULL, `test_category` = the invoice's category |
| 4 — least specific | (partner, NULL, NULL) | Both NULL — the partner's general rate |

**Why branch beats category.** A branch deal is made with the people at that branch, for patients served at that branch. It is the more deliberate agreement. A category is a property of a test; it varies line by line. When both exist, the branch agreement is the one the Owner negotiated for that place, so it wins.

- **RR-6.** A *specificity bucket* is one exact triple: same `referral_partner_id`, same `branch_id` (NULL counts as a value), same `test_category` (NULL counts as a value).
- **RR-7.** Overlap inside one bucket is rejected at save time. If a new or closing rule would make two rules in the same bucket apply on the same date, the API returns `422 rule_overlap` and writes nothing. Resolution is then deterministic by construction: inside a bucket, at most one rule applies on any date.
- **RR-8.** Overlap across different buckets is allowed and expected. Precedence (§5.3 table) resolves it. That is what the buckets are for.
- **RR-9.** The branch used in resolution is `invoice.branch_id` — the branch that billed the patient. Not the branch that processed the sample. Money follows billing.
- **RR-10.** Category matching is all-or-nothing per invoice. One ledger entry is written per payment, so one percent must apply to the whole payment (Doc 02 §12). A category-specific rule matches only when *every* `invoice_item` on the invoice is in that one category. A mixed-category invoice matches only NULL-category rules (buckets 2 and 4). Splitting one payment across categories would need one entry per item. v1 does not do that (§15).

### 5.4 When no rule matches: the 0% fallback

This is stated plainly because an earlier design got it wrong. **No 0% rule row is seeded at tenant provisioning.** The seed was impossible: `revenue_share_rule.referral_partner_id` is NOT NULL, and no partner exists at provisioning time (A-10, accepted in Doc 02 v1.3; Doc 02 §5.8, §16).

Instead, the fallback lives in resolution:

- **RR-11.** If no rule in any bucket applies on the payment date — including the case where the partner has no rules at all — resolution returns `percent = 0`. Resolution never errors. It never blocks a payment. A patient can always pay.
- **RR-12.** A 0% resolution writes no ledger row. The zero-amount rule in §6.6 covers it: the computed amount is `0.00`, and `0.00` rows are skipped. The payment row itself is the complete record — the patient paid, the partner earned nothing, and no rule said otherwise.
- **RR-13.** This is safe to rely on. A partner created today, with a rule starting next month, earns nothing this month and the correct percent next month. No back-filling is needed or allowed (RR-4).

## 6. Share ledger

### 6.1 What the ledger is

The ledger is the list of money facts: this partner earned this much from this payment. One row per payment. Rows are written once and never change. Doc 02 §5.8 defines the table. Doc 02 §6 enforces it: UPDATE and DELETE on `share_ledger_entry` are revoked from the application role. Application code that tries either one gets a database error. That error is the safety net, not the design.

#### share\_ledger\_entry — fields as written here (Doc 02 §5.8)

`payment_id` uuid NOT NULL FK → `payment(id)` RESTRICT, UNIQUE (`uq_share_ledger_entry_payment_id`). · `referral_partner_id` uuid NOT NULL FK → `referral_partner(id)` RESTRICT — copied from the invoice. · `rule_id` uuid NULL FK → `revenue_share_rule(id)` RESTRICT — the rule that was applied; NULL when no rule matched (0% fallback, §5.4) or, for a reversal, when the original predates rules. · `amount` numeric(12,2) NOT NULL — negative means a compensating (reversal) entry. · `percent_applied` numeric(5,2) NOT NULL — the percent used, copied onto the row so history survives later rule changes. · `basis_amount` numeric(12,2) NOT NULL — the payment amount the share was computed on. · `period` text NOT NULL — `YYYY-MM`, Asia/Karachi (§6.5). · `created_at` only — there is no `updated_at`, because nothing ever updates.

- **SL-1.** The formula is Doc 02 §12, fixed: `amount = payment.amount × rule.percent / 100`, in Python `Decimal`, then `.quantize(Decimal('0.01'), ROUND_HALF_UP)`. `percent_applied` stores the percent used. `basis_amount` stores `payment.amount`.
- **SL-2.** Walk-in: if `invoice.referral_partner_id` IS NULL, no ledger row is created. There is no partner to pay. The payment stands alone.
- **SL-3.** Discounts need no ledger row and no special handling. The basis is the paid amount (RS-2). A discount reduces what the patient pays. The share follows the smaller amount on its own.
- **SL-4.** Partial payments need no special handling. Each payment writes its own row. Two part payments write two rows.

### 6.2 Creation: synchronous, in the payment transaction

**Decision: the ledger row is written synchronously, in the same database transaction as the payment insert.** Doc 01 §12 Flow C shows the same shape: the payment request inserts the payment, resolves the rule, and inserts the ledger entry.

**Why not async.** A payment without its ledger row is silent money loss. Nobody sees an error. The partner is simply underpaid, and the lab finds out weeks later, if ever. An async design creates exactly that risk: if the queue message is lost, the payment stands and the share does not. The write is one extra insert in a transaction that already exists. It costs almost nothing. Synchronous removes the whole failure class. The UNIQUE constraint on `payment_id` is still kept — as the backstop for retries and replays (§6.4), not as the mechanism.

### 6.3 The event Doc 03 fires, and who consumes it

Doc 03 §5.3 BL-7 says a refund “fires the revenue share reversal hook” as an event, and that the ledger write itself is this document's job. The consumer side is defined here. The same event covers normal payments, so billing has one hook, not two.

| Part | Value |
| --- | --- |
| Event name | `billing.payment_recorded` — one event for every `payment` insert. `kind = payment` takes the accrual path (§6.2). `kind = refund` takes the reversal path (§6.5). |
| Kind | A synchronous, in-process domain event. It is not a webhook and not a Celery task. Doc 01 §13's signed webhook protocol is for n8n, and n8n never touches the ledger. |
| Payload | `{ payment_id, invoice_id, referral_partner_id, kind, amount (string), method, branch_id, occurred_at, tenant_slug }`. `amount` is a Decimal-as-string, per Doc 03 §6.1. `tenant_slug` follows Doc 04 §13.2's payload rule, so the same function can run inside a task later. |
| Idempotency key | `share-ledger:{payment_id}`. One payment, one key, one possible row. The database expression of the same key is UNIQUE (`payment_id`). |
| Consumer | `partners.services.record_share_entry()`, called by the billing service after the `payment` insert and before commit, inside the same transaction. |
| What it writes | At most one `share_ledger_entry` row (§6.1), plus nothing else. It writes no `audit_log` row of its own: the payment's audit row (Doc 02 §13 — one row per money write) already records the money event, and the ledger row is part of that same write. |
| On failure | If the consumer raises, the whole payment transaction rolls back. The patient is not charged in the system for a payment the lab cannot account for. Staff retry the payment. No half-state exists. |

### 6.4 Idempotency and the reconciliation sweep

- **SL-5.** UNIQUE (`payment_id`) means a retried call cannot double-pay. The consumer inserts with conflict handling on `payment_id`: a second call for the same payment finds the row and does nothing. It returns the existing row. It never raises for a duplicate.
- **SL-6.** Defence in depth: an hourly Beat sweep, `partners.reconcile_missing_ledger_entries`, scans for partner-attributed payments with no ledger row and replays `record_share_entry()` for each. In a correct system it finds none. It exists for the day a deploy, a restore or a bug breaks that. Because the consumer is idempotent and uses the same zero-amount rule (§6.6), a replay is a no-op for payments that were correctly skipped — the sweep does not retry them forever.
- **SL-7.** The sweep runs per tenant, through the normal per-tenant fan-out (Doc 04 §13.2). Its count of repaired rows is a metric and an alert (§12.7). A non-zero count is a bug report, not a routine event.

### 6.5 Refund reversal: the compensating entry

A refund is a new `payment` row with `kind = refund` and a positive `amount`; `kind` supplies the sign in every sum (Doc 02 §5.4, §12). Its ledger entry is a new negative row. The original row is never edited. There is no REVERSED status — an entry's status is derived (§6.7), and a reversal is just another entry with a negative amount.

- **SL-8.** The reversal copies `percent_applied` and `rule_id` from the **original payment's** ledger entry. It never re-resolves the rules. Rules may have changed since the original payment. The refund must reverse the share that was actually given, at the percent that was actually applied — not today's percent.
- **SL-9.** Reversal amount: `amount = −(refund.amount × percent_applied / 100)`, Decimal, quantized to `0.01`, `ROUND_HALF_UP`. `basis_amount` = `refund.amount`. `referral_partner_id` = the original entry's partner.
- **SL-10.** If the original payment produced no ledger row — walk-in, 0% resolution, or a zero-amount skip — the refund produces no row. There is nothing to reverse.
- **SL-11.** The reversal's `period` is decided by the original entry's state, exactly:

  — If the original entry's period is **closed** — the entry sits on a settlement with `status IN ('APPROVED','SENT','PAID')` — the reversal's `period` is the refund payment's own `YYYY-MM`: the **current open period**. The historical period is never reopened.

  — If the original entry's period already has a **live settlement** in any other state (a `DRAFT` exists for it), the reversal also takes the refund payment's `YYYY-MM`. A drafted settlement is a snapshot (§7); the reversal joins the next cycle, not the snapshot.

  — Otherwise — the original entry is still pending and no live settlement exists for its period — the reversal's `period` is the **original** period. Reversal and original then settle together and net to the right figure in one statement.
- **SL-12.** A partial refund reverses partially, by the same formula. Two partial refunds write two negative rows. The sum of reversals can never exceed the original entry, because Doc 03 BL-7 already caps cumulative refunds at cumulative payments (`422 refund_exceeds_payments`) before this module runs.

### 6.6 Rounding and the zero-amount rule

All arithmetic is Decimal, quantized to `0.01` with `ROUND_HALF_UP` (RS-7). Worked cases:

| Paid | Percent | Raw | Quantized | Row written? |
| --- | --- | --- | --- | --- |
| 1.00 | 1% | 0.01 | `0.01` | Yes — `amount = 0.01` |
| 0.01 | 1% | 0.0001 | `0.00` | **No** — skipped (SL-13) |
| 999.99 | 15% | 149.9985 | `150.00` | Yes — `amount = 150.00` |
| 5,000.00 | 0% (no rule matched) | 0.00 | `0.00` | **No** — skipped (RR-12) |

- **SL-13. Zero-amount entries are skipped.** If the quantized amount is `0.00`, no row is written. This rule applies with equal weight to payments and to refunds. Reason: a `0.00` row carries no money and no information the `payment` row does not already carry. Writing it would add a `settlement_line` and a printed line to a partner's statement that says the partner earned nothing from a payment — noise on a financial document. The payment row remains the audit record. The reconciliation sweep (SL-6) uses the same computation, so a skipped payment is recognised as correctly skipped, not missing.
- **SL-14.** Skipping is not losing. Any reader who needs to prove a payment earned nothing resolves the rule for that payment date and gets 0% or a sub-paisa amount. The inputs — the payment row and the rule rows — are all still stored.

### 6.7 Derived status

An entry's status is never stored. It is read from `settlement_line` and the settlement that line belongs to (Doc 02 §5.8):

| Derived status | Condition |
| --- | --- |
| `pending` | No `settlement_line` on a live settlement points at the entry. Includes: no line at all, and a line only on a `CANCELLED` settlement. |
| `in-draft` | A line on a settlement with `status = 'DRAFT'`. |
| `settled` | A line on a settlement with `status IN ('APPROVED','SENT','PAID')`. |

A line on a `CANCELLED` settlement does not count. The entry is `pending` again and can be picked up by a re-draft (§7.6). Note the database fact behind the middle row set: `settlement_line.share_ledger_entry_id` is UNIQUE, so an entry has at most one line in total. “Live” is a read-time judgement on that line's settlement, not a second line.

### 6.8 Worked example (Doc 02 §12, reproduced exactly)

Invoice total 10,000.00 PKR, after a 500.00 discount already applied at billing. Partner rule: 20.00%.

| # | Event | Payment amount | Ledger entry | Computation | Derived status |
| --- | --- | --- | --- | --- | --- |
| 1 | Full payment on a second invoice (no discount) | 10,000.00 | +2,000.00 | 10,000.00 × 20.00 / 100 = 2,000.00 | pending |
| 2 | Partial payment on the discounted invoice | 4,000.00 | +800.00 | 4,000.00 × 20.00 / 100 = 800.00 — on what was actually paid, not the 9,500.00 total | pending |
| 3 | Refund of payment 2 (patient withdrew one test) | 4,000.00 (`kind = refund`, `method = cash`) | −800.00 | −4,000.00 × 20.00 / 100 = −800.00 — a new compensating row; row 2 is untouched | pending (current open period, if row 2's period is closed — SL-11) |

Net partner share for these three events: 2,000.00 + 800.00 − 800.00 = **2,000.00 PKR**. All arithmetic in Decimal. Every stored amount is numeric(12,2). Every percent is numeric(5,2).

## 7. Monthly settlement

### 7.1 What a settlement is

One partner, one calendar month, one document. A `settlement` row gathers the partner's pending ledger entries for a period into `settlement_line` rows, states their total, and carries the statement the partner receives. A settlement is all-or-nothing per partner per period: it includes every pending entry for that period, or it does not exist. There is no partial settlement in v1 (§15).

#### settlement — fields as used here (Doc 02 §5.8)

`referral_partner_id` uuid NOT NULL FK RESTRICT. · `period` text NOT NULL, CHECK `period ~ '^\d{4}-\d{2}$'` — `YYYY-MM`, Asia/Karachi. · `status` text NOT NULL DEFAULT `'DRAFT'`, CHECK `DRAFT | APPROVED | SENT | PAID | CANCELLED`. · `total` numeric(12,2) NOT NULL DEFAULT 0 — the Decimal sum of its lines' `amount` values, set at draft time and never recomputed after (§7.4). · `statement_pdf_key` text NULL — `settlements/{partner_id}/{period}.pdf` (Doc 02 §9), set by the finalize task. · `approved_by` uuid NULL FK → `staff_user(id)` RESTRICT. · `approved_at` timestamptz NULL. · `created_at` / `updated_at`.

#### settlement\_line — fields as used here (Doc 02 §5.8)

`settlement_id` uuid NOT NULL FK RESTRICT. · `share_ledger_entry_id` uuid NOT NULL FK RESTRICT, UNIQUE — an entry appears in exactly one settlement. · `amount` numeric(12,2) NOT NULL — a snapshot of the entry's `amount` at draft time. · `created_at` only. Lines are never updated by the application. A re-draft cancels the old settlement and creates a new one (§7.6).

### 7.2 Generation: the monthly draft

- **ST-1.** On the 1st of each month at 01:00 Asia/Karachi, Celery Beat enqueues `referral_partners.generate_monthly_settlements` (Doc 01 §13 schedule; Doc 02 §12). Beat is a single scheduler (F-7). It never loops over tenant schemas.
- **ST-2.** Fan-out follows Doc 04 §13.2 (TP-5): the parent task enqueues one child task per tenant. Inside a tenant, generation enqueues one draft task per partner with pending entries. One tenant's failure cannot abort the rest. One partner's failure cannot abort the tenant's other partners (§12).
- **ST-3.** The draft task for one partner selects that partner's ledger entries for the **previous calendar month** whose derived status is `pending` (§6.7) — entries with no line on a live settlement. Late entries and reversals that carry an older entry's `period` are selected by that stored `period` value (§12.5).
- **ST-4.** It inserts one `settlement` row with `status = 'DRAFT'`, one `settlement_line` per selected entry with `amount` copied from the entry, and sets `settlement.total` to the Decimal sum of the line amounts. The insert runs in one transaction per partner.
- **ST-5.** A partner with no pending entries for the period gets **no** settlement. No empty DRAFT. No empty statement. Silence means nothing was earned, and that is correct.
- **ST-6.** A settlement whose total is negative is still drafted. It happens when a month holds more reversals than earnings. The total is shown as a negative figure on the statement (§8). The Owner decides what to do; the system does not hide it or clamp it to zero.
- **ST-7.** Generation is idempotent. Re-running it for the same period is a no-op for a partner who already has a live settlement for that period — the partial unique index `uq_settlement_partner_id_period` refuses a second live row, and the task treats that refusal as “already drafted”. Where no live settlement exists, a re-run picks up only the entries that are still `pending`.
- **ST-8.** When drafting completes for a tenant, the Owner is notified that drafts are ready for review. The notification uses the existing `notification` pattern (Doc 02 §5.9). The exact n8n workflow is Doc 06's (OQ-42).

### 7.3 The lifecycle

```
stateDiagram-v2
  [*] --> DRAFT: monthly generation (ST-1)
  DRAFT --> APPROVED: Owner approves, finalize renders PDF
  DRAFT --> CANCELLED: Owner cancels
  APPROVED --> SENT: n8n callback confirms email delivery
  SENT --> PAID: Owner confirms payment (mark-paid)
  CANCELLED --> [*]: entries are pending again, re-draft creates a new row
```

Settlement states — the exact values of settlement.status (Doc 02 §5.8). No other transitions exist. A settlement is never edited back to DRAFT.

| Transition | Who or what | Effect |
| --- | --- | --- |
| → `DRAFT` | Generation task (ST-1) | Lines written. Entries become `in-draft`. `total` set. |
| `DRAFT` → `APPROVED` | Owner, `POST /settlements/{id}/approve` (§7.4) | `approved_by` and `approved_at` set. Finalize task renders the PDF and fires the delivery webhook. Entries become `settled`. |
| `APPROVED` → `SENT` | System, on the n8n delivery callback (§9) | Set only after the email delivery is confirmed. Never set by hand. |
| `SENT` → `PAID` | Owner, `POST /settlements/{id}/mark-paid` (§7.5) | Records that the lab has paid the partner outside LabFlow. |
| `DRAFT` → `CANCELLED` | Owner, `POST /settlements/{id}/cancel` (§7.6) | Entries become `pending` again. Ledger rows never change. |

### 7.4 Approval and the finalize task

- **ST-9.** The Owner reviews a DRAFT in the SPA: the lines, the total, the partner. Approval is `POST /api/v1/settlements/{id}/approve` with an `If-Match` header (§12.2). Only a `DRAFT` can be approved; anything else returns `409 invalid_state_transition`.
- **ST-10.** Approval sets `status = 'APPROVED'`, `approved_by` and `approved_at`, writes one `audit_log` row, and enqueues the finalize task, `referral_partners.finalize_settlement`, on the `referral_partners` queue (Doc 01 §13). The API call does not render the PDF itself.
- **ST-11.** The finalize task renders the statement PDF (§8), stores it at `settlements/{partner_id}/{period}.pdf` under the tenant's storage prefix (Doc 04 §13.4), sets `statement_pdf_key`, records the template version (A-18 interim, §8.4), and only then fires the “settlement approved” webhook that delivers the statement (§9). The order matters and matches Doc 02 §12: PDF first, webhook second. A webhook never points at a PDF that does not exist.
- **ST-12.** `settlement.total` is not recomputed at approval. The number the Owner approved is the number on the PDF is the number in `total`. If a line is wrong, the Owner cancels and re-drafts (§7.6). Approval never silently adjusts a figure.

### 7.5 PAID: confirming the partner was paid

- **ST-13.** LabFlow does not pay partners. The Owner pays outside the system, then confirms it: `POST /api/v1/settlements/{id}/mark-paid`, Owner only, allowed only from `SENT` (`409 invalid_state_transition` otherwise).
- **ST-14.** The request body carries one field, `{ "reference": "..." }` — the bank reference, or “cash” with a note. Doc 02 v1.3 has no column for who confirmed payment or when, and this document does not invent one. The reference, the actor and the time are recorded in the `audit_log` row the action writes (Doc 02 §13). `updated_at` on the settlement row also moves, as it does for every status change. If a stored paid-by/paid-at pair is wanted later, it needs a Proposed amendment to Doc 02 first.
- **ST-15.** `PAID` is terminal for the money flow. It changes nothing in the ledger. The entries were already `settled` from `APPROVED` onward.

### 7.6 Cancellation and re-draft

- **ST-16.** Only a `DRAFT` can be cancelled. Cancelling an `APPROVED`, `SENT` or `PAID` settlement returns `422 settlement_not_cancellable`. Money already promised or paid is not un-promised by a button. An error after approval is corrected in the next period, by compensating entries — the same rule as the ledger itself (RS-3).
- **ST-17.** Cancellation sets `status = 'CANCELLED'` and writes one `audit_log` row. Nothing else is written. The `settlement_line` rows stay on the cancelled settlement — they are the record of what the draft contained. The `share_ledger_entry` rows never change.
- **ST-18.** Because a line on a `CANCELLED` settlement does not count (§6.7), the entries are `pending` again at once. No cleanup task runs. Nothing is deleted.
- **ST-19.** Re-draft is a new generation run for that partner and period (Owner-triggered from the SPA, or the next scheduled logic that finds them pending). It inserts a **new** `settlement` row. The partial unique index allows this precisely because the old row is `CANCELLED` (F-6). The new draft picks up the same entries, plus any that arrived since (§12.5).

### 7.7 Partners with no email

- **ST-20.** `referral_partner.email` is nullable. A partner with no email still gets settlements drafted normally. Money owed does not depend on an inbox.
- **ST-21.** At delivery, the finalize flow records a `notification` row with `status = 'FAILED'` and `last_error = 'partner_email_missing'`. The settlement stays `APPROVED` — approval is real; only the sending failed. The Owner sees the failure on the settlement and on the dashboard, and can download the statement and hand it over by any other means. Adding the email later and re-sending (§9) completes the flow normally.

## 8. Statement PDF specification

### 8.1 What the statement is — and is not

The statement is a settlement statement: “this is what you earned from this lab in this month, line by line.” **It is not a legal invoice and it is not a tax document.** It creates no tax obligation and settles no tax question. That sentence is printed on the document itself (§8.2, footer) so a partner who asks gets the answer from the paper, not from a phone call.

**Language: English only.** The statement uses the `en` row of the `settlement_ready` notification template (Doc 02 §5.9). An `ur` row exists in the schema. It is not used for statements in v1. The reason is plain: the reader is a doctor or a facility's accounts person, reading a professional financial document. Patient-facing Urdu exists because patients need it (Doc 03 §9.2). Partners read English professional documents, and one language keeps one canonical figure set — a bilingual financial statement invites “which total is right?” disputes that help nobody. The email that carries the statement is likewise the `en` template.

### 8.2 Layout

The shape follows the statement model in F-4: identity, period, referenced lines, totals.

| Block | Contents |
| --- | --- |
| Header | Lab display name (`brand_display_name`, Doc 04 §10.2). The words “Referral Partner Settlement Statement”. Statement ID: the `settlement.id`. Generated date. |
| Partner block | `referral_partner.name`, `organisation` when present. The statement recipient of record. |
| Period block | `settlement.period` printed as a month name and year (for example “September 2026” for `2026-09`). Currency stated once: PKR. |
| Lines | One row per `settlement_line`, ordered by the entry's payment date: payment date · invoice reference (the invoice the payment belongs to, via `share_ledger_entry.payment_id` → `payment.invoice_id`) · `basis_amount` · `percent_applied` · `amount`. Reversal lines show a negative `amount` and are labelled “Refund reversal”. Late lines (§12.5) show their own entry `period` in a “Period” column, so the partner can see the item belongs to an earlier month. |
| Subtotals | A subtotal per entry period, printed only when the settlement contains lines from more than one period (the late-entry case, §12.5). A normal single-period statement has no subtotals — nothing to subtotal. |
| Total | `settlement.total`, printed in PKR with 2 decimals. A negative total prints as a negative figure with the line “This amount will be adjusted against your next settlement.” — a statement of the lab's practice, printed because the partner will ask. |
| Footer | “This is a settlement statement. It is not a legal invoice or a tax document.” · Page X of Y on every page (Doc 03 §9.5). · The lab's contact line. |

### 8.3 Rendering rules

- **PDF-1.** Rendering reuses Doc 03 §9's WeasyPrint approach in full: the same installed fonts, block layout and tables only, `@page` margin boxes for the running footer, CSS counters for “Page X of Y”, no JavaScript, no web fonts loaded at render time, no external images. Deterministic render: the same settlement renders the same bytes-shaped document every time.
- **PDF-2.** The lines table header repeats on every page (`thead`), and a line never splits across pages (`break-inside: avoid`) — the same rules as the report results table (Doc 03 §9.5).
- **PDF-3.** Rendering runs in the finalize task on the `referral_partners` queue, under Doc 01 §13's retry policy. A render exception fails the task cleanly. No partial PDF object is kept (Doc 03 §9.5's rule, applied here too). The settlement stays `APPROVED` with `statement_pdf_key` still NULL, which is the visible, retryable state (§12.3).
- **PDF-4.** Amounts print from the stored Decimal values with 2 decimals. The template never recomputes a figure. Printed total = `settlement.total` = sum of the stored line amounts, by construction at draft time (ST-4).

### 8.4 Template version

When the statement template changes, support needs to know which template produced a stored statement. `settlement` has no column for that in Doc 02 v1.3. **A-18 (Proposed, §14)** adds `settlement.template_version`. Until it is accepted, the interim behaviour is: the template version is written into the PDF's document metadata and into the `audit_log` row written at approval. A re-render always uses the current template. This mirrors Doc 03's still-Proposed A-6 for `report_version` — the same gap, the same interim answer.

## 9. Delivery

- **DL-1.** Delivery is by **email only** in v1. The statement PDF is attached to the email. The channel is the partner's `email` (ST-20 covers a missing one).
- **DL-2.** The path is Doc 01 §13's signed webhook protocol, unchanged: Django writes a `webhook_delivery` row and emits the event with payload `{event, tenant_slug, callback_url, idempotency_key, timestamp, data}`, signed with HMAC-SHA256. n8n verifies the signature, rejects timestamps older than 5 minutes, de-duplicates on the idempotency key, sends the email, and calls back. The callback lands on the tenant's own subdomain, and the body's `tenant_slug` must match the resolved tenant. Doc 06 owns the workflow internals (OQ-42).
- **DL-3.** The delivery itself is tracked as a `notification` row (Doc 02 §5.9): `template_key = 'settlement_ready'`, `recipient_type = 'partner'`, `recipient_id` = the partner's ID, `channel = 'email'`, `status` starting at `PENDING`, with a UNIQUE `idempotency_key` per settlement delivery attempt series. On the success callback the row becomes `SENT` and the settlement moves `APPROVED → SENT` (ST, §7.3). The settlement status is set by the callback, never assumed at send time.
- **DL-4. No WhatsApp for statements in v1.** A statement is a financial document. It needs the PDF attached and a delivery record the lab can point to. WhatsApp in v1 is a staff-clicked `wa.me` link with no receipts and no unattended sending (Doc 01 §13). That channel is wrong for money documents, and a doctor's personal WhatsApp is not the lab's filing system. The `settlement_ready` template's WhatsApp channel rows are not used in v1.
- **DL-5.** Failed deliveries retry on the `notification` pattern: `attempts` and `next_attempt_at` on the row, and the 15-minute Beat sweep that retries failed deliveries (Doc 01 §13). Retry counts and backoff follow the notifications queue policy in Doc 01 §13 (5 retries, 30 s to 30 min). When retries are exhausted the row stays `FAILED` with `last_error` set, Sentry alerts, and the settlement shows the failure to the Owner. The settlement stays `APPROVED`. A delivery failure never un-approves money.
- **DL-6.** The Owner can re-send manually from the SPA: `POST /api/v1/settlements/{id}/send` (§10). A re-send creates a **fresh** `notification` row — the failed row stays as the record of the failure. Re-send is allowed only when the settlement is `APPROVED` or `SENT` (§10). Re-sending a `SENT` settlement sends a second copy, labelled as a copy in the email subject by the template. That is deliberate: partners lose email.
- **DL-7.** Staff can always download the statement directly: `GET /api/v1/settlements/{id}/statement.pdf` (§10). Delivery trouble never locks the lab out of its own document.

## 10. API reference

### 10.1 Conventions

Doc 03 §6.1 applies in full and is not repeated: base path `/api/v1`, tenant resolved from the host, cursor pagination (`cursor`, `limit` default 50, max 200; response `{ "results": [...], "next_cursor": ... }`), `application/problem+json` errors with a machine-stable `code`, money as strings with 2 decimals, and no tenant identifier in any path or body. Role codes are §4's. The conventions specific to this module:

- **AP-1.** Every endpoint in this section enforces §4's matrix in the API. A role with “—” gets `403 forbidden`. This includes list endpoints: a Receptionist does not get an empty settlement list. She gets a refusal.
- **AP-2.** Mutating settlement actions (approve, cancel, mark-paid) require an `If-Match` header carrying the settlement's current version token (its `updated_at`-derived ETag, per Doc 03 §6.1's versioning convention). A stale token returns `409 version_conflict` (§12.2).
- **AP-3.** Error codes introduced here: `rule_overlap` (422), `partner_has_ledger_entries` (409), `settlement_not_cancellable` (422), `partner_email_missing` (422, on send), `owner_approval_required` (403, refund ceiling — §13, OQ-31; the refund endpoint itself is Doc 03 §6.4's and is not redefined here). Standard codes from Doc 03 §6.1 apply unchanged: `validation_error` (422), `not_found` (404), `forbidden` (403), `invalid_state_transition` (409), `version_conflict` (409), `subscription_read_only` (403, Doc 04 §11.2).
- **AP-4.** All list ordering is `created_at DESC, id DESC` unless an endpoint says otherwise. The ledger list orders by `created_at DESC`; settlement lines inside a settlement detail order by the entry's payment date, then entry `created_at`.

### 10.2 Endpoints

| Endpoint | Roles | Behaviour |
| --- | --- | --- |
| `GET /api/v1/referral-partners` | O | List. Filters: `q` (name search), `is_active`, `include_deleted` (default false). Soft-deleted rows are excluded unless asked for. |
| `GET /api/v1/referral-partner-names` | O, M | Active partners, `id` and `name` only, for the “Referred by” picker (RM-8). |
| `POST /api/v1/referral-partners` | O | Create (RP-1). Returns 201 with the partner. |
| `GET /api/v1/referral-partners/{id}` | O | Detail, including `deleted_at` and `is_active`. |
| `PATCH /api/v1/referral-partners/{id}` | O | Update `name`, `organisation`, `phone`, `email`, `is_active` (RP-4). Audited (RP-6). |
| `DELETE /api/v1/referral-partners/{id}` | O | Soft delete: sets `deleted_at`. Refused with `409 partner_has_ledger_entries` while any ledger row points at the partner (RP-5). |
| `GET /api/v1/referral-partners/{id}/rules` | O | The partner's rules, all buckets, ordered by bucket rank (§5.3) then `effective_from DESC`. Closed rules included — history is the point. |
| `POST /api/v1/referral-partners/{id}/rules` | O | Create a rule. Overlap inside the bucket returns `422 rule_overlap` and writes nothing (RR-7). |
| `PATCH /api/v1/revenue-share-rules/{id}` | O | The edit operation (RR-3): the body gives the new `percent` and its `effective_from`. The server closes the named row (`effective_to` = the day before) and inserts the replacement row, in one transaction, and returns the new row. A body that tries to change `percent` in place is not supported — there is no such operation. Closing a rule without a replacement is the same call with `{ "close_only": true, "effective_to": "..." }`. |
| `GET /api/v1/share-ledger` | O only | Ledger entries. Filters: `partner_id`, `period` (`YYYY-MM`), `settled` (`true` = derived status `settled`; `false` = `pending` or `in-draft`). Each row carries its derived status (§6.7) as a read-time field named `derived_status`. It is computed in the response. It is not a column. |
| `GET /api/v1/settlements` | O, M | List. Filters: `partner_id`, `period`, `status`. |
| `GET /api/v1/settlements/{id}` | O, M | Detail: the settlement, its lines (with each entry's payment date, invoice reference, `basis_amount`, `percent_applied`, `amount`), `total`, `statement_pdf_key` presence, and the latest delivery state from its `notification` rows. |
| `POST /api/v1/settlements/{id}/approve` | O | Approve a `DRAFT` (ST-9). Requires `If-Match` (AP-2). Sets `APPROVED`, `approved_by`, `approved_at`; enqueues finalize. In read-only mode returns `403 subscription_read_only` (§13, OQ-36). |
| `POST /api/v1/settlements/{id}/cancel` | O | Cancel a `DRAFT` (ST-16). Requires `If-Match`. Non-DRAFT returns `422 settlement_not_cancellable`. |
| `POST /api/v1/settlements/{id}/send` | O | Manual re-send (DL-6). Allowed only from `APPROVED` or `SENT`; otherwise `409 invalid_state_transition`. Creates a fresh `notification` row and fires the delivery webhook. Partner with no email returns `422 partner_email_missing`. |
| `POST /api/v1/settlements/{id}/mark-paid` | O | Confirm the partner was paid (ST-13). Body: `{ "reference": "..." }`, required, stored in the audit row only (ST-14). Allowed only from `SENT`. Requires `If-Match`. |
| `GET /api/v1/settlements/{id}/statement.pdf` | O, M | Staff download of the stored statement. Available once `statement_pdf_key` is set; before that, `404 not_found` with `detail` stating the statement has not been rendered. Served through the tenant's storage prefix with a short-lived signed URL, minted only after the role check (Doc 04 §13.4). |
| `GET /api/v1/referral-partners/{id}/dashboard` | O only | Owner summary for one partner: year-to-date earned (Decimal sum of this calendar year's ledger `amount` values, as a string), year-to-date settled, current pending total, the partner's last 6 settlements (period, status, total), a `late_entries` count (§12.5), and whether the partner has an email on file. All figures are computed at read time from the ledger and settlements. Nothing is stored. |

### 10.3 Worked response: one ledger entry

```
{
  "id": "7c1f…",
  "payment_id": "a92e…",
  "referral_partner_id": "41bd…",
  "rule_id": "e077…",
  "amount": "800.00",
  "percent_applied": "20.00",
  "basis_amount": "4000.00",
  "period": "2026-09",
  "derived_status": "pending",
  "created_at": "2026-09-14T10:22:31+05:00"
}
```

Money and percent are strings (AP, RS-7). `derived_status` is computed from `settlement_line` at read time (§6.7). There is no `status` field and no `settlement_id` field, because there are no such columns.

## 11. Workflows

Diagrams use the exact status values and column names from Doc 02. “Entry status” in captions is always the derived status of §6.7.

### 11.1 Workflow 1 — Owner creates a partner and their first rule

```
sequenceDiagram
  participant O as Owner (SPA)
  participant API as Django API
  participant DB as PostgreSQL
  O->>API: POST /api/v1/referral-partners {name, organisation, email}
  API->>DB: INSERT referral_partner (is_active = true)
  API->>DB: INSERT audit_log (partner created)
  API-->>O: 201 partner
  O->>API: POST /api/v1/referral-partners/{id}/rules {branch_id: null, test_category: null, percent: "20.00", effective_from}
  API->>DB: check overlap in bucket (partner, NULL, NULL)
  API->>DB: INSERT revenue_share_rule
  API-->>O: 201 rule
```

Workflow 1 — Partner and first rule (RP-1, RR-1, RR-7). No rule was seeded for this partner at provisioning (A-10). Until this rule exists, resolution returns 0% and payments write no ledger rows (RR-11, RR-12).

### 11.2 Workflow 2 — Payment arrives, ledger entry created

```
sequenceDiagram
  participant R as Receptionist (SPA)
  participant API as Django API (billing)
  participant SVC as partners.services.record_share_entry()
  participant DB as PostgreSQL
  R->>API: POST /api/v1/invoices/{id}/payments {kind: payment, method: cash, amount: "4000.00", Idempotency-Key}
  API->>DB: BEGIN, INSERT payment (kind = payment)
  API->>SVC: event billing.payment_recorded {payment_id, invoice_id, referral_partner_id, kind, amount, branch_id}
  SVC->>DB: SELECT invoice.referral_partner_id, invoice.branch_id
  SVC->>DB: resolve rule by specificity (partner, branch, category), payment date
  SVC->>DB: INSERT share_ledger_entry (basis_amount 4000.00, percent_applied 20.00, amount 800.00, period 2026-09)
  API->>DB: COMMIT, INSERT audit_log (payment)
  API-->>R: 201 payment
```

Workflow 2 — Payment → ledger entry (§6.2, §6.3). One transaction: if the ledger insert fails, the payment rolls back with it. Walk-in (referral\_partner\_id NULL) skips the insert (SL-2). A 0.00 result skips the insert (SL-13). The new entry's derived status is pending.

### 11.3 Workflow 3 — Refund arrives, compensating entry in the current open period

```
sequenceDiagram
  participant M as Branch Manager (SPA)
  participant API as Django API (billing)
  participant SVC as partners.services.record_share_entry()
  participant DB as PostgreSQL
  M->>API: POST /api/v1/invoices/{id}/payments {kind: refund, method: cash, amount: "4000.00", Idempotency-Key}
  API->>DB: check BL-7: cumulative refunds do not exceed payments, and check OQ-31 ceiling
  API->>DB: BEGIN, INSERT payment (kind = refund, amount positive)
  API->>SVC: event billing.payment_recorded {payment_id, kind: refund}
  SVC->>DB: SELECT original entry by original payment_id, and copy percent_applied 20.00, rule_id
  SVC->>DB: original period settlement status is PAID (closed)
  SVC->>DB: INSERT share_ledger_entry (amount -800.00, basis_amount 4000.00, period = refund month)
  API->>DB: COMMIT
  API-->>M: 201 refund payment
```

Workflow 3 — Refund reversal (SL-8 to SL-11). The original entry (+800.00) is untouched. The new entry (−800.00) carries the current open period because the original period is closed. Both entries' derived status: the original is settled; the reversal is pending until its own period settles.

### 11.4 Workflow 4 — Monthly Beat drafts settlements

```
sequenceDiagram
  participant Beat as Celery Beat
  participant W as Celery Worker
  participant DB as PostgreSQL
  participant N as Owner notification
  Beat->>W: 1st, 01:00 Asia/Karachi: referral_partners.generate_monthly_settlements
  W->>W: fan out: one child task per tenant (Doc 04 TP-5)
  W->>W: per tenant: one draft task per partner with pending entries
  W->>DB: SELECT share_ledger_entry WHERE referral_partner_id = partner AND period = previous month AND no live settlement_line
  W->>DB: INSERT settlement (status = DRAFT, total = sum of lines)
  W->>DB: INSERT settlement_line per entry (amount snapshot)
  W->>N: drafts ready for review
  Note over DB: entries are now in-draft (derived). Ledger rows unchanged.
```

Workflow 4 — Monthly generation (ST-1 to ST-8). A partner with no pending entries gets no settlement (ST-5). Re-running is a no-op where a live settlement exists (ST-7).

### 11.5 Workflow 5 — Owner approves, PDF rendered, email sent, status SENT

```
sequenceDiagram
  participant O as Owner (SPA)
  participant API as Django API
  participant DB as PostgreSQL
  participant W as Celery Worker (finalize)
  participant S3 as Storage (R2 / MinIO)
  participant N8N as n8n
  participant P as Partner (email)
  O->>API: POST /api/v1/settlements/{id}/approve (If-Match)
  API->>DB: UPDATE settlement SET status = APPROVED, approved_by, approved_at, and INSERT audit_log
  API->>W: enqueue referral_partners.finalize_settlement(id)
  API-->>O: 200 settlement (status = APPROVED), entries now settled (derived)
  W->>DB: render statement PDF (WeasyPrint)
  W->>S3: PUT settlements/{partner_id}/{period}.pdf
  W->>DB: UPDATE settlement SET statement_pdf_key
  W->>DB: INSERT webhook_delivery + notification (template_key = settlement_ready, status = PENDING)
  W->>N8N: signed webhook: settlement approved (Doc 01 section 13)
  N8N->>P: email with statement PDF attached
  N8N->>API: delivery callback (tenant host, slug checked)
  API->>DB: UPDATE notification SET status = SENT, and UPDATE settlement SET status = SENT
```

Workflow 5 — Approval (ST-9 to ST-11, DL-2, DL-3). Order is fixed: approve, render, store, set statement\_pdf\_key, then webhook. The settlement becomes SENT only on the delivery callback — never at send time.

### 11.6 Workflow 6 — Statement email delivery and retry

```
sequenceDiagram
  participant N8N as n8n
  participant API as Django API
  participant DB as PostgreSQL
  participant Beat as Celery Beat (15-min sweep)
  participant O as Owner (SPA)
  N8N->>API: delivery callback: FAILED (mailbox rejected)
  API->>DB: UPDATE notification SET status = FAILED, attempts + 1, next_attempt_at, last_error
  Note over DB: settlement stays APPROVED. Nothing is un-approved.
  Beat->>DB: sweep finds notification FAILED and due
  Beat->>N8N: re-fire signed webhook (same idempotency_key)
  N8N->>API: delivery callback: SENT
  API->>DB: UPDATE notification SET status = SENT, and UPDATE settlement SET status = SENT
  Note over O: if retries exhaust, the row stays FAILED and the Owner re-sends by hand (workflow: POST /settlements/{id}/send)
```

Workflow 6 — Delivery retry (DL-5, DL-6). Retries ride the notification row's attempts and next\_attempt\_at, swept every 15 minutes (Doc 01 §13). A manual re-send creates a fresh notification row.

### 11.7 Workflow 7 — Re-draft after a cancelled settlement

```
sequenceDiagram
  participant O as Owner (SPA)
  participant API as Django API
  participant DB as PostgreSQL
  participant W as Celery Worker
  O->>API: POST /api/v1/settlements/{id}/cancel (If-Match)
  API->>DB: UPDATE settlement SET status = CANCELLED, and INSERT audit_log
  API-->>O: 200 settlement (status = CANCELLED)
  Note over DB: settlement_line rows stay on the cancelled settlement. Ledger rows unchanged. Entries are pending again (derived).
  O->>API: re-draft this partner and period
  API->>W: draft task for (partner, period)
  W->>DB: SELECT pending entries for the period (the same entries, plus any new ones)
  W->>DB: INSERT new settlement (status = DRAFT) + settlement_line rows
  Note over DB: allowed by the partial unique index: the old row is CANCELLED, so it does not block the new live row.
```

Workflow 7 — Cancel and re-draft (ST-16 to ST-19). The re-draft is a new settlement row, not an un-cancel. Settlement versioning does not exist (§1.1).

## 12. Concurrency, failure handling, observability, test plan

Every case below was chosen by asking: “what does the retry, the second click, or the crash leave behind?” The answer must always be a consistent state a human can see and fix.

### 12.1 Double payment event

The same `billing.payment_recorded` event is delivered twice — a retry, a replay, the reconciliation sweep racing a slow request. The consumer is idempotent on `payment_id` (SL-5): the second call finds the existing row through UNIQUE (`payment_id`) and does nothing. One payment can never produce two rows, so a partner can never be paid twice for it. The sweep (§6.4) depends on this property to be safe.

### 12.2 Two Owners approve at once

Approve, cancel and mark-paid require `If-Match` (AP-2). Two Owners open the same DRAFT. Both submit. The first request updates the row; its version token changes. The second request's token is stale and returns `409 version_conflict`, with the settlement's current state in the response. The Owner reloads and sees what actually happened. A double approval can therefore never enqueue two finalize tasks for two different decisions. The finalize task is also idempotent: if it runs twice, the second run finds `statement_pdf_key` already set to the same key and the PDF already stored, and the delivery webhook carries the same idempotency key, which n8n de-duplicates (DL-2).

### 12.3 PDF render failure

The finalize task renders under Doc 01 §13's policy for its queue (the `referral_partners` queue: 3 retries, backoff). A render exception fails the task cleanly and keeps no partial PDF (PDF-3). The settlement stays `APPROVED` with `statement_pdf_key` NULL. That pair — approved, no PDF — is the visible retryable state. It shows on the settlement list. When retries exhaust, Sentry alerts (Doc 01 §13) and the Owner's re-send is not the fix; support re-runs the finalize task, which is idempotent (§12.2). The approval is never rolled back: the lab did approve the number.

### 12.4 Email delivery failure

Covered by DL-5 and workflow 6: the `notification` row carries `attempts`, `next_attempt_at` and `last_error`; the 15-minute Beat sweep retries; exhaustion leaves a `FAILED` row and an alert; the Owner re-sends by hand (DL-6) or downloads the statement (DL-7). The settlement stays `APPROVED` throughout. Delivery state and money state are separate, on purpose.

### 12.5 Late-arriving entries

A payment can be recorded late for a period that has already been drafted or settled — a back-office correction, a restored record, a reversal under SL-11. The rule is fixed:

- **CF-1.** An entry **never joins a settlement that already exists**. A settlement is a snapshot taken at draft time (ST-4). Its lines and total never change after drafting.
- **CF-2.** If the entry's period settlement is still `DRAFT`: the entry stays `pending`. It is counted in the dashboard's `late_entries` (§10) so the Owner can see it before approving. It joins only if the Owner cancels that draft and re-drafts (§7.6), which picks it up with the rest. The Owner chooses. The system does not silently grow an open draft either — that would change a total the Owner may already be reviewing.
- **CF-3.** If the entry's period is already closed (`APPROVED`, `SENT` or `PAID`): the entry stays `pending` until the next monthly generation. Generation selects by derived status `pending`, so the entry is picked up as a line on that partner's **current-period** settlement — alongside that month's own entries, keeping its own stored `period` value. The statement shows that period on the line (§8.2), and the two-period statement prints subtotals (§8.2). The partner can see exactly which item is late and which month it belongs to.
- **CF-4.** Selection detail, so generation cannot miss these: the draft task selects entries whose derived status is `pending` and whose stored `period` is the target month, **plus** any still-pending entries from earlier periods whose period settlement is closed. Those older entries are written as lines on the new settlement. Their rows keep their original `period` — a line's period is the entry's fact, not the settlement's.

### 12.6 Approval when an entry's original period is closed

This is the normal refund case, not an edge case. A settlement in front of the Owner may hold a reversal whose original entry settled two months ago (workflow 3). Approval acts on the settlement in front of the Owner — its lines, its total. Historical settlements are never reopened, never edited, never re-totalled. Their PDFs stay as issued. The compensating entry in the current settlement is the whole correction. That is the reversing-entry pattern of F-3, applied end to end.

### 12.7 Beat crash mid-fan-out

Generation fans out per tenant, then per partner (ST-2, Doc 04 TP-5). If the parent task or a worker dies mid-fan-out, some partners have drafts and some do not. Nothing is half-written: each partner's draft is one transaction (ST-4). Recovery is “run generation again”. For partners already drafted, the partial unique index makes the re-run a no-op (ST-7). For the rest, the re-run drafts normally. There is no fan-out progress table and no resume logic. Idempotency is the resume logic. The same holds inside delivery: a crash between storing the PDF and firing the webhook leaves `APPROVED` with `statement_pdf_key` set and no `notification` row — the finalize re-run detects that exact state and fires the webhook (§12.3).

### 12.8 Observability

| Signal | What it watches | Alert |
| --- | --- | --- |
| Ledger reconciliation count | Partner-attributed payments with no ledger row, as found by the hourly sweep (SL-6), excluding correctly skipped zero-amount payments | Any count above 0 after the sweep runs. Target is always 0. A repaired row means the synchronous path failed somewhere — that is a bug, not routine. |
| Generation run, per tenant | Partners drafted, partners skipped (no pending entries), partners failed, run duration, for each monthly run | Any partner failure. Also: a run that drafts nothing for a tenant who had pending entries. |
| Drafts awaiting approval | Settlements in `DRAFT` older than 7 days | Owner-facing reminder. Money partners are owed should not sit unreviewed. |
| Approved, no PDF | Settlements `APPROVED` with `statement_pdf_key` NULL older than 1 hour | Support alert — finalize is stuck (§12.3). |
| Delivery failures | `notification` rows for `settlement_ready` reaching `FAILED` after retries, grouped by `last_error` | Alert on any exhausted delivery. `partner_email_missing` is reported separately — it is fixed by data entry, not by engineering. |
| Negative settlements | Drafts with `total` below 0 | Listed on the Owner's dashboard. Not an error. The Owner must see it before approving (ST-6). |
| Paused deliveries (read-only) | `PENDING` settlement notifications held while a tenant is in read-only mode (§13, OQ-36) | Counted per tenant, so support can answer “why has this partner not been emailed?” in one look. |

Logs follow Doc 01 §16: every task log line carries `tenant_slug` first (Doc 04 §13.2). No partner email addresses or money figures are written to Sentry payloads beyond IDs — Sentry's scrubbing rules are Doc 08's.

### 12.9 Test plan

Scenarios RS-01 to RS-42. Each names the rule it proves. Money figures are Decimal strings end to end.

| ID | Scenario | Expected |
| --- | --- | --- |
| RS-01 | Create two rules in the same bucket with overlapping windows | Second create returns `422 rule_overlap`; nothing written (RR-7) |
| RS-02 | Create overlapping rules in different buckets | Both accepted (RR-8) |
| RS-03 | All four buckets match one payment | Bucket 1 percent applied: (partner, branch, category) wins (§5.3) |
| RS-04 | Buckets 2 and 3 both match | Bucket 2 wins: branch beats category (§5.3) |
| RS-05 | Only bucket 4 matches | General rate applied |
| RS-06 | Partner with no rules at all receives a payment | Payment succeeds; no ledger row; resolution returns 0% without error (RR-11, RR-12) |
| RS-07 | Rule starts next month; payment today, payment next month | Today: no row. Next month: row at the rule's percent (RR-13) |
| RS-08 | Edit a rule via PATCH | Old row closed with `effective_to`; new row inserted; old row's `percent` and `effective_from` unchanged (RR-3) |
| RS-09 | Payment of 1.00 at 1% | Row written, `amount = "0.01"` (§6.6) |
| RS-10 | Payment of 0.01 at 1% | No row written; sweep does not flag the payment as missing (SL-13, SL-6) |
| RS-11 | Payment of 999.99 at 15% | `amount = "150.00"` — ROUND\_HALF\_UP on 149.9985 (§6.6) |
| RS-12 | Walk-in payment (`referral_partner_id` NULL) | No ledger row (SL-2) |
| RS-13 | Mixed-category invoice; a category rule exists | Category rule ignored; only NULL-category buckets considered (RR-10) |
| RS-14 | Single-category invoice matching its category rule | Category bucket considered normally (RR-10) |
| RS-15 | Doc 02 §12 worked example, end to end | Entries +2,000.00, +800.00, −800.00; net 2,000.00 (§6.8) |
| RS-16 | Fire `billing.payment_recorded` twice for one payment | Exactly one ledger row (SL-5, §12.1) |
| RS-17 | Consumer raises during payment insert | Whole payment transaction rolls back; no payment row, no ledger row (§6.3) |
| RS-18 | Delete a ledger row / update its amount as the app role | Database refuses both (Doc 02 §6) |
| RS-19 | Refund while the original entry is pending, no live settlement for its period | Reversal carries the original period (SL-11) |
| RS-20 | Refund after the original period's settlement is PAID | Reversal carries the refund month's period; original settlement untouched (SL-11, §12.6) |
| RS-21 | Refund after the rule's percent changed | Reversal uses the original entry's `percent_applied`, not the new percent (SL-8) |
| RS-22 | Refund of a payment that was zero-skipped | No reversal row (SL-10) |
| RS-23 | Refund of a walk-in payment | No reversal row (SL-10) |
| RS-24 | Two partial refunds of one payment | Two negative rows; sum never exceeds the original entry (SL-12) |
| RS-25 | Monthly generation with pending entries for 3 partners | 3 DRAFT settlements, correct lines and Decimal totals; entries now `in-draft` (ST-3, ST-4) |
| RS-26 | Generation for a partner with no pending entries | No settlement created (ST-5) |
| RS-27 | Run generation twice for the same period | Second run is a no-op; still one live settlement per partner (ST-7) |
| RS-28 | Kill the worker mid-fan-out, then re-run generation | All partners drafted exactly once; no partner has two live settlements (§12.7) |
| RS-29 | Two Owners approve the same DRAFT at once | One succeeds; the other gets `409 version_conflict` (§12.2) |
| RS-30 | Approve a settlement; force the PDF render to fail, then exhaust retries | Settlement stays `APPROVED`, `statement_pdf_key` NULL, no partial object stored; alert fires (§12.3) |
| RS-31 | Cancel a DRAFT, then re-draft | Old row `CANCELLED` with its lines intact; entries `pending` again; new DRAFT holds them (ST-17 to ST-19) |
| RS-32 | Cancel an APPROVED settlement | `422 settlement_not_cancellable` (ST-16) |
| RS-33 | Late payment recorded for a period whose settlement is still DRAFT | Entry stays `pending`, counted in `late_entries`; the DRAFT's total does not change (CF-2) |
| RS-34 | Late payment recorded for a closed period, then next month's generation | Entry appears as a line on the current-period settlement, with its own period shown; statement prints subtotals (CF-3, CF-4) |
| RS-35 | Manager records a refund of exactly 5,000.00 (default threshold) | Allowed (OQ-31) |
| RS-36 | Manager records a refund of 5,000.01 | `403 owner_approval_required`; no payment row written (OQ-31) |
| RS-37 | Tenant in read-only mode on the 1st of the month | Generation still drafts settlements; approve returns `403 subscription_read_only`; queued statement notifications stay `PENDING` and deliver after reactivation (OQ-36) |
| RS-38 | Soft-delete a partner who has ledger rows; then one who has none | First: `409 partner_has_ledger_entries`. Second: `deleted_at` set (RP-5) |
| RS-39 | Receptionist, Technician or Pathologist calls any endpoint in §10 | `403 forbidden` on every one, including lists (RM-5, AP-1) |
| RS-40 | Branch Manager opens the ledger and the approval action | `403` for both; settlement list, detail and statement download succeed (RM-4) |
| RS-41 | Partner with `email` NULL reaches delivery | Settlement drafts and approves; `notification` row FAILED with `last_error = 'partner_email_missing'`; statement still downloadable (ST-21) |
| RS-42 | Month with reversals larger than earnings | DRAFT created with a negative `total`; statement prints the negative total and the adjustment line (ST-6, §8.2) |

## 13. Resolved and open questions

### 13.1 Resolved here

| ID | Question | Decision |
| --- | --- | --- |
| OQ-31 (from Doc 03 §13.2) | May a Branch Manager refund any amount, or is Owner approval required above a PKR threshold? | **Threshold adopted.** A Branch Manager may record a refund alone up to and including `refund_owner_approval_threshold_pkr` — default **5000** (PKR), per tenant (A-17, Proposed, §14). Above the threshold, only the Owner may record the refund: a Manager attempt returns `403 owner_approval_required` (problem+json) and writes nothing. In v1 “Owner approval” means the Owner performs the refund herself. There is no approval-request queue and no pending-refund state in v1 (§15). Doc 03 BL-7's cap still applies to everyone, Owner included: cumulative refunds may never exceed cumulative payments (`422 refund_exceeds_payments`). The threshold setting uses the key in A-17; until A-17 is accepted, the interim behaviour is the platform constant `5000`, read through the same settings accessor (Doc 04 §10.2's pattern), so accepting A-17 changes configuration, not code. A threshold of `0` means the Owner records every refund. Why a threshold and not “no ceiling”: refund fraud and refund mistakes are the two classic ways money leaks from a lab till, and a Manager-only refund of any size has no second pair of eyes at any value. Why 5000: it sits above the price of most single tests, so routine refunds stay fast, and below the value of a full panel day, so real money gets a second person. |
| OQ-36 (from Doc 04 §19.2) | While a tenant is past\_due or in read-only mode, do monthly settlement generation and partner statement emails keep running? | **Generation continues. Delivery pauses in read-only mode.** Settlement generation keeps running in the past\_due grace period and in read-only mode, unchanged. Beat is platform system work, not a staff API write, and Doc 04 §11.2's read-only gate applies to staff writes through the middleware — it was never a switch for the platform's own accounting. Partners are third parties who did nothing wrong; if generation stopped, the record of what they are owed would silently fall behind and be wrong when the lab returns. Drafts cost little and keep the obligation exact. Delivery is different: approving a settlement is a staff write, so in read-only mode approve returns `403 subscription_read_only` and no new finalize starts. The statement email is a new delivery, which Doc 04 §11.2 stops in read-only mode; queued `notification` rows stay `PENDING` and the 15-minute sweep delivers them after reactivation. A finalize task already running when read-only begins completes — stopping mid-render would leave worse state than finishing (§12.7). Mark-paid is also a staff write and waits for reactivation. In the past\_due 14-day grace (Doc 04 §11.2) access is full, so approval and delivery run normally. Net effect: the lab's debt to its partners is always computed, and emails resume the moment the lab does. |
| OQ-16 (Doc 02 §12) | How do partial payments, discounts and refunds change the share? | Resolved in Doc 02 §12 and inherited, not reopened: per payment, on the paid amount; discounts need no row; refunds are compensating negative entries (§6). |
| OQ-22 (Doc 02 §20) | Is `share_ledger_entry` truly append-only? | Resolved in Doc 02 and inherited: yes, fully. No status column, no `settlement_id` column; status is derived (§6.7). |
| OQ-15 (Doc 02 §11) | One report per sample or per order? | Resolved in Doc 02 §11 and noted here only to prevent confusion: it governs `report_version`. It constrains nothing in this module (§1.1). |

### 13.2 New open questions

| ID | Question | Owner doc | Needed by |
| --- | --- | --- | --- |
| OQ-42 | What are the exact n8n workflow internals for the settlement email — PDF attachment handling, and what happens when a partner's mailbox bounces or is full? | Doc 06 | Doc 06 |
| OQ-43 | How long are statement PDFs and ledger data kept, and is archival (not deletion) the mechanism — including statements for partners whose relationship has ended? | Doc 08 | Doc 08 |
| OQ-44 | What does the monthly settlement fan-out cost at 100+ tenants — queue time, PDF render load, and email volume on the 1st — and does generation need staggering by tenant? | Doc 10 | Doc 10 |

## 14. Proposed amendments

Amendment numbering continues the shared register: Doc 03 proposed A-1 to A-6, Doc 04 proposed A-7 to A-16. Doc 05's amendments start at A-17. Both items below are **Proposed**. Neither is built against until it is accepted into the document it names. The interim behaviour for each is stated in its row and in the section that uses it.

| ID | Status | Amendment | Reason | Affects |
| --- | --- | --- | --- | --- |
| A-17 | **Proposed** | Add one key to the tenant-settings registry: `refund_owner_approval_threshold_pkr` — type int (PKR), default `5000`, validation: integer ≥ 0; `0` means the Owner records every refund. **No schema change:** the `tenant_setting` table already exists (Doc 02 v1.3 §5.12, A-7 accepted). This is a registry addition only. Interim behaviour until accepted: the platform constant `5000`, read through the same settings accessor. | OQ-31's resolution (§13) needs a per-tenant refund ceiling. A fixed platform number would force one lab's risk policy onto every lab. | Doc 04 §10.2 (key registry) · Doc 03 §5.3 BL-7 (refund rule gains the ceiling) · Doc 05 §13 |
| A-18 | **Proposed** | Add `template_version` text NULL to `settlement` — the version of the statement template that rendered `statement_pdf_key`, set by the finalize task. Interim behaviour until accepted: the version is written into the PDF metadata and the approval `audit_log` row; a re-render always uses the current template (§8.4). | When the statement template changes, support must be able to say which template produced a stored statement. The settlement row is the only durable place to record it. Mirrors Doc 03's A-6 for `report_version`, which is still Proposed there. | Doc 02 §5.8 · Doc 05 §8.4 |

**Nothing else is proposed.** The consistency check (§1.4) found every other column, constraint and status value this module needs already present in Doc 02 v1.3. Rule-overlap rejection is application behaviour. The dashboard is computed. Derived status is a read. None of them needs an amendment, and none is smuggled in as one.

## 15. What is NOT built in v1

| Not built | Why not |
| --- | --- |
| No partner portal and no partner login | Decided in Doc 01 (OQ-07): partners are record-only in v1 and receive a monthly statement PDF. A portal is a second product — accounts, passwords, support — for readers who need one document a month. |
| No multi-currency | PKR only across LabFlow v1 (Doc 01). One currency keeps every figure on a statement comparable. |
| No retroactive rule edits | Rules are history (RR-4, RS-6). Rewriting the past would make every issued statement suspect. Corrections happen in the current period, visibly. |
| No per-partner tax or VAT handling; no tax engine | LabFlow records the share the Owner agreed. Tax treatment of that share is the lab's and the partner's own affair, with their own advisers (F-1, AS-2). |
| No partial settlement | A settlement is all-or-nothing per partner per period (§7.1). Partial settlement would need a rule for which entries wait, and a partner-facing explanation for it. Neither earns its complexity in v1. |
| No per-item (per-category) split of one payment | One entry per payment (RS-4) forces one percent per payment; mixed-category invoices use NULL-category rules (RR-10). Splitting would multiply ledger rows and break the payment-level idempotency story. |
| No adjustment invoices | Corrections are compensating ledger entries in the current open period (§6.5). An adjustment-invoice mechanism would duplicate that pattern with more paper. |
| No automated payment to partners, and no electronic bank integration | The Owner pays outside LabFlow and confirms with mark-paid (§7.5). Moving real money is a regulated, failure-heavy feature. v1 records payment; it does not make it. |
| No refund approval queue | OQ-31's v1 answer is “the Owner performs refunds above the threshold herself” (§13). A request-and-approve queue with a pending-refund state is real workflow machinery; it waits until a lab actually asks for it. |
| No WhatsApp delivery of statements | Email only in v1 (DL-4). Financial documents need attachments and a delivery record. |
| No partner-facing dispute flow | A partner who questions a statement contacts the lab, as today. The lab's answer is the ledger: every line traces to a payment (§8.2). A built-in dispute workflow is post-v1. |

## 16. Interview talking points

**Why is the ledger append-only, with no status column?** Because a status column would be a second copy of a fact that already lives in one place. Whether an entry is settled is fully determined by `settlement_line` and its settlement's status. Storing it twice invites the two copies to disagree — and in a money system, the disagreement is always found by the person you owe. Deriving it costs one join. It can never be stale, because there is nothing to update. And revoking UPDATE outright (Doc 02 §6) means even a buggy deploy cannot rewrite history; the database refuses.

**Why one entry per payment, instead of one per invoice?** Because share follows cash (RS-2). Patients pay in parts, late, and sometimes not at all. An invoice-total entry would pay the partner for money the lab has not received, then need corrections when the balance never arrives. Per-payment entries make part payments, discounts and refunds fall out of one rule with no special cases — and UNIQUE (`payment_id`) turns that rule into an idempotency guarantee for free.

**Why compensating negative entries instead of editing the original row?** Because the original row was true when it was written: that payment did happen, at that percent. A refund is a second true event, later. Accounting has known the pattern for a long time (F-3): you reverse with a new entry and keep both. Editing the original would falsify the record of the month it belonged to — a month whose statement the partner may already hold.

**Why does settlement membership live in settlement\_line, not on the ledger row?** A `settlement_id` column on the ledger would make the ledger mutable — every draft, cancel and re-draft would update ledger rows. That breaks immutability for a bookkeeping convenience. The line table holds membership, a snapshot amount, and nothing else. Cancelling a settlement then touches only settlement tables. The ledger never moves. That separation is what makes “the ledger rows never change” a provable sentence instead of a promise.

**Why does a refund reversal land in the current open period, not the original one?** Because the original period is closed: its settlement is approved, its PDF is issued, the partner has it. Rewriting it would make the partner's copy wrong. Putting the reversal in the current period keeps every issued document true forever, and the correction appears once, visibly, in the next statement. This is Doc 02 §12's rule. It is also how accountants treat closed periods (F-3).

**Why skip zero-amount entries instead of writing them for audit completeness?** Because the audit record of a zero-share payment already exists: the payment row, plus the rule rows that resolve to 0% for it. A `0.00` ledger row adds a line to a partner's financial statement that says “you earned nothing from this” — noise that erodes trust in every other line. The skip rule is deterministic and the reconciliation sweep applies the same computation, so “skipped” and “missing” are always distinguishable (§6.6). Audit completeness comes from inputs being preserved, not from storing derived zeros.

**Why synchronous ledger writes, when the rest of the system loves queues?** Because the failure modes are asymmetric. A queued report PDF that fails is visible and retryable. A lost ledger write is invisible: no error, no queue depth, just a partner underpaid. The insert is one row inside a transaction that already exists, so synchronous costs almost nothing and deletes an entire failure class. The hourly reconciliation sweep then exists purely as a tripwire — it should find zero rows, forever (SL-6).

**Why does settlement generation keep running when a tenant stops paying?** Because the debt belongs to the lab, but the partners did nothing wrong (OQ-36). Generation is the platform keeping an exact record of a third party's money. If it paused, the record would silently rot, and the lab's first day back would start with wrong figures. Delivery pausing is different: email is a service the subscription buys, and read-only mode (Doc 04 §11.2) already defines it as stopped. Compute the truth always. Send the email when the account is live. That split is the whole answer.

## 17. Glossary

| Term | Meaning |
| --- | --- |
| Referral partner | A doctor or facility that sends patients to the lab and earns a revenue share (Doc 02 §5.8). Record only — no login in v1. |
| Revenue share | The percent of a payment that belongs to the partner, under the partner's current rule. Computed per payment, on the amount paid. |
| Rule resolution | Picking the one `revenue_share_rule` that applies to a payment: by partner, then by the specificity order in §5.3, effective on the payment date. No match means 0% (§5.4). |
| Specificity bucket | One exact (partner, branch, category) triple on a rule, with NULL counting as a value. Overlap is rejected inside a bucket and resolved by rank across buckets (§5.3). |
| Share ledger | `share_ledger_entry`: the immutable list of share facts, one row per payment. The truth every total derives from (RS-1). |
| Basis amount | `basis_amount` on a ledger row: the payment amount the share was computed on. Always the paid amount, never the invoice total. |
| Percent applied | `percent_applied` on a ledger row: the percent actually used for that entry, copied at write time so history survives rule changes. |
| Compensating entry | A new negative ledger row that reverses an earlier entry's effect without editing it. How refunds work (§6.5). |
| Derived status | An entry's status — `pending`, `in-draft` or `settled` — read from `settlement_line` and `settlement.status` at query time. Never stored (§6.7). |
| Settlement | One partner's statement run for one calendar month: a `settlement` row, its `settlement_line` rows, its total, and its PDF. |
| Live settlement | A settlement whose `status` is not `CANCELLED`. The partial unique index guarantees at most one live settlement per partner per period. |
| Closed period | A period whose settlement for that partner is `APPROVED`, `SENT` or `PAID`. Closed periods are never reopened; corrections land in the current open period. |
| Current open period | The calendar month currently accruing entries — the period a reversal takes when its original period is closed (§6.5, SL-11). |
| Late entry | A pending ledger entry whose stored `period` already has a settlement. Handled by the fixed rules in §12.5; never silently added to an existing settlement. |
| Finalize task | `referral_partners.finalize_settlement`: renders the statement PDF, stores it, sets `statement_pdf_key`, then fires the delivery webhook (§7.4). |
| Reconciliation sweep | `partners.reconcile_missing_ledger_entries`: the hourly check that every partner-attributed payment has the ledger row it should. Target count: zero (§6.4). |
| Refund ceiling | The per-tenant amount above which only the Owner may record a refund: `refund_owner_approval_threshold_pkr`, default 5000 (OQ-31, A-17 Proposed). |
| Statement | The partner-facing PDF for one settlement. A settlement statement — not a legal invoice and not a tax document (§8.1). |

End of Doc 05. Next: Doc 06 — Automation Layer (n8n), which owns the settlement-email workflow internals raised here as OQ-42.
