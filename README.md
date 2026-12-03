# LabFlow

> **Multi-tenant SaaS for diagnostic laboratories in Pakistan.**
> One codebase, one deployment — every lab gets its own isolated database schema,
> its own branches, its own staff, its own price list, and its own reports.
> A patient registers once, a sample is collected once, and the result travels
> from the bench to an approved, printable, WhatsApp-deliverable report —
> without a paper register, a phone call to chase a report, or a spreadsheet
> to settle a referral partner.

[![CI](https://github.com/kamrandebugging/LabFlow/actions/workflows/ci.yml/badge.svg)](https://github.com/kamrandebugging/LabFlow/actions/workflows/ci.yml)
![Python](https://img.shields.io/badge/Python-3.12-blue)
![Django](https://img.shields.io/badge/Django-6.1-green)
![React](https://img.shields.io/badge/React-18-blue)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-blue)
![Status](https://img.shields.io/badge/Status-Pre--pilot%20%E2%80%94%20active%20development-orange)
![i18n](https://img.shields.io/badge/i18n-English%20%2B%20Urdu-teal)

**Author:** Muhammad Kamran — Lahore, Pakistan ·
[GitHub](https://github.com/kamrandebugging) ·
[LinkedIn](https://www.linkedin.com/in/kamran-debug) ·
Planned domain: **labflow.pk** (locked 1 Dec 2026 — see [Domain](#domain--costs-planned))

---

## ⚠️ Read this first — honest status (3 Dec 2026)

LabFlow is **in active development and pre-pilot**. It is not a live production
system yet, and this README does not pretend otherwise.

| Item | State on `main` (head `464d7cd`, 2 Dec 2026) |
|---|---|
| Codebase | `main` after PR #75 merged (`ca38205`) + CI fix (`464d7cd`) — the biggest merge of the build so far (189 files, +40,168 lines). |
| Pilot deployment | **Deferred.** Pilot + demo video wait for manual testing of all dashboards and credential rotation to finish. See `labflow-manual-test-checklist-pre-deploy.md`. |
| Round 2 live fixes | A 94-defect fix run (G-01–G-94, from a second localhost walkthrough) was reported 89/94 fixed with a new Verification Lab, and pushed to branch `labs/sampleslab-critical-fixes` (`2b1cbc108`, 101 files). **It is not merged to `main` yet and its claims are not independently verified.** Nothing in that run is counted as done here until a live re-check passes. |
| Domain | `labflow.pk` is locked as the domain; `labflow.app` is owned by someone else (registered 2019, expires Oct 2027) and cannot be used. `labflow.pk` is **not yet registered** — final availability and price are confirmed at purchase time. |
| FBR / tax invoicing | **Explicitly out of the December 2026 scope.** Do not expect FBR features in this codebase. |
| WhatsApp patient bot | Locked design, in the December final scope — **planned, not shipped on `main`**. See [Automation & WhatsApp](#automation--whatsapp-patient-reports). |
| Demo data | Demo tenants are seeded with synthetic fixtures only. Real lab data must never be seeded. |

If you are evaluating this project — a recruiter, a lab owner, or a future
contributor — the numbers in [At a glance](#at-a-glance) were counted from
this repository on 3 Dec 2026, and every count says how it was counted.
Where the code and the old docs disagree, this README follows the code and
says so in [Known drift & limitations](#known-drift--limitations).

---

## Table of contents

- [What LabFlow is](#what-labflow-is)
- [At a glance](#at-a-glance)
- [Who uses it — roles](#who-uses-it--roles)
- [Product tour — what each module does](#product-tour--what-each-module-does)
- [Architecture](#architecture)
- [Multi-tenancy — how isolation actually works](#multi-tenancy--how-isolation-actually-works)
- [End-to-end flows](#end-to-end-flows)
- [Data model & ERD](#data-model--erd)
- [Status machines — the exact values in code](#status-machines--the-exact-values-in-code)
- [Backend map](#backend-map)
- [Frontend map](#frontend-map)
- [Design system — Veyla](#design-system--veyla)
- [Security](#security)
- [Automation & WhatsApp patient reports](#automation--whatsapp-patient-reports)
- [Connected Services](#connected-services)
- [API](#api)
- [Local development](#local-development)
- [Configuration](#configuration)
- [Deployment](#deployment)
- [Domain & costs (planned)](#domain--costs-planned)
- [Testing & CI](#testing--ci)
- [Repository map](#repository-map)
- [Documentation index](#documentation-index)
- [Decisions log — what is locked](#decisions-log--what-is-locked)
- [Roadmap — what is next, what is not](#roadmap--what-is-next-what-is-not)
- [Known drift & limitations](#known-drift--limitations)
- [FAQ](#faq)
- [Glossary](#glossary)

---

## What LabFlow is

A diagnostic lab in Pakistan runs on paper registers, phone calls, and memory:
a patient walks in, pays at the counter, gives a sample, and then the family
keeps calling — *"report ready hai?"* Meanwhile the pathologist approves
results on paper, the accountant closes the day in a notebook, and referral
partners (the small collection points and doctors who send patients) are
settled from a spreadsheet at month end, if anyone remembers.

LabFlow replaces that whole chain with one system:

1. **Register** the patient once, with phone number and consent.
2. **Bill** them once — invoice, payment, discount, credit note, void — with a
   printed invoice that carries an `INV-…` number, not a database UUID.
3. **Collect** the sample with a Code128 accession ID and a printable barcode
   label, and track it branch to branch.
4. **Enter** results against reference ranges, with automatic Low / Normal /
   High / Critical flags — never a guessed flag.
5. **Approve** through a pathologist queue, oldest first, with a mandatory
   note on rejection and an undo window before the report is delivered.
6. **Deliver** a versioned, printable PDF report — and, once the WhatsApp
   automation ships, straight to the patient's WhatsApp on request.
7. **Close the day** per branch, reconcile cash, and **settle** referral
   partners from a ledger, not from memory.

On top of the lab itself sits a **platform owner console**: LabFlow's owner
provisions new labs, manages plans and subscriptions, reviews demo requests,
and watches platform health — without ever seeing inside a tenant's clinical data.

### What LabFlow is not

- Not a hospital system. No admissions, no wards, no pharmacy.
- Not a FBR tax system. FBR invoicing is out of scope (see status box).
- Not a medical-advice system. The AI/automation layer never interprets a
  result and never gives medical advice — status, PDF, timings and location
  only. That is a locked guardrail, not a suggestion.
- Not a demo with fake numbers. Where the product shows a number, it comes
  from real data. Demo screens show real seeded data, which is often zero —
  the system never invents a figure to look busy.

---

## At a glance

Counts below were taken from `main` (`464d7cd`) on 3 Dec 2026. Re-count them
with the command in the right-hand column before quoting them anywhere else.

| Fact | Value | How it was counted |
|---|---|---|
| Backend | Django **6.1** + DRF, Python ≥ 3.12 | `backend/pyproject.toml` pins `django>=6.1,<6.2` |
| Frontend | React 18 + TypeScript + Vite + Tailwind CSS | `frontend/package.json` |
| Database | PostgreSQL 16, schema-per-tenant (`django-tenants`) | `docker-compose.yml` (`postgres:16.4`), `backend/apps/core` |
| Cache / broker | Redis 7.4 + Celery 5.6 (worker + beat) | `docker-compose.yml`, `backend/pyproject.toml` |
| Object storage | MinIO locally, Cloudflare R2 in production | `docker-compose.yml`, `.env.example` |
| Edge proxy | Caddy 2.8.4 | `docker-compose.yml`, `infra/Caddyfile` |
| Automation | n8n 1.70.0 (self-hosted) | `docker-compose.yml` |
| Django model classes | **62** | `grep -rh "models.Model)" backend/apps/*/models.py \| wc -l` |
| Backend app packages | **16** | `ls backend/apps/` |
| Backend Python files | **467** | `find backend -name "*.py" \| wc -l` |
| Frontend screen components | **65** `*Screen.tsx` files | `find frontend/src/features -name "*Screen.tsx" \| wc -l` |
| Frontend files | 188 `.tsx` + 80 `.ts` under `frontend/src` | `find frontend/src -name "*.tsx" / "*.ts" \| wc -l` |
| Frontend routes | **77** `<Route>` elements | `grep -c "<Route" frontend/src/App.tsx` |
| API routes (inventory) | **317** | `docs/api-inventory.json` (`route_count`, generated by `manage.py api_inventory`) |
| Roles | **5** — Owner, Manager, Reception, Technician, Pathologist | `backend/apps/accounts/models.py` (`Role`) |
| Languages | English + Urdu, 11 i18n namespaces each | `frontend/src/locales/{en,ur}/*.json` |
| Spec docs | Docs 01–10 (HTML) + `DESIGN.md` (Veyla tokens) | `docs/` |
| CI | Lint, type checks, 5-way pytest split, build, Gitleaks, dependency audit | `.github/workflows/ci.yml` |

```mermaid
%% Codebase composition — file counts on main, 3 Dec 2026 (src only, see table above)
pie title Code files by area (counted 3 Dec 2026)
    "Backend Python (467)" : 467
    "Frontend TSX (188)" : 188
    "Frontend TS (80)" : 80
```

> **A note on the Django version.** Doc 01 still says "Django 5" and
> `backend/README.md` still says "Django 5". The code moved on: LAB-49
> Phase 3.5 pinned Django **6.1.x** in `backend/pyproject.toml`, and that pin
> is what this README reports. The old docs are stale on this point — see
> [Known drift](#known-drift--limitations).

---

## Who uses it — roles

Five staff roles exist in code (`Role` in `backend/apps/accounts/models.py`).
The platform decides which of the four creatable roles a lab may use; the
tenant server is the only source of truth and a role list sent by a client is
never trusted (`backend/apps/accounts/role_config.py`). Owner is always
enabled and can never be disabled. A newly provisioned lab starts with
Owner + Reception + Technician enabled by default.

| Role | Canonical key | What they do in LabFlow |
|---|---|---|
| Lab Owner | `owner` | Owns the lab. Dashboards, Day Close approval, staff & roles, prices & ranges, settlements, settings. The only role that is always enabled. |
| Branch Manager | `manager` | Runs a branch day to day. Dashboards, staff oversight, branch operations. |
| Receptionist / Collection Staff | `reception` | Registers patients, raises invoices, takes payments, collects samples, prints labels and invoices, answers "is my report ready?". |
| Lab Technician | `technician` | Works the worklist, enters results, manages samples through collection → received → in process → ready. |
| Pathologist | `pathologist` | Reviews the approvals queue (oldest first), approves or rejects with a mandatory note, amends approved results through a new-version chain, handles critical values. |

Each role gets its **own dashboard** (`OwnerDashboardScreen`,
`ManagerDashboardScreen`, `ReceptionistDashboardScreen`,
`TechnicianDashboardScreen`, `PathologistDashboardScreen`) — the home screen
is not one generic page with things hidden, it is a different desk per job.

The platform side has its own accounts (`PlatformUser`) — platform staff are
not tenant staff, and tenant staff cannot reach platform routes.

---

## Product tour — what each module does

### For the patient-facing counter

- **Patients** — register once, keep a history. Phone number is captured at
  registration (it is what the WhatsApp bot will later match on). Contacts
  and consent are separate records (`PatientContact`, `PatientConsent`), not
  loose fields on the patient row.
- **Billing / Invoices** — one invoice per patient per branch, with line
  items per test/panel, discount with a reason, partial and full payments,
  credit notes, line cancellations, voids, and a printable invoice. Invoice
  numbers are `INV-…` on the printed document; the list view must show that
  number, not a UUID prefix (a known gap — see
  [Known drift](#known-drift--limitations)). Idempotency keys guard against
  double-charging on retries.
- **Samples** — full-page detail, never a drawer (a locked UX decision for
  this module). Collect in two steps, accession with a Code128 ID, print a
  barcode label (single or bulk), receive, transfer between branches, reject
  with a coded reason (unlabelled, mislabelled, hemolyzed, insufficient
  volume, wrong tube, clotted, lipemic, damaged transport, barcode issue,
  other), and recollect from the original sample — the recollection keeps a
  link back to the sample it replaces.

### For the bench and the pathologist

- **Worklist** — what the technician must do next, per branch.
- **Result entry** — one measured value per test per sample, stored as text
  verbatim. The flag is nullable by design: `NULL` means qualitative or
  unparseable, and the system never guesses a flag.
- **Approvals queue** — the pathologist's desk. Oldest first, detail drawer
  with a timeline, approve / decline, and an **Undo toast** — undo works only
  before the PDF is generated or the WhatsApp message is delivered. A
  rejection needs a mandatory note.
- **Result detail & Amend** — verdict-first design: the verdict is the first
  thing on the page, in English and Urdu, with dark mode. Amending an
  approved result creates a **new row** that supersedes the old one
  (`Result.supersedes`); history is never overwritten.
- **Reports** — a report is one sample's patient-facing document, versioned
  (`ReportVersion`). Statuses: Draft → Final → Amended, or Void (never
  soft-deleted). PDF generation is guarded: a second request while one is
  running gets `409 generation_already_running`. Reports are delivered as
  signed, time-limited links from object storage.
- **Exceptions & Critical Notifications** — anything that needs a human now:
  critical values, missing reference ranges, and other exceptions, in the
  Veyla design language. A critical threshold that was never configured shows
  as "Not configured" — which is a data gap to fix, not a UI bug to hide
  (across the three seeded tenants checked — sampleslab / ahad /
  demo_lhr — all 150 tests have a reference range and none has a
  critical threshold configured).

### For the money

- **Test Catalog** — tests, panels, prices per branch, and reference ranges
  (by sex and age band, with effective dates). Thresholds are edited with a
  protection-threshold planner: drag the critical low/high and see the live
  percentage flagged *before* saving.
- **Day Close** — per branch, per business day: close the day, reconcile,
  reopen only through a recorded reopen request with an approver. Money
  rules are unchanged by any redesign — a UI pass never silently changes a
  money rule.
- **Referral Partners** — the doctors and collection points who send
  patients. Rules per partner, a share ledger, monthly settlement
  statements (Draft → Approved → Sent → Paid), and statement PDFs. The
  ledger is append-only in spirit: corrections go through new entries, voids
  and cancellations — never an edit that rewrites history.
- **Reports (analytics)** — the Veyla Reports screen: one metric switcher
  (Checks / Pass rate / Median time / Declined), 7d / 14d period, "Compare
  with the period before" (dashed line = previous period), export CSV.
  Switching the metric changes everything — chart, KPI card, best/hardest
  day — because "best day" means something different for median time than
  it does for declined count.

### For the owner and the platform

- **Settings** — tenant settings, branches, staff & roles (permission
  matrix), account & security (merged into Settings as a Security tab).
- **Connected Services** — see [Connected Services](#connected-services).
- **Help** — role-filtered guides (each role sees only its own guides),
  "Contact us" support tickets, and a "What's new" changelog. Guides only
  ever cover features that actually exist — never a guide for an unbuilt
  feature.
- **Platform owner console** (`/platform/*`) — overview, labs list and
  detail, provisioning a new lab, subscriptions, demo requests, users,
  access control, audit log, platform settings, and platform health.
  Provisioning is real: a new tenant gets a real schema, not a demo row.

---

## Architecture

LabFlow is a monorepo (Doc 09 §4.1). One repository, three runtimes that
matter: a Django API, a React SPA, and the automation layer — all behind one
edge proxy, on two Docker networks that never mix.

```mermaid
flowchart TB
    subgraph Internet["Internet"]
        Patient["Patient<br/>WhatsApp / report link"]
        Staff["Lab staff<br/>browser (EN / Urdu)"]
        Owner["Platform owner<br/>browser"]
    end

    subgraph Edge["Edge network — public"]
        Caddy["Caddy 2.8<br/>reverse proxy + TLS<br/>subdomain routing"]
    end

    subgraph App["Internal network — no public route"]
        SPA["React 18 SPA<br/>Vite + Tailwind<br/>65 screens"]
        API["Django 6.1 + DRF<br/>317 API routes<br/>schema-per-tenant"]
        Worker["Celery worker<br/>PDFs, deliveries"]
        Beat["Celery beat<br/>scheduled jobs"]
        N8N["n8n 1.70<br/>webhooks + automation"]
    end

    subgraph Data["Internal network — data"]
        PG[("PostgreSQL 16<br/>public schema +<br/>one schema per tenant")]
        Redis[("Redis 7.4<br/>broker + cache")]
        S3[("MinIO / R2<br/>report PDFs,<br/>statements, exports")]
    end

    Patient --> Caddy
    Staff --> Caddy
    Owner --> Caddy
    Caddy --> SPA
    Caddy --> API
    Caddy --> N8N
    SPA --> API
    API --> PG
    API --> Redis
    API --> S3
    Worker --> PG
    Worker --> S3
    Beat --> Redis
    N8N --> API
    %% Security invariant (Doc 01 §15): n8n NEVER talks to Postgres directly.
    N8N -.->|"❌ no direct DB access<br/>(by design)"| PG
```

### Why this shape

| Decision | Reason | Where it lives |
|---|---|---|
| Monorepo | One PR can change the API, the screen, and the spec together; CI gates the whole thing at once. | Repo root (Doc 09 §4.1) |
| Django + DRF, not a microservice fleet | One team, one deployable, one transaction boundary for money and clinical state. | `backend/` |
| Schema-per-tenant Postgres | A bug in one lab's query cannot read another lab's patients — the database itself enforces it, not just application code. | `backend/apps/core`, Doc 02 §4, Doc 04 |
| React SPA, API-only backend | The backend never renders HTML for staff; the SPA is a separate build artifact (`frontend-dist` in CI). | `frontend/`, `.github/workflows/ci.yml` |
| Celery worker + beat | PDF generation, deliveries and scheduled jobs run off the request path, with an in-flight guard per report. | `docker-compose.yml` (`worker`, `beat`) |
| n8n behind the API, never the DB | Automation calls signed API callbacks; it cannot reach Postgres directly, so a compromised workflow cannot dump clinical tables. | `docker-compose.yml`, Doc 06 §5 |
| Caddy at the edge | One ingress, TLS, subdomain routing per tenant, and the `/admin/` allowlist gate. | `infra/Caddyfile` |
| Two Docker networks | `edge` (Caddy + n8n webhook surface only) and `internal` (backend, workers, Postgres, Redis, MinIO). | `docker-compose.yml` header (Doc 01 §15) |

### Request path, in one paragraph

A staff member opens `https://<lab>.labflow.pk` (planned domain). Caddy
routes by subdomain to the SPA; the SPA calls `/api/v1/…` with a JWT; Django
resolves the tenant from the subdomain, switches to that tenant's Postgres
schema, checks the staff role against the route, runs the service, writes an
audit row, and returns. A report PDF is never generated on the request —
it is enqueued to Celery, stored in MinIO/R2, and served as a signed link.

---

## Multi-tenancy — how isolation actually works

```mermaid
flowchart LR
    subgraph Public["public schema — platform only"]
        Tenant["Tenant<br/>schema_name, domain,<br/>plan, enabled_roles"]
        Domain["Domain<br/>tenant ↔ hostname"]
        Plan["Plan / Subscription<br/>SubscriptionPayment"]
        PUser["PlatformUser<br/>platform staff"]
        PAudit["PlatformAudit"]
    end

    subgraph T1["tenant_sampleslab — one lab"]
        B1["Branch × N"]
        S1["StaffUser × N"]
        P1["Patient / Invoice / Sample<br/>Result / Report"]
    end

    subgraph T2["tenant_ahad — another lab"]
        B2["Branch × N"]
        S2["StaffUser × N"]
        P2["Patient / Invoice / Sample<br/>Result / Report"]
    end

    Tenant --> T1
    Tenant --> T2
    Domain --> Tenant
    Plan --> Tenant
```

Rules that the code enforces, not just documents:

- **One schema per tenant.** `Tenant` and `Domain` live in the public
  schema (`django-tenants` `TenantMixin` / `DomainMixin`); every clinical and
  billing table lives in the tenant's own schema. Cross-tenant reads require
  an explicit schema switch — there is no "just query all patients" path.
- **Branch scoping inside a tenant.** Most tenant models carry
  `branch_scope_field` (for example `Sample.branch_id`,
  `Invoice.branch_id`, `Result` via `sample__branch_id`) and use
  `BranchScopedManager`. A branch user sees their branch's work, not the
  whole lab's, unless their role allows more.
- **Role enablement is server-side.** The platform stores `enabled_roles`
  on the public `Tenant` row; every staff create/edit re-checks it. A client
  can ask for any role it likes — the server decides.
- **Platform ≠ tenant.** Platform users, plans, subscriptions, demo
  requests and platform audit live in the public schema. Platform staff do
  not get a tenant login by virtue of being platform staff.
- **Provisioning is a real operation.** `backend/apps/platform/provisioning.py`
  creates the tenant, the schema, the domain and the default roles — it does
  not insert a demo row and call it a lab.

> Demo tenants that exist in seeds (for example `sampleslab`, `ahad`,
> `demo_lhr`) are **synthetic fixtures for local development and
> verification**. They are not customers and their data is not real.

---

## End-to-end flows

### 1. The patient journey — register to report in hand

```mermaid
flowchart LR
    A["🚶 Patient walks in"] --> B["📝 Reception registers<br/>patient + phone + consent"]
    B --> C["🧾 Invoice raised<br/>tests / panels, discount<br/>with reason"]
    C --> D["💵 Payment taken<br/>partial or full"]
    D --> E["🧪 Sample collected<br/>Code128 accession ID<br/>+ barcode label"]
    E --> F["🔬 Worklist → result entry<br/>flag vs reference range"]
    F --> G["👩‍⚕️ Pathologist approval<br/>oldest first, note on reject"]
    G -->|Approved| H["📄 Report finalised<br/>versioned PDF"]
    G -->|Rejected| F
    H --> I["📱 Patient gets report<br/>link / print / WhatsApp*"]
    H --> J["✏️ Amend later?<br/>new result row supersedes"]
    J --> H

    %% * WhatsApp delivery is the planned automation (Dec scope), not yet on main.
```

### 2. Sample lifecycle — the state machine

```mermaid
stateDiagram-v2
    [*] --> Collected : collect (2 steps)
    Collected --> Received : receive at lab
    Collected --> Rejected : coded rejection
    Received --> InProcess : bench work starts
    InProcess --> Ready : all results in
    Ready --> [*] : report finalised
    Rejected --> Collected : recollect (linked to original)
    Collected --> Cancelled : cancel
    Received --> Cancelled : cancel
```

Sample statuses in code (`Sample.Status`): `collected`, `received`,
`in_process`, `ready`, `rejected`, `cancelled`. Rejection reasons are a
closed list of 10 codes — free-text "other" exists, but the code is what
reporting counts.

### 3. Result approval — who touches a result, and in what order

```mermaid
sequenceDiagram
    autonumber
    participant T as Technician
    participant W as Worklist / Result entry
    participant P as Pathologist (Approvals)
    participant R as Report (PDF)
    participant Pt as Patient

    T->>W: Enter value (verbatim text)
    W->>W: Flag vs reference range<br/>(NULL = unparseable, never guessed)
    W->>P: Result ENTERED → approvals queue
    P->>P: Oldest first, detail + timeline
    alt Approve
        P->>R: APPROVED → finalise, version +1
        R->>Pt: Signed PDF link (7-day)
    else Reject (mandatory note)
        P->>W: REJECTED → back to entry
    else Undo (before PDF / WhatsApp delivery)
        P->>P: Undo toast reverses decision
    end
    Note over P,R: Amend = NEW result row<br/>supersedes old row; history kept
```

### 4. Money flow — invoice to settlement

```mermaid
flowchart TB
    Inv["Invoice<br/>UNPAID → PARTIAL → PAID<br/>REFUNDED / CANCELLED / VOIDED"]
    Pay["Payment<br/>kind + method"]
    CN["CreditNote<br/>+ CreditNoteVoid"]
    DC["DayClose<br/>per branch per day<br/>+ DayCloseReopen"]
    RP["ReferralPartner<br/>+ RevenueShareRule"]
    Led["ShareLedgerEntry<br/>append-only ledger"]
    Set["Settlement<br/>DRAFT → APPROVED<br/>→ SENT → PAID"]
    PDF["Statement PDF<br/>in object storage"]

    Inv --> Pay
    Inv --> CN
    Inv --> DC
    Inv -->|referral_partner| RP
    RP --> Led
    Led --> Set
    Set --> PDF
    Pay --> DC
```

Two invariants worth knowing:

- **Money rules do not change in a redesign.** A UI/UX pass on billing,
  settlements or Day Close must keep the money rules byte-for-byte; if a
  redesign needs a rule change, that is a separate, explicit decision.
- **Voids and credit notes are records, not deletions.** An invoice void,
  a credit-note void and a line cancellation each have their own model
  (`InvoiceVoid`, `CreditNoteVoid`, `InvoiceLineCancelled`) with who did it
  and when. History is corrected by adding a record, never by editing one.

---

## Data model & ERD

62 Django model classes across 16 app packages. The diagram below is the
**core** ERD — every relationship shown comes from a `ForeignKey` /
`OneToOneField` in `backend/apps/*/models.py`. Peripheral models
(`AuditLog`, `DataExport`, `WebhookDelivery`, `LoginEvent`,
`NotificationTemplate`, `IntegrationUsage`, and the platform audit/invitation
tables) are listed in the [Backend map](#backend-map), not drawn, so the
diagram stays readable.

```mermaid
erDiagram
    Tenant ||--o{ Domain : has
    Tenant ||--o{ Subscription : has
    Tenant ||--o{ Branch : has
    Tenant ||--o{ StaffUser : employs
    Plan ||--o{ Subscription : priced_by

    Branch ||--o{ StaffUser : staffed_by
    Branch ||--o{ Patient : serves
    Branch ||--o{ Invoice : bills_at
    Branch ||--o{ Sample : holds
    Branch ||--o{ DayClose : closes

    StaffUser ||--o{ Sample : collects
    StaffUser ||--o{ Result : enters
    StaffUser ||--o{ ResultApproval : decides
    StaffUser ||--o{ DayClose : closes

    Patient ||--o{ PatientContact : has
    Patient ||--o{ PatientConsent : grants
    Patient ||--o{ Invoice : billed_on

    Invoice ||--o{ InvoiceItem : contains
    Invoice ||--o{ Payment : paid_by
    Invoice ||--o{ Sample : produces
    Invoice }o--o| ReferralPartner : referred_by
    Invoice ||--o{ CreditNote : credited_by
    Invoice ||--o| InvoiceVoid : voided_by

    InvoiceItem }o--o| Test : for_test
    InvoiceItem }o--o| Panel : for_panel

    Test ||--o{ TestPrice : priced_by_branch
    Test ||--o{ ReferenceRange : ranged_by
    Test ||--o{ Result : measured_as
    Panel ||--o{ PanelTest : contains
    PanelTest }o--|| Test : includes

    Sample ||--o{ SampleTest : ordered_as
    Sample ||--o{ SampleEvent : logged_by
    Sample ||--o{ SampleTransfer : moved_by
    Sample ||--o{ Result : yields
    Sample ||--o{ Report : reported_as
    SampleTest }o--|| Test : for_test
    Sample }o--o| Sample : recollected_from

    Result ||--o{ ResultApproval : reviewed_by
    Result ||--o| Result : supersedes
    Result }o--o| CriticalNotification : triggers

    Report ||--o{ ReportVersion : versioned_as
    Report ||--o{ ReportDelivery : delivered_by
    Report ||--o{ ReportAccessToken : accessed_by

    ReferralPartner ||--o{ RevenueShareRule : ruled_by
    ReferralPartner ||--o{ ShareLedgerEntry : earns
    ReferralPartner ||--o{ Settlement : settled_by
    RevenueShareRule ||--o{ ShareLedgerEntry : generates
    Settlement ||--o{ SettlementLine : itemised_by
    ShareLedgerEntry ||--o{ SettlementLine : included_in

    Integration ||--o{ IntegrationUsage : metered_by
    Notification ||--o{ NotificationTemplate : rendered_from

    Tenant {
        uuid id
        string schema_name
        string name
        json enabled_roles
    }
    Branch {
        uuid id
        string name
        string code
    }
    Patient {
        uuid id
        string full_name
        string phone
        string sex
        date date_of_birth
    }
    Invoice {
        uuid id
        string status
        decimal subtotal
        decimal discount_amount
        decimal total
        string idempotency_key
        date business_date
    }
    Sample {
        uuid id
        string accession_id
        string status
        datetime collected_at
        string rejection_reason_code
    }
    Result {
        uuid id
        string value
        string unit
        string flag
        string status
        string amend_reason
    }
    Report {
        uuid id
        string status
        int current_version
        string generation_status
        datetime finalised_at
    }
    Test {
        uuid id
        string name
        string code
        string unit
    }
    ReferenceRange {
        uuid id
        string sex
        int age_min_days
        int age_max_days
        decimal low
        decimal high
    }
    Settlement {
        uuid id
        string period
        string status
        decimal total
    }
```

### Reading the ERD — the five relationships that matter most

1. **`Patient → Invoice → Sample → Result → Report`.** That chain is the
   product. Everything else is branches, money, or administration hanging
   off it.
2. **`Result.supersedes → Result` (self-FK).** Amendments never mutate.
   A correction is a new row pointing at the row it replaces.
3. **`Sample.recollected_from → Sample` (self-FK).** A recollection is a
   new sample linked to the rejected original — the chain is auditable.
4. **`Invoice.referral_partner → ReferralPartner`, then `ShareLedgerEntry`
   → `SettlementLine` → `Settlement`.** Referral money is computed from the
   ledger, not typed into a settlement by hand.
5. **`Report → ReportVersion` + `ReportAccessToken`.** A report has
   versions and signed access tokens; the PDF a patient opens is a specific
   version through a specific token, not "the current file".

---

## Status machines — the exact values in code

These are copied from the `TextChoices` in the models, not paraphrased from
a spec. If a value is not in this table, the code does not have it.

| Model | Field | Values |
|---|---|---|
| `Sample` | `status` | `collected` · `received` · `in_process` · `ready` · `rejected` · `cancelled` |
| `Sample` | `rejection_reason_code` | `unlabelled` · `mislabelled` · `hemolyzed` · `insufficient_volume` · `wrong_tube` · `clotted` · `lipemic` · `damaged_transport` · `barcode_issue` · `other` |
| `Result` | `status` | `entered` · `approved` · `rejected` · `amended` · `withdrawn` |
| `Result` | `flag` | `low` · `normal` · `high` · `critical` — or `NULL` (qualitative / unparseable; never guessed) |
| `Invoice` | `status` | `unpaid` · `partial` · `paid` · `refunded` · `cancelled` · `voided` |
| `Report` | `status` | `draft` · `final` · `amended` · `void` (void, never soft-deleted) |
| `Report` | `generation_status` | `idle` · `running` · `failed` |
| `Settlement` | `status` | `DRAFT` · `APPROVED` · `SENT` · `PAID` · `CANCELLED` |
| `SampleTransfer` | `status` | (transfer workflow — see `backend/apps/samples/models.py`) |
| `Payment` | `kind` / `method` | See `backend/apps/billing/models.py` (`Payment.Kind`, `Payment.Method`) |

All status fields above are `CHECK`-constrained at the database level, not
just validated in Python. An invalid status cannot be written even by a
buggy migration or a raw SQL insert that respects the constraint.

---

## Backend map

16 app packages under `backend/apps/`. The table gives each app's job and
its headline models — the full model list is 62 classes; the ERD above
draws the core.

| App | Job | Headline models |
|---|---|---|
| `accounts` | Staff identity: login, JWT, TOTP 2FA, password policy, step-up auth, throttling, staff CRUD, role enablement | `StaffUser`, `Role`, `LoginEvent`, `PasswordResetToken`, `StaffBranch` |
| `audit` | Immutable audit trail for tenant actions | `AuditLog` |
| `automation` | Signed n8n callbacks: HMAC verification, payload handling, webhook deliveries | `WebhookDelivery` |
| `billing` | Invoices, payments, credit notes, voids, Day Close | `Invoice`, `InvoiceItem`, `Payment`, `CreditNote`, `DayClose`, `DayCloseReopen`, `BranchDay`, `InvoiceVoid`, `CreditNoteVoid`, `InvoiceLineCancelled` |
| `branches` | Branches and branch scoping (the `BranchScopedManager` every tenant query goes through) | `Branch` |
| `catalog` | Tests, panels, branch prices, reference ranges | `Test`, `Panel`, `PanelTest`, `TestPrice`, `ReferenceRange` |
| `core` | Tenancy, settings, middleware, exceptions, throttling, observability (Sentry), safe outbound fetch | `Tenant`, `Domain`, `TenantSetting` |
| `integrations` | External services: registry, credentials handling, usage metering | `Integration`, `IntegrationUsage` |
| `notifications` | Notification templates and delivery records | `Notification`, `NotificationTemplate` |
| `partners` | Referral partners, revenue-share rules, ledger, settlements, statement PDFs | `ReferralPartner`, `RevenueShareRule`, `ShareLedgerEntry`, `Settlement`, `SettlementLine` |
| `patients` | Patients, contacts, consent | `Patient`, `PatientContact`, `PatientConsent` |
| `platform` | The public schema: tenants, plans, subscriptions, provisioning, demo requests, platform auth, platform settings | `Tenant`, `Domain`, `Plan`, `Subscription`, `SubscriptionPayment`, `PlatformUser`, `DemoRequest`, `PlatformSetting`, `TenantFeatureFlag` |
| `reports` | Patient reports, versions, deliveries, signed access, PDF generation + analytics queries | `Report`, `ReportVersion`, `ReportDelivery`, `ReportAccessToken` |
| `results` | Results, approvals, critical notifications, flagging engine | `Result`, `ResultApproval`, `CriticalNotification` |
| `samples` | Samples, sample tests, events, transfers, accession counters, daily stats | `Sample`, `SampleTest`, `SampleEvent`, `SampleTransfer`, `AccessionCounter` |
| `support` | Support tickets and changelog entries (the Help screen's backend) | `SupportTicket`, `ChangelogEntry` |

Key backend facts:

- **Python ≥ 3.12, Django 6.1, DRF 3.18, `django-tenants` 3.7.**
  Celery pinned to the 5.6 line (5.7/kombu 5.7 fail to import
  `cached_property` at startup — pinned until upstream fixes it).
- **IDs are UUIDs** (`gen_random_uuid` as the DB default) on the main
  models. Human-facing numbers (`INV-…`, accession IDs) are separate,
  formatted fields — never the raw UUID shown to a user.
- **Money is `Decimal(12, 2)`.** No floats anywhere near an invoice,
  a payment, a ledger entry or a settlement.
- **Auth:** JWT (HS256, its own signing key, distinct from
  `DJANGO_SECRET_KEY`), Argon2 password hashing, TOTP 2FA with encrypted
  secrets (Fernet) and hashed backup codes, temporary master passwords on
  provisioning (`must_change_password` until changed), step-up auth for
  sensitive actions, login throttling, session registry.
- **PDFs:** WeasyPrint for report/invoice/statement PDFs; `qrcode` for
  accession and access codes.
- **Observability:** Sentry (backend + React), structured audit logs,
  health endpoint for the platform.

---

## Frontend map

React 18 + TypeScript + Vite + Tailwind CSS. State with React Query and
Zustand; routing with React Router v7; icons with Lucide; i18n with
i18next (English + Urdu). The build fails if i18n keys are missing
(`node ../scripts/check-i18n.mjs` runs before `tsc` in `npm run build`).

### Feature folders (17)

| Folder | Screens / job |
|---|---|
| `features/auth` | Staff login, 2FA, tenant enrolment, forced password change |
| `features/billing` | Invoice list/detail/new, invoice print, Day Close |
| `features/catalog` | Test catalog, test panels |
| `features/controls` | Controls desk (see note below) |
| `features/dashboard` | The five role dashboards |
| `features/help` | Help — Guides / Contact us / What's new |
| `features/integrations` | Connected Services |
| `features/layout` | Tenant layout, navigation |
| `features/partners` | Partners list/detail/dashboard, rules, ledger, settlements |
| `features/patients` | Patient list/register/detail/edit/history |
| `features/platform` | The whole `/platform/*` owner console |
| `features/reports` | Reports list/detail, exceptions, patient report access, link-expired |
| `features/results` | Worklist, result entry, approvals queue, result detail, amend |
| `features/samples` | Sample list/detail, collect (2 steps), accessioning, labels (single + bulk) |
| `features/screens` | Screen catalog viewer (`/screens` — the design reference browser) |
| `features/settings` | Tenant settings, branches, staff, account & security |
| `features/staff` | Staff screen (permission matrix) |

### Routes — tenant side (selection)

77 `<Route>` elements in total in `frontend/src/App.tsx`. Tenant routes
include `/`, `/patients`, `/patients/:id`, `/patients/:id/history`,
`/invoices`, `/invoices/:id`, `/invoices/:id/print`, `/invoices/new`,
`/samples`, `/samples/:id`, `/samples/collect/step1`,
`/samples/collect/step2`, `/samples/labels`, `/samples/:id/label`,
`/worklist`, `/results`, `/results/entry/:sampleId`, `/results/:id`,
`/results/:id/amend`, `/results/approvals`, `/approvals`, `/reports`,
`/reports/:id`, `/report-access/:token`, `/exceptions`, `/catalog`,
`/catalog/tests`, `/catalog/panels`, `/settings`, `/settings/branches`,
`/settings/staff`, `/settings/tenant`, `/settings/account`,
`/settings/exports`, `/settings/integrations`, `/partners`,
`/partners/:id`, `/partners/:id/rules`, `/partners/:id/dashboard`,
`/partners/ledger`, `/settlements`, `/settlements/:id`,
`/billing/day-close`, `/help`, `/login`, `/login/2fa`, `/login/enroll`.

Platform routes live under `/platform/*`: `/platform`, `/platform/overview`,
`/platform/tenants`, `/platform/tenants/:id`, `/platform/tenants/new`,
`/platform/subscriptions`, `/platform/subscriptions/:id`,
`/platform/demo-requests`, `/platform/demo-requests/:id`,
`/platform/users`, `/platform/access`, `/platform/access/:tenantId`,
`/platform/audit`, `/platform/health`, `/platform/settings`,
`/platform/enroll`, `/platform/login`, `/platform/login/2fa`.

> **Controls — a rejected design, honestly labelled.** The 15 Controls
> screens were built to a "Controls Desk" design and the owner rejected
> that design outright (Dec 2026). The code exists on `main`, the design
> does not have approval, and a replacement direction is still owed. Do
> not present Controls screenshots as the approved product.

### Internationalisation

- 11 namespaces per language: `auth`, `billing`, `common`, `help`,
  `partners`, `patients`, `reports`, `results`, `samples`, `settings`,
  `settlements` — in `frontend/src/locales/en/*.json` and
  `frontend/src/locales/ur/*.json`.
- Urdu is a first-class language in the product, not a translation layer
  bolted on: the pathologist desk, the verdict-first screens and the help
  guides are designed to read in Urdu, and the language switcher is in the
  top bar.
- A missing or mismatched key fails the build. Leaked raw keys
  (`account.password_title`, `{{months}}`) in the UI are treated as bugs,
  not cosmetic issues.

---

## Design system — Veyla

The tenant dashboards use the **Veyla** look, converted from the Veyla
Trust & Safety desk concept (code_and_chill) and locked 15 Nov 2026. It
replaced the earlier neumorphism theme on tenant screens; the platform
console is untouched by that decision. `DESIGN.md` at the repo root is the
single source of truth for tokens — this section summarises it, it does not
replace it.

| Token | Value | Use |
|---|---|---|
| Page background | `#EAECEC` | Page canvas |
| Card surface | `#FEFFFF` | Cards, panels, modals |
| Near-black (brand / worst) | `#121011` | Primary headings, worst-state chip, "+ New" button |
| Teal accent | `#CAE2E0` | Active nav indicator, secondary pills, brand accents |
| Teal accent text | `#133835` | Text on the teal tint |
| Font | **Inter only** | Everything |

Design rules that reviewers actually check:

- **Soft elevation over hard borders.** Cards rely on subtle background
  contrast (`#FEFFFF` on `#EAECEC`) and soft shadows, not heavy outlines.
- **Dark mode is a semantic flip, not an inversion.** In light mode the
  highest-risk state is near-black (`#121011`) with white text; in dark
  mode it flips to crisp white with near-black text. A naive inversion
  would get this wrong.
- **Theme toggle = circular reveal** from the top-bar moon button.
- **Motion is part of the design, not decoration.** Letter-by-letter
  cascades and keyword pops, not flat slides — generic slide animation
  reads as "AI slop" and gets rejected in review.
- **Data parity can never be 100% with the Veyla demo.** The Veyla demo
  reloads and randomises its numbers; LabFlow shows real data, which on a
  fresh tenant is mostly zero. Never invent numbers to match the demo.
- **15 screens are locked to Veyla designs** (Approvals, Result Detail,
  Amend, Exceptions, Catalog Tests, Catalog Panels, Connected Services,
  Reports, Settings, Help, Staff, Settlements, Day Close, Referral
  Partners, Branches), each locked screen-by-screen from screenshots.
  Account & Security is not a separate screen — it is a tab inside
  Settings.

---

## Security

Security is a feature of this repo, not a paragraph. The points below name
the mechanism and where it lives, so they can be checked.

| Control | Mechanism | Where |
|---|---|---|
| Tenant isolation | Schema-per-tenant Postgres; cross-tenant read needs an explicit schema switch | `backend/apps/core`, Doc 02 §4, Doc 04 |
| Branch isolation | `BranchScopedManager` + `branch_scope_field` on tenant models | `backend/apps/branches/scoping.py` |
| Authentication | JWT (own signing key), Argon2 hashes, session registry, throttling | `backend/apps/accounts/` |
| Second factor | TOTP with QR enrolment, Fernet-encrypted secret at rest, hashed backup codes | `backend/apps/accounts/models.py`, `frontend/.../TwoFactorAuthScreen.tsx` |
| Step-up auth | Sensitive actions re-challenge the user | `backend/apps/accounts/step_up.py` |
| Passwords | Policy + HIBP check (opt-in), forced change on temporary passwords | `backend/apps/accounts/password_policy.py` |
| Secrets | Zero secrets committed; fail-fast env validation — a missing required variable aborts `docker compose up` by name, never a silent default | `docker-compose.yml` header, `.env.example`, `.gitleaks.toml` |
| Network | Two Docker networks; n8n cannot reach Postgres directly | `docker-compose.yml` (Doc 01 §15) |
| Webhooks | HMAC-SHA256 signatures on Django → n8n; signed callbacks back, with key rotation (`N8N_CALLBACK_KEY_NEXT`) | `backend/apps/automation/`, Doc 06 §5 |
| Audit | Append-only audit log (tenant + platform) | `backend/apps/audit/`, `backend/apps/platform/` |
| Error tracking | Sentry, with a scrubber wired in | `backend/apps/core/observability.py` |
| Supply chain | Gitleaks secrets scan + `pip-audit` / `npm audit` in CI | `.github/workflows/ci.yml`, `.gitleaks.toml` |
| API hardening | OWASP API Top 10 (2023) audit completed 10 Nov 2026 — API2 + API8 rated Critical; the full report is `docs/security/api-security-10-report.md` and the fix prompt is `docs/security/api-security-10-prompt.md` | `docs/security/` |

### Known security gaps — stated plainly

An honest README lists what is still open. These are recorded findings,
not rumours; fix order is the owner's call, one small step at a time,
and credential rotation is the owner's alone — never handed to an agent
and never pasted in chat.

- **Committed secrets in history** (including a real Fernet TOTP key in
  the public repo at one point). Rotation of leaked test credentials must
  complete before any production use.
- **TOTP enrolment bypass** and **cross-branch BOLA** were among the top
  gaps in the API security audit. Do not assume 2FA or branch scoping is
  airtight until the fix prompt's phases are run and re-verified.
- **`/admin/` is gated by a Caddy allowlist that is NOT enabled by
  default** (`docs/api-inventory.json`). Enabling it is an operator step.
- **OpenAPI docs are gated by `DOCS_ENABLED`** — off in production.

---

## Automation & WhatsApp patient reports

### What is locked

Locked 9 Nov 2026, and moved into the **December 2026 final scope** on
1 Dec 2026 (build it and live-check it inside December — no longer
deferred past pilot/demo):

> A patient messages the lab on WhatsApp and asks for a report — status
> or the ready PDF — in **English, Urdu, or Roman Urdu**. The bot matches
> the sender's WhatsApp number to the number stored for that patient, and
> only then answers.

**Guardrail (locked, non-negotiable):** the AI never interprets a result
and never gives medical advice. Status + PDF + timings / location only.

**How it works (build plan: `~/workspace/n8n/whatsapp-patient-reports-build-plan.md`, Phases 0–6):**

```mermaid
flowchart LR
    P["Patient WhatsApp"] --> WA["Meta WhatsApp<br/>Business Cloud API"]
    WA --> N8N["n8n webhook<br/>(public URL)"]
    N8N --> AI["OpenAI<br/>intent + language<br/>status / send_pdf / general"]
    AI --> DB["LabFlow Postgres<br/>READ-ONLY user<br/>n8n never writes"]
    DB -->|number matches<br/>Patient.phone| OK["Reply: status or<br/>PDF via signed link"]
    DB -->|no match| NO["Reply: clarification<br/>no report disclosed"]
```

- Needs: a WhatsApp Business Cloud account + number, a public webhook
  URL, and OpenAI for intent/language detection. Estimated running cost
  in the plan: ~PKR 0–400/month.
- n8n gets a **read-only** Postgres user (`SELECT` only). It never writes
  to LabFlow tables.
- Signed 7-day report links already exist in the product; the bot hands
  the patient that link, it does not invent a new delivery channel.

### What is actually in the repo today

Be precise here: the WhatsApp bot is **not shipped on `main`**. In the
repo, `n8n/workflows/` contains only a `.gitkeep` — the workflows live in
the build plan and in the local n8n workspace, not in this repository yet.
The automation that *is* in the repo is the signed-callback plumbing
(`backend/apps/automation/`), the settlement-delivery webhook
(`N8N_WEBHOOK_URL`), and the n8n service in Docker Compose. Do not demo
the WhatsApp bot from this checkout and claim it is live.

---

## Connected Services

A locked new screen (**Settings → Connected Services**, 1 Dec 2026) with
two tabs — it is an extra screen, not a replacement for the Controls
screens:

1. **Connected** — every external service with status (On / Limited /
   Off), calls today, cost today, slowest call, latency, uptime. Real data
   only, never invented; a service that is not available shows as
   Coming soon (disabled).
2. **Add a source** — a catalog of connectable services with region and
   cost per call/message, and a Connect button that opens a setup/test
   flow. No auto-charge; connecting needs Owner permission.

| Service | Purpose |
|---|---|
| WhatsApp Business Cloud | Patient report bot + delivery |
| Email SMTP | Transactional mail, password resets |
| SMS Gateway | OTP / notifications where WhatsApp is not used |
| R2 storage | Report PDFs, statements, exports |
| n8n | Automation and communication workflows |
| OpenAI | Intent / language detection for the WhatsApp bot |
| Payment gateway | Online payments (catalogued; integration scope is separate) |

---

## API

- **Style:** Django REST Framework, versioned under `/api/v1/…`,
  OpenAPI via `drf-spectacular` (`/api/schema/`, `/api/docs/`,
  `/api/redoc/` — gated by `DOCS_ENABLED`).
- **Inventory:** `docs/api-inventory.json` is generated by
  `manage.py api_inventory` and records **317 routes** with their
  permissions and roles. If you are adding an endpoint, regenerate the
  inventory and check that the roles on the route are the roles you meant.
- **Regenerate types:** `make types` regenerates the OpenAPI schema
  (`schema.yml`) and the TypeScript types from it. The frontend never
  hand-writes a type the backend owns.
- **Auth:** JWT bearer tokens; login, logout, 2FA enrol/verify, password
  reset, forced password change, and step-up endpoints live under
  `/api/v1/auth/…`.
- **Errors:** a second PDF generation while one is running returns
  `409 generation_already_running`; report generation failure is visible
  on the report screen with a re-enqueue action.
- **Throttling:** per-route throttling, including on auth and report
  endpoints (see `apps/core/throttling.py`,
  `apps/reports/throttling.py`, `apps/accounts/throttling.py`).

---

## Local development

### Prerequisites

- Docker + Docker Compose (the supported path — the whole stack runs in
  containers)
- Python 3.12 + Poetry (only if you run the backend outside Docker)
- Node.js (see `frontend/package.json` engines — Vite 7, Vitest 5) + npm
- `make`
- No real secrets. Ever. Copy the example file and generate local values.

### Quickstart

```bash
# 1. Clone and enter the repo
git clone https://github.com/kamrandebugging/LabFlow.git
cd LabFlow

# 2. Environment — copy the template and fill in LOCAL values only
cp .env.example .env
# Generate the secrets locally, e.g.:
#   python -c "import secrets; print(secrets.token_urlsafe(48))"   # DJANGO_SECRET_KEY
#   python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"  # LABFLOW_TOTP_ENCRYPTION_KEY
# Never commit .env. Never paste a real key into a chat, a ticket, or a prompt.

# 3. Start the stack (compose file is at the REPO ROOT)
docker compose up -d
# Services: postgres, redis, minio (+ minio-init), backend, worker, beat, n8n, caddy

# 4. Apply migrations across shared + tenant schemas
make migrate

# 5. Seed demo tenants with synthetic fixtures (never real data)
make seed

# 6. Frontend (separate terminal, for live reload)
cd frontend && npm install && npm run dev
# Backend API: http://localhost:8000 (behind Caddy per compose) · SPA: http://localhost:5173
```

> **⚠️ Makefile drift — read before you run `make up`.**
> The root `Makefile`'s `up` target runs
> `docker compose -f infra/docker-compose.yml up -d`, but there is **no**
> `infra/docker-compose.yml` in the repo — `infra/` holds only the
> `Caddyfile` and a README, and the real compose file is the repo-root
> `docker-compose.yml`. Until the Makefile is fixed, start the stack with
> the root command above, not `make up`. The remaining `make` targets
> below are accurate as written.

### `make` targets (from the root `Makefile`, verbatim)

| Target | What it does |
|---|---|
| `make help` | Lists the development commands |
| `make up` / `make down` | Start / stop the Docker Compose stack — **see drift note above for `up`** |
| `make test` | Runs the backend test suite (`test-backend`) |
| `make test-backend` | `pytest` against PostgreSQL + Redis |
| `make test-frontend` | `npm test -- --run` (Vitest) in `frontend/` |
| `make test-e2e` | Playwright end-to-end tests in `frontend/` |
| `make lint` | Backend Ruff check |
| `make format` | Backend Ruff format |
| `make typecheck` | Mypy strict checks on backend `tests/` + `config/` |
| `make seed` | `seed_demo_tenant` — demo tenants + platform harness (Doc 09 §16.3) |
| `make migrate` | `migrate_schemas --shared`, then `--tenant` (Doc 02 §15) |
| `make types` | Regenerate OpenAPI schema (`schema.yml`) via drf-spectacular |

Frontend checks live in `frontend/package.json`: `npm run lint`
(ESLint, zero warnings), `npm run format:check` (Prettier),
`npm run typecheck` (`tsc --noEmit`), `npm test` (Vitest).

### Verify it works

```bash
./verify.sh          # repo verification script
make test-backend    # pytest
cd frontend && npm test -- --run   # vitest
```

A green run means the code passes its own gates. It does not mean the
product is verified — verification is a live browser walkthrough against a
fresh seeded lab (see [Testing & CI](#testing--ci)).

---

## Configuration

All configuration comes from the environment (`.env`, copied from
`.env.example`). Required variables use fail-fast validation in Compose:
`${VAR:?error: …}` — a missing variable aborts startup and names the
variable. Silent defaults for required secrets are forbidden by design.

| Group | Variables (names only — values are never in the repo) | Notes |
|---|---|---|
| PostgreSQL | `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_HOST`, `POSTGRES_PORT`, `DATABASE_URL` | DB `labflow`, Postgres 16 |
| Redis | `REDIS_PASSWORD`, `REDIS_URL` | Password required even on the internal network |
| Object storage | `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_ENDPOINT_URL` | MinIO locally (`http://minio:9000`), R2 in production |
| n8n | `N8N_WEBHOOK_SECRET`, `N8N_WEBHOOK_URL`, `N8N_CALLBACK_KEY`, `N8N_CALLBACK_KEY_NEXT` | HMAC secret + bearer keys; `_NEXT` is for zero-downtime rotation |
| Domain / edge | `PLATFORM_BASE_DOMAIN` | `localhost` locally; set to `labflow.pk` at deploy. Caddy `ADMIN_ALLOWED_IPS` gates `/admin/` (off by default — enable it) |
| Django / crypto | `DJANGO_SECRET_KEY`, `JWT_SIGNING_KEY`, `LABFLOW_TOTP_ENCRYPTION_KEY`, `DJANGO_SETTINGS_MODULE` | JWT key **must differ** from the Django secret key; TOTP key is a Fernet key |
| Email | `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_HOST_USER`, `EMAIL_HOST_PASSWORD`, `EMAIL_USE_TLS`, `DEFAULT_FROM_EMAIL`, `FRONTEND_BASE_URL`, `FRONTEND_RESET_PATH` | Gmail SMTP app-password direction in Doc 08 |
| Observability / flags | `SENTRY_DSN`, `DOCS_ENABLED`, `STEP_UP_ENABLED`, `HIBP_ENABLED`, `N8N_CALLBACK_REQUIRE_SIGNATURE`, `SECURE_SSL_REDIRECT`, `SECURE_HSTS_SECONDS` | `DOCS_ENABLED=0` in production; `SECURE_*` forced on by `prod.py` |
| Platform | `PLATFORM_FOUNDING_SLOTS_TOTAL`, `PLATFORM_FOUNDING_PLAN_NAME`, `TRUSTED_PROXY_CIDRS` | Founding-plan slots for launch |

---

## Deployment

### Services (from the root `docker-compose.yml`)

| Service | Image | Job |
|---|---|---|
| `postgres` | `postgres:16.4` | All data — public + tenant schemas |
| `redis` | `redis:7.4-alpine` | Celery broker + cache (password-protected) |
| `minio` / `minio-init` | MinIO `RELEASE.2024-11-07` / `mc` | S3-compatible storage locally; bucket + policy bootstrap |
| `backend` | `labflow-backend:local` (built from `backend/Dockerfile`) | Django + DRF API (Gunicorn) |
| `worker` | same image | Celery worker — PDFs, deliveries, background jobs |
| `beat` | same image | Celery beat — scheduled jobs |
| `n8n` | `docker.n8n.io/n8nio/n8n:1.70.0` | Automation + webhooks; mounts `./n8n/workflows` |
| `caddy` | `caddy:2.8.4-alpine` | Edge proxy + TLS + subdomain routing |

Named volumes only — no anonymous volumes, no host bind-mounts for data:
`postgres_data`, `redis_data`, `minio_data`, `media_data`, `n8n_data`,
`caddy_data`, `caddy_config`. All persistent state survives
`docker compose down`.

### Deployment shape (planned)

- **First deployment is a pilot lab, not a public launch.** It waits for
  the manual-test checklist and credential rotation (see status box).
- **Production host:** a VPS (the WhatsApp build plan names a Hetzner VPS
  for production; the local stack is Docker Compose on any host that can
  run it).
- **DNS:** register `labflow.pk`, point nameservers to Cloudflare (free
  DNS), set `PLATFORM_BASE_DOMAIN=labflow.pk`, and let Caddy terminate
  TLS per tenant subdomain.
- **Backups:** Postgres volume + object-storage bucket are the two things
  to back up. There is no backup automation in the repo yet — that is a
  pre-pilot gap, not a feature to assume.

```mermaid
flowchart TB
    DNS["Cloudflare DNS<br/>labflow.pk + *.labflow.pk"] --> VPS["VPS — Docker Compose"]
    subgraph VPS["VPS — Docker Compose"]
        C["Caddy<br/>TLS + routing"]
        B["backend / worker / beat"]
        N["n8n"]
        P[("Postgres 16")]
        R[("Redis")]
        M[("MinIO → R2")]
    end
    C --> B
    C --> N
    B --> P
    B --> R
    B --> M
```

---

## Domain & costs (planned)

Checked 1 Dec 2026 — **re-check at purchase time; prices move.**

| Item | Checked price | Notes |
|---|---|---|
| `labflow.pk` | **Rs 4,200 for 2 years** (PKNIC direct, Rs 2,100/yr; `.pk` is sold in 2-year terms only) | Local resellers quoted Rs 4,149–5,499 for 2 years. Cloudflare does **not** sell `.pk` — register via PKNIC direct or a local reseller, then point nameservers to Cloudflare. |
| `labflow.app` | Not available | Registered 2019-10-17, expires 2027-10-17, registrar Squarespace Domains II LLC. Do not plan around it. |
| Backups (if needed) | `labflow.com.pk` (likely available, checked 1 Dec 2026) | Also checked likely available: `getlabflow.app`, `labflowlabs.app`, `mylabflow.app`, `labflow.io`, `labflow.co`, `labflowlabs.pk`, `uselabflow.app`, `labflowpakistan.com`. |
| VPS, first month | ~Rs 1,383 (Dec 2026 estimate) | Revised first-time total with domain + WhatsApp: **~Rs 6,000** (domain Rs 4,200 + VPS ~Rs 1,383 + WhatsApp max Rs 400). |
| WhatsApp bot running cost | ~PKR 0–400/month | Per the WhatsApp build plan. |

PKNIC account already exists (`kamrandebugging`, User Id 226197, created
1 Dec 2026). Purchase is deferred until LabFlow is complete.

---

## Testing & CI

### What CI runs (`.github/workflows/ci.yml`)

```mermaid
flowchart LR
    PR["Pull request"] --> L["Lint & Format<br/>Ruff + Prettier + ESLint<br/>(zero warnings)"]
    PR --> T["Type Checks<br/>tsc + mypy"]
    PR --> U["Unit & Integration<br/>pytest, 5-way split<br/>+ migration drift gate"]
    PR --> B["Container & Build<br/>frontend bundle +<br/>manage.py check"]
    PR --> S["Secrets Scan<br/>Gitleaks"]
    PR --> D["Dependency Audit<br/>pip-audit + npm audit"]
    L & T & U & B & S & D --> M["Merge to main"]
```

- **Lint & Format** — Ruff check + format check (backend), ESLint
  `--max-warnings 0` and Prettier check (frontend), frontend Vitest.
- **Type Checks** — frontend `tsc`, backend mypy.
- **Unit & Integration Tests (5 groups)** — pytest with `pytest-split`
  (`--splits 5`), plus the **migration drift gate** (Doc 09 §7.5): if the
  models and the migrations disagree, CI fails.
- **Container & Artifact Build** — production frontend bundle
  (uploaded as `frontend-dist`) and a backend `manage.py check`.
- **Secrets Scan** — Gitleaks over full history.
- **Dependency Vulnerability Scan** — `pip-audit` (Python) and `npm audit`
  (Node, production dependencies).

### What CI does not do

CI passing is not verification. Verification in this project means a
**live browser walkthrough against a fresh seeded lab** — real clicks,
real data, screenshots, console/network logs — compared screen by
screen against the locked Veyla designs. An agent reporting "gates
pass" is labelled **unverified** until that walkthrough is re-run. The
second walkthrough (3 Dec 2026) is the reason the Round 2 prompt
exists: CI was green and the product still had 94 defects.

Playwright end-to-end tests exist (`make test-e2e`, `frontend` Playwright
config, `scripts/verify_modal_and_buttons_e2e.py`) — they supplement the
walkthrough, they do not replace it.

---

## Repository map

```text
LabFlow/
├── README.md                    # ← this file
├── DESIGN.md                    # Veyla design tokens — single source of truth
├── Makefile                     # Developer interface (see drift note for `make up`)
├── docker-compose.yml           # THE compose file — 9 services (root, not infra/)
├── docker-compose.override.yml  # Local Redis port exposure
├── .env.example                 # Env inventory (Doc 01 §15, Doc 08 §6) — placeholders only
├── .editorconfig / .gitignore / .gitleaks.toml
├── verify.sh                    # Repo verification script
├── backend/                     # Django 6.1 + DRF + django-tenants
│   ├── apps/                    # 16 app packages (accounts … support)
│   ├── config/                  # Settings (base / prod), URLs, ASGI/WSGI
│   ├── tests/ / conftest.py     # Pytest suite
│   ├── pyproject.toml / requirements.txt / uv.lock
│   ├── Dockerfile / docker-entrypoint.sh / manage.py
│   └── README.md                # ⚠️ stale — still says "Django 5"
├── frontend/                    # React 18 + TS + Vite + Tailwind SPA
│   ├── src/
│   │   ├── App.tsx              # 77 routes, 1,047 lines
│   │   ├── features/            # 17 feature folders, 65 screens
│   │   ├── components/ / lib/ / theme/
│   │   ├── locales/en|ur/       # 11 namespaces per language
│   │   └── marketing/           # Marketing pages
│   ├── package.json / vite.config.ts / tailwind.config.ts
│   └── README.md
├── infra/
│   ├── Caddyfile                # Edge proxy + TLS + subdomain routing
│   └── README.md
├── n8n/
│   └── workflows/               # ⚠️ only .gitkeep on main — workflows not yet in repo
├── docs/                        # Docs 01–10 (HTML) + README + api-inventory.json
│   ├── platform-screens/        # Screen specs
│   ├── reports/ / security/     # Audit + security reports and prompts
│   └── LabFlow Doc 0{1..10}_*.html
├── scripts/                     # check-i18n, screenshot + walkthrough recorders, e2e verify
├── screenshots/ / recordings/   # Walkthrough evidence (incl. screenshots/samples/)
├── test/                        # Additional test assets
└── .github/workflows/ci.yml     # CI — lint, types, 5-way pytest, build, Gitleaks, audit
```

---

## Documentation index

The authoritative spec series is **Docs 01–10** in `docs/` (HTML).
If code and a Doc disagree, the code wins and the Doc is stale until
updated — several such cases are listed in
[Known drift](#known-drift--limitations).

| Doc | Title | What it decides |
|---|---|---|
| Doc 01 | Architecture Overview (v2) | Monorepo, stack, tenancy, deployment shape |
| Doc 02 | Database Schema | All tables, constraints, status machines |
| Doc 03 | Core Lab Modules | Patients, samples, results, reports |
| Doc 04 | Multi-Branch and Tenancy | Branches, scoping, provisioning |
| Doc 05 | Revenue-Share Module | Partners, rules, ledger, settlements |
| Doc 06 | Automation Layer (n8n) | Webhooks, signing, callback contract |
| Doc 07 | Frontend Architecture | SPA structure, state, routing, i18n |
| Doc 08 | Security and Cross-Cutting | Auth, secrets, env inventory, hardening |
| Doc 09 | Development Guidelines | Workflow, gates, `make` interface (§16) |
| Doc 10 | Delivery Plan | Phasing and milestones |

Also in the repo: `DESIGN.md` (Veyla tokens), `docs/README.md`,
`docs/api-inventory.json` (317 routes), `docs/security/` (API Top 10
audit report + fix prompt, edge hardening, n8n audit),
`docs/reports/2026-11-10-staff-crud-role-gating.md`,
`LAB49_IMPLEMENTATION_REPORT.md`, and
`labflow-manual-test-checklist-pre-deploy.md` at the root.

---

## Decisions log — what is locked

"Locked" here means the owner decided it and it does not change without
his explicit say-so. Dates are PKT.

| Date | Decision |
|---|---|
| 23 Oct 2026 | LabFlow's purpose: portfolio proof-of-skill to land a web/software developer job — showcase first, business second. |
| 9 Nov 2026 | WhatsApp patient reports locked (status + PDF, EN/UR/Roman Urdu, number-matched; AI never interprets results or gives medical advice). |
| 15 Nov 2026 | **Veyla look locked** for all tenant dashboards (full same-to-same conversion; platform untouched). Replaces the 14 Nov neumorphism lock. Standing rule from the same day: no self-initiated work — only what is asked. |
| 16 Nov 2026 | Motion parity demanded at 100% — same Veyla animations, not generic slides. Agent-reported PASS ≠ owner-accepted. |
| 19 Nov 2026 | Samples module uses full-page detail, never the Patient/Invoice drawer UI. PR #72 merged (68 files, CI 10/10). |
| 1 Dec 2026 | LabFlow FULL FINAL within December 2026 (hard end date); IEC Agentic AI course runs in parallel, LabFlow is not paused for it. WhatsApp + automations + live check move into the December final scope. |
| 1 Dec 2026 | **Domain locked: `labflow.pk`** (`labflow.app` unavailable). PKNIC account created; purchase deferred until LabFlow is complete. |
| 1 Dec 2026 | Pathologist desk redesigned verdict-first (Approvals / Detail / Amend + toast / critical modal / bell + Urdu + dark mode). |
| 1 Dec 2026 | Exceptions + Test Catalog converted to full Veyla; 15 Veyla screens locked screen-by-screen (incl. Connected Services, Reports, Settings, Help, Staff, Settlements, Day Close, Referral Partners, Branches). |
| 1 Dec 2026 | **Controls Desk design rejected outright** — needs a new direction, not a polish pass. |
| 1 Dec 2026 | FBR explicitly out of December scope. |
| 2 Dec 2026 | PR #75 merged to `main` (189 files, +40,168 lines) + CI fix `464d7cd`. |
| 3 Dec 2026 | Round 2 (94 defects, G-01–G-94) fix + new Verification Lab reported on branch `labs/sampleslab-critical-fixes` — pushed, **not merged, not independently verified**. |

---

## Roadmap — what is next, what is not

**In December 2026 (hard end date — LabFlow FULL FINAL):**

- [ ] Round 2 fixes merged to `main` **only after** a live re-check in
      the Verification Lab passes — code-done is not verified-done.
- [ ] Manual testing of all dashboards + credential rotation, then pilot
      deployment (P2) + demo video (OpenScreen, transcript-first).
- [ ] WhatsApp patient reports built and live-checked inside December.
- [ ] Invoice list shows the `INV-…` number (one-field fix, prompt
      ready, awaiting an explicit go).
- [ ] New design direction for the Controls screens (the rejected desk
      is not polished, it is replaced).
- [ ] Critical thresholds configured for seeded tests (currently none
      set — a data gap, not a UI bug).

**Not in December:**

- FBR / tax invoicing.
- Any feature invented to make a demo look busy. Real data only.

**After December:** pilot lab live, demo video, then inbound leads
engine (lab owners finding LabFlow) and the WhatsApp outreach that was
already decided for Lahore labs — in that order, and only on the owner's
word.

---

## Known drift & limitations

Things a careful reader will spot, listed here so nobody has to discover
them by surprise. Each item says where it lives.

1. **Django version in docs is stale.** Doc 01 and `backend/README.md`
   say Django 5; the code pins Django 6.1 (LAB-49 Phase 3.5). This README
   reports 6.1.
2. **`make up` points at a file that does not exist.**
   `infra/docker-compose.yml` is referenced by the Makefile but the repo
   has no such file; the compose file is at the root. Use
   `docker compose up -d` from the root until the Makefile is fixed.
3. **Invoice list shows a UUID prefix, not the `INV-…` number.** The list
   serializer omits `invoice_number`. One-field fix, prompt ready, not
   yet run (owner's go owed). The printed invoice itself is correct.
4. **No critical thresholds on seeded data.** Across the three seeded
   tenants checked (sampleslab / ahad / demo_lhr), all 150 tests have
   a reference range; none has a critical/panic threshold, and patients
   under 18 match no ACTH range (age band 18+ only). "Not configured" is
   a data gap to fix in the catalog, not a rendering bug.
5. **Second walkthrough defects (3 Dec 2026, on `main` after PR #75).**
   Analytics numbers contradicting each other, new template/i18n leaks
   (raw keys, `{{…}}` placeholders), toggle OFF invisible in light mode,
   drawers with ~60% dead space, Partner Dashboard / Rules / Ledger still
   on the old rejected design, TOTP secret shown as plain text with no QR
   code, print opening a browser dialog instead of generating a PDF.
   The Round 2 branch claims fixes for 89/94 — **unmerged and
   unverified** at the time of writing.
6. **Controls design rejected.** The 15 Controls screens exist on `main`
   in a design the owner rejected. Do not screenshot them as the product.
7. **n8n workflows are not in the repo.** `n8n/workflows/` holds only a
   `.gitkeep`; the WhatsApp bot and other workflows live in the build
   plan and local n8n workspace.
8. **No LICENSE file.** There is no license in the repo — do not assume
   one. Add one before treating this as open source.
9. **No backup automation in the repo.** Postgres + object storage are
   the backup units; automating that is pre-pilot work.
10. **Demo data is synthetic and often zero.** Analytics on a fresh
    tenant will show zeros. That is correct behaviour — never "fix" it
    by inventing numbers.

---

## FAQ

**Is LabFlow live?**
Not yet. It is pre-pilot, in active development, with a December 2026
final-build deadline. The pilot deployment waits for manual testing and
credential rotation.

**Can I use it for my lab today?**
Not from this repository alone. Provisioning, seeding and the platform
console exist, but the pilot has not run and the security gaps in
[Security](#security) are still open. Talk to the author first.

**Why schema-per-tenant instead of one shared schema with a `tenant_id`?**
Because a query bug in a shared schema can leak another lab's patients.
With one schema per tenant, Postgres itself refuses the read. It costs
more in migrations (`migrate_schemas --shared` then `--tenant`) and it is
worth it for clinical data.

**Why is there no FBR integration?**
It was explicitly scoped out of December 2026. It is a real requirement
for Pakistani labs and a real piece of work — it is not a weekend add-on,
so it is not pretended into this README.

**What does the WhatsApp bot actually do?**
Status + ready PDF, in English, Urdu or Roman Urdu, after matching the
sender's number to the patient's registered number. It never interprets
a result and never gives medical advice. It is locked and in December
scope, but not shipped on `main` yet.

**How do I add a new lab?**
Through the platform console (`/platform/tenants/new`) — provisioning
creates the tenant, schema, domain and default roles. Do not insert a
tenant row by hand.

**How do I run it?**
[Local development](#local-development) — Docker Compose from the repo
root, `make migrate`, `make seed`.

**Where do I start reading the code?**
`frontend/src/App.tsx` (routes) → one feature folder (say
`features/samples/`) → the matching backend app
(`backend/apps/samples/` — models, services, views) → Doc 02/Doc 03 for
the spec that decision came from.

---

## Glossary

| Term | Meaning |
|---|---|
| Tenant | One lab (one customer) in LabFlow. Own schema, own branches, own staff. |
| Branch | One physical location of a tenant lab. Money and samples are branch-scoped. |
| Accession ID | The Code128 ID on a sample — the physical specimen's identity. |
| Worklist | The technician's queue: samples waiting for result entry. |
| Approvals queue | The pathologist's queue: entered results waiting for approve/reject. |
| Reference range | The normal band for a test, by sex and age band, with effective dates. |
| Critical value | A result far enough outside range to need a human immediately. |
| Day Close | The per-branch, per-day money reconciliation. |
| Referral partner | A doctor or collection point that sends patients; paid a share per rule. |
| Settlement | A monthly statement paying a partner from the share ledger. |
| Veyla | The design language of the tenant dashboards (tokens in `DESIGN.md`). |
| Platform | LabFlow itself — the owner console that provisions and bills tenants. |
| Round 2 | The 94-defect fix run (G-01–G-94) from the second localhost walkthrough, Dec 2026. |
| PKR | Pakistani Rupee. |

---

*README written 3 Dec 2026 from `main` (`464d7cd`). Counts were taken from
the repository that day and say how they were counted; where code and docs
disagree, the code is reported. If you find a number in here that is wrong,
open an issue with the recount command — a README that invents shipped
numbers is worse than a short one.*
