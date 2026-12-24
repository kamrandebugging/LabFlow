> Converted from `docs/LabFlow Doc 02_ Database Schema.html` (LabFlow repo, `main`) on 2026-12-03.
> Inline SVG diagrams in the original are shown as their text labels —
> see the original HTML file for the visual diagram.

# LabFlow — Database Schema

Doc 02 of 10 · Version 1.3 — Draft · 2026-10-20 · Supersedes: Version 1.2

Audience: Solo developer, building with AI-assisted coding · PostgreSQL 16 · Django 5 + django-tenants (schema-per-tenant) · PKR only · No ML

This is the authoritative data model for the entire LabFlow platform. Every subsequent document (03–10) treats this file as ground truth. Any later contradiction requires a formal amendment to this document, not a quiet edit. It formalises the two ERDs in Doc 01 §9, the module map in Doc 01 §7, and the flows in Doc 01 §12.

### Amendment 2026-12-24 — WhatsApp tables (PR 96)

- **Seven tables added** for the owner-approved WhatsApp design of 5 Dec 2026: `whatsapp_number` (`public`, §4.1) and six tenant tables (§5.13). `whatsapp_message` and `whatsapp_message_event` join the append-only set (§6). No existing table, column or index changes.

### Changes in this version (v1.3)

- **A-10 accepted — §16 seed fix:** the tenant-level 0% `revenue_share_rule` seed row is removed. It could never be inserted: `referral_partner_id` is NOT NULL and no partner exists at provisioning. The 0% default is now applied by rule resolution when no rule matches, and the owner creates the first real rule per partner (§5.8, §16, §20).
- **A-7 accepted — new table `tenant_setting`:** per-tenant key/value settings (`key` UNIQUE, `value` text, `updated_by`), proposed in Doc 04 §10 (§3, §5.12, §7, §17, §18, §19, §20).
- **A-8 accepted — `branch.result_entry_enabled`:** boolean NOT NULL DEFAULT false; the switch that lets the owner enable result entry at a collection centre (Doc 03 OQ-27) (§5.1, §20).
- **A-9 accepted — `sample_transfer` gains `status`, `dispatched_at`, `received_at`:** transfer state and dispatch / receipt times are now stored on the row instead of inferred (§5.5, §20).
- **A-14 (revised) accepted — `password_reset_token.purpose`:** text NOT NULL DEFAULT 'password\_reset', CHECK `purpose IN ('password_reset','email_verification','activation')`. No new token table is created; the table name is unchanged. One token table with a purpose column keeps the single-use, expiring, hashed-token rules in one place (§5.11, §8, §14, §20).
- **OQ-25 resolved:** marked resolved in §20, pointing to Doc 03 §8.1.
- **Nothing else changed:** no other table, column, status value, index, or rule was added, removed, or altered in this version.

## Contents

