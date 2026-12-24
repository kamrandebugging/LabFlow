> Converted from `docs/LabFlow Doc 01_ Architecture Overview (v2).html` (LabFlow repo, `main`) on 2026-12-03.
> Inline SVG diagrams in the original are shown as their text labels —
> see the original HTML file for the visual diagram.

# LabFlow — Technical Architecture Overview

Doc 01 of 10 · Draft v2.2 · 2026-10-19

Version 2.2 — Draft for developer handoff. This version follows Doc 02 v1.3 (Database Schema) and Doc 03 v1.2 (Core Lab Modules).
Audience: Solo developer, building with AI-assisted coding · Multi-tenant SaaS for diagnostic labs in Pakistan · No ML

**Changes in this version (v2.2)**

- This document now follows **Doc 02 v1.3** (Database Schema) and **Doc 03 v1.2** (Core Lab Modules).
- **A-11 accepted** — section 9 ERDs: the TENANT entity's `status` gains `deleted` (provisioning / active / suspended / deleted, the tenant lifecycle in Doc 04), and the BRANCH entity's `type` string is replaced by the `is_collection_centre` boolean.
- **A-12 accepted** — section 15 Caddyfile: `on_demand_tls` gains `interval` and `burst` throttles alongside the configured `ask` endpoint. With `ask` set, Caddy's built-in issuance limits no longer apply, so the throttle on issuance is explicit.
- Section 9 tenant ERD synced to Doc 02 v1.3: the new `tenant_setting` table (Doc 02 v1.3 §5.12) is added as an entity — per-tenant key/value settings; BRANCH gains `result_entry_enabled` (Doc 02 v1.3 §5.1); SAMPLE\_TRANSFER gains `status` (open / received / cancelled / lost) with `dispatched_at` and `received_at` (Doc 02 v1.3 §5.5); and PASSWORD\_RESET\_TOKEN gains `purpose` (password\_reset / email\_verification / activation) — revised A-14: one token table, no new table created (Doc 02 v1.3 §5.11).

## 1. What this document set is

This is the first of ten documents that together form the complete technical architecture for LabFlow. Read them in order:

- `01-architecture-overview.md` (this doc) — stack, goals, module map, multi-tenancy, ERD, folder structure
- `02-database-schema.md` — full data model, table specifications, indexes
- `03-core-lab-modules.md` — Patients, Billing, Samples, Results, Reports
- `04-multi-branch-and-tenancy.md` — branches, collection centres, tenant provisioning
- `05-revenue-share-module.md` — Referral Partners, share rules, ledger, settlements
- `06-automation-layer-n8n.md` — n8n webhooks, notifications, delivery callbacks
- `07-frontend-architecture.md` — React SPA, i18n (English + Urdu RTL), state management
- `08-security-and-cross-cutting.md` — auth, audit, observability, backups
- `09-development-guidelines.md` — coding standards, testing, CI
- `10-delivery-plan.md` — milestones and scope control

Every module spec follows the same shape: Responsibilities → Data → API → Business logic → Events → Resilience → Security notes. This consistency is intentional — a developer should be able to jump into any module doc and know exactly where to find what they need.

## 2. System summary

LabFlow is a multi-tenant SaaS platform for diagnostic laboratories in Pakistan. A lab — or a chain with many branches and collection centres — runs its whole workflow on it: every sample is tracked from collection to final report, referral partner revenue share is calculated automatically, and reports are delivered to patients. The platform consists of:

- **Platform admin** — the Super Admin surface on the apex domain: tenant registry, provisioning, plans and subscriptions (public schema).
- **Lab staff app** — the React SPA on each tenant's subdomain, used by the Lab Owner, Branch Managers, reception and collection staff, technicians and pathologists.
- **Patient report access** — no patient account: a signed link, valid 7 days, opens the report PDF in two clicks; staff can resend or revoke it.
- **Automation layer** — self-hosted n8n receives signed webhooks from Django and handles email and WhatsApp click-to-send delivery, calling back on the tenant's own subdomain.

## 3. Purpose, goals, non-goals

LabFlow runs a lab or a chain of labs with many branches and collection centres. It tracks every sample from collection to report, calculates referral partner revenue share, and delivers reports to patients. Docs 02–10 must not contradict sections 6, 7, 8 or 18 without a new ADR.

| # | Goal | Target |
| --- | --- | --- |
| G1 | PDF after pathologist approval | p95 ≤ 60 s |
| G2 | Delivery attempt after PDF ready | p95 ≤ 2 min |
| G3 | Common read endpoints (2 vCPU / 4 GB VPS) | p95 ≤ 300 ms |
| G4 | Tenant provisioning (schema, migrations, seed) | ≤ 3 min, idempotent |
| G5 | Cross-tenant data leakage | Zero, proven by tests on every merge |
| G6 | Patient opens report | ≤ 2 clicks, signed link, 7 days, staff can resend |
| G7 | Uptime on free-tier VPS | ≥ 99% monthly |

**Non-goals (v1):** any ML or AI; insurance claims; HL7/ASTM analyzer integration; native mobile app; paid APIs; ads; multi-currency (PKR only); staff chat; inventory management; offline-first; referral partner web portal (statement PDF only); custom domains per tenant.

## 4. Users and roles

| Role | Account lives in | Key permissions |
| --- | --- | --- |
| Super Admin | public schema | Create and suspend tenants, platform audit. No tenant patient data. |
| Lab Owner | tenant schema | Everything in the tenant: staff, pricing, billing, partners, branches. |
| Branch Manager | tenant | One branch: staff, reports, discounts (Proposed). |
| Receptionist / Collection Staff | tenant | Patients, billing, sample collection. |
| Lab Technician | tenant | Result entry, sample status. |
| Pathologist | tenant | Approve or reject results, release reports, override ranges (audited). |
| Referral Partner | record only | No login in v1. Gets a monthly statement PDF. |
| Patient | no account | Opens a signed report link valid for 7 days. |

## 5. Constraints and assumptions

- Solo developer, zero budget: free tiers and open source only. **One unavoidable cost: a real domain name** (labflow.app is a placeholder; roughly 10–20 USD per year, check prices).
- Pakistan context: patchy connectivity at collection centres, English and Urdu (RTL), PKR.
- **Money rule:** Decimal in Python, numeric(12,2) in Postgres, strings on the wire. Never float.
- Assumptions: one VPS runs everything; up to 50,000 patient rows per tenant; finalised reports never change (corrections create a new version); tenants live on subdomains; no comprehensive data protection law in force in Pakistan as far as I know, but patient data is treated as sensitive.

## 6. Confirmed technology stack