1. [Purpose and scope](#s1)
2. [Conventions](#s2)
3. [Schema layout](#s3)
4. [Public-schema tables](#s4)
5. [Tenant-schema tables](#s5)
6. [Append-only enforcement](#s6)
7. [Indexes](#s7)
8. [Constraints](#s8)
9. [Sequences and ID generation](#s9)
10. [Reference ranges](#s10)
11. [Report grouping — resolves OQ-15](#s11)
12. [Revenue share, partial payments, discounts, refunds — resolves OQ-16](#s12)
13. [Audit log](#s13)
14. [Session and token storage](#s14)
15. [Migrations](#s15)
16. [Seed data per tenant](#s16)
17. [Foreign key matrix](#s17)
18. [Complete index catalogue](#s18)
19. [Cross-references to Doc 01](#s19)
20. [Open Questions](#s20)
21. [Glossary of data terms](#s21)

## 1. Purpose and scope

**What this document covers:** the complete data model — schemas, tables, columns, types, constraints, indexes, sequences, append-only enforcement, seed data, and the migration rules that keep multi-tenant deploys safe.

**What it does not cover:** behaviour and business workflows (Doc 03, Doc 05), API shapes (Doc 03), UI (Doc 07), and deployment (Doc 10). Where a decision here constrains those documents, the constraint is stated as a rule they inherit.

**How to use it as ground truth:** a table, column, status value, or index exists only if it is defined here. Additions beyond Doc 01 were marked **Proposed** at the table spec and listed in §20; as of v1.3 every one of them is accepted (§20), so no spec in this document carries a Proposed mark. Doc 01 references are cited by section throughout (for example, Doc 01 §8.5 step 3).

## 2. Conventions

| Area | Rule |
| --- | --- |
| Naming | snake\_case. Tables singular (`patient`, `invoice`) — this matches every table spec, diagram and migration example in this document; columns singular (`patient_id`). Django models use `Meta.db_table` to get these short names instead of the `{app}_{model}` default. |
| Primary key | `id uuid PRIMARY KEY DEFAULT gen_random_uuid()` on every table. `gen_random_uuid()` is built into PostgreSQL 13 and later, so no extension is needed for it. |
| Timestamps | `timestamptz` everywhere, stored UTC, rendered in `Asia/Karachi` at the API layer. `created_at timestamptz NOT NULL DEFAULT now()` on every table; `updated_at` on mutable tables only, set by the `set_updated_at` trigger. **Append-only tables have only `created_at` — never an `updated_at`.** |
| Money & percent | Money is `numeric(12,2)`; percentages are `numeric(5,2)`; other quantities declare their precision. **No bare `numeric`, no float, ever** (Doc 01 ADR-010). Python `Decimal`; strings on the wire. |
| Enums | Django `TextChoices` in code — never Postgres `ENUM` types. A database `CHECK` constraint is added only on the highest-risk status columns: `invoice.status`, `sample.status`, `result.status`, `settlement.status`, `payment.method`, `payment.kind`. Every other status is application-enforced only and marked as such in its spec. |
| Foreign keys | Column named `{referred_table_singular}_id`. `ON DELETE RESTRICT (Django PROTECT)` on financial and clinical facts; `CASCADE` only for pure join tables (`panel_test`, `staff_branch`) and token rows owned by a user. No foreign key ever crosses the public / tenant boundary. |
| Soft delete | `deleted_at timestamptz NULL`, indexed where set, only on tables where recovery matters (named per spec, with a reason). Never on financial, audit, or clinical fact tables. Never cascaded through FKs. |
| Index naming | `idx_{table}_{columns}`, `uq_{table}_{columns}`, `chk_{table}_{rule}`. |
| Extensions | Only one: `pg_trgm` (patient name / phone search only). `pgcrypto` is **not** installed — `gen_random_uuid()` has been built into PostgreSQL since version 13. Anything else is rejected. |
| JSONB | Only on `audit_log.before_jsonb` / `after_jsonb`, `platform_audit.before_jsonb` / `after_jsonb`, `notification_template.template_context_schema`, and `webhook_delivery.payload_jsonb`. Everything else is columns. |
| Examples | No `SELECT *` in any example in this document set. Column names are always explicit. |

**Deliberately not used:** Postgres RLS (schema isolation is enough), partitioning, materialized views, and sharding. Volumes are small (Doc 01 §5: up to ~50,000 patient rows per tenant); none of these earns its complexity in v1.

## 3. Schema layout

LabFlow uses `django-tenants`, schema-per-tenant (Doc 01 ADR-003). The `public` schema holds the platform registry. Every tenant gets its own schema, `tenant_<slug>`, holding everything else.

| Schema | Tables |
| --- | --- |
| `public` | `tenant`, `domain`, `plan`, `subscription`, `platform_user`, `platform_audit`, `whatsapp_number` |
| `tenant_<slug>` (one per lab) | All tables in §5: branch, staff, patient, catalogue, billing, sample, result, report, referral partner and revenue share, notification, webhook, audit, tenant settings, WhatsApp. |

- **Allocation and switching:** django-tenants creates the schema at provisioning (Doc 01 §8.5), sets `search_path` from the request host via `TenantMainMiddleware`, and runs tenant migrations per schema at deploy (Doc 01 §8.6). Celery workers enter `tenant_context(tenant_slug)` explicitly; a missing context raises an error.
- **Tenancy rule:** tenant tables **never** carry a `tenant_id` column. Isolation is the schema itself. CI fails if a tenant-app model defines `tenant` or `tenant_id` (Doc 01 §8).
- **Users:** `platform_user` lives only in `public`; `staff_user` lives only in each tenant schema. **No foreign key ever crosses the public / tenant boundary** — a tenant row that needs to name a platform actor stores the UUID as a plain column, not an FK.
- **Sequences:** sequences live per schema (one set per tenant). Accession and MRN sequences are defined in §9.
- **No shared mutable tables:** there are no cross-schema foreign keys and no table is written by two schemas.

## 4. Public-schema tables

The public schema is the platform registry: which labs exist, where they resolve, what plan they are on, and who runs the platform. It contains no patient data.

**Diagram (visual in the original HTML):** 1 — N · actor\_id (no FK) · plan · id PK · name UK · price numeric(12,2) · max\_branches · is\_active · subscription · id PK · tenant\_id FK · plan\_id FK · status · starts\_at · ends\_at · tenant · id PK · slug UK · name · schema\_name UK · status · plan via subscription (see §4.1) · domain · id PK · tenant\_id FK · domain UK · is\_primary · platform\_user · id PK · email UK · password\_hash · totp\_enabled · is\_active · platform\_audit (append-only) · id PK · actor\_id · action · entity\_type · before\_jsonb · after\_jsonb · at

Figure 4.1 — Public schema ERD. Plan is resolved through the active subscription; it is never stored on `tenant`. Provisioning is an audit event, not a foreign key — there is deliberately no `platform_user → tenant` FK.

```
erDiagram
    PLAN ||--o{ SUBSCRIPTION : "subscribed via"
    TENANT ||--o{ SUBSCRIPTION : "has"
    TENANT ||--o{ DOMAIN : "resolves at"
    TENANT {
        uuid id PK
        string slug UK
        string name
        string schema_name UK
        string status "provisioning | active | suspended | deleted"
        string plan_via "resolved through SUBSCRIPTION"
        timestamp created_at
        timestamp updated_at
    }
    DOMAIN {
        uuid id PK
        uuid tenant_id FK
        string domain UK
        boolean is_primary
    }
    PLAN {
        uuid id PK
        string name UK
        numeric price "numeric(12,2), PKR / month"
        int max_branches "nullable = unlimited"
        boolean is_active
    }
    SUBSCRIPTION {
        uuid id PK
        uuid tenant_id FK
        uuid plan_id FK
        string status "active | past_due | cancelled | expired"
        timestamp starts_at
        timestamp ends_at "nullable"
    }
    PLATFORM_USER {
        uuid id PK
        string email UK
        string password_hash "argon2"
        boolean totp_enabled
        boolean is_active
    }
    PLATFORM_AUDIT {
        uuid id PK
        uuid actor_id "nullable, no FK"
        string action
        string entity_type
        uuid entity_id
        jsonb before_jsonb
        jsonb after_jsonb
        inet ip
        string user_agent
        timestamp at
    }
```

Mermaid source for Figure 4.1 — the rendered diagram above is the same model. Types stay Mermaid-safe: precision lives in the comment string, never in the type slot.

### 4.1 Public table specifications

#### `tenant`

**Purpose:** one row per lab or lab chain on the platform. **Doc 01 ref:** §8 multi-tenancy, §9 public ERD.

| Column | Type | Constraints | Notes |
| --- | --- | --- | --- |
| id | uuid | PK, DEFAULT gen\_random\_uuid() |  |
| slug | text | NOT NULL, UNIQUE (`uq_tenant_slug`) | Subdomain and schema suffix: `tenant_<slug>` |
| name | text | NOT NULL | Display name of the lab |
| schema\_name | text | NOT NULL, UNIQUE | Postgres schema, set at provisioning |
| status | text | NOT NULL, DEFAULT 'provisioning' | Application-enforced only |
| created\_at / updated\_at | timestamptz | NOT NULL, DEFAULT now() | updated\_at via `set_updated_at` trigger |

**Statuses:** `provisioning | active | suspended | deleted` — application-enforced only. **Append-only:** no. **Soft delete:** no — `status = deleted` is the terminal state; the schema is dropped by an ops procedure, not a cascade. **Plan:** not a column. The current plan is resolved through the active `subscription` row, so nobody hunts for a `tenant.plan_id` that does not exist. **Referenced by:** `domain.tenant_id`, `subscription.tenant_id`.

#### `domain`

**Purpose:** hostnames that resolve to a tenant; the Caddy on-demand TLS ask endpoint answers from this table. **Doc 01 ref:** §8 resolution and TLS.

| Column | Type | Constraints | Notes |
| --- | --- | --- | --- |
| id | uuid | PK, DEFAULT gen\_random\_uuid() |  |
| tenant\_id | uuid | NOT NULL, FK → tenant(id) ON DELETE CASCADE | A domain has no meaning without its tenant |
| domain | text | NOT NULL, UNIQUE (`uq_domain_domain`) | e.g. `citylab.labflow.app` |
| is\_primary | boolean | NOT NULL, DEFAULT false |  |
| created\_at / updated\_at | timestamptz | NOT NULL, DEFAULT now() |  |

**Append-only:** no. **Soft delete:** no. **Indexes:** `uq_domain_domain`, `idx_domain_tenant_id`.

#### `plan`

**Purpose:** a platform pricing tier a tenant subscribes to. **Doc 01 ref:** §7 module map (tenants, platform\_admin).

| Column | Type | Constraints | Notes |
| --- | --- | --- | --- |
| id | uuid | PK, DEFAULT gen\_random\_uuid() |  |
| name | text | NOT NULL, UNIQUE |  |
| price | numeric(12,2) | NOT NULL, CHECK price >= 0 | PKR per month |
| max\_branches | int | NULL | NULL means unlimited; justified — a hard cap is a plan choice, not a schema rule |
| is\_active | boolean | NOT NULL, DEFAULT true | Retired plans stay for existing subscriptions |
| created\_at / updated\_at | timestamptz | NOT NULL, DEFAULT now() |  |

**Append-only:** no. **Soft delete:** no — retire via `is_active`. **Referenced by:** `subscription.plan_id`.

#### `subscription`

**Purpose:** a tenant's enrolment on a plan for a period. **Doc 01 ref:** §8, §9 public ERD.

| Column | Type | Constraints | Notes |
| --- | --- | --- | --- |
| id | uuid | PK, DEFAULT gen\_random\_uuid() |  |
| tenant\_id | uuid | NOT NULL, FK → tenant(id) ON DELETE RESTRICT (Django PROTECT) | Billing history is a platform fact |
| plan\_id | uuid | NOT NULL, FK → plan(id) ON DELETE RESTRICT (Django PROTECT) |  |
| status | text | NOT NULL, DEFAULT 'active' | Application-enforced only |
| starts\_at | timestamptz | NOT NULL |  |
| ends\_at | timestamptz | NULL, CHECK ends\_at > starts\_at | NULL while open-ended |
| created\_at / updated\_at | timestamptz | NOT NULL, DEFAULT now() |  |

**Statuses:** `active | past_due | cancelled | expired` — application-enforced only. **Append-only:** no. **Soft delete:** no. **Indexes:** `idx_subscription_tenant_id`, `idx_subscription_plan_id`, and `uq_subscription_one_active_per_tenant` — a **partial unique index** on `tenant_id` WHERE `status = 'active'`: a tenant can have only one active subscription at a time; past\_due, cancelled and expired rows never block a new active row.

#### `platform_user`

**Purpose:** Super Admin accounts. Lives only in `public`; never sees tenant patient data (Doc 01 §4). **Doc 01 ref:** §4 roles, §7.

| Column | Type | Constraints | Notes |
| --- | --- | --- | --- |
| id | uuid | PK, DEFAULT gen\_random\_uuid() |  |
| email | text | NOT NULL, UNIQUE | Login identifier |
| password\_hash | text | NOT NULL | argon2 |
| totp\_secret\_encrypted | text | NULL | NULL until 2FA enrolment; encrypted at rest with a key held in the server environment, never in the database (§14) |
| totp\_backup\_codes\_hash | text[] | NULL | argon2 hashes; array stored as a column type in Postgres — in ERDs the array-ness lives in this note, never in a Mermaid type slot |
| totp\_enabled | boolean | NOT NULL, DEFAULT false | TOTP required for Super Admin (Doc 01 §14) |
| is\_active | boolean | NOT NULL, DEFAULT true |  |
| created\_at / updated\_at | timestamptz | NOT NULL, DEFAULT now() |  |

**Append-only:** no. **Soft delete:** no — deactivate via `is_active`.

#### `platform_audit`

**Purpose:** append-only record of Super Admin actions (tenant created, suspended, plan changed). **Doc 01 ref:** §7, §14 audit.

| Column | Type | Constraints | Notes |
| --- | --- | --- | --- |
| id | uuid | PK, DEFAULT gen\_random\_uuid() |  |
| actor\_id | uuid | NULL, no FK | Plain UUID of the platform\_user; NULL for system events. No FK so audit rows survive user removal |
| action | text | NOT NULL | e.g. `tenant.suspended` |
| entity\_type / entity\_id | text / uuid | NOT NULL | Polymorphic by convention, no FK |
| before\_jsonb / after\_jsonb | jsonb | NULL | Changed fields only (§13) |
| ip | inet | NULL |  |
| user\_agent | text | NULL |  |
| at | timestamptz | NOT NULL, DEFAULT now() | The table's only timestamp — it is `created_at` by another name |

**Append-only:** **yes** — `REVOKE UPDATE, DELETE ON platform_audit FROM labflow_app;` (§6). **Soft delete:** no. **Indexes:** `idx_platform_audit_at`, `idx_platform_audit_entity_type_entity_id`.

#### `whatsapp_number`

**Purpose:** which lab a WhatsApp business number belongs to. Meta posts every lab's messages to one URL and this row picks the tenant. Written only by the platform operator (`manage.py configure_whatsapp`). **Columns:** `id` uuid PK · `phone_number_id` text NOT NULL · `tenant_id` uuid NOT NULL FK → tenant(id) CASCADE · `created_at / updated_at`. **Constraints:** `uq_whatsapp_number_phone_number_id` (two labs can never share a number), `uq_whatsapp_number_tenant_id` (one number per lab). **Append-only:** no. **Soft delete:** no. It holds no message and no patient data (TP-4).

## 5. Tenant-schema tables

Every table below exists once per tenant schema, identical in shape, isolated by the schema itself. Tables are ordered by dependency so the schema can be built top-down. Every table traces to Doc 01 §7 (module map) or §9 (tenant ERD); additions beyond Doc 01 carry their reason at the spec and are recorded as accepted in §20.

**Diagram (visual in the original HTML):** 1 — N · catalogue · priced by · branch · id PK · code UK · name · is\_collection\_centre · deleted\_at (soft) · staff\_user · id PK · email UK · role · home branch nullable · tenant-wide roles (§5.1) · patient · id PK · mrn UK · name · phone · sex · date\_of\_birth · branch\_id FK · test / panel / test\_price · test: code UK · name · panel via panel\_test · test\_price: numeric(12,2) per branch · invoice · id PK · patient\_id FK · branch\_id FK · status · total · discount\_amount numeric(12,2) · invoice\_item · invoice\_id FK · test\_id / panel\_id · unit\_price numeric(12,2) · qty · payment (append-only) · invoice\_id FK · method · amount · kind payment|refund · amount always positive · reference\_range · test\_id FK · sex · age (days) · low · high · critical

Figure 5.1 — Tenant ERD A: people, catalogue and billing. A branch has many staff and patients; staff branch assignment is many-to-many via `staff_branch` (§5.1), and tenant-wide roles (Lab Owner, Pathologist) carry no branch. An invoice belongs to one patient and one branch, has many items, and is settled by append-only payments.

**Diagram (visual in the original HTML):** 1 — N · 1 — N events · approved via · 1 — 0..1 (v1, per sample) · 1 — N versions · sample · id PK · accession\_id UK · invoice\_id FK · branch\_id FK · status · sample\_event (append-only) · sample\_id FK · event · actor\_id · COLLECTED · RECEIVED · READY … · result · sample\_id FK · test\_id FK · value · status · entered\_by FK · result\_approval · result\_id FK · pathologist\_id FK · decision · signed\_at · critical\_notification · result\_id FK · recorded\_by FK · notified\_name · notified\_at · read\_back · sample\_transfer · sample\_id FK · from\_branch · to\_branch · status · dispatched\_at · received\_at · report · id PK · sample\_id FK (0..1 current) · status: draft | final | amended | void · report\_version (append-only) · report\_id FK · version · pdf\_key UK · reports/{report\_id}/{version}.pdf · report\_delivery / access\_token · channel · status · whatsapp\_url · token\_hash UK (argon2) · 7-day TTL

Figure 5.2 — Tenant ERD B: the clinical chain. One report per sample in v1 (§11); corrections are new `report_version` rows, never edits. `sample_test` (§5.5) links each sample to its ordered invoice items and component tests — pending results are its rows with no approved result. A result flagged `critical` carries an append-only `critical_notification` record (§5.6).

**Diagram (visual in the original HTML):** 1 — N rules · 1 entry per payment (UQ) · grouped monthly · 1 — N lines · statement PDF · referral\_partner · id PK · name · phone · email · record only — no login in v1 · revenue\_share\_rule · partner\_id FK · percent numeric(5,2) · effective\_from / effective\_to · share\_ledger\_entry (append-only) · payment\_id UQ · partner\_id FK · amount numeric(12,2) · percent · period · settlement · partner\_id FK · period YYYY-MM (partial UQ) · status · total numeric(12,2) · statement\_pdf\_key · settlement\_line · settlement\_id FK · ledger\_entry\_id UQ · amount numeric(12,2) · notification / webhook / audit · notification: status, next\_attempt\_at · audit\_log: append-only, REVOKE

Figure 5.3 — Tenant ERD C: revenue share and cross-cutting tables. One ledger entry per payment is the idempotency guarantee (§12). The ledger is fully append-only (UPDATE and DELETE revoked, §6): it has no status or settlement column — status is derived from `settlement_line` → `settlement.status`. The settlement unique rule is partial (`WHERE status <> 'CANCELLED'`), so a cancelled settlement never blocks its re-draft.

```
erDiagram
    BRANCH ||--o{ STAFF_USER : "employs"
    STAFF_USER ||--o{ STAFF_BRANCH : "assigned via"
    BRANCH ||--o{ STAFF_BRANCH : "staffed via"
    BRANCH ||--o{ PATIENT : "registers"
    BRANCH ||--o{ INVOICE : "bills at"
    PATIENT ||--o{ INVOICE : "is billed"
    INVOICE ||--o{ INVOICE_ITEM : "contains"
    INVOICE ||--o{ PAYMENT : "settled by"
    INVOICE ||--o{ SAMPLE : "produces"
    TEST ||--o{ PANEL_TEST : "in panels"
    PANEL ||--o{ PANEL_TEST : "contains tests"
    TEST ||--o{ TEST_PRICE : "priced"
    TEST ||--o{ REFERENCE_RANGE : "ranged by"
    SAMPLE ||--o{ SAMPLE_EVENT : "tracked by"
    SAMPLE ||--o{ SAMPLE_TEST : "expects results for"
    INVOICE_ITEM ||--o{ SAMPLE_TEST : "ordered as"
    TEST ||--o{ SAMPLE_TEST : "expected on"
    SAMPLE ||--o{ RESULT : "measured by"
    RESULT ||--o{ RESULT_APPROVAL : "approved by"
    RESULT ||--o{ CRITICAL_NOTIFICATION : "notified via"
    SAMPLE ||--o| REPORT : "reported in (per sample, v1)"
    REPORT ||--o{ REPORT_VERSION : "versioned as"
    REPORT ||--o{ REPORT_DELIVERY : "delivered via"
    REPORT ||--o{ REPORT_ACCESS_TOKEN : "opened by"
    REFERRAL_PARTNER ||--o{ REVENUE_SHARE_RULE : "shared under"
    PAYMENT ||--|| SHARE_LEDGER_ENTRY : "generates (unique)"
    REFERRAL_PARTNER ||--o{ SHARE_LEDGER_ENTRY : "earns"
    REFERRAL_PARTNER ||--o{ SETTLEMENT : "settled in"
    SETTLEMENT ||--o{ SETTLEMENT_LINE : "itemises"
    SHARE_LEDGER_ENTRY ||--o| SETTLEMENT_LINE : "included as"
    STAFF_BRANCH {
        uuid staff_user_id FK "composite PK"
        uuid branch_id FK "composite PK"
        boolean is_primary
    }
    SAMPLE_TEST {
        uuid id PK
        uuid sample_id FK
        uuid invoice_item_id FK
        uuid test_id FK "unique with sample_id"
    }
    BRANCH {
        uuid id PK
        string code UK
        string name
        boolean is_collection_centre
        timestamp deleted_at "nullable, soft delete"
    }
    STAFF_USER {
        uuid id PK
        uuid branch_id FK "nullable home branch; NULL = tenant-wide"
        string role "owner | manager | reception | technician | pathologist"
        string email UK
        string password_hash "argon2"
        boolean totp_enabled
        string totp_secret_encrypted "nullable, encrypted at rest"
        string totp_backup_codes_hash "array; nullable; argon2 hashes"
    }
    PATIENT {
        uuid id PK
        uuid branch_id FK
        string mrn UK
        string name
        string phone
        string sex "M | F"
        date date_of_birth "nullable"
        timestamp deleted_at "nullable, soft delete"
    }
    INVOICE {
        uuid id PK
        uuid patient_id FK
        uuid branch_id FK
        uuid referral_partner_id FK "nullable"
        string status "unpaid | partial | paid | refunded | cancelled, CHECK"
        numeric total "numeric(12,2)"
        numeric discount_amount "numeric(12,2), default 0"
        string discount_reason "nullable"
        string idempotency_key UK "nullable"
    }
    PAYMENT {
        uuid id PK
        uuid invoice_id FK
        string kind "payment | refund, CHECK"
        string method "cash | card | bank_transfer | easypaisa | jazzcash | other, CHECK"
        numeric amount "numeric(12,2), always positive; kind supplies the sign"
        string idempotency_key UK "nullable"
        timestamp created_at "append-only, no updated_at"
    }
    SAMPLE {
        uuid id PK
        uuid invoice_id FK
        uuid branch_id FK
        string accession_id UK
        string status "collected | received | in_process | ready | rejected | cancelled, CHECK"
        timestamp collected_at
    }
    RESULT {
        uuid id PK
        uuid sample_id FK
        uuid test_id FK
        string value
        string flag "low | normal | high | critical, nullable"
        string status "entered | approved | rejected | amended | withdrawn, CHECK"
        uuid entered_by FK
    }
    CRITICAL_NOTIFICATION {
        uuid id PK
        uuid result_id FK
        string notified_name
        timestamp notified_at
        boolean read_back
        uuid recorded_by FK
        timestamp created_at "append-only, no updated_at"
    }
    REPORT {
        uuid id PK
        uuid sample_id FK
        string status "draft | final | amended | void"
        int current_version
    }
    SHARE_LEDGER_ENTRY {
        uuid id PK
        uuid payment_id FK "unique, idempotency"
        uuid referral_partner_id FK
        numeric amount "numeric(12,2)"
        numeric percent_applied "numeric(5,2)"
        string period "YYYY-MM of the payment"
        timestamp created_at "append-only, no updated_at; status derived from SETTLEMENT_LINE"
    }
    SETTLEMENT {
        uuid id PK
        uuid referral_partner_id FK
        string period "YYYY-MM, partial-unique with partner WHERE status is not CANCELLED"
        string status "DRAFT | APPROVED | SENT | PAID | CANCELLED, CHECK"
        numeric total "numeric(12,2)"
        string statement_pdf_key "nullable"
    }
```

Mermaid source for Figures 5.1–5.3 (core entities; the remaining tenant tables are specified in §5.1–§5.12 below). Mermaid-safe types only: no array notation and no `numeric(a,b)` in a type slot — precision is in the comment string.

### 5.1 Branch, staff, 2FA

#### `branch`

**Purpose:** a lab branch or collection centre inside the tenant. **Doc 01 ref:** §4, §7, §9. **Columns:** `id` uuid PK · `code` text NOT NULL UNIQUE (3-char, used in MRNs, §9) · `name` text NOT NULL · `address` text NULL · `phone` text NULL · `is_collection_centre` boolean NOT NULL DEFAULT false · `result_entry_enabled` boolean NOT NULL DEFAULT false (A-8, §20 — the switch that lets the owner enable result entry at a collection centre, Doc 03 OQ-27; result entry stays off until the owner turns it on) · `created_at / updated_at`. **Append-only:** no. **Soft delete:** **yes** — `deleted_at`, because invoices and samples keep FKs to a closed branch and the row must stay recoverable. **Indexes:** `uq_branch_code`, `idx_branch_deleted_at`. **Referenced by:** staff\_user, staff\_branch, patient, test\_price, invoice, sample, sample\_transfer.

#### `staff_user`

**Purpose:** staff accounts inside this tenant only. **Doc 01 ref:** §4 roles, §9 (auth fields added by the Doc 01 fix list), §13/§14 in Doc 01. **Columns:** `id` uuid PK · `branch_id` uuid NULL FK → branch(id) RESTRICT (Django PROTECT) (home branch; NULL = tenant-wide — the Lab Owner and Pathologist work across the whole tenant, Doc 01 §4, and are not pinned to a single branch; branch assignments live in `staff_branch` below) · `role` text NOT NULL · `email` text NOT NULL UNIQUE per tenant (`uq_staff_user_email`) · `password_hash` text NOT NULL (argon2) · `totp_secret_encrypted` text NULL (NULL until enrolment; encrypted with the environment-held key in §14) · `totp_backup_codes_hash` text[] NULL (argon2 hashes, §14 decision: fields on staff\_user in v1, a `totp_device` table is the v2 path — not created now) · `totp_enabled` boolean NOT NULL DEFAULT false · `is_active` boolean NOT NULL DEFAULT true · `created_at / updated_at`. **Statuses:** role `owner | manager | reception | technician | pathologist` — application-enforced only. **Append-only:** no. **Soft delete:** no — deactivate via `is_active` so audit actors stay resolvable.

#### `staff_branch`

**Purpose:** the branches a staff member is assigned to — the many-to-many link that replaces the old single-branch rule. **Accepted (OQ-24, §20):** Doc 01 §4 has the Lab Owner and Pathologist working across the whole tenant, which a single NOT NULL `branch_id` cannot express. **Columns:** `staff_user_id` uuid NOT NULL FK → staff\_user(id) CASCADE · `branch_id` uuid NOT NULL FK → branch(id) CASCADE · `is_primary` boolean NOT NULL DEFAULT false · `created_at` only. Composite PK `(staff_user_id, branch_id)` (`uq_staff_branch_staff_user_id_branch_id`). **Rules:** branch-scoped roles (manager, reception, technician) need at least one row — application-enforced. Tenant-wide roles (owner, pathologist) may have **no** rows and a NULL home branch, which means access to every branch in the tenant. **Append-only:** no. **Soft delete:** no — removing an assignment deletes the join row only.

### 5.2 Patients

#### `patient`

**Purpose:** a person registered for testing at this lab. **Doc 01 ref:** §7, §9, §12 Flow A. **Columns:** `id` uuid PK · `branch_id` uuid NOT NULL FK → branch(id) RESTRICT (Django PROTECT) (registering branch) · `mrn` text NOT NULL UNIQUE per tenant (`uq_patient_mrn`, format §9) · `name` text NOT NULL · `phone` text NOT NULL · `sex` text NOT NULL (`M | F`, application-enforced; drives reference-range selection §10) · `date_of_birth` date NULL (not always known at a collection centre) · `created_at / updated_at`. **Append-only:** no. **Soft delete:** **yes** — `deleted_at`, because a mistaken duplicate registration must be reversible without touching clinical facts. **Indexes:** `uq_patient_mrn`, `idx_patient_branch_id`, `idx_patient_name_trgm` (gin, `name gin_trgm_ops`), `idx_patient_phone_trgm` (gin, `phone gin_trgm_ops`), `idx_patient_deleted_at`.

#### `patient_contact`

**Purpose:** additional contact channels (email, alternate phone, WhatsApp number) without widening `patient`. **Accepted (OQ-24, §20):** report delivery needs an email distinct from the primary phone (Doc 01 §12 Flow B). **Columns:** `id` uuid PK · `patient_id` uuid NOT NULL FK → patient(id) RESTRICT (Django PROTECT) · `kind` text NOT NULL (`email | phone | whatsapp`, application-enforced) · `value` text NOT NULL · `is_primary` boolean NOT NULL DEFAULT false · `created_at / updated_at`. **Append-only:** no. **Soft delete:** no.

#### `patient_consent`

**Purpose:** record of consent for report delivery by email / WhatsApp link. **Accepted (OQ-24, §20):** patient data is treated as sensitive (Doc 01 §5); a consent record is the evidence. **Columns:** `id` uuid PK · `patient_id` uuid NOT NULL FK → patient(id) RESTRICT (Django PROTECT) · `channel` text NOT NULL · `granted_at` timestamptz NOT NULL · `granted_by` uuid NULL FK → staff\_user(id) RESTRICT (Django PROTECT) · `revoked_at` timestamptz NULL · `created_at` only. **Append-only:** no (revocation is a timestamp update, not a fact rewrite). **Soft delete:** no.

### 5.3 Catalogue

#### `test`

**Purpose:** one orderable laboratory test. **Doc 01 ref:** §7 catalog, §8.5 starter catalogue. **Columns:** `id` uuid PK · `code` text NOT NULL UNIQUE · `name` text NOT NULL · `category` text NULL · `unit` text NULL (default reporting unit; ranges carry their own, §10) · `is_active` boolean NOT NULL DEFAULT true · `created_at / updated_at`. **Append-only:** no. **Soft delete:** no — retire via `is_active`; results keep FKs.

#### `panel` · `panel_test`

**Purpose:** a panel is a named group of tests (e.g. LFT); `panel_test` is the pure join. **Doc 01 ref:** §9, §23 glossary. **Columns:** panel — `id`, `code` UNIQUE, `name`, `is_active`, timestamps. panel\_test — `panel_id` FK → panel(id) CASCADE, `test_id` FK → test(id) CASCADE, composite PK `(panel_id, test_id)`. **Append-only:** no. **Soft delete:** no. CASCADE is permitted here only because panel\_test is a pure join table (§2).

#### `test_price`

**Purpose:** the price of a test or panel at a branch, effective-dated. **Accepted (OQ-24, §20):** Doc 01 §7 gives the catalog module pricing and §4 gives the Lab Owner pricing control, but no price table appears in Doc 01 §9. **Columns:** `id` uuid PK · `branch_id` uuid NULL FK → branch(id) RESTRICT (Django PROTECT) (NULL = tenant-wide price) · `test_id` uuid NULL FK → test(id) RESTRICT (Django PROTECT) · `panel_id` uuid NULL FK → panel(id) RESTRICT (Django PROTECT) · `price` numeric(12,2) NOT NULL CHECK price >= 0 · `effective_from` timestamptz NOT NULL · `effective_to` timestamptz NULL · `created_at / updated_at`. CHECK: exactly one of `test_id`, `panel_id` is set. **Append-only:** no — a price change closes one row (`effective_to`) and opens another, so history is preserved without edits to amounts already billed (invoice items snapshot the price, §5.4).

#### `reference_range`

**Purpose:** normal range for a test by sex and age band. Full decision in §10. **Columns:** `id` uuid PK · `test_id` uuid NOT NULL FK → test(id) RESTRICT (Django PROTECT) · `sex` text NOT NULL (`M | F | B` = both, application-enforced) · `age_min_days` int NOT NULL CHECK >= 0 · `age_max_days` int NULL (NULL = no upper bound) · `low` numeric(10,3) NULL · `high` numeric(10,3) NULL · `critical_low` numeric(10,3) NULL · `critical_high` numeric(10,3) NULL · `unit` text NOT NULL · `effective_from` date NOT NULL · `effective_to` date NULL · `created_at / updated_at`. CHECKs: `low IS NULL OR high IS NULL OR low <= high`; `critical_low IS NULL OR critical_high IS NULL OR critical_low <= critical_high`; `age_max_days IS NULL OR age_max_days >= age_min_days`. Age is stored in days so newborn and infant bands work; the critical bounds are the A-1 columns (§20) — a value outside them flags `critical` (§10). **Append-only:** no. **Soft delete:** no — supersede via `effective_to`.

### 5.4 Billing

#### `invoice`

**Purpose:** a bill for one patient at one branch. **Doc 01 ref:** §12 Flow A, §12 Flow C (revenue basis). **Columns:** `id` uuid PK · `patient_id` uuid NOT NULL FK → patient(id) RESTRICT (Django PROTECT) · `branch_id` uuid NOT NULL FK → branch(id) RESTRICT (Django PROTECT) · `referral_partner_id` uuid NULL FK → referral\_partner(id) RESTRICT (Django PROTECT) (NULL = walk-in; justified in §12) · `status` text NOT NULL DEFAULT 'unpaid', **CHECK** · `subtotal` numeric(12,2) NOT NULL DEFAULT 0 · `discount_amount` numeric(12,2) NOT NULL DEFAULT 0 · `discount_reason` text NULL (required by the application when discount\_amount > 0) · `total` numeric(12,2) NOT NULL DEFAULT 0, CHECK total = subtotal − discount\_amount is application-maintained and CHECK total >= 0 · `idempotency_key` text NULL UNIQUE (`uq_invoice_idempotency_key`, partial — §7) · `created_at / updated_at`. **Statuses:** `unpaid | partial | paid | refunded | cancelled` — **CHECK-constrained** (§2). **Append-only:** no. **Soft delete:** no — a wrong invoice is `cancelled`, never deleted. **Referenced by:** invoice\_item, payment, sample.

#### `invoice_item`

**Purpose:** one billed line: a test or a panel at the price charged. **Columns:** `id` uuid PK · `invoice_id` uuid NOT NULL FK → invoice(id) RESTRICT (Django PROTECT) · `test_id` uuid NULL FK → test(id) RESTRICT (Django PROTECT) · `panel_id` uuid NULL FK → panel(id) RESTRICT (Django PROTECT) · `description` text NOT NULL (snapshot of the name at billing time) · `unit_price` numeric(12,2) NOT NULL CHECK >= 0 (snapshot — later price changes never rewrite a bill) · `quantity` int NOT NULL DEFAULT 1 CHECK > 0 · `line_total` numeric(12,2) NOT NULL · `created_at / updated_at`. CHECK: exactly one of `test_id`, `panel_id`. **Append-only:** no. **Soft delete:** no.

#### `payment`

**Purpose:** money received against an invoice — or returned. The revenue-share basis (§12). **Doc 01 ref:** §12 Flows A and C. **Columns:** `id` uuid PK · `invoice_id` uuid NOT NULL FK → invoice(id) RESTRICT (Django PROTECT) · `kind` text NOT NULL DEFAULT 'payment', **CHECK** (`payment | refund`) · `method` text NOT NULL, **CHECK** — the channel the money actually moved by · `amount` numeric(12,2) NOT NULL CHECK amount > 0 (always positive; `kind` supplies the sign in every sum, §12) · `received_by` uuid NULL FK → staff\_user(id) RESTRICT (Django PROTECT) · `reference` text NULL (gateway / bank reference) · `idempotency_key` text NULL UNIQUE (`uq_payment_idempotency_key`, partial) · `created_at` only. **Values:** kind `payment | refund` and method `cash | card | bank_transfer | easypaisa | jazzcash | other` — both **CHECK-constrained**. A refund is a `kind`, not a method: money returned in cash is `kind = refund, method = cash` (OQ-23, resolved in §20). **Append-only:** **yes** — REVOKE in §6. A correction is a new adjustment / refund row, never an edit. **Soft delete:** no (financial fact).

### 5.5 Samples

#### `sample`

**Purpose:** one physical sample, identified by its Code128 accession ID. **Doc 01 ref:** §12 Flow A, §9. **Columns:** `id` uuid PK · `invoice_id` uuid NOT NULL FK → invoice(id) RESTRICT (Django PROTECT) · `branch_id` uuid NOT NULL FK → branch(id) RESTRICT (Django PROTECT) (collecting branch; current location follows transfers) · `accession_id` text NOT NULL UNIQUE (`uq_sample_accession_id`, format §9) · `status` text NOT NULL DEFAULT 'collected', **CHECK** · `collected_at` timestamptz NOT NULL · `collected_by` uuid NULL FK → staff\_user(id) RESTRICT (Django PROTECT) · `rejection_reason_code` text NULL (application-enforced code, set when status = rejected — the A-2 columns, §20) · `rejection_note` text NULL (free-text detail recorded with a rejection) · `created_at / updated_at`. **Statuses:** `collected | received | in_process | ready | rejected | cancelled` — **CHECK-constrained**. **Append-only:** no. **Soft delete:** no — a sample is `cancelled`. **Indexes:** `uq_sample_accession_id`, `idx_sample_branch_id_status` (queue views), FK indexes.

#### `sample_test`

**Purpose:** the link from a sample to the tests that were ordered on it — `sample ↔ invoice_item`, expanded to component tests. Without it nothing can say which results are still pending or when a report is complete. **Accepted (OQ-24, §20):** no table in Doc 01 §9 connects a sample to its ordered tests. **Columns:** `id` uuid PK · `sample_id` uuid NOT NULL FK → sample(id) RESTRICT (Django PROTECT) · `invoice_item_id` uuid NOT NULL FK → invoice\_item(id) RESTRICT (Django PROTECT) · `test_id` uuid NOT NULL FK → test(id) RESTRICT (Django PROTECT) (one row per expected component test: for a panel item, one row per `panel_test` component; for a single-test item, one row) · `created_at` only. UNIQUE `(sample_id, test_id)` (`uq_sample_test_sample_id_test_id`). **Rules:** rows are written in the sample-creation transaction from the invoice items. A `result` is expected exactly when a `sample_test` row exists for (sample, test) — pending results are `sample_test` rows with no approved result, and a report may go final only when none are pending (§11). **Append-only:** no, but rows are never updated by the application; a cancelled order line cancels the sample, not the link. **Soft delete:** no.

#### `sample_event`

**Purpose:** the append-only timeline of everything that happened to a sample. **Columns:** `id` uuid PK · `sample_id` uuid NOT NULL FK → sample(id) RESTRICT (Django PROTECT) · `event` text NOT NULL — **no CHECK**: event names evolve, so this column is application-enforced by design · `actor_id` uuid NULL FK → staff\_user(id) RESTRICT (Django PROTECT) (NULL for system events) · `branch_id` uuid NULL FK → branch(id) RESTRICT (Django PROTECT) · `note` text NULL · `created_at` only. **Statuses:** event `COLLECTED | RECEIVED | IN_PROCESS | REJECTED | TRANSFERRED_IN | TRANSFERRED_OUT | READY | CANCELLED`. **Append-only:** **yes** — REVOKE in §6; a correction is a new event row. **Soft delete:** no.

#### `sample_transfer`

**Purpose:** chain-of-custody record when a sample moves between a collection centre and a processing branch. **Accepted (OQ-24, §20):** Doc 01 §7 names transfers under the samples module but §9 has no transfer table. **Columns:** `id` uuid PK · `sample_id` uuid NOT NULL FK → sample(id) RESTRICT (Django PROTECT) · `from_branch_id` uuid NOT NULL FK → branch(id) RESTRICT (Django PROTECT) · `to_branch_id` uuid NOT NULL FK → branch(id) RESTRICT (Django PROTECT) · `transferred_by` uuid NULL FK → staff\_user(id) RESTRICT (Django PROTECT) · `received_by` uuid NULL FK → staff\_user(id) RESTRICT (Django PROTECT) · `status` text NOT NULL DEFAULT 'open' (`open | received | cancelled | lost`, application-enforced) · `dispatched_at` timestamptz NULL · `received_at` timestamptz NULL · `created_at / updated_at`. The `status` / `dispatched_at` / `received_at` columns are A-9 (§20), accepted from Doc 04: before them, "open" was inferred from `received_by` being NULL and dispatch / receipt times existed only as `sample_event` rows. Each transfer also writes `TRANSFERRED_OUT` / `TRANSFERRED_IN` sample events. **Append-only:** no. **Soft delete:** no.

### 5.6 Results

#### `result`

**Purpose:** one measured value for one test on one sample. **Doc 01 ref:** §12 Flow B. **Columns:** `id` uuid PK · `sample_id` uuid NOT NULL FK → sample(id) RESTRICT (Django PROTECT) · `test_id` uuid NOT NULL FK → test(id) RESTRICT (Django PROTECT) · `value` text NOT NULL (stored as entered; numeric interpretation happens against the reference range, because some results are qualitative) · `unit` text NULL · `flag` text NULL (`low | normal | high | critical`, application-enforced, computed against §10 at entry; `critical` is the A-1 value, §20) · `status` text NOT NULL DEFAULT 'entered', **CHECK** · `entered_by` uuid NOT NULL FK → staff\_user(id) RESTRICT (Django PROTECT) · `created_at / updated_at`. A result is expected exactly when a `sample_test` row (§5.5) exists for (`sample_id`, `test_id`); the application rejects a result with no matching `sample_test` row. **Statuses:** `entered | approved | rejected | amended | withdrawn` — **CHECK-constrained**. **Withdrawn:** a result its author removed before any approval decision. Withdrawal writes **no** `result_approval` row — only an `audit_log` row. **Append-only:** no — but an approved result is never edited in place; an amendment changes status and is audited, and any report already final gains a new `report_version` (§11). **Soft delete:** no (clinical fact).

#### `result_approval`

**Purpose:** the pathologist's sign-off (or rejection) of a result. **Columns:** `id` uuid PK · `result_id` uuid NOT NULL FK → result(id) RESTRICT (Django PROTECT) · `pathologist_id` uuid NOT NULL FK → staff\_user(id) RESTRICT (Django PROTECT) · `decision` text NOT NULL (`approved | rejected`, application-enforced) · `note` text NULL · `range_override` boolean NOT NULL DEFAULT false (true when the pathologist released a result outside its range — the override itself is written to `audit_log`, §10) · `created_at` only. **Append-only:** no by REVOKE, but rows are never updated by the application; a changed decision is a new approval row and a status change on `result`. A withdrawn result has no row here by design — its author removed it before any approval decision, and the withdrawal is recorded only in `audit_log`. **Soft delete:** no.

#### `critical_notification`

**Purpose:** the record that a critical result was notified — who was told, when, and whether the value was read back. Accepted from Doc 03 amendment A-3 (§20). **Columns:** `id` uuid PK · `result_id` uuid NOT NULL FK → result(id) RESTRICT (Django PROTECT) · `notified_name` text NOT NULL · `notified_at` timestamptz NOT NULL · `read_back` boolean NOT NULL DEFAULT false · `recorded_by` uuid NOT NULL FK → staff\_user(id) RESTRICT (Django PROTECT) · `created_at` only. **Append-only:** **yes** — REVOKE in §6; a notification record is never edited or deleted, and a further notification is a new row. **Soft delete:** no. **Indexes:** FK indexes per the §7 pattern (`idx_critical_notification_result_id`, `idx_critical_notification_recorded_by`).

### 5.7 Reports

#### `report`

**Purpose:** the patient-facing report for one sample (v1 grouping, §11). **Doc 01 ref:** §12 Flow B, §9 (`SAMPLE ||--o| REPORT`). **Columns:** `id` uuid PK · `sample_id` uuid NOT NULL FK → sample(id) RESTRICT (Django PROTECT) · `status` text NOT NULL DEFAULT 'draft' (application-enforced only) · `current_version` int NOT NULL DEFAULT 0 · `finalised_at` timestamptz NULL · `created_at / updated_at`. **Statuses:** `draft | final | amended | void`. **Append-only:** no. **Soft delete:** no — a report is `void`, never deleted. Cardinality: a sample has at most one current report in v1; corrections live in `report_version`.

#### `report_version`

**Purpose:** one immutable rendered version of a report (PDF in object storage). **Columns:** `id` uuid PK · `report_id` uuid NOT NULL FK → report(id) RESTRICT (Django PROTECT) · `version` int NOT NULL CHECK > 0 · `pdf_key` text NOT NULL UNIQUE (`reports/{report_id}/{version}.pdf`, §9) · `generated_by` uuid NULL FK → staff\_user(id) RESTRICT (Django PROTECT) · `created_at` only. UNIQUE `(report_id, version)` (`uq_report_version_report_id_version`). **Append-only:** **yes** — REVOKE in §6. A correction is a new row with the next version and `report.status = amended`. **Soft delete:** no.

#### `report_delivery`

**Purpose:** one delivery attempt of a report link to the patient, via n8n, with retry state. **Doc 01 ref:** §12 Flow B, §13 queues. **Columns:** `id` uuid PK · `report_id` uuid NOT NULL FK → report(id) RESTRICT (Django PROTECT) · `channel` text NOT NULL (`email | whatsapp`, application-enforced) · `status` text NOT NULL DEFAULT 'PENDING' (application-enforced only) · `whatsapp_url` text NULL (the click-to-send URL returned in the n8n callback body and stored here — Doc 01 Flow B fix; NULL for email deliveries) · `attempts` int NOT NULL DEFAULT 0 · `next_attempt_at` timestamptz NULL · `last_error` text NULL · `created_at / updated_at`. **Statuses:** `PENDING | SENT | FAILED | BOUNCED | OPENED`. **Append-only:** no — retry state is mutable by design. **Soft delete:** no. **Indexes:** partial `idx_report_delivery_status_next_attempt_at WHERE status IN ('PENDING','FAILED')` — drives the 15-minute retry Beat task.

#### `report_access_token`

**Purpose:** the hashed token behind a patient's signed report link. **Doc 01 ref:** §14 patient report access. **Columns:** `id` uuid PK · `report_id` uuid NOT NULL FK → report(id) RESTRICT (Django PROTECT) · `token_hash` text NOT NULL UNIQUE (`uq_report_access_token_token_hash`, argon2 hash of 32 random bytes, §9) · `expires_at` timestamptz NOT NULL CHECK expires\_at > created\_at (7-day TTL) · `revoked_at` timestamptz NULL (staff can revoke; resend issues a new token) · `last_accessed_at` timestamptz NULL · `created_at / updated_at`. The plain token exists only in the link that is sent; it is never stored. The 7-day access URL is **not** the pre-signed R2 URL — opening the link checks this token, then redirects to a pre-signed storage URL valid ~15 minutes (Doc 01 §14). **Append-only:** no. **Soft delete:** no — revoke via `revoked_at`.

### 5.8 Referral partners and revenue share

#### `referral_partner`

**Purpose:** a referring doctor or facility. Record only — no login in v1; receives a monthly statement PDF. **Doc 01 ref:** §4, §7 partners module (neutral naming, Doc 01 ADR-013). **Columns:** `id` uuid PK · `name` text NOT NULL · `organisation` text NULL · `phone` text NULL · `email` text NULL (statement recipient) · `is_active` boolean NOT NULL DEFAULT true · `created_at / updated_at`. **Append-only:** no. **Soft delete:** **yes** — `deleted_at`, because ledger rows keep FKs to the partner and a merged duplicate must be recoverable. UI labels for this module are tenant-renamable (Doc 01 §7); the table name is not.

#### `revenue_share_rule`

**Purpose:** the percentage a partner earns, effective-dated and resolvable by partner, test category, and branch. **Doc 01 ref:** §12 Flow C (rule resolution), §8.5 step 4 (0% default — applied by rule resolution, not seeded; A-10, §16, §20). **Columns:** `id` uuid PK · `referral_partner_id` uuid NOT NULL FK → referral\_partner(id) RESTRICT (Django PROTECT) · `test_category` text NULL (NULL = all categories) · `branch_id` uuid NULL FK → branch(id) RESTRICT (Django PROTECT) (NULL = all branches) · `percent` numeric(5,2) NOT NULL CHECK percent BETWEEN 0 AND 100 · `effective_from` date NOT NULL · `effective_to` date NULL · `created_at / updated_at`. Resolution picks the most specific matching rule effective on the payment date (specificity order is Doc 05 behaviour; the columns here are what make it possible). If no rule matches, resolution applies 0% — there is no seeded tenant-level rule row, because `referral_partner_id` is NOT NULL and no partner exists at provisioning (A-10, §16, §20). The owner creates the first real rule for each partner. **Append-only:** no — supersede via `effective_to`. **Soft delete:** no.

#### `share_ledger_entry`

**Purpose:** one partner's share of one payment. The revenue-share ledger. **Doc 01 ref:** §12 Flow C; model locked in §12 of this document. **Columns:** `id` uuid PK · `payment_id` uuid NOT NULL FK → payment(id) RESTRICT (Django PROTECT), **UNIQUE** (`uq_share_ledger_entry_payment_id` — one ledger row per payment is the idempotency guarantee) · `referral_partner_id` uuid NOT NULL FK → referral\_partner(id) RESTRICT (Django PROTECT) · `rule_id` uuid NULL FK → revenue\_share\_rule(id) RESTRICT (Django PROTECT) (the rule applied; NULL only for a reversal whose original predates rules) · **no `settlement_id` column** — which settlement (if any) includes this entry is recorded only in `settlement_line` · `amount` numeric(12,2) NOT NULL (negative = compensating / reversal entry) · `percent_applied` numeric(5,2) NOT NULL · `basis_amount` numeric(12,2) NOT NULL (the payment amount the share was computed on) · `period` text NOT NULL (YYYY-MM of the payment) · `created_at` only. **Status: derived, never stored.** An entry with no `settlement_line` on a live settlement is pending; a line on a DRAFT settlement means in-draft; a line on an APPROVED / SENT / PAID settlement means settled. A line on a CANCELLED settlement does not count — the entry is pending again and can be picked up by the re-draft. There is no REVERSED status. **Append-only:** **yes, fully** — UPDATE and DELETE are both revoked (§6); no column on this table ever changes after insert. A refund never edits this row: it creates a new negative entry (§12). **Soft delete:** no (financial fact).

#### `settlement`

**Purpose:** one partner's statement for one calendar month. **Doc 01 ref:** §12 Flow C, §19 OQ-13/OQ-14 (calendar-month settlements, share on paid amount). **Columns:** `id` uuid PK · `referral_partner_id` uuid NOT NULL FK → referral\_partner(id) RESTRICT (Django PROTECT) · `period` text NOT NULL CHECK period ~ '^\d{4}-\d{2}$' · `status` text NOT NULL DEFAULT 'DRAFT', **CHECK** · `total` numeric(12,2) NOT NULL DEFAULT 0 · `statement_pdf_key` text NULL (`settlements/{partner_id}/{period}.pdf`, §9; set by the finalize task before the approved webhook fires) · `approved_by` uuid NULL FK → staff\_user(id) RESTRICT (Django PROTECT) · `approved_at` timestamptz NULL · `created_at / updated_at`. Partial UNIQUE `(referral_partner_id, period) WHERE status <> 'CANCELLED'` (`uq_settlement_partner_id_period` — one *live* settlement per partner per month; a cancelled settlement does not block its replacement, which is what makes the re-draft flow under `settlement_line` possible). **Statuses:** `DRAFT | APPROVED | SENT | PAID | CANCELLED` — **CHECK-constrained**. **Append-only:** no. **Soft delete:** no — a wrong settlement is `CANCELLED`.

#### `settlement_line`

**Purpose:** the itemisation of a settlement: which ledger entries it includes. **Columns:** `id` uuid PK · `settlement_id` uuid NOT NULL FK → settlement(id) RESTRICT (Django PROTECT) · `share_ledger_entry_id` uuid NOT NULL FK → share\_ledger\_entry(id) RESTRICT (Django PROTECT), UNIQUE (an entry appears in exactly one settlement) · `amount` numeric(12,2) NOT NULL (snapshot of the entry amount at drafting) · `created_at` only. **Append-only:** no by REVOKE, but never updated by the application — a re-draft cancels the settlement and creates a new one. **Soft delete:** no.

### 5.9 Notifications

#### `notification_template`

**Purpose:** bilingual (English / Urdu) message templates, seeded per tenant (§16). **Columns:** `id` uuid PK · `key` text NOT NULL (`sample_collected | report_ready | report_link_resend | settlement_ready`) · `locale` text NOT NULL (`en | ur`) · `channel` text NOT NULL (`email | whatsapp`) · `subject` text NULL (email only) · `body` text NOT NULL · `template_context_schema` jsonb NULL (the one sanctioned JSONB outside audit/webhook — names the variables the body may use) · `created_at / updated_at`. UNIQUE `(key, locale, channel)`. **Append-only:** no. **Soft delete:** no.

#### `notification`

**Purpose:** one queued notification to a patient, partner, or staff member, delivered through n8n, with retry state mirroring `report_delivery`. **Columns:** `id` uuid PK · `template_key` text NULL · `recipient_type` text NOT NULL (`patient | partner | staff`, application-enforced) · `recipient_id` uuid NULL (plain UUID, no FK — the recipient table varies by type) · `channel` text NOT NULL · `status` text NOT NULL DEFAULT 'PENDING' (application-enforced only) · `attempts` int NOT NULL DEFAULT 0 · `next_attempt_at` timestamptz NULL · `last_error` text NULL · `idempotency_key` text NULL UNIQUE (partial) · `created_at / updated_at`. **Statuses:** `PENDING | SENT | FAILED`. **Append-only:** no. **Soft delete:** no.

### 5.10 Webhook delivery

#### `webhook_delivery`

**Purpose:** one signed Django → n8n webhook attempt, with dedupe and retry state. **Accepted (OQ-24, §20):** Doc 01 §13 defines the signed-webhook protocol and idempotency keys but no delivery table — this is where exhausted deliveries leave their FAILED row (Doc 01 §14). **Columns:** `id` uuid PK · `event` text NOT NULL · `idempotency_key` text NOT NULL UNIQUE · `payload_jsonb` jsonb NOT NULL (sanctioned JSONB, §2 — the wire payload `{event, tenant_slug, callback_url, idempotency_key, timestamp, data}`; tenant\_slug here is payload data for a task running inside this tenant's schema, **not** a tenant\_id column) · `status` text NOT NULL DEFAULT 'PENDING' (`PENDING | SENT | FAILED`, application-enforced) · `attempts` int NOT NULL DEFAULT 0 · `next_attempt_at` timestamptz NULL · `last_error` text NULL · `created_at / updated_at`. **Indexes:** partial `idx_webhook_delivery_status_next_attempt_at WHERE status IN ('PENDING','FAILED')`. **Append-only:** no. **Soft delete:** no.

### 5.11 Audit and login

#### `audit_log`

**Purpose:** append-only audit of every write touching money, results, reports, or auth, inside this tenant. Full treatment in §13. **Columns:** `id` uuid PK · `actor_id` uuid NULL (plain UUID, no FK — NULL for system events; no FK so audit survives staff removal) · `entity_type` text NOT NULL · `entity_id` uuid NOT NULL · `action` text NOT NULL · `before_jsonb` jsonb NULL · `after_jsonb` jsonb NULL · `ip` inet NULL · `user_agent` text NULL · `at` timestamptz NOT NULL DEFAULT now(). **Append-only:** **yes** — REVOKE in §6. **Soft delete:** no. **Indexes:** `idx_audit_log_at`, `idx_audit_log_entity_type_entity_id`.

#### `login_event`

**Purpose:** staff sign-in attempts (success and failure) for security review. **Doc 01 ref:** §7 accounts (login events). **Columns:** `id` uuid PK · `staff_user_id` uuid NULL FK → staff\_user(id) RESTRICT (Django PROTECT) (NULL when the email matched no account) · `email_attempted` text NOT NULL · `success` boolean NOT NULL · `ip` inet NULL · `user_agent` text NULL · `created_at` only. **Append-only:** no by REVOKE, but never updated or deleted by the application; retention cleanup is a maintenance task (Doc 08). **Soft delete:** no.

#### `password_reset_token` (with `email_verification_token`, same shape)

**Purpose:** hashed, expiring tokens for staff password reset and email verification (§14). **Accepted (OQ-24, §20):** required by the §14 token-storage decision. **Columns:** `id` uuid PK · `staff_user_id` uuid NOT NULL FK → staff\_user(id) CASCADE (a token is meaningless without its user — one of the two sanctioned CASCADEs) · `token_hash` text NOT NULL UNIQUE (argon2) · `purpose` text NOT NULL DEFAULT 'password\_reset', **CHECK** `purpose IN ('password_reset','email_verification','activation')` (`chk_password_reset_token_purpose`) · `expires_at` timestamptz NOT NULL CHECK expires\_at > created\_at · `used_at` timestamptz NULL · `created_at / updated_at`. The `purpose` column is A-14 (revised, §20): one token table serves password reset, email verification, and activation, because the token rules are the same for all three — single-use, expiring, stored hashed (§14). No second token table is created, and the table name is unchanged. **Append-only:** no — rows are DELETEd after 30 days by a Beat maintenance task. **Soft delete:** no.

### 5.12 Tenant settings

#### `tenant_setting`

**Purpose:** per-tenant key/value settings — one row per setting key — for the switches and defaults Doc 04 §10 defines (billing hold, report language, report link validity, branding). **Accepted (A-7, §20):** Doc 03 OQ-33 made billing hold a per-tenant setting, and no settings store existed in this schema. **Columns:** `id` uuid PK · `key` text NOT NULL UNIQUE (`uq_tenant_setting_key`) · `value` text NOT NULL (the setting value, stored as text; the application parses and validates it per key — Doc 04 §10) · `updated_by` uuid NULL FK → staff\_user(id) RESTRICT (Django PROTECT) (NULL for a value set by the system, e.g. at provisioning) · `created_at / updated_at`. **Rules:** only known keys are valid — an unknown key is rejected by the application; a key with no row falls back to the platform default for that key (Doc 04 §10). Setting changes are written to `audit_log`. **Append-only:** no. **Soft delete:** no — resetting a setting deletes its row, and the platform default applies again.

### 5.13 WhatsApp

Added 2026-12-24 for the owner-approved design of 5 Dec 2026 (`docs/WhatsApp-Inbox.md`). Migrations: `whatsapp/0001_initial` (tables), `0002_append_only` (§6), `0003_repair_moved_numbers` (data only: moves a WhatsApp contact still on a phone number the lab later corrected). All six tables live in the tenant schema only and carry no `tenant_id`. Statuses are application-enforced. Every `id` is a uuid PK defaulting to `gen_random_uuid()`; every FK is RESTRICT (Django PROTECT).

**Opt-in is not a new table.** It is `patient_consent` with channel `whatsapp` (§5.2). It is patient-level (owner decision, 24 Dec 2026): changing the patient's phone or WhatsApp number never revokes it, and without it no number receives a report.

#### `whatsapp_setting`

**Purpose:** this lab's WhatsApp connection; one row. **Columns:** `id` · `singleton` boolean NOT NULL DEFAULT true · `phone_number_id` text NULL · `waba_id` text NULL · `display_number` text NOT NULL DEFAULT '' · `is_enabled` boolean NOT NULL DEFAULT false · `timings_en` / `timings_ur` text NOT NULL DEFAULT '' · `created_at / updated_at`. **Constraints:** `uq_whatsapp_setting_singleton`, `chk_whatsapp_setting_singleton` (`singleton = true`). The three connection columns are set by the platform operator, never by the lab.

#### `whatsapp_conversation`

**Purpose:** one chat with one WhatsApp user. **Columns:** `id` · `wa_number` text NULL (canonical digits; NULL when WhatsApp hides it) · `wa_user_id` text NULL (Meta's business-scoped id) · `profile_name` text NOT NULL DEFAULT '' · `patient_id` uuid NULL FK → patient(id) (set only when exactly one patient has the number) · `branch_ids` uuid[] NOT NULL DEFAULT '{}' (branches of every patient with the number; empty = number on no record, visible to every front desk) · `language` text NOT NULL DEFAULT 'en' (`en | ur | roman_ur`) · `bot_paused` boolean NOT NULL DEFAULT false · `taken_over_by` uuid NULL FK → staff\_user(id) · `taken_over_at` timestamptz NULL · `needs_staff` boolean NOT NULL DEFAULT false · `awaiting_since` timestamptz NULL · `unread_count` int NOT NULL DEFAULT 0 · `last_inbound_at` / `last_message_at` timestamptz NULL · `created_at / updated_at`. **Constraints:** partial `uq_whatsapp_conversation_wa_number` and `uq_whatsapp_conversation_wa_user_id` (WHERE NOT NULL), `chk_whatsapp_conversation_has_address` (one of the two is set). **Indexes:** `idx_whatsapp_conversation_last_message_at` (DESC), `idx_whatsapp_conversation_patient_id`, `idx_whatsapp_conversation_taken_over_by`.

#### `whatsapp_template`

**Purpose:** a message template copied from Meta; read-only in LabFlow. **Columns:** `id` · `name` text NOT NULL · `language` text NOT NULL · `body` text NOT NULL · `param_count` int NOT NULL DEFAULT 0 · `is_approved` boolean NOT NULL DEFAULT false · `created_at / updated_at`. **Constraints:** `uq_whatsapp_template_name_language`.

#### `whatsapp_quick_reply`

**Purpose:** a saved answer staff can reuse. **Columns:** `id` · `title` text NOT NULL · `body` text NOT NULL · `language` text NOT NULL DEFAULT 'en' · `sort_order` int NOT NULL DEFAULT 0 · `created_at / updated_at`.

#### `whatsapp_message`

**Purpose:** one message in or out. **Columns:** `id` · `conversation_id` uuid NOT NULL FK → whatsapp\_conversation(id) · `direction` text NOT NULL (`in | out`) · `sender` text NOT NULL (`patient | bot | staff`) · `staff_user_id` uuid NULL FK → staff\_user(id) · `kind` text NOT NULL DEFAULT 'text' (Meta's type name) · `body` text NOT NULL DEFAULT '' (a report link is stored as the placeholder `{{report_link}}`, never the secret link) · `template_id` uuid NULL FK → whatsapp\_template(id) · `template_params` text[] NOT NULL DEFAULT '{}' · `report_id` uuid NULL FK → report(id) · `in_reply_to_id` uuid NULL FK → whatsapp\_message(id) · `intent` text NOT NULL DEFAULT '' · `sender_number` text NOT NULL DEFAULT '' (inbound: the number Meta vouched for on this message) · `provider_message_id` text NULL · `client_key` uuid NULL · `occurred_at` timestamptz NOT NULL · `created_at` only. **Append-only:** **yes** (§6). **Constraints:** partial `uq_whatsapp_message_provider_message_id` (redelivery guard), partial `uq_whatsapp_message_client_key` (double-click guard), `uq_whatsapp_message_bot_in_reply_to` (`in_reply_to_id` WHERE sender = 'bot'). **Indexes:** `idx_whatsapp_message_conversation_id_created_at` (created\_at DESC), `idx_whatsapp_message_staff_user`, `idx_whatsapp_message_template_id`, `idx_whatsapp_message_report_id`.

#### `whatsapp_message_event`

**Purpose:** what happened to an outbound message; delivery progress is a new row, never an edit. **Columns:** `id` · `message_id` uuid NOT NULL FK → whatsapp\_message(id) · `status` text NOT NULL (`sending | sent | delivered | read | failed`) · `provider_message_id` text NULL · `report_delivery_id` uuid NULL FK → report\_delivery(id) · `error_code` / `error_detail` text NOT NULL DEFAULT '' · `created_at` only. **Append-only:** **yes** (§6). **Constraints:** `uq_whatsapp_message_event_message_id_status` (also the send claim: only one worker can insert `sending`). **Indexes:** partial `idx_whatsapp_message_event_provider_message_id` and `idx_whatsapp_message_event_report_delivery_id` (WHERE NOT NULL).

## 6. Append-only enforcement

Eight tenant tables and one public table are append-only: `share_ledger_entry`, `audit_log`, `report_version`, `payment`, `sample_event`, `critical_notification`, `whatsapp_message`, `whatsapp_message_event` (tenant), and `platform_audit` (public). Append-only tables have `created_at` (or `at`) only — never `updated_at`.

```
-- Run in public at provisioning, and repeated in EVERY new tenant schema
-- (Doc 01 §8.5 step 3), and by migration for existing tenants:
REVOKE UPDATE, DELETE ON platform_audit FROM labflow_app;        -- public only
REVOKE UPDATE, DELETE ON payment FROM labflow_app;
REVOKE UPDATE, DELETE ON sample_event FROM labflow_app;
REVOKE UPDATE, DELETE ON report_version FROM labflow_app;
REVOKE UPDATE, DELETE ON critical_notification FROM labflow_app;
REVOKE UPDATE, DELETE ON audit_log FROM labflow_app;
REVOKE UPDATE, DELETE, TRUNCATE ON whatsapp_message FROM labflow_app;        -- plus trigger
REVOKE UPDATE, DELETE, TRUNCATE ON whatsapp_message_event FROM labflow_app;  -- trg_append_only_<table>
REVOKE UPDATE, DELETE ON share_ledger_entry FROM labflow_app;  -- fully immutable: it has no status or settlement column to transition (see §5.8)
```

| Table | How a "change" is modelled |
| --- | --- |
| share\_ledger\_entry | A new negative (compensating) row against the same partner, in the current open period if the original period is closed (§12). Amounts on existing rows never change. |
| payment | A new row with `kind = refund` and the method the money was actually returned by (e.g. cash), never an edit. The amount stays positive; `kind` supplies the sign. |
| report\_version | A new row with the next version number; `report.status` becomes `amended`. |
| sample\_event | A new event row. |
| critical\_notification | Never changed — the record of who was notified, when, and whether the value was read back stands as written; a further notification is a new row. |
| whatsapp\_message | Never changed; a correction is a new message. |
| whatsapp\_message\_event | A new event row with the next status. |
| audit\_log / platform\_audit | A new row. Audit is never corrected in place. |

**No exceptions:** `share_ledger_entry` is fully immutable. It carries no `status` and no `settlement_id`: settlement membership lives only in `settlement_line`, and an entry’s status is derived from that line’s `settlement.status` (§5.8). Nothing on a ledger row ever needs to change, so UPDATE is revoked outright — the earlier status-transition exception (old OQ-22) is gone.

**Rule:** application code never issues UPDATE or DELETE against these tables. If it does, the database rejects it — that rejection is the safety net, not the primary defence.

## 7. Indexes

Every foreign-key column is indexed, no exceptions. Every other index below exists for a named query or constraint — there are no speculative indexes for "possible future queries". The consolidated catalogue is repeated in §18; the two must agree exactly.

| Table | Index | Columns | Type | Partial | Rationale |
| --- | --- | --- | --- | --- | --- |
| tenant | uq\_tenant\_slug | slug | unique btree | — | Subdomain / schema lookup, uniqueness |
| domain | uq\_domain\_domain | domain | unique btree | — | TLS ask endpoint and tenant resolution |
| domain, subscription, and every tenant table | idx\_{table}\_{fk}\_id | each FK column | btree | — | Every FK indexed (§2 rule); names follow the pattern, e.g. `idx_invoice_patient_id`, `idx_sample_invoice_id`, `idx_share_ledger_entry_payment_id`, `idx_critical_notification_result_id` |
| subscription | uq\_subscription\_one\_active\_per\_tenant | tenant\_id | unique btree | WHERE status = 'active' | A tenant can have only one active subscription |
| branch | uq\_branch\_code | code | unique btree | — | Branch code unique per tenant (used in MRNs, §9) |
| branch | idx\_branch\_deleted\_at | deleted\_at | btree | — | Soft-delete filtering (§2) |
| patient | idx\_patient\_deleted\_at | deleted\_at | btree | — | Soft-delete filtering (§2) |
| patient | uq\_patient\_mrn | mrn | unique btree | — | One MRN per patient per tenant |
| patient | idx\_patient\_name\_trgm | name | gin (gin\_trgm\_ops) | — | Fuzzy patient search at reception |
| patient | idx\_patient\_phone\_trgm | phone | gin (gin\_trgm\_ops) | — | Find patient by (partial) phone |
| staff\_user | uq\_staff\_user\_email | email | unique btree | — | Login identifier, unique per tenant |
| sample | uq\_sample\_accession\_id | accession\_id | unique btree | — | Barcode scan lookup |
| sample | idx\_sample\_branch\_id\_status | branch\_id, status | btree | — | Branch work-queue views |
| staff\_branch | uq\_staff\_branch\_staff\_user\_id\_branch\_id | staff\_user\_id, branch\_id | unique btree (composite PK) | — | One assignment row per staff member per branch |
| sample\_test | uq\_sample\_test\_sample\_id\_test\_id | sample\_id, test\_id | unique btree | — | One expected-result row per test per sample — pending-result and report-completeness queries |
| invoice | uq\_invoice\_idempotency\_key | idempotency\_key | unique btree | WHERE idempotency\_key IS NOT NULL | Safe invoice re-submission |
| payment | uq\_payment\_idempotency\_key | idempotency\_key | unique btree | WHERE idempotency\_key IS NOT NULL | No double-charging on retry |
| share\_ledger\_entry | uq\_share\_ledger\_entry\_payment\_id | payment\_id | unique btree | — | One ledger row per payment — idempotency (§12) |
| settlement | uq\_settlement\_partner\_id\_period | referral\_partner\_id, period | unique btree | WHERE status <> 'CANCELLED' | One live settlement per partner per month; a cancelled settlement does not block its re-draft |
| report\_version | uq\_report\_version\_report\_id\_version | report\_id, version | unique btree | — | One PDF per version number |
| report\_access\_token | uq\_report\_access\_token\_token\_hash | token\_hash | unique btree | — | Token lookup on report open |
| report\_delivery | idx\_report\_delivery\_status\_next\_attempt\_at | status, next\_attempt\_at | btree | WHERE status IN ('PENDING','FAILED') | Drives the 15-minute delivery retry |
| webhook\_delivery | idx\_webhook\_delivery\_status\_next\_attempt\_at | status, next\_attempt\_at | btree | WHERE status IN ('PENDING','FAILED') | Drives webhook retry |
| audit\_log | idx\_audit\_log\_at | at | btree | — | Time-range audit queries |
| platform\_audit | idx\_platform\_audit\_at | at | btree | — | Time-range platform audit queries |
| settlement\_line | uq\_settlement\_line\_share\_ledger\_entry\_id | share\_ledger\_entry\_id | unique btree | — | An entry is settled exactly once |
| notification\_template | uq\_notification\_template\_key\_locale\_channel | key, locale, channel | unique btree | — | Idempotent template seeding (§16) |
| webhook\_delivery | uq\_webhook\_delivery\_idempotency\_key | idempotency\_key | unique btree | — | Webhook dedupe (Doc 01 §14) |
| tenant\_setting | uq\_tenant\_setting\_key | key | unique btree | — | One row per setting key per tenant (A-7) |

## 8. Constraints

| Kind | Rule | Where |
| --- | --- | --- |
| CHECK | Money >= 0 | plan.price, test\_price.price, invoice.subtotal / discount\_amount / total, invoice\_item.unit\_price / line\_total |
| CHECK | percent BETWEEN 0 AND 100 | revenue\_share\_rule.percent, share\_ledger\_entry.percent\_applied |
| CHECK | expires\_at > created\_at | report\_access\_token, password\_reset\_token, email\_verification\_token |
| CHECK | purpose IN ('password\_reset','email\_verification','activation') | password\_reset\_token.purpose (`chk_password_reset_token_purpose`, A-14 revised) |
| CHECK | period matches ^\d{4}-\d{2}$ | settlement.period (and share\_ledger\_entry.period by the same pattern) |
| CHECK | Status in the enumerated set | Only the six §2 columns: invoice.status, sample.status, result.status, settlement.status, payment.method, payment.kind — named `chk_{table}_{rule}` |
| CHECK | Exactly one parent set | invoice\_item (test XOR panel), test\_price (test XOR panel) |
| CHECK | low <= high; critical\_low <= critical\_high; age\_min\_days >= 0; age\_max\_days >= age\_min\_days; version > 0; quantity > 0 | reference\_range, report\_version, invoice\_item |
| Unique | See the `uq_*` rows in §7 / §18 | Partial (WHERE … IS NOT NULL) for the two idempotency-key uniques, so keyless rows never collide; partial (WHERE status <> 'CANCELLED') for settlement partner/period, so a cancelled settlement never blocks its re-draft; partial (WHERE status = 'active') for one active subscription per tenant |
| NOT NULL | Every FK, every status, every money column, names, codes, and timestamps are NOT NULL | Nullable columns are justified in one sentence in their spec (e.g. patient.date\_of\_birth — not always known at collection; subscription.ends\_at — NULL while open-ended; report\_delivery.whatsapp\_url — email deliveries have none) |
| FK delete | RESTRICT (Django PROTECT) on financial and clinical facts; CASCADE only on panel\_test, staff\_branch and the token tables | Full per-FK matrix in §17 |

## 9. Sequences and ID generation

| Identifier | Format / source | Rules |
| --- | --- | --- |
| Primary keys | uuid v4, `gen_random_uuid()` | Every table, both schemas |
| accession\_id | `{tenant_prefix:3}{YYYYMMDD}{seq:06d}` — e.g. `CIT20261019000042` | Sequence per tenant per day (a per-schema sequence, reset daily by the collection task that mints the day's first ID — implemented as a date-keyed counter row updated in the sample-creation transaction, so concurrent collection cannot duplicate). Printed as Code128 (Doc 01 OQ-03) |
| mrn | `MRN-{branch_code:3}-{seq:06d}` | Sequence per branch. **Reset: never.** |
| settlement.period | `YYYY-MM` | No other format. Calendar month, Asia/Karachi (Doc 01 OQ-13) |
| Report object key | `reports/{report_id}/{version}.pdf` | report\_version.pdf\_key, unique |
| Statement object key | `settlements/{partner_id}/{period}.pdf` | settlement.statement\_pdf\_key |
| Report access token | 32 bytes from `secrets.token_urlsafe(32)` | Stored only as an argon2 hash in `report_access_token.token_hash`. Link TTL 7 days (`REPORT_LINK_TTL_DAYS=7`). Revocable via `revoked_at`; resend mints a new token |

## 10. Reference ranges

**Decision:** reference ranges live in their own `reference_range` table — not as a string on `test`. **Reason:** a reference range is not a constant; it varies by sex and age, and a string cannot be selected on, validated against, or effective-dated.

- Multiple ranges per test are supported, keyed by `sex` (`M | F | B`), `age_min_days` / `age_max_days`, and `effective_from` / `effective_to`. Age bands are in days, so newborn and infant ranges are expressible; seeded adult bands start at `age_min_days = 6570` (18 years).
- Result validation computes the patient's age **in days at collection time** (from `sample.collected_at` and `patient.date_of_birth`), picks the row whose day band contains that age and matches the patient's sex, and sets `result.flag`: `low` or `high` outside `low` / `high`, `critical` outside `critical_low` / `critical_high` when those are set, otherwise `normal`. A `critical` flag requires a `critical_notification` record (§5.6).
- A pathologist may release an out-of-range result: the release sets `result_approval.range_override = true` and writes an `audit_log` row — overrides are audited (Doc 01 §4: pathologist range override, audited).

## 11. Report grouping — resolves OQ-15

**Decision:** one `report` row per `sample` in v1 (`SAMPLE ||--o| REPORT`). `report_version` captures corrections (version 1, 2, 3, …); a new version sets `report.status = amended`.

**Justification:** it matches the per-sample reading in Doc 01 §9/§12, it is simpler for the pathologist (one sample, one sign-off, one PDF), and the corrections path stays clean because versions are append-only.

**Known limitation (v1), stated plainly:** one report per sample means **several PDFs per visit**. A patient who orders CBC, LFT and Urine R/E on a single invoice receives three separate reports — one per sample — not one combined PDF. Staff hand over (and patients download) one link per sample. This is accepted for v1; the per-order grouping below is the v2 fix.

**Rule for Doc 03:** any result approved after its report is `final` produces a new `report_version` — never a mutation of the existing version or its PDF. Completeness is computed from `sample_test` (§5.5): a report may go `final` only when every `sample_test` row for its sample has an approved `result`; pending results are exactly the `sample_test` rows without one.

**Per-order path (documented for v2, not built):** a new `report_order` join table mapping `report → invoice_id` would group a whole order's reports. The change is additive; no v1 data is lost. The table is deliberately **not** created in v1.

## 12. Revenue share, partial payments, discounts, refunds — resolves OQ-16

**Decision:** the share is computed per `payment`, on the **paid amount** — never on the invoice total. Doc 05 defines behaviour on top of this model; it does not reopen it.

- **Ledger creation:** one `share_ledger_entry` per `payment`, unique on `payment_id` (idempotency — a retried task cannot double-pay a partner). `amount = payment.amount × rule.percent / 100`, Decimal arithmetic, rounded with `Decimal.quantize(Decimal('0.01'), ROUND_HALF_UP)`.
- **No partner, no entry:** if `invoice.referral_partner_id` is NULL (walk-in), no ledger row is created.
- **Discounts:** `invoice.discount_amount numeric(12,2) DEFAULT 0` with `discount_reason`. Because the basis is the paid amount, a discount simply reduces what the patient pays and the ledger naturally reflects the lower amount. **There is no separate discount ledger row.**
- **Partial payments:** each payment produces its own ledger row. No special handling.
- **Refunds:** a refund is a new `payment` row with `kind = refund`, a positive amount, and `method` set to how the money was actually returned (cash, bank\_transfer, …); every sum treats `kind = refund` rows as negative. Its ledger entry is a compensating negative `share_ledger_entry`. If the original period is already closed (`settlement.status IN ('APPROVED','SENT','PAID')`), the compensating row attaches to the **current open period**, not the historical one.
- **Settlement:** on the 1st at 01:00 Asia/Karachi, Beat enqueues generation via Redis; entries are grouped per partner into a DRAFT settlement with `settlement_line` rows — that line is the only record of membership, and an entry’s status is derived from it (line on a DRAFT settlement = in-draft; on an APPROVED / SENT / PAID settlement = settled; no live line = pending) — the Lab Owner is notified, and approval (SPA → `POST /api/v1/settlements/{id}/approve` → finalize task) sets the settlement APPROVED, which is what makes its entries settled, renders the statement PDF (WeasyPrint), stores it at `settlements/{partner_id}/{period}.pdf`, and only then fires the "settlement approved" webhook that emails the partner (Doc 01 Flow C, as fixed).

### Worked example (Decimal only)

Invoice total 10,000.00 PKR (after a 500.00 discount already applied at billing). Partner rule: 20.00%.

| # | Payment | Amount | Ledger entry | Computation | Derived status |
| --- | --- | --- | --- | --- | --- |
| 1 | Full payment on a second invoice (no discount) | 10,000.00 | +2,000.00 | 10,000.00 × 20.00 / 100 = 2,000.00 | PENDING |
| 2 | Partial payment on the discounted invoice | 4,000.00 | +800.00 | 4,000.00 × 20.00 / 100 = 800.00 — on what was actually paid, not the 9,500.00 total | PENDING |
| 3 | Refund of payment 2 (patient withdrew one test) | 4,000.00 (kind refund, method cash — returned the way it was paid) | −800.00 | −4,000.00 × 20.00 / 100 = −800.00 — a new compensating row; row 2 is untouched | PENDING (current open period if row 2's period is closed) |

Net partner share for these three events: 2,000.00 + 800.00 − 800.00 = **2,000.00 PKR**. All arithmetic in `Decimal`; every stored amount is `numeric(12,2)`; every percent is `numeric(5,2)`.

## 13. Audit log

- One `audit_log` table **per tenant schema**; one `platform_audit` in `public`. Same shape: `id`, `actor_id` (nullable — system events have no actor), `entity_type`, `entity_id`, `action`, `before_jsonb`, `after_jsonb`, `ip` (inet), `user_agent`, `at`.
- **Row-count expectation:** any write to money, results, reports, or auth triggers exactly one audit row.
- **No PII duplication:** `before_jsonb` / `after_jsonb` store field names and their changed values only. Phone, name, and address values are hashed or truncated before being written — the audit log must not become a second patient database.
- **Enforcement:** `REVOKE UPDATE, DELETE` per schema (§6), applied at provisioning (Doc 01 §8.5 step 3) and by migration for existing tenants.
- **Retention:** 24 months hot (Doc 01 §14). The archive path is a Doc 08 concern, not this one.

## 14. Session and token storage

| Credential | Stored where | Rule |
| --- | --- | --- |
| JWT access token | Nowhere | Stateless, 15-minute TTL, memory only in the SPA (Doc 01 ADR-005) |
| JWT refresh token | Nowhere in the DB | httpOnly cookie, rotated on use, 7 days. Stateless |
| Refresh denylist | Redis only | Per ADR-005. No database table |
| Report access tokens | Database, hashed | `report_access_token.token_hash` (argon2), 7-day TTL, revocable (§9) |
| 2FA (TOTP) | On `staff_user` (v1 decision) | `totp_secret_encrypted` + `totp_backup_codes_hash` (text array of argon2 hashes). The encryption key (`LABFLOW_TOTP_ENCRYPTION_KEY`, a Fernet key) lives only in the VPS environment — injected via Docker Compose secrets / the host `.env` — never in the database and never in the repo, so a database dump alone cannot mint TOTP codes. Migration path: a `totp_device` table in v2 for multiple devices — **not created now** |
| Service API keys (n8n callbacks) | Environment only | `N8N_CALLBACK_KEY` (plus `_NEXT` for rotation). No database table (Doc 01 §14) |
| Password reset tokens | Database, hashed | `password_reset_token`: token\_hash, purpose, expires\_at, used\_at. One table serves password reset, email verification, and activation — the `purpose` column says which (A-14 revised, §5.11). Not append-only; DELETEd after 30 days by a Beat task |
| Email verification tokens | Database, hashed | Same pattern and table shape as password reset |

## 15. Migrations

**Ordering (unchanged from Doc 01 §8.6):** `migrate_schemas --shared` runs first (public), then `migrate_schemas --tenant` on every tenant schema in alphabetical order. django-tenants records applied migrations per schema; there is no custom migration-status table.

| Change | Safe rule |
| --- | --- |
| Add column | Nullable, or NOT NULL with a DEFAULT that PostgreSQL 16 can backfill cheaply (constant default — no long lock, no table rewrite) |
| Add index | `CREATE INDEX CONCURRENTLY`, via a per-schema management command (the workaround for django-tenants: run the concurrent build schema by schema, outside a transaction) |
| Rename column | Three migrations: add-new + backfill (data command) + drop-old. Never a bare rename |
| Change type | Add-new-cast-column + backfill + drop-old. Never `ALTER COLUMN TYPE` in place |
| Drop column | Two-phase: mark deprecated in code, wait one deploy cycle, then drop |
| Data migration | A separate management command, run **after** the schema migration completes. Never inside a `RunPython` that also alters schema |
| Rollback | Every migration states its rollback. Irreversible migrations require sign-off in Doc 10 |
| Staging rehearsal | Every migration is replayed on staging with a copy of production data before the tag is pushed (Doc 09's rule, repeated here) |

### Worked example 1 — adding a nullable column

```
# Goal: add patient.email (nullable) to every tenant schema.
# Migration: patients/0007_patient_email.py — AddField(null=True), no default backfill.
python manage.py makemigrations patients
python manage.py migrate_schemas --shared   # no-op for this change, run anyway (order rule)
python manage.py migrate_schemas --tenant   # applies 0007 to tenant_* schemas, alphabetical

-- SQL effect per schema (fast, metadata-only — no table rewrite):
ALTER TABLE "patient" ADD COLUMN "email" varchar(254) NULL;
-- Rollback: migrate_schemas --tenant patients 0006 (drops the column).
```

### Worked example 2 — adding a unique index concurrently

```
# Goal: uq_sample_accession_id on sample.accession_id, without locking writes.
# Migration uses SeparateDatabaseAndState + a per-schema command, because
# CREATE INDEX CONCURRENTLY cannot run inside a transaction or a normal migration.
python manage.py migrate_schemas --shared
python manage.py add_index_concurrently --app samples --index uq_sample_accession_id

-- SQL effect per schema, run by the command once per tenant_* schema:
CREATE UNIQUE INDEX CONCURRENTLY "uq_sample_accession_id"
    ON "sample" ("accession_id");
-- Rollback: DROP INDEX CONCURRENTLY "uq_sample_accession_id"; (same command, --drop).
```

### Worked example 3 — renaming a column (three-step dance)

```
# Goal: rename referral_partner.phone -> contact_phone, zero downtime.
# Step 1 (deploy A): add the new column, nullable.
python manage.py migrate_schemas --tenant   # partners/0004_add_contact_phone
-- ALTER TABLE "referral_partner" ADD COLUMN "contact_phone" varchar(32) NULL;

# Step 2 (after deploy A is live): backfill as a DATA command — never inside the schema migration.
python manage.py backfill_partner_contact_phone --all-tenants
-- UPDATE "referral_partner" SET "contact_phone" = "phone" WHERE "contact_phone" IS NULL;
# Deploy B reads/writes contact_phone only; phone is now untouched.

# Step 3 (next deploy cycle): drop the old column.
python manage.py migrate_schemas --tenant   # partners/0005_drop_phone
-- ALTER TABLE "referral_partner" DROP COLUMN "phone";
-- Rollback: before step 3, trivial (drop contact_phone). After step 3, restore from the
-- step-2 values is impossible — that is why the drop waits a full deploy cycle.
```

## 16. Seed data per tenant

Seeding runs at provisioning (Doc 01 §8.5 step 4), after the schema is created, migrations are applied, and the audit REVOKEs are in place (step 3). **Every seed operation is idempotent** — `get_or_create` on the natural unique key — so re-running provisioning is safe.

| Seed | Content | Why |
| --- | --- | --- |
| Roles | The five `staff_user.role` values from Doc 01 §4 (permissions seeded with the Lab Owner account created from a one-time activation token) | A tenant is unusable until its owner can sign in |
| Default branch | One `branch` row (the tenant's first branch) | Patients, staff, and samples all require a branch |
| Revenue-share rule | **No `revenue_share_rule` row is seeded.** Rule resolution applies 0% when no rule matches a payment; the owner creates the first real rule for each partner | A-10 (§20): the old seed — one tenant-level rule at 0.00% — could never be inserted, because `referral_partner_id` is NOT NULL and no partner exists at provisioning. Doc 01 §8.5 step 4's intent is kept: share is 0% until the owner configures a real rule — nobody earns by accident |
| Notification templates | `notification_template` rows in English **and** Urdu for `sample_collected`, `report_ready`, `report_link_resend`, `settlement_ready` | Doc 01 §8.5 step 4: EN + UR templates from day one |

### Starter catalogue (Doc 01 §8.5 step 4 / OQ-08)

Prices are **placeholders, operator-editable** — the Lab Owner corrects them before trading. They exist so a new tenant can bill immediately.

| Code | Name | Kind | Starting price (PKR) |
| --- | --- | --- | --- |
| CBC | Complete Blood Count | Panel | 800.00 |
| LFT | Liver Function Tests | Panel | 1,800.00 |
| RFT | Renal Function Tests | Panel | 1,600.00 |
| HBA1C | HbA1c | Test | 1,500.00 |
| LIPID | Lipid Profile | Panel | 2,000.00 |
| BSF | Blood Sugar (Fasting) | Test | 400.00 |
| BSR | Blood Sugar (Random) | Test | 350.00 |
| URE | Urine R/E | Test | 600.00 |
| TSH | TSH | Test | 1,800.00 |

### Panel components (panel\_test seed)

The four starter panels are seeded **with their component tests** — each component is a `test` row, linked to its panel by `panel_test`, with its own `reference_range` rows. Panels themselves carry no reference range and produce no results directly; results are entered per component test, which is what makes CBC, LFT, RFT and LIPID reportable.

| Panel | Component tests seeded (code — name) |
| --- | --- |
| CBC — Complete Blood Count | HB — Haemoglobin · RBC — Red Blood Cell Count · HCT — Haematocrit · MCV — Mean Corpuscular Volume · MCH — Mean Corpuscular Haemoglobin · MCHC — Mean Corpuscular Haemoglobin Concentration · WBC — Total WBC Count · NEUT — Neutrophils % · LYMPH — Lymphocytes % · MONO — Monocytes % · EOS — Eosinophils % · PLT — Platelet Count |
| LFT — Liver Function Tests | ALT — Alanine Aminotransferase · AST — Aspartate Aminotransferase · ALP — Alkaline Phosphatase · GGT — Gamma-Glutamyl Transferase · BILT — Bilirubin, Total · BILD — Bilirubin, Direct · ALB — Albumin · TP — Total Protein |
| RFT — Renal Function Tests | UREA — Blood Urea · CREAT — Creatinine · NA — Sodium · K — Potassium · CL — Chloride · CA — Calcium (Total) · URIC — Uric Acid |
| LIPID — Lipid Profile | CHOL — Total Cholesterol · TG — Triglycerides · HDL — HDL Cholesterol · LDL — LDL Cholesterol (calculated) · VLDL — VLDL Cholesterol (calculated) |

**Reference ranges:** each starter **component** test above (and each standalone starter test) is seeded with at least an adult-M and an adult-F `reference_range` row (plus a both-sex row where the range does not differ), effective from the provisioning date. Adult rows start at `age_min_days = 6570` (18 years) with `age_max_days` NULL. Like the prices, seeded ranges are starting points the lab's pathologist verifies and edits — the schema (§10) is what guarantees they can vary by sex, age, and date, and that edits are effective-dated rather than overwrites.

## 17. Foreign key matrix

| Table | Column | References | ON DELETE | Rationale |
| --- | --- | --- | --- | --- |
| domain | tenant\_id | tenant(id) | CASCADE | A domain is meaningless without its tenant |
| subscription | tenant\_id | tenant(id) | RESTRICT (Django PROTECT) | Platform billing history is a fact |
| subscription | plan\_id | plan(id) | RESTRICT (Django PROTECT) | Plans are retired, not deleted |
| staff\_user | branch\_id | branch(id) | RESTRICT (Django PROTECT) | Home branch only (nullable = tenant-wide); staff history must survive a branch closure |
| staff\_branch | staff\_user\_id, branch\_id | staff\_user / branch | CASCADE | Pure join table (§2 exception) — an assignment row has no meaning on its own |
| patient | branch\_id | branch(id) | RESTRICT (Django PROTECT) | Clinical registration fact |
| patient\_contact / patient\_consent | patient\_id | patient(id) | RESTRICT (Django PROTECT) | Consent and contact evidence is retained |
| panel\_test | panel\_id, test\_id | panel(id), test(id) | CASCADE | Pure join table (§2 exception) |
| test\_price | branch\_id, test\_id, panel\_id | branch / test / panel | RESTRICT (Django PROTECT) | Pricing history supports billed invoices |
| reference\_range | test\_id | test(id) | RESTRICT (Django PROTECT) | Ranges underpin validated results |
| invoice | patient\_id, branch\_id, referral\_partner\_id | patient / branch / referral\_partner | RESTRICT (Django PROTECT) | Financial fact |
| invoice\_item | invoice\_id, test\_id, panel\_id | invoice / test / panel | RESTRICT (Django PROTECT) | Financial fact |
| payment | invoice\_id, received\_by | invoice(id), staff\_user(id) | RESTRICT (Django PROTECT) | Append-only financial fact |
| sample | invoice\_id, branch\_id, collected\_by | invoice / branch / staff\_user | RESTRICT (Django PROTECT) | Clinical fact |
| sample\_event | sample\_id, actor\_id, branch\_id | sample / staff\_user / branch | RESTRICT (Django PROTECT) | Append-only custody timeline |
| sample\_transfer | sample\_id, from\_branch\_id, to\_branch\_id, transferred\_by, received\_by | sample / branch / staff\_user | RESTRICT (Django PROTECT) | Chain of custody |
| sample\_test | sample\_id, invoice\_item\_id, test\_id | sample / invoice\_item / test | RESTRICT (Django PROTECT) | The ordered-test link: pending results and report completeness derive from it |
| result | sample\_id, test\_id, entered\_by | sample / test / staff\_user | RESTRICT (Django PROTECT) | Clinical fact |
| result\_approval | result\_id, pathologist\_id | result / staff\_user | RESTRICT (Django PROTECT) | Sign-off is a clinical fact |
| critical\_notification | result\_id, recorded\_by | result / staff\_user | RESTRICT (Django PROTECT) | Critical-value notification is a clinical safety record |
| report | sample\_id | sample(id) | RESTRICT (Django PROTECT) | Clinical fact |
| report\_version / report\_delivery / report\_access\_token | report\_id | report(id) | RESTRICT (Django PROTECT) | Reports are never deleted in v1 (Doc 01 OQ-12) |
| revenue\_share\_rule | referral\_partner\_id, branch\_id | referral\_partner / branch | RESTRICT (Django PROTECT) | Rules explain historical ledger rows |
| share\_ledger\_entry | payment\_id, referral\_partner\_id, rule\_id | payment / referral\_partner / revenue\_share\_rule | RESTRICT (Django PROTECT) | Append-only financial fact |
| settlement | referral\_partner\_id, approved\_by | referral\_partner / staff\_user | RESTRICT (Django PROTECT) | Financial fact |
| settlement\_line | settlement\_id, share\_ledger\_entry\_id | settlement / share\_ledger\_entry | RESTRICT (Django PROTECT) | Settlement itemisation is a fact |
| login\_event | staff\_user\_id | staff\_user(id) | RESTRICT (Django PROTECT) | Security record |
| password\_reset\_token / email\_verification\_token | staff\_user\_id | staff\_user(id) | CASCADE | A token is meaningless without its user (§2 exception) |
| tenant\_setting | updated\_by | staff\_user(id) | RESTRICT (Django PROTECT) | Who last changed a setting stays resolvable (A-7) |
| whatsapp\_conversation | patient\_id, taken\_over\_by | patient / staff\_user | RESTRICT (Django PROTECT) | Chat history stays resolvable (§5.13) |
| whatsapp\_message | conversation\_id, staff\_user\_id, template\_id, report\_id, in\_reply\_to\_id | whatsapp\_conversation / staff\_user / whatsapp\_template / report / whatsapp\_message | RESTRICT (Django PROTECT) | Append-only history |
| whatsapp\_message\_event | message\_id, report\_delivery\_id | whatsapp\_message / report\_delivery | RESTRICT (Django PROTECT) | Append-only history |
| whatsapp\_number (public) | tenant\_id | tenant(id) | CASCADE | Routing row only; meaningless without its tenant |

Not FKs, by design: `audit_log.actor_id`, `platform_audit.actor_id`, `audit_log.entity_id`, `platform_audit.entity_id`, and `notification.recipient_id` are plain UUIDs — audit and notification rows must survive removal of the row they point at, and no FK ever crosses the public / tenant boundary (§3).

## 18. Complete index catalogue

This catalogue is §7, consolidated in one place for a DBA or a new developer to grep. **The two must agree exactly** — if they ever differ, that is a defect in this document, and the fix is an amendment.

| Index | Table (columns) | Notes |
| --- | --- | --- |
| uq\_tenant\_slug | tenant (slug) | Unique |
| uq\_domain\_domain | domain (domain) | Unique |
| uq\_subscription\_one\_active\_per\_tenant | subscription (tenant\_id) | Unique, partial WHERE status = 'active' — one active subscription per tenant |
| idx\_{table}\_{fk}\_id | Every FK column, both schemas | Pattern rule (§7) — e.g. idx\_invoice\_patient\_id, idx\_payment\_invoice\_id, idx\_result\_sample\_id, idx\_critical\_notification\_result\_id |
| uq\_patient\_mrn | patient (mrn) | Unique per tenant |
| idx\_patient\_name\_trgm / idx\_patient\_phone\_trgm | patient (name / phone) | GIN trigram |
| uq\_staff\_user\_email | staff\_user (email) | Unique per tenant |
| uq\_branch\_code | branch (code) | Unique per tenant |
| uq\_sample\_accession\_id | sample (accession\_id) | Unique |
| idx\_sample\_branch\_id\_status | sample (branch\_id, status) | Queue views |
| uq\_staff\_branch\_staff\_user\_id\_branch\_id | staff\_branch (staff\_user\_id, branch\_id) | Unique (composite PK) |
| uq\_sample\_test\_sample\_id\_test\_id | sample\_test (sample\_id, test\_id) | Unique — one expected-result row per test per sample |
| uq\_invoice\_idempotency\_key | invoice (idempotency\_key) | Unique, partial WHERE NOT NULL |
| uq\_payment\_idempotency\_key | payment (idempotency\_key) | Unique, partial WHERE NOT NULL |
| uq\_share\_ledger\_entry\_payment\_id | share\_ledger\_entry (payment\_id) | Unique — idempotency |
| uq\_settlement\_partner\_id\_period | settlement (referral\_partner\_id, period) | Unique, partial WHERE status <> 'CANCELLED' — one live settlement per partner per month |
| uq\_report\_version\_report\_id\_version | report\_version (report\_id, version) | Unique |
| uq\_report\_access\_token\_token\_hash | report\_access\_token (token\_hash) | Unique |
| uq\_settlement\_line\_share\_ledger\_entry\_id | settlement\_line (share\_ledger\_entry\_id) | Unique |
| uq\_notification\_template\_key\_locale\_channel | notification\_template (key, locale, channel) | Unique |
| uq\_webhook\_delivery\_idempotency\_key | webhook\_delivery (idempotency\_key) | Unique |
| uq\_tenant\_setting\_key | tenant\_setting (key) | Unique — one row per setting key per tenant (A-7) |
| idx\_report\_delivery\_status\_next\_attempt\_at | report\_delivery (status, next\_attempt\_at) | Partial WHERE status IN ('PENDING','FAILED') |
| idx\_webhook\_delivery\_status\_next\_attempt\_at | webhook\_delivery (status, next\_attempt\_at) | Partial WHERE status IN ('PENDING','FAILED') |
| WhatsApp indexes and unique constraints | whatsapp\_* | Listed per table in §4.1 and §5.13 |
| idx\_audit\_log\_at / idx\_platform\_audit\_at | audit\_log (at) / platform\_audit (at) | Time-range queries |
| idx\_audit\_log\_entity\_type\_entity\_id | audit\_log (entity\_type, entity\_id) | Per-entity history |
| idx\_branch\_deleted\_at / idx\_patient\_deleted\_at | branch / patient (deleted\_at) | Soft-delete filtering (§2) |

## 19. Cross-references to Doc 01

| Table (Doc 02) | Doc 01 §7 module | Doc 01 §9 ERD entity | Doc 01 flow |
| --- | --- | --- | --- |
| tenant, domain, plan, subscription | tenants (public) | TENANT, DOMAIN, PLAN, SUBSCRIPTION | §8 provisioning |
| platform\_user, platform\_audit | platform\_admin (public) | PLATFORM\_USER (audit: §7/§14) | — |
| branch | branches | BRANCH | §12 Flows A–C (branch scoping) |
| staff\_user, staff\_branch, login\_event | accounts | STAFF\_USER, STAFF\_BRANCH | §10 request lifecycle |
| password\_reset\_token, email\_verification\_token | accounts | PASSWORD\_RESET\_TOKEN, EMAIL\_VERIFICATION\_TOKEN | — |
| patient | patients | PATIENT | §12 Flow A |
| patient\_contact, patient\_consent | patients | PATIENT\_CONTACT, PATIENT\_CONSENT | §12 Flow B (delivery) |
| test, panel, panel\_test, reference\_range | catalog | TEST, PANEL, REFERENCE\_RANGE | §12 Flow B (validation) |
| test\_price | catalog | TEST\_PRICE | §12 Flow A (billing) |
| invoice, invoice\_item, payment | billing | INVOICE, INVOICE\_ITEM, PAYMENT | §12 Flows A, C |
| sample, sample\_event, sample\_test | samples | SAMPLE, SAMPLE\_EVENT, SAMPLE\_TEST | §12 Flow A |
| sample\_transfer | samples | SAMPLE\_TRANSFER | §12 Flow A (transfers) |
| result, result\_approval, critical\_notification | results | RESULT, RESULT\_APPROVAL, CRITICAL\_NOTIFICATION | §12 Flow B |
| report, report\_version, report\_delivery, report\_access\_token | reports | REPORT, REPORT\_VERSION, REPORT\_DELIVERY, REPORT\_ACCESS\_TOKEN | §12 Flow B |
| referral\_partner, revenue\_share\_rule, share\_ledger\_entry, settlement, settlement\_line | partners | REFERRAL\_PARTNER, REVENUE\_SHARE\_RULE, SHARE\_LEDGER\_ENTRY, SETTLEMENT, SETTLEMENT\_LINE | §12 Flow C |
| notification, notification\_template | notifications | NOTIFICATION, NOTIFICATION\_TEMPLATE | §12 Flows A, B; §13 |
| webhook\_delivery | automation | WEBHOOK\_DELIVERY | §13 n8n protocol |
| audit\_log | audit | AUDIT\_LOG | §14 security |
| tenant\_setting | — (Doc 04 §10) | — | Doc 04 §10 tenant settings (A-7) |

All 13 Doc 01 ADRs (§18 in Doc 01) are honoured — in particular ADR-003 (schema isolation, §3), ADR-005 (JWT + httpOnly refresh, §14), ADR-010 (Decimal money, §2), and ADR-012 (WhatsApp click-to-send, not unattended — the URL is stored on `report_delivery` for staff to click, §5.7; ADR-012 was amended on 2026-12-24 to add the Meta Cloud API bot, §5.13).

**Doc 01 amendment required (recorded here so it is not lost):** Doc 01 still lists OQ-15 and OQ-16 as open — both are resolved in this document (§11, §12) and should be marked resolved there. Its §9 ERD needs the nine tables accepted under OQ-24 (§20) and `critical_notification` (A-3) — Doc 01 v2.1 adds them — and its ADR summary should not point readers to a markdown source they cannot open.

## 20. Open Questions

**OQ-15.** *Report per sample or per order?* **Resolved here** (§11): per sample in v1. Doc 03 inherits this decision. The per-order path is documented as an additive v2 change. The known limitation — several PDFs per visit — is stated plainly in §11.

**OQ-16.** *How do partial payments, discounts, and refunds change the share?* **Resolved here** (§12): per-payment ledger on the paid amount; discounts need no ledger row; refunds are compensating negative entries in the current open period when the original is closed. Doc 05 inherits this decision.

**OQ-17.** *Real domain name and VPS?* Not a schema concern. Carried forward unchanged; owner: Doc 10, before launch.

**OQ-22.** *Is share\_ledger\_entry truly append-only?* **Resolved here**: yes. `status` and `settlement_id` were removed from the ledger; both are derived from `settlement_line` and `settlement.status` (§5.8, §6), and the REVERSED status is dropped. The ledger has no mutable columns, so UPDATE and DELETE are both revoked with no exception. Doc 05 inherits the derived-status rule.

**OQ-23.** *Is `refund` a payment method or a separate marker?* **Resolved here**: a separate marker. `payment` gains a `kind` column (`payment | refund`, CHECK-constrained) and `method` keeps the real channel (cash, bank\_transfer, …); `refund` is removed from the method list (§5.4, §12). Doc 03 inherits this.

**OQ-24.** *Are the Proposed tables in?* **Resolved here (v1.2)**: yes — all nine are accepted. `patient_contact`, `patient_consent`, `test_price`, `sample_transfer`, `webhook_delivery`, `password_reset_token`, `email_verification_token`, `sample_test`, and `staff_branch` are part of this schema, and their specs no longer carry a Proposed mark; Doc 01 v2.1 §9 includes them (§19). Each fills a gap a Doc 01 flow or rule already implies; `sample_test` and `staff_branch` additionally fix the missing ordered-test link and the single-branch staff rule. Doc 03 inherits all nine as settled.

**A-1 – A-3.** *Doc 03 amendments to this schema.* **Accepted in v1.2** — no longer Proposed. A-1: `reference_range.critical_low` and `critical_high` (`numeric(10,3)` NULL), and `result.flag` gains `critical` (§5.3, §5.6, §10). A-2: `sample.rejection_reason_code` and `sample.rejection_note` (§5.5). A-3: new table `critical_notification` (§5.6), append-only with REVOKE (§6). Doc 03 amendments A-4, A-5, A-6 remain Proposed in Doc 03 only; they are not part of this schema.

**OQ-25.** *Result value typing.* **Resolved in Doc 03 §8.1**: `result.value` stays text. The value is parsed to Decimal only when the test's reference range is numeric; when it cannot be parsed, `result.flag` stays NULL — a flag is never guessed. The parse rule itself lives in Doc 03 §8.1; this schema does not change.

**A-7 – A-10, A-14.** *Doc 04 amendments to this schema.* **Accepted in v1.3** — no longer Proposed. A-7: new table `tenant_setting` (§5.12) — per-tenant key/value settings, proposed in Doc 04 §10 because Doc 03 OQ-33 made billing hold a per-tenant setting and no settings store existed. A-8: `branch.result_entry_enabled` boolean NOT NULL DEFAULT false (§5.1) — the switch Doc 03 OQ-27 requires. A-9: `sample_transfer.status` (`open | received | cancelled | lost`, application-enforced), `dispatched_at` and `received_at` (§5.5) — transfer state and times stored on the row instead of inferred. A-10: §16 no longer seeds a tenant-level 0% `revenue_share_rule` — the row was impossible, because `referral_partner_id` is NOT NULL and no partner exists at provisioning; the 0% default is applied by rule resolution when no rule matches, and the owner creates the first real rule per partner (§5.8, §16). A-14 (**revised**): `password_reset_token` gains a `purpose` column — text NOT NULL DEFAULT 'password\_reset', CHECK `purpose IN ('password_reset','email_verification','activation')` (§5.11, §8) — and **no new token table is created**; the table name is unchanged. The revision replaces Doc 04's separate activation-token idea: token rules (single-use, expiring, stored hashed) are identical for every purpose, so one table with a purpose column avoids duplicate cleanup logic. A-11, A-12 and A-13 are also accepted; they change Doc 01 and Doc 03 only, not this schema.

## 21. Glossary of data terms

| Term | Meaning |
| --- | --- |
| idempotency\_key column | A nullable unique column that makes a create safe to retry: the second insert with the same key fails the unique check instead of duplicating the row |
| before\_jsonb / after\_jsonb | The changed-field snapshots on an audit row — field names and changed values only, PII hashed or truncated |
| Partial index | An index with a WHERE clause, covering only the rows a query actually scans (e.g. deliveries still PENDING or FAILED) |
| Trigram index | A GIN index over `pg_trgm` trigrams, enabling fast fuzzy substring search on patient name and phone |
| Sequence per schema | Each tenant schema owns its sequences/counters, so accession and MRN numbering is per lab (and per branch/day) with no cross-tenant coordination |
| Append-only | Rows may be inserted but never updated or deleted; enforced in the database with REVOKE, not just by convention (§6) |
| Compensating entry | A new row that cancels an earlier financial row by amount (negative), leaving both visible — how refunds work in the ledger |
| Effective-dated | A row valid for a period (`effective_from` / `effective_to`); a change closes one row and opens another instead of overwriting history |
| RESTRICT (Django PROTECT) | PostgreSQL `ON DELETE RESTRICT` — refuses to delete a row while other rows reference it. RESTRICT (Django PROTECT) is the Django ORM name for the same behaviour; it is not a PostgreSQL keyword, so this document writes RESTRICT (Django PROTECT) throughout. |

End of Doc 02. Next: Doc 03 — Core Lab Modules, which inherits §11 (per-sample reports) and §12 (per-payment revenue share) as settled decisions.