| Layer | Choice | Why chosen | Rejected |
| --- | --- | --- | --- |
| Backend | Python 3.12, Django 6.1, DRF, drf-spectacular | Batteries included; admin, ORM, auth, migrations already in the box. | FastAPI, Flask, Node |
| Multi-tenancy | django-tenants (schema per tenant) | Strong isolation without N databases or tenant\_id filter risk. | Database per tenant, shared tenant\_id tables |
| Data | PostgreSQL 16, Redis 7 | Relational integrity for money; Redis doubles as broker and cache. | MySQL, RabbitMQ |
| Jobs | Celery 5 + Beat | Mature retries and scheduling on the Redis already deployed. | RQ, Dramatiq |
| Auth | JWT access + httpOnly refresh cookie, TOTP (pyotp), argon2 | Short-lived access, rotating refresh, TOTP for privileged roles. | Server sessions, long-lived JWT |
| PDF | WeasyPrint (Urdu RTL, Noto Nastaliq font) | Real Urdu RTL typesetting without a browser engine. | wkhtmltopdf, headless Chromium |
| Frontend | React 18, TypeScript, Vite, TanStack Query, React Hook Form + Zod, Zustand, Tailwind, shadcn/ui, i18next | Typed SPA with server-state caching and i18n RTL built in. | Next.js, Vue, Redux |
| Files | Cloudflare R2 (prod), MinIO (local) | S3-compatible free tier; zero egress fees in production. | Local disk, paid S3 |
| Automation | Self-hosted n8n | Delivery flows change without a backend deploy. | Celery only, paid SaaS |
| Proxy | Caddy 2 with on-demand TLS | Per-tenant certificates without wildcard cert or DNS token. | Traefik, NGINX, wildcard cert (needs DNS plugin) |
| Ops | Docker Compose, GitHub Actions, Sentry free, JSON logs | One VPS, one Compose file, free tiers only. | Kubernetes, paid APM |
| Tests | pytest, pytest-django, factory\_boy, Playwright | Cross-tenant isolation suite and E2E flows in CI. | unittest, Cypress |

## 7. Architecture pattern: modular monolith

One Django deployment, not microservices: a solo developer cannot carry the ops cost, one VPS is cheaper, and registration → bill → sample is naturally one DB transaction. Each app is a bounded module: it owns its models, other modules call only its service layer, events are the only push mechanism, and an import-linter rule in CI forbids cross-module model imports.

**Where users live:** Super Admins are `PlatformUser` rows in the public schema. Staff live in each tenant schema. Super Admins log in at the apex domain, staff at their subdomain.

| Module | Schema | Responsibility |
| --- | --- | --- |
| tenants, platform\_admin | public | Lab registry, plans, domains; Super Admin accounts |
| accounts | tenant | Staff users, roles, 2FA, login events |
| patients, branches, catalog | tenant | Patients; branches and collection centres; tests, panels, prices |
| billing, samples, results, reports | tenant | Invoices and payments; Code128 samples and transfers; result entry and approval; PDF, QR, versions |
| partners | tenant | Referral partner revenue share: partners, rules, ledger, settlements |
| notifications, audit, automation | tenant | Email and WhatsApp orchestration; append-only audit; n8n webhooks |

Naming: paying doctors for referrals is ethically contested in Pakistan as far as I know. The module is named neutrally, rules are configurable per tenant, and UI labels can be renamed.

```
labflow/ backend/(apps, config, common) frontend/(src/features, locales/en,ur) infra/(compose, Caddyfile, scripts/deploy.sh) n8n/workflows docs/ .github/workflows
```

## 8. Multi-tenancy design

A tenant is one lab or chain. Branches and collection centres are rows inside a tenant. The **public schema** holds Tenant, Domain, Plan, Subscription and PlatformUser. Each tenant has its own schema `tenant_slug`.

| Option | Verdict |
| --- | --- |
| Database per tenant (NeuroScan) | Rejected: N databases and migrations on one VPS |
| Shared tables with tenant\_id | Rejected: one missed filter is a breach |
| Schema per tenant (django-tenants) | **Chosen**: strong isolation, built-in per-tenant migrations |

### Resolution and TLS

Tenants resolve by subdomain (`citylab.labflow.app`; `*.localhost` in dev). DNS needs only a wildcard A record. Caddy uses **on-demand TLS**: before issuing a certificate it calls an internal ask endpoint (`/internal/tls-check`) that returns 200 only for hosts in the Domain table. No wildcard certificate and no DNS token. Let's Encrypt rate limits apply, so provisioning never loops.

### Provisioning (Super Admin → POST /api/v1/platform/tenants/)

1. Validate, create Tenant (status provisioning) and Domain.
2. Create schema and run tenant migrations.
3. **REVOKE UPDATE and DELETE on audit tables** for the app role, so audit is append-only at database level (repeat for every new schema).
4. Seed roles, starter catalogue (CBC, LFT, RFT, HbA1c, Lipid Profile, Blood Sugar, Urine R/E, TSH), a 0% revenue-share rule, English and Urdu templates.
5. Create the Lab Owner with a one-time activation token, set status active, emit TenantProvisioned.

Every step is idempotent; a failed run stays in provisioning and a Celery task retries it.

### Migrations and isolation

- No migration table or Celery task. The deploy script runs `migrate_schemas --shared`, then `migrate_schemas --tenant`; django-tenants already records applied migrations per schema. Migrations must be short and safe (no NOT NULL without default, no long locks).
- **Tenant models never carry a tenant column.** Isolation comes from the schema; CI fails if a tenant-app model defines tenant or tenant\_id.
- Celery payloads carry tenant\_slug and the worker enters `tenant_context`; a missing context raises an error. No request field selects a tenant.
- A pytest suite creates two tenants and proves tenant A cannot see tenant B rows for every tenant model; Celery tasks, n8n callbacks and the TLS ask endpoint each have a tenant test.

## 9. Entity-relationship diagram

Two levels of data: the **public schema** holds the platform registry, and each **tenant schema** holds one lab's operational data. Tenant tables never carry a tenant column — isolation comes from the schema itself (section 8). Money columns are `numeric(12,2)`, and the share ledger and audit log are append-only: corrections and refunds are new rows, never edits. Full column specs, indexes and constraints live in Doc 02 v1.3; this is the map.

### Public schema

```
erDiagram
  PLAN ||--o{ SUBSCRIPTION : "subscribed through"
  TENANT ||--o{ SUBSCRIPTION : holds
  TENANT ||--o{ DOMAIN : "resolved by"
  TENANT {
    uuid id PK
    string slug UK "schema name, subdomain"
    string status "provisioning / active / suspended / deleted"
    string plan_via "resolved through SUBSCRIPTION"
  }
  DOMAIN {
    uuid id PK
    string domain UK "citylab.labflow.app"
    uuid tenant_id FK
    boolean is_primary
  }
  PLAN {
    uuid id PK
    string name
    numeric price_pkr "numeric(12,2)"
  }
  SUBSCRIPTION {
    uuid id PK
    uuid tenant_id FK
    uuid plan_id FK
    string status
  }
  PLATFORM_USER {
    uuid id PK
    string email UK
    boolean totp_enabled "Super Admin, 2FA required"
  }
```

### Tenant schema (one per lab)

```
erDiagram
  BRANCH ||--o{ STAFF_USER : employs
  STAFF_USER ||--o{ STAFF_BRANCH : "assigned via (Doc 02 v1.2)"
  BRANCH ||--o{ STAFF_BRANCH : "staffed via (Doc 02 v1.2)"
  STAFF_USER ||--o{ LOGIN_EVENT : generates
  BRANCH ||--o{ INVOICE : "issued at"
  PATIENT ||--o{ INVOICE : "billed on"
  REFERRAL_PARTNER |o--o{ INVOICE : "referred by"
  INVOICE ||--o{ INVOICE_ITEM : contains
  TEST ||--o{ INVOICE_ITEM : "billed as"
  PANEL ||--o{ PANEL_TEST : includes
  TEST ||--o{ PANEL_TEST : "member of"
  INVOICE ||--o{ PAYMENT : "paid by"
  INVOICE_ITEM ||--o{ SAMPLE : "collected for"
  SAMPLE ||--o{ SAMPLE_EVENT : "status history"
  SAMPLE ||--o{ SAMPLE_TEST : "expects results for (Doc 02 v1.2)"
  INVOICE_ITEM ||--o{ SAMPLE_TEST : "ordered as (Doc 02 v1.2)"
  TEST ||--o{ SAMPLE_TEST : "expected on (Doc 02 v1.2)"
  TEST ||--o{ REFERENCE_RANGE : "ranges for (Doc 02 v1.2)"
  SAMPLE ||--o{ RESULT : "measured by"
  TEST ||--o{ RESULT : "value for"
  STAFF_USER ||--o{ RESULT : "entered / approved by"
  RESULT ||--o{ CRITICAL_NOTIFICATION : "notified for (Doc 02 v1.2)"
  STAFF_USER ||--o{ CRITICAL_NOTIFICATION : "records (Doc 02 v1.2)"
  SAMPLE ||--o| REPORT : "reported in (per sample, v1)"
  REPORT ||--o{ REPORT_VERSION : versions
  REPORT ||--o{ REPORT_DELIVERY : "delivered via"
  REPORT ||--o{ REPORT_ACCESS_TOKEN : "opened through"
  REPORT ||--o{ NOTIFICATION : triggers
  REFERRAL_PARTNER ||--o{ REVENUE_SHARE_RULE : "paid under"
  PAYMENT ||--o{ SHARE_LEDGER_ENTRY : accrues
  REFERRAL_PARTNER ||--o{ SHARE_LEDGER_ENTRY : earns
  SETTLEMENT ||--o{ SETTLEMENT_LINE : "groups (Doc 02 v1.2)"
  SETTLEMENT_LINE }o--|| SHARE_LEDGER_ENTRY : "includes - membership only (Doc 02 v1.2)"
  REFERRAL_PARTNER ||--o{ SETTLEMENT : "statement for"
  STAFF_USER ||--o{ AUDIT_LOG : "actor in"
  PATIENT ||--o{ PATIENT_CONTACT : "contacts (Proposed)"
  PATIENT ||--o{ PATIENT_CONSENT : "consent (Proposed)"
  STAFF_USER ||--o{ PATIENT_CONSENT : "records consent (Proposed)"
  TEST ||--o{ TEST_PRICE : "priced by (Proposed)"
  PANEL ||--o{ TEST_PRICE : "priced by (Proposed)"
  BRANCH ||--o{ TEST_PRICE : "branch price (Proposed)"
  SAMPLE ||--o{ SAMPLE_TRANSFER : "transfers (Proposed)"
  BRANCH ||--o{ SAMPLE_TRANSFER : "from / to (Proposed)"
  STAFF_USER ||--o{ SAMPLE_TRANSFER : "transferred by (Proposed)"
  STAFF_USER ||--o{ TENANT_SETTING : "sets (Doc 02 v1.3)"
  STAFF_USER ||--o{ PASSWORD_RESET_TOKEN : "reset via (Proposed)"
  STAFF_USER ||--o{ EMAIL_VERIFICATION_TOKEN : "verified via (Proposed)"
  BRANCH {
    uuid id PK
    string name
    boolean is_collection_centre "true = collection centre - Doc 02 v1.3"
    boolean result_entry_enabled "owner switch for collection centres - Doc 02 v1.3"
  }
  STAFF_USER {
    uuid id PK
    uuid branch_id FK "nullable, home branch; NULL = tenant-wide"
    string role "owner / manager / reception / technician / pathologist"
    string email UK
    string password_hash "argon2"
    boolean totp_enabled
    string totp_secret "nullable, encrypted at rest"
    string totp_backup_codes_hash "array; nullable; argon2"
  }
  STAFF_BRANCH {
    uuid staff_user_id FK "composite PK - Doc 02 v1.2"
    uuid branch_id FK "composite PK - Doc 02 v1.2"
    boolean is_primary
  }
  PATIENT {
    uuid id PK
    string mrn UK "medical record number"
    string name
    string phone
    date dob
  }
  TEST {
    uuid id PK
    string code UK "CBC, LFT, HbA1c ..."
    string name
    numeric price "numeric(12,2)"
    string ref_range "reference range"
  }
  PANEL {
    uuid id PK
    string code UK
    string name
    numeric price "numeric(12,2)"
  }
  INVOICE {
    uuid id PK
    uuid patient_id FK
    uuid branch_id FK
    uuid partner_id FK "nullable"
    numeric total "numeric(12,2)"
    string status "unpaid / partial / paid / refunded"
  }
  PAYMENT {
    uuid id PK
    uuid invoice_id FK
    numeric amount "numeric(12,2)"
    string kind "payment / refund"
    string method "separate from kind"
    datetime paid_at
  }
  SAMPLE {
    uuid id PK
    string accession_id UK "Code128 barcode"
    uuid invoice_item_id FK
    uuid branch_id FK "collected at / transferred to"
    string status
    string rejection_reason_code "nullable - Doc 02 v1.2"
    string rejection_note "nullable - Doc 02 v1.2"
  }
  SAMPLE_EVENT {
    uuid id PK
    uuid sample_id FK
    string event "COLLECTED / RECEIVED / REJECTED ..."
    datetime at
  }
  SAMPLE_TEST {
    uuid id PK
    uuid sample_id FK
    uuid invoice_item_id FK
    uuid test_id FK "unique with sample_id - Doc 02 v1.2"
  }
  REFERENCE_RANGE {
    uuid id PK
    uuid test_id FK
    string sex "any / male / female"
    int age_min_days "int NOT NULL, CHECK >= 0"
    int age_max_days "int NULL = no upper bound"
    numeric low "numeric(10,3)"
    numeric high "numeric(10,3)"
    numeric critical_low "numeric(10,3) NULL - Doc 02 v1.2"
    numeric critical_high "numeric(10,3) NULL - Doc 02 v1.2"
    string unit
  }
  RESULT {
    uuid id PK
    uuid sample_id FK
    uuid test_id FK
    string value "validated vs reference range"
    string flag "low / normal / high / critical"
    string status "entered / approved / rejected / amended / withdrawn"
    uuid approved_by FK
  }
  CRITICAL_NOTIFICATION {
    uuid id PK
    uuid result_id FK
    string notified_name
    datetime notified_at
    boolean read_back
    uuid recorded_by FK "staff_user"
    datetime created_at "append-only, UPDATE and DELETE revoked"
  }
  REPORT {
    uuid id PK
    uuid sample_id FK
    string pdf_key "R2 / MinIO object key"
    string status
  }
  REPORT_VERSION {
    uuid id PK
    uuid report_id FK
    int version "corrections create a new version"
    string pdf_key
  }
  REPORT_DELIVERY {
    uuid id PK
    uuid report_id FK
    string channel "email / whatsapp"
    string status "PENDING / SENT / FAILED"
  }
  REPORT_ACCESS_TOKEN {
    uuid id PK
    uuid report_id FK
    string token_hash UK "random token, stored hashed"
    datetime expires_at "issued + 7 days"
    datetime revoked_at "nullable"
  }
  REFERRAL_PARTNER {
    uuid id PK
    string name "doctor or facility, record only, no login in v1"
    string phone
  }
  REVENUE_SHARE_RULE {
    uuid id PK
    uuid partner_id FK
    numeric percent "numeric(5,2), 0% seeded default"
    date effective_from
  }
  SHARE_LEDGER_ENTRY {
    uuid id PK
    uuid payment_id FK
    uuid partner_id FK
    numeric amount "numeric(12,2), negative row = reversal"
  }
  SETTLEMENT_LINE {
    uuid id PK
    uuid settlement_id FK
    uuid ledger_entry_id FK "share_ledger_entry - membership only; entry status derived from settlement.status"
  }
  SETTLEMENT {
    uuid id PK
    uuid partner_id FK
    string period "calendar month"
    numeric total "numeric(12,2)"
    string status "DRAFT / APPROVED / SENT"
    string statement_pdf_key
  }
  AUDIT_LOG {
    uuid id PK
    uuid actor_id FK
    string entity
    string action
    jsonb changes
    datetime at "append-only, UPDATE and DELETE revoked"
  }
  PATIENT_CONTACT {
    uuid id PK
    uuid patient_id FK
    string kind "email / phone / whatsapp - Proposed"
    string value
    boolean is_primary
  }
  PATIENT_CONSENT {
    uuid id PK
    uuid patient_id FK
    string channel "email / whatsapp - Proposed"
    datetime granted_at
    uuid granted_by FK "nullable"
    datetime revoked_at "nullable"
  }
  TEST_PRICE {
    uuid id PK
    uuid branch_id FK "nullable = tenant-wide - Proposed"
    uuid test_id FK "nullable, exactly one of test / panel"
    uuid panel_id FK "nullable, exactly one of test / panel"
    numeric price "numeric(12,2)"
    datetime effective_from
    datetime effective_to "nullable"
  }
  SAMPLE_TRANSFER {
    uuid id PK
    uuid sample_id FK
    uuid from_branch_id FK
    uuid to_branch_id FK
    uuid transferred_by FK "nullable"
    uuid received_by FK "nullable - Proposed"
    string status "open / received / cancelled / lost - Doc 02 v1.3"
    datetime dispatched_at "nullable - Doc 02 v1.3"
    datetime received_at "nullable - Doc 02 v1.3"
  }
  WEBHOOK_DELIVERY {
    uuid id PK
    string event
    string idempotency_key UK
    jsonb payload_jsonb "signed n8n webhook payload - Proposed"
    string status "PENDING / SENT / FAILED"
    int attempts
    datetime next_attempt_at "nullable"
  }
  PASSWORD_RESET_TOKEN {
    uuid id PK
    uuid staff_user_id FK
    string token_hash UK "argon2 - Proposed"
    string purpose "password_reset / email_verification / activation - Doc 02 v1.3"
    datetime expires_at
    datetime used_at "nullable"
  }
  EMAIL_VERIFICATION_TOKEN {
    uuid id PK
    uuid staff_user_id FK
    string token_hash UK "argon2 - Proposed, same shape as password reset"
    datetime expires_at
    datetime used_at "nullable"
  }
  TENANT_SETTING {
    uuid id PK
    string key UK "one row per setting key - Doc 02 v1.3"
    string value "setting value, stored as text"
    uuid updated_by FK "nullable, staff_user"
  }
```

OQ-15 is resolved in Doc 02 §11: one report per sample in v1 — the diagram shows that decision, and corrections are new REPORT\_VERSION rows. The seven entities marked Proposed (PATIENT\_CONTACT, PATIENT\_CONSENT, TEST\_PRICE, SAMPLE\_TRANSFER, WEBHOOK\_DELIVERY, PASSWORD\_RESET\_TOKEN, EMAIL\_VERIFICATION\_TOKEN) are specified in Doc 02 and listed in its §20. Doc 01 now also shows Doc 02 v1.2's SAMPLE\_TEST and STAFF\_BRANCH structures: SAMPLE\_TEST links each sample to its ordered invoice items and component tests, and STAFF\_BRANCH gives staff their branch assignments while tenant-wide roles (Lab Owner, Pathologist) have no branch. Doc 02 v1.2 also adds CRITICAL\_NOTIFICATION (append-only) and the critical, rejection and withdrawn columns shown above, and links the ledger to settlements only through SETTLEMENT\_LINE — SHARE\_LEDGER\_ENTRY carries no status and no settlement\_id. Ledger and audit behaviour is specified in sections 12 and 14.

### System context diagram

Who uses LabFlow and which external systems it talks to. Patients, lab staff, owners and the Super Admin all reach the React SPA; referral partners never log in — their monthly statement PDF arrives by email. Inside the platform the Django REST API works against PostgreSQL, Redis and S3 object storage and hands delivery to n8n, which sends through WhatsApp and email; errors are reported to Sentry.

**Diagram (visual in the original HTML):** LabFlow Platform · Patient · Referral Partner · Lab Staff · React SPA · Django REST API · n8n · PostgreSQL 16 · Redis · S3 Object Storage · Sentry · WhatsApp · Email Provider · Receptionist / Technician · Pathologist · Lab Owner / Branch Manager · Platform Super Admin · + Celery + Beat · SMTP / free tier · signed report link · HTTPS /api/v1 · statement PDF

```
flowchart LR
    Patient[Patient]
    Partner[Referral Partner]
    Staff[Lab Staff<br/>Receptionist / Technician / Pathologist]
    Owner[Lab Owner / Branch Manager]
    SuperAdmin[Platform Super Admin]

    subgraph LabFlow[LabFlow Platform]
        SPA[React SPA]
        API[Django REST API<br/>+ Celery + Beat]
        DB[(PostgreSQL 16)]
        Redis[(Redis)]
        Storage[(S3 Object Storage)]
        N8N[n8n]
    end

    WhatsApp[WhatsApp]
    Email[Email Provider<br/>SMTP / free tier]
    Sentry[Sentry]

    Patient -->|signed report link| SPA
    Email -->|statement PDF| Partner
    Staff --> SPA
    Owner --> SPA
    SuperAdmin --> SPA

    SPA -->|HTTPS /api/v1| API
    API --> DB
    API --> Redis
    API --> Storage
    API --> N8N
    N8N --> WhatsApp
    N8N --> Email
    API -.-> Sentry
```

## 10. Container diagram

The containers running on the single VPS, grouped in four layers. At the **Edge**, Caddy (:443, auto-HTTPS with on-demand TLS and the ask check) is the only public entry point: it serves the React SPA as static files and proxies API and admin traffic to Django. The **Application** layer is Django 6.1 + DRF (gunicorn, :8000), the Celery Worker — queues: default, reports, notifications, billing, referral\_partners, maintenance — and Celery Beat on cron schedules, which hands its work to Redis. The **Data layer** is PostgreSQL 16 (public + tenant\_\* schemas), Redis 7 (broker + cache) and Cloudflare R2 / MinIO for reports and bills. In **Ops**, self-hosted n8n receives signed webhooks from Django, and Sentry receives errors from Django and the worker (dashed lines).

**Diagram (visual in the original HTML):** Edge · Caddy · :443 auto-HTTPS · on-demand TLS + ask · Application · React SPA · Vite build, static · Django 6.1 + DRF · gunicorn, :8000 · Celery Worker · queues: default, reports, · notifications, billing, · referral\_partners, · maintenance · Celery Beat · cron schedules · Ops · n8n · self-hosted · Sentry · Data layer · PostgreSQL 16 · public + tenant\_\* schemas · Redis 7 · broker + cache · Cloudflare R2 / MinIO · reports, bills · static · API + admin · signed webhook · pre-signed GET

```
flowchart TB
    subgraph Edge
        Caddy["Caddy<br/>:443 auto-HTTPS<br/>on-demand TLS + ask"]
    end
    subgraph Application
        SPA["React SPA<br/>Vite build, static"]
        Django["Django 6.1 + DRF<br/>gunicorn, :8000"]
        Worker["Celery Worker<br/>queues: default, reports,<br/>notifications, billing,<br/>referral_partners,<br/>maintenance"]
        Beat["Celery Beat<br/>cron schedules"]
    end
    subgraph Ops
        N8N["n8n<br/>self-hosted"]
        Sentry[Sentry]
    end
    subgraph Data["Data layer"]
        PG[("PostgreSQL 16<br/>public + tenant_* schemas")]
        Redis[("Redis 7<br/>broker + cache")]
        R2[("Cloudflare R2 / MinIO<br/>reports, bills")]
    end
    Caddy -->|static| SPA
    Caddy -->|API + admin| Django
    SPA -->|pre-signed GET| R2
    Django --> PG
    Django --> Redis
    Worker --> PG
    Worker --> Redis
    Worker --> R2
    Beat --> Redis
    Django -.->|signed webhook| N8N
    Django -.-> Sentry
    Worker -.-> Sentry
```

## 11. Request lifecycle

1. Browser → Caddy (TLS, certificate on first visit after the ask check) → Django.
2. Middleware: correlation ID (X-Request-ID), tenant from host (search\_path), JWT auth.
3. Expired access token → 401 token\_expired → SPA calls `/api/v1/auth/refresh` (httpOnly cookie, rotated) → retry.
4. View reads or writes the tenant schema. Slow work is queued with tenant\_slug and an idempotency key (202).
5. Worker enters tenant\_context, does the job, records the result.

The access token lives only in memory; the refresh cookie is httpOnly, Secure, SameSite=Lax, scoped to `/api/v1/auth/`. SPA and API share one origin in production (no CORS).

### Request lifecycle sequence diagram

The same lifecycle drawn as a sequence, steps numbered as in the diagram. Caddy terminates TLS — on a first visit it runs the on-demand TLS check against the ask endpoint — and proxies to Django, where CorrelationIdMiddleware assigns X-Request-ID, TenantMainMiddleware sets `search_path = tenant_<slug>`, and JWTAuthentication checks the Bearer access token. If the token has expired, Django answers 401 with `code=token_expired`; the SPA refreshes through `POST /api/v1/auth/refresh` (httpOnly cookie, validated and rotated by Django), then retries the original request. The view reads and writes the tenant schema in PostgreSQL; async work (PDF, notifications, revenue-share) is enqueued in Redis with the queue, tenant\_slug and idempotency key, and the Celery Worker later delivers the task, enters `tenant_context(tenant_slug)`, queries or updates PostgreSQL, and records the task result in Redis.

**Diagram (visual in the original HTML):** Browser (React SPA) · Caddy · Django (DRF) · PostgreSQL · Redis · Celery Worker · HTTPS request (tenant subdomain) · On-demand TLS check (ask endpoint) on first visit · Proxy HTTP/1.1, forward X-Forwarded-\* · CorrelationIdMiddleware (assigns X-Request-ID) · TenantMainMiddleware (search\_path = tenant\_<slug>) · JWTAuthentication (Bearer access token) · alt · [Access token expired] · 401 with code=token\_expired · Caddy forwards 401 to Browser · POST /api/v1/auth/refresh (httpOnly cookie) · proxy · Validate refresh cookie, rotate · 200 {access, expires\_in} · Caddy forwards 200 to Browser · Retry original request · SELECT/INSERT/UPDATE in tenant schema · Rows · opt · [Work is async (PDF, notifications, revenue-share)] · enqueue Celery task · (queue, tenant\_slug, idempotency\_key) · task\_id · JSON / 204 / 4xx · HTTPS response · Deliver task · Enter tenant\_context(tenant\_slug) · Query/update · task result · 1 · 2 · 3 · 4 · 5 · 6 · 7 · 8 · 9 · 10 · 11 · 12 · 13 · 14 · 15 · 16 · 17 · 18 · 19 · 20 · 21 · 22 · 23 · 24

```
sequenceDiagram
    autonumber
    participant B as Browser (React SPA)
    participant C as Caddy
    participant D as Django (DRF)
    participant P as PostgreSQL
    participant R as Redis
    participant W as Celery Worker

    B->>C: HTTPS request (tenant subdomain)
    C->>C: On-demand TLS check (ask endpoint) on first visit
    C->>D: Proxy HTTP/1.1, forward X-Forwarded-*
    D->>D: CorrelationIdMiddleware (assigns X-Request-ID)
    D->>D: TenantMainMiddleware (search_path = tenant_<slug>)
    D->>D: JWTAuthentication (Bearer access token)
    alt Access token expired
        D-->>C: 401 with code=token_expired
        C-->>B: forwards 401
        B->>C: POST /api/v1/auth/refresh (httpOnly cookie)
        C->>D: proxy
        D->>D: Validate refresh cookie, rotate
        D-->>C: 200 {access, expires_in}
        C-->>B: forwards 200
        B->>C: Retry original request
    end
    D->>P: SELECT/INSERT/UPDATE in tenant schema
    P-->>D: Rows
    opt Work is async (PDF, notifications, revenue-share)
        D->>R: enqueue Celery task (queue, tenant_slug, idempotency_key)
        R-->>D: task_id
    end
    D-->>C: JSON / 204 / 4xx
    C-->>B: HTTPS response
    R->>W: Deliver task
    W->>W: Enter tenant_context(tenant_slug)
    W->>P: Query/update
    W-->>R: task result
```

## 12. Key end-to-end flows

```
sequenceDiagram
participant T as Technician
participant P as Pathologist
participant API as Django API
participant W as Celery worker
participant S3 as R2/MinIO
participant N as n8n
T->>API: POST /samples/{id}/results
API->>API: validate vs reference range
P->>API: POST /results/{id}/approve
API->>W: reports.generate_pdf (idempotency key)
API-->>P: 202
W->>S3: WeasyPrint PDF (Urdu + English)
W->>N: signed webhook (report link)
N->>API: callback on tenant host
API->>API: ReportDelivery = SENT
N-->>P: wa.me link for staff to click
```

### Flow A: Patient registration → bill → sample collection

The reception path, steps numbered as in the diagram: register patient → create invoice (Decimal totals) → payment → samples with Code128 accession IDs → SampleEvent COLLECTED → webhook → barcode labels printed in the browser. The receptionist works in the SPA against the Django API and the tenant schema in PostgreSQL. Creating the samples also enqueues `notify_sample_collected`; the Celery Worker posts a signed webhook to n8n, which sends a best-effort email and an optional WhatsApp link. The API returns the accession IDs and the SPA prints the Code128 barcode labels client-side.

**Diagram (visual in the original HTML):** Receptionist (SPA) · Django API · PostgreSQL (tenant schema) · Celery Worker · n8n · POST /api/v1/patients {name, phone, ...} · INSERT Patient · 201 {patient\_id} · POST /api/v1/invoices {patient\_id, items[]} · INSERT Invoice, InvoiceItem · compute totals with Decimal · 201 {invoice\_id, total, due} · POST /api/v1/invoices/{id}/payments {amount, method} · INSERT Payment · UPDATE Invoice status · 200 · POST /api/v1/samples {invoice\_id, tests[]} · INSERT Sample(s) with barcode (Code128, accession ID) · INSERT SampleEvent(COLLECTED) · enqueue notify\_sample\_collected · 201 {accession\_ids} · signed webhook (sample collected) · best-effort email (and optional WhatsApp link) · async — does not block the response · print Code128 barcode labels (client-side) · 1 · 2 · 3 · 4 · 5 · 6 · 7 · 8 · 9 · 10 · 11 · 12 · 13 · 14 · 15 · 16 · 17 · 18 · 19

```
sequenceDiagram
    autonumber
    participant R as Receptionist (SPA)
    participant API as Django API
    participant DB as PostgreSQL (tenant schema)
    participant W as Celery Worker
    participant N as n8n

    R->>API: POST /api/v1/patients {name, phone, ...}
    API->>DB: INSERT Patient
    API-->>R: 201 {patient_id}
    R->>API: POST /api/v1/invoices {patient_id, items[]}
    API->>DB: INSERT Invoice, InvoiceItem
    API->>API: compute totals with Decimal
    API-->>R: 201 {invoice_id, total, due}
    R->>API: POST /api/v1/invoices/{id}/payments {amount, method}
    API->>DB: INSERT Payment
    API->>DB: UPDATE Invoice status
    API-->>R: 200
    R->>API: POST /api/v1/samples {invoice_id, tests[]}
    API->>DB: INSERT Sample(s) with barcode (Code128, accession ID)
    API->>DB: INSERT SampleEvent(COLLECTED)
    API->>W: enqueue notify_sample_collected
    API-->>R: 201 {accession_ids}
    Note over W,N: async (does not block the response)
    W->>N: signed webhook (sample collected)
    N->>N: best-effort email to patient; WhatsApp click-to-send URL to staff
    R->>R: print Code128 barcode labels (client-side)
```

### Flow B: Result entry → approval → PDF → delivery

The clinical path, steps numbered as in the diagram. The technician enters results for a sample; the API stores the Result and ResultValue rows and validates them against the ReferenceRange. The pathologist approves: the API records a ResultApproval signed by the pathologist, marks the Result APPROVED, checks whether the report grouping trigger is met, and enqueues `reports.generate_pdf` in Redis with the scope and an idempotency key (202 to the pathologist). The Celery Worker loads the result(s) with patient, test and range, renders the PDF with WeasyPrint (HTML+CSS, Urdu RTL + English), stores it in object storage, and writes the Report, ReportVersion and ReportDelivery (PENDING) rows plus the verification token and QR payload. It then enqueues `notifications.deliver`; on delivery the worker sends n8n a signed webhook, n8n emails the patient the PDF link and calls back on the tenant subdomain, the delivery is marked SENT (channel=email), and the callback carries the WhatsApp click-to-send URL for staff (v1).

**Diagram (visual in the original HTML):** Technician · Pathologist · Django API · PostgreSQL · Redis · Celery Worker · Object Storage · n8n · Email · POST /api/v1/samples/{id}/results · INSERT Result, ResultValue · validate against ReferenceRange · 201 · POST /api/v1/results/{id}/approve · INSERT ResultApproval (signed by pathologist) · UPDATE Result status = APPROVED · check if report grouping trigger is met · enqueue reports.generate\_pdf(scope, idempotency\_key) · 202 {job\_id} · deliver reports.generate\_pdf · load Result(s) + Patient + Test + Range · WeasyPrint render (HTML+CSS, Urdu RTL + English) · PUT report.pdf · INSERT Report, ReportVersion, ReportDelivery(PENDING) · generate verification token + QR payload · enqueue notifications.deliver(report\_id) · deliver notifications.deliver · signed webhook {report\_id, patient\_phone, email, pdf\_url (7-day access URL), verify\_url, tenant\_slug} · send email with PDF link · callback OK (idempotent, on tenant subdomain; includes whatsapp\_url) · UPDATE ReportDelivery(SENT, channel=email) · UPDATE ReportDelivery SET whatsapp\_url · 1 · 2 · 3 · 4 · 5 · 6 · 7 · 8 · 9 · 10 · 11 · 12 · 13 · 14 · 15 · 16 · 17 · 18 · 19 · 20 · 21 · 22 · 23

```
sequenceDiagram
    autonumber
    participant T as Technician
    participant P as Pathologist
    participant API as Django API
    participant DB as PostgreSQL
    participant R as Redis
    participant W as Celery Worker
    participant S3 as Object Storage
    participant N as n8n
    participant E as Email

    T->>API: POST /api/v1/samples/{id}/results
    API->>DB: INSERT Result, ResultValue
    API->>API: validate against ReferenceRange
    API-->>T: 201
    P->>API: POST /api/v1/results/{id}/approve
    API->>DB: INSERT ResultApproval (signed by pathologist)
    API->>DB: UPDATE Result status = APPROVED
    API->>API: check if report grouping trigger is met
    API->>R: enqueue reports.generate_pdf(scope, idempotency_key)
    API-->>P: 202 {job_id}
    R->>W: deliver reports.generate_pdf
    W->>DB: load Result(s) + Patient + Test + Range
    W->>W: WeasyPrint render (HTML+CSS, Urdu RTL + English)
    W->>S3: PUT report.pdf
    W->>DB: INSERT Report, ReportVersion, ReportDelivery(PENDING)
    W->>DB: generate verification token + QR payload
    W->>R: enqueue notifications.deliver(report_id)
    R->>W: deliver notifications.deliver
    W->>N: signed webhook {report_id, patient_phone, email, pdf_url (7-day access URL), verify_url, tenant_slug}
    N->>E: send email with PDF link
    N->>API: callback OK (idempotent, on tenant subdomain; includes whatsapp_url)
    API->>DB: UPDATE ReportDelivery(SENT, channel=email)
    API->>DB: UPDATE ReportDelivery SET whatsapp_url = <returned>
    API-->>N: 200 OK
    Note over API,N: WhatsApp URL stored on ReportDelivery
```

### Flow C: Referral partner revenue-share and monthly settlement

The money path, steps numbered as in the diagram: payment on an invoice with a partner → RevenueShareRule resolved (partner + test category + branch) → `share_ledger_entry` row (Decimal amount; the ledger has no status and no settlement\_id column) on the paid amount, reversed by a new negative row when a refund is recorded — a refund is itself a `payment` row with `kind = refund` (`payment.kind`: payment | refund, separate from `payment.method`) → on the 1st of the month at 01:00 Asia/Karachi Beat enqueues the monthly settlement task → the worker takes the ledger entries not yet in any `settlement_line`, groups them by partner, sums with Decimal, and drafts a Settlement with a `settlement_line` per ledger entry — an entry's status is derived from its settlement's status via `settlement_line → settlement.status` → Lab Owner reviews and approves in the SPA → the statement PDF is emailed to the referral partner (v1). Ledger is append-only.

**Diagram (visual in the original HTML):** Billing · Django API · PostgreSQL · Celery Beat · Celery Worker · n8n · 1st of month, 01:00 Asia/Karachi · Owner reviews and approves in SPA · POST /api/v1/invoices/{id}/payments (with referral\_partner\_id) · INSERT Payment · resolve RevenueShareRule (partner + test category + branch) · INSERT share\_ledger\_entry (Decimal amount; no status) · 200 · enqueue referral\_partners.generate\_monthly\_settlements · via Redis · SELECT share\_ledger\_entry WHERE period = last\_month AND no settlement\_line yet · group by partner, sum with Decimal · INSERT Settlement (DRAFT) + settlement\_line per ledger entry · no ledger update — entry status derived from settlement\_line → settlement.status · signed webhook (settlement drafts ready) · email lab owner · POST /settlements/{id}/approve · Lab Owner (SPA) · enqueue referral\_partners.finalize\_settlement(id) · UPDATE Settlement status = APPROVED (entry status derived from it) · UPDATE Settlement SET statement\_pdf\_key · render statement PDF (WeasyPrint) · PUT statement.pdf → R2 / MinIO · signed webhook (settlement approved) · email statement PDF to referral partner (v1) · 1 · 2 · 3 · 4 · 5 · 6 · 7 · 8 · 9 · 10 · 11 · 12 · 13 · 14 · 15 · 16 · 17 · 18 · 19 · 20 · 21

```
sequenceDiagram
    autonumber
    participant B as Billing
    participant API as Django API
    participant DB as PostgreSQL
    participant Beat as Celery Beat
    participant Redis as Redis
    participant W as Celery Worker
    participant N as n8n
    participant S3 as R2 / MinIO
    participant LabOwner as Lab Owner (SPA)

    B->>API: POST /api/v1/invoices/{id}/payments (with referral_partner_id)
    API->>DB: INSERT Payment
    API->>DB: resolve RevenueShareRule (partner + test category + branch)
    API->>DB: INSERT share_ledger_entry (Decimal amount; no status, no settlement_id)
    API-->>B: 200
    Note over Beat,W: 1st of month, 01:00 Asia/Karachi
    Beat->>Redis: enqueue referral_partners.generate_monthly_settlements
    Redis->>W: deliver
    W->>DB: SELECT share_ledger_entry WHERE period = last_month AND no settlement_line yet
    W->>W: group by partner, sum with Decimal
    W->>DB: INSERT Settlement (DRAFT) + settlement_line per ledger entry
    W->>W: no ledger update — entry status derived from settlement_line -> settlement.status
    W->>N: signed webhook (settlement drafts ready)
    N->>N: email lab owner
    Note over W,N: Owner reviews and approves in SPA
    LabOwner->>API: POST /api/v1/settlements/{id}/approve
    API->>W: enqueue referral_partners.finalize_settlement(id)
    W->>DB: UPDATE Settlement status = APPROVED
    W->>W: render statement PDF (WeasyPrint)
    W->>S3: PUT statement.pdf
    W->>DB: UPDATE Settlement SET statement_pdf_key
    W->>N: signed webhook (settlement approved, statement_pdf_key)
    N->>N: email statement PDF to referral partner (v1)
```

**Resolved (Doc 02 §11, OQ-15):** one report per sample in v1; a result approved after its report is final produces a new report version, never an edit to the existing PDF — Doc 03 inherits this. **Resolved (Doc 02 §12, OQ-16):** share is computed per payment on the paid amount (one ledger entry per payment); discounts need no separate ledger row, and a refund is a compensating negative entry in the current open period if the original period is closed — Doc 05 inherits this.

## 13. Background jobs and n8n

| Queue | Purpose | Retries |
| --- | --- | --- |
| default | General tasks, small emails | 3, backoff 5 s to 125 s |
| reports | PDF generation (CPU heavy) | 5, 10 s to 5 min |
| notifications | Delivery through n8n | 5, 30 s to 30 min |
| billing / referral\_partners / maintenance | Reminders; monthly settlements; cleanup | 3 / 3 / 1 |

Every task is idempotent. There is no custom dead-letter queue: exhausted tasks leave a FAILED row, Sentry alerts, and a 15-minute Beat task retries failed deliveries. Beat (Asia/Karachi): daily 09:00 due reminders; every 15 min retry deliveries; 1st at 01:00 settlements; daily 03:00 token cleanup. Tenant migrations are not a Celery task.

### n8n protocol

1. Django emits an event; the payload is `{event, tenant_slug, callback_url, idempotency_key, timestamp, data}`, signed with HMAC-SHA256 (`N8N_WEBHOOK_SECRET`).
2. n8n verifies the signature, rejects timestamps older than 5 minutes, de-duplicates on the idempotency key, and performs the side effect.
3. **Tenant context for callbacks:** n8n calls `callback_url` on the tenant’s own subdomain, so normal tenant resolution applies. The endpoint also requires the body’s tenant\_slug to match the resolved tenant (403 otherwise). The bearer key is a platform secret in env (`N8N_CALLBACK_KEY`, plus `_NEXT` for rotation), not a database table.

**WhatsApp in v1:** n8n builds a `wa.me` click-to-send link and staff click it (no receipts, not unattended). Upgrade path is the WhatsApp Cloud API; Meta moved to per-message pricing in 2025 as far as I know, so check pricing before relying on any free tier.

## 14. Security overview

- JWT access 15 min (memory) + rotating refresh cookie 7 days; TOTP 2FA required for Lab Owner, Branch Manager, Pathologist, Super Admin; argon2; RBAC with object-level scoping.
- Audit rows for every write touching money, results or reports, append-only via REVOKE per tenant schema.
- HTTPS and HSTS everywhere; encrypted backups (age, Proposed); secrets only in env and GitHub Actions secrets.
- **Patient report access:** random token in a link, stored hashed, valid 7 days, staff can resend or revoke. The backend checks it, then redirects to a pre-signed storage URL valid about 15 minutes.
- Public verify endpoint returns only valid, report\_id and issued\_at. Sentry `before_send` strips patient fields.

## 15. Data, frontend, deployment

- **Storage:** nightly encrypted pg\_dump of public and every tenant schema to object storage (7 daily, 4 weekly), monthly restore rehearsal. Redis holds broker, short-TTL cache and rate limits, no patient data. Reports are not deleted in v1; as far as I know R2 free tier gives about 10 GB, which at roughly 150 KB per report is tens of thousands of reports.
- **Frontend:** separate SPA, TanStack Query for server state, Zustand for UI only, tenant from host, English and Urdu with RTL, money formatted from API strings and never recomputed.
- **Compose services:** caddy, backend (gunicorn :8000), worker, beat, frontend (built into Caddy in prod), postgres, redis, minio (dev only), n8n. Networks: edge and internal; n8n cannot reach postgres. Environments: local (`*.localhost`), staging, production, same Compose file with different .env.

```
{
on_demand_tls {
ask http://backend:8000/internal/tls-check
interval 2m
burst 5
}
}

*.labflow.app, labflow.app {
tls { on_demand }

handle /api/* { reverse_proxy backend:8000 }
handle /admin/* { reverse_proxy backend:8000 }
handle /static/* { reverse_proxy backend:8000 }
handle /media/* { reverse_proxy backend:8000 }
handle /healthz { reverse_proxy backend:8000 }
handle /readyz { reverse_proxy backend:8000 }
handle /internal/* { respond 404 }

handle {
root * /srv/spa
try_files {path} /index.html
file_server
}
}
```

Env vars: DJANGO\_SECRET\_KEY, DATABASE\_URL, REDIS\_URL, JWT\_SIGNING\_KEY, REPORT\_LINK\_TTL\_DAYS=7, REPORT\_SIGNED\_URL\_TTL\_SECONDS=900, R2\_\* , N8N\_WEBHOOK\_SECRET, N8N\_CALLBACK\_KEY, SENTRY\_DSN, PLATFORM\_BASE\_DOMAIN.

## 16. Observability, performance, testing

- **Observability:** JSON logs with request\_id, tenant\_slug and user\_id; `/healthz`, `/readyz`; Sentry free tier with alerts on exhausted tasks.
- **Scaling order:** reports worker on a second VPS → PgBouncer → split worker queues → managed Postgres. Cap about 200 items per report. First visit to a new subdomain pays one certificate issuance. No microservices on the path.
- **Testing:** pytest unit and integration, mandatory cross-tenant suite on every PR, OpenAPI schema snapshot, Playwright E2E for the three flows, one manual k6 run before launch. CI: ruff, mypy, eslint, tsc, pytest, pip-audit, npm audit, bandit, trivy, docker build, deploy on tag.

## 17. Risks and mitigations

| Risk | Impact | Likelihood | Mitigation |
| --- | --- | --- | --- |
| Scope creep for a solo developer | High | High | Fixed scope in Doc 10; new ideas marked Proposed |
| django-tenants sharp edges | High | Medium | Deploy-script migrations, staging rehearsals, short migrations |
| WhatsApp without a paid API | Medium | Medium | Email first, click-to-send link, upgrade path |
| Patient data privacy | High | Medium | Minimisation, RBAC, audit, signed links, encrypted backups |
| Single VPS failure | High | Medium | Nightly encrypted backups, restore runbook |
| Duplicate Celery work (double PDFs or revenue-share rows) | High | Medium | Idempotency keys, unique constraints |
| Urdu RTL bugs in WeasyPrint | Medium | Medium | Bundled font, PDF snapshot tests |
| On-demand TLS abuse or rate limits | Medium | Low | Ask endpoint allows known hosts only |
| Ethical and legal risk of referral payments | Medium | Medium | Neutral naming, configurable rules, owner approval, audit |
| Free-tier limits, timezone bugs, XSS, domain expiry | Low–Medium | Medium | Quota alerts, Asia/Karachi everywhere, CSP and in-memory token, multi-year domain |

## 18. Architecture Decision Records

This table is the summary of record for each ADR: the decision taken and the main alternative rejected.

| ADR | Decision | Main alternative rejected |
| --- | --- | --- |
| 001 | Modular monolith | Microservices, serverless |
| 002 | Django 6.1 + DRF | FastAPI, Flask |
| 003 | Schema per tenant (django-tenants) | Database per tenant, tenant\_id tables |
| 004 | React SPA, separate frontend | Next.js, Django templates |
| 005 | Short JWT + httpOnly rotating refresh cookie | Server sessions, refresh in localStorage |
| 006 | Celery + Redis | RQ, Dramatiq, cron |
| 007 | WeasyPrint for bilingual PDFs | wkhtmltopdf, Chromium, ReportLab |
| 008 | Self-hosted n8n, callbacks on the tenant host | Celery only, paid SaaS |
| 009 | R2 in prod, MinIO locally | Local disk, paid S3 |
| 010 | Decimal and numeric(12,2) for money | Float, integer paisa |
| 011 | Caddy with on-demand TLS | Wildcard cert with DNS plugin, Traefik, NGINX |
| 012 | WhatsApp click-to-send in v1 | Cloud API, unofficial automation, SMS |
| 013 | Neutral, configurable referral partner revenue share | Hard-coded commission |

> **ADR-012 amended — 2026-12-24.** The owner-approved locked design of **5 Dec 2026** adds the Meta WhatsApp Cloud API with a rule-based bot in Django (`docs/WhatsApp-Inbox.md`, Doc 06 §16). It supersedes ADR-012, OQ-01 and §13 wherever they rule out the Cloud API or unattended WhatsApp replies. Click-to-send stays for staff report delivery. The bot ships switched off until Meta credentials are configured. The original text above is kept for the record.

## 19. Decisions resolved and open questions

| # | Decision |
| --- | --- |
| OQ-01 | WhatsApp click-to-send in v1; check Meta pricing before any change |
| OQ-02 | Subdomains only with on-demand TLS |
| OQ-03 | Code128 barcodes |
| OQ-04, 05 | No tenant\_migration\_status table; yes to a thin common/events bus |
| OQ-06, 07 | Signed report link, 7 days, staff can resend; monthly statement PDF only, portal in v2 |
| OQ-08 | Starter catalogue: CBC, LFT, RFT, HbA1c, Lipid Profile, Blood Sugar, Urine R/E, TSH |
| OQ-09 | PKR only |
| OQ-10, 11, 12 | No custom dead-letter queue; one manual k6 run; no report deletion in v1 |
| OQ-13, 14 | Calendar-month settlements; revenue share on paid amount, reversed on refund |
| OQ-15 | Resolved in Doc 02 §11: one report per sample in v1; corrections are new report versions — Doc 03 inherits |
| OQ-16 | Resolved in Doc 02 §12: share per payment on the paid amount (one ledger entry per payment); discounts need no ledger row; refunds are compensating negative entries in the current open period if the original is closed — Doc 05 inherits |

**Still open:** OQ-17 real domain name and VPS (before Doc 10).

## 20. Glossary and document map

**Accession ID** unique sample ID printed as Code128 · **Panel** group of tests · **Reference range** normal range for a result · **Referral partner** referring doctor or facility with a configurable revenue share · **Settlement** monthly statement of revenue share · **Idempotency key** makes a task or webhook safe to retry · **On-demand TLS** certificate issued on first request after an ask check.

| # | Document |
| --- | --- |
| 01 | Architecture Overview (this page) |
| 02 | Database Schema |
| 03 | Core Lab Modules |
| 04 | Multi-Branch and Tenancy |
| 05 | Revenue-Share Module |
| 06 | Automation Layer (n8n) |
| 07 | Frontend Architecture |
| 08 | Security and Cross-Cutting |
| 09 | Development Guidelines |
| 10 | Delivery Plan |
