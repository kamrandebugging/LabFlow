> Converted from `docs/LabFlow Doc 04_ Multi-Branch and Tenancy.html` (LabFlow repo, `main`) on 2026-12-03.
> Inline SVG diagrams in the original are shown as their text labels —
> see the original HTML file for the visual diagram.

# LabFlow — Doc 04: Multi-Branch and Tenancy

Doc 04 of 10 · v1.1 · 2026-10-20 · Depends on Doc 01 v2.1, Doc 02 v1.3, Doc 03 v1.2

Tenancy: tenant lifecycle, provisioning, request-time resolution, fleet migrations, plans. Branches: the branch and collection-centre model, branch scope in the query layer, inter-branch sample transfer.
Audience: the developer building LabFlow v1. Stack and schema come from Doc 01 and Doc 02, module behaviour from Doc 03 — none is re-decided here.

**Changes in v1.1.** A sync and fix pass against Doc 02 v1.3 and Doc 03 v1.2; no decision is re-made.

- §6.4 — the apex host `labflow.app` is now a fixed pre-approved host in the TLS ask endpoint's allow list, so the platform admin's certificate can issue (§4.2's "TLS ask" column updated to match).
- §4.3 — the offboarding export now states an explicit secret-exclusion list (`password_hash`, `totp_secret_encrypted`, `totp_backup_codes_hash`, every `token_hash` column); the manifest records what was excluded and why.
- §5 P-8 — owner activation now points at A-14 (revised): an activation row in `password_reset_token` with `purpose = 'activation'`.
- §8.1 — `result_entry_enabled` semantics stated plainly: the flag gates entry only at a collection centre (`is_collection_centre = true`); a processing branch enters results per the Doc 03 role rules regardless of the flag.
- §9.2 — one line added: a lost transfer does not change `sample.status`; the sample is resolved through reject-sample (SM-8) and recollect (SM-9), and a lost transfer is terminal.
- §10.1 — `tenant_setting.updated_by` synced to Doc 02 v1.3 §5.12: FK → `staff_user(id)` RESTRICT.
- §10.2 — `brand_logo_key` removed from the key registry: it has no upload endpoint, and logos are a Doc 07 feature once the report template is stable.
- §10.2 — `report_default_language` description broadened to cover every patient-facing message from the reports and notifications modules (A-16).
- §20 — A-14 marked "Revised — accepted in Doc 02 v1.3"; A-15 (cancel / mark-lost test-plan additions) and A-16 (`report_default_language` scope broadening) added as Accepted in Doc 03 and Doc 04.
- Consequential syncs only: header and §1.3 now cite Doc 02 v1.3 and Doc 03 v1.2; §1.4 findings 3–5 and §19.1 record the A-8/A-9/A-10 resolutions; §15.2/§15.3, TN-08, TN-13, TN-28 and TN-38 updated to match the changes above. §11, §12, §13 (including §13.6), §14, §16, §17, §21, §22 and §23 are untouched.

**How this document treats earlier docs.** Doc 01 v2.1, Doc 02 v1.3 and Doc 03 v1.2 are ground truth; where they disagree or leave a gap, each item is named in §1.4, given an interim behaviour, and listed as a **Proposed amendment** in §20 — never silently fixed. Everything beyond Docs 01–03 is marked **Proposed** where used.

## 1. Purpose, scope, inputs, consistency check

### 1.1 Purpose

Doc 01 chose schema-per-tenant (ADR-003), Doc 02 fixed the public-schema tables, Doc 03 stated the branch rules and left the mechanics here. This document fixes them: how a tenant is created, resolved, migrated, limited, suspended and removed, and how branch scope is enforced in code, not promises.

### 1.2 Scope

| In scope (this document) | Out of scope (owner document) |
| --- | --- |
| Tenant lifecycle, provisioning, offboarding, export | Revenue-share behaviour on subscription states (Doc 05, OQ-36) |
| Tenant resolution, the TLS ask endpoint | Auth design, token policy, threat model (Doc 08) |
| Fleet migrations and the deploy script | Coding standards and CI shape (Doc 09) |
| Branch model, staff assignment, scope enforcement | Core module behaviour (Doc 03) |
| Tenant settings, plans and limits, platform admin | Screen layouts (Doc 07); retention (Doc 08, OQ-32) |
| Per-tenant backup, restore, isolation, noisy-neighbour | Capacity and launch decisions (Doc 10, OQ-17, OQ-40) |

### 1.3 Inputs

- **Doc 01 — Architecture Overview v2.1.** ADR-003 (schema per tenant), §8, §13, §14, §15, §16. Goals G4 (provisioning ≤ 3 min, idempotent) and G5 (zero cross-tenant leakage, proven by tests).
- **Doc 02 — Database Schema v1.3.** Public schema (§4): `tenant`, `domain`, `plan`, `subscription`, `platform_user`, `platform_audit`. Tenant schema: `branch`, `staff_user`, `staff_branch` (§5.1), `sample_transfer` (§5.5), `tenant_setting` (§5.12, A-7), `password_reset_token.purpose` (§5.11, A-14 revised). REVOKE list (§6), migration rules (§15), seed list (§16).
- **Doc 03 — Core Lab Modules v1.2.** Branch rules BS-1 to BS-6, P-7 (scope in the query, not the UI), SM-7, OQ-26 (identifiers-only cross-branch search), OQ-27 (collection centre = branch row), OQ-33 (billing hold default OFF).
- **Research for Doc 04** (2026-10-20): §2, with citations.

### 1.4 Consistency check against Docs 01, 02 and 03

Result: PASS with findings. Everything built on here was confirmed in the earlier docs. Five items disagree or are missing; each has an interim behaviour below and a Proposed amendment in §20. Nothing else was changed.

| # | Item checked | Result | Interim behaviour here |
| --- | --- | --- | --- |
| 1 | Tenant statuses. Doc 01 §9 ERD shows `provisioning / active / suspended`; Doc 02 §4.1 defines `provisioning | active | suspended | deleted` | **Minor conflict.** Doc 02 governs — it is the schema. Doc 01's ERD lags | This document uses the four Doc 02 statuses. Amendment A-11 updates Doc 01's ERD |
| 2 | Branch type. Doc 01 §9 ERD shows a branch `type` string ("branch / collection centre"); Doc 02 §5.1 has the boolean `branch.is_collection_centre` | **Minor conflict.** Doc 02 governs; Doc 03 OQ-27 already follows the boolean | Boolean everywhere. Amendment A-11 updates Doc 01's ERD |
| 3 | The seeded 0% revenue-share rule. Doc 02 v1.2 §16 said provisioning seeds one `revenue_share_rule` with "no partner restriction", but `revenue_share_rule.referral_partner_id` is `NOT NULL` (Doc 02 §5.8) | **Conflict inside Doc 02 — resolved.** The seed row as written could not be inserted, since no partner exists at provisioning time. Doc 02 v1.3 accepted A-10 and fixed §16 | Provisioning does **not** insert the rule row; the 0% default applies by rule resolution when no rule matches, and the owner creates the first real rule per partner (Doc 05 owns resolution and inherits this) |
| 4 | Transfer timestamps and state. Doc 03 §2 (R-6) says v1 records dispatch and receipt times on `sample_transfer`. Doc 02 v1.2 accepted the table with only `created_at` / `updated_at` and `received_by` — no dispatch/receipt timestamps, no status column | **Gap — resolved.** Doc 02 v1.3 accepted A-9: `sample_transfer` now has `status`, `dispatched_at` and `received_at`. §9 uses the A-9 columns; the event-based fallback below is retained only for rows written before A-9 | §9: dispatch time is `dispatched_at`, set when the transfer is created; a transfer is open while `status = open`. Pre-A-9 rows are read as before: dispatch time = `created_at`, open = `received_by IS NULL` and no closing event |
| 5 | Collection-centre result entry switch. Doc 03 (OQ-27, AS-1) says a collection centre cannot enter results "unless the owner enables it". Doc 02 v1.2's `branch` had no column for that switch | **Gap — resolved.** Doc 02 v1.3 accepted A-8: `branch.result_entry_enabled` (boolean NOT NULL DEFAULT false) now exists | §8.1 states the semantics: the flag gates entry only when `is_collection_centre = true`; a processing branch enters results per the Doc 03 role rules regardless of the flag |
| 6 | Provisioning as a Celery task. Doc 01 §8 says a failed provisioning run "is retried by a Celery task"; Doc 01 §13 says "tenant migrations are not a Celery task" | **Not a conflict.** Two different jobs: provisioning (one new tenant) is a task; fleet migrations at deploy time are the deploy script | Kept separate throughout: §5 (task) and §7 (script) |
| 7 | PgBouncer. Doc 01 §16 puts PgBouncer second in the scaling order — it is not in the day-one Compose stack, and no mode is chosen anywhere | **Open decision, closed here.** The mode must be fixed before any code relies on session state | §13.6 decides transaction mode with guardrails, effective the day PgBouncer is introduced |
| 8 | Subscription states. Doc 02 defines `subscription.status` (`active | past_due | cancelled | expired`) and `plan.max_branches`, but no document says what `past_due` does to a tenant | **Undefined behaviour, defined here.** No schema change is needed | §11: grace period, then read-only mode. Enforcement is middleware plus one service check |

### 1.5 Assumptions

- **AS-1.** v1 scale is tens of tenants on one VPS (Doc 01 §5: up to ~50,000 patient rows per tenant). Every choice is priced for that scale; where it stops working is named (§13.1, §21).
- **AS-2.** One registered base domain (placeholder `labflow.app`, Doc 01 §5); tenant hosts are exactly one label under it: `<slug>.labflow.app`.
- **AS-3.** No self-service signup in v1: the Super Admin creates every tenant (§12). The one anonymous abuse surface is the TLS ask endpoint (§6.4).
- **AS-4.** Money here is platform money only: `plan.price` is `numeric(12,2)` PKR/month (Doc 02 §4.1). Billing the labs is manual in v1; `subscription` rows are Super Admin-maintained.

## 2. Research findings

Each finding is paraphrased from the cited source; the last column states its effect on this design. Items marked **Unverified** are not treated as facts elsewhere here.

| # | Finding | Source | Effect on design |
| --- | --- | --- | --- |
| F-1 | Migrations run once per schema, not atomically across the fleet: at thousands of schemas, seconds per schema becomes hours; the fleet sits half-migrated and code must tolerate both shapes. Catalogues grow with schema count; planning time degrades measurably in the thousands. | [Multi-Tenant Database Isolation: RLS, Schema-per-Tenant, and the Migration Wall — dev.to](https://dev.to/freddie_thompson_e0488262/multi-tenant-database-isolation-rls-schema-per-tenant-and-the-migration-wall-4og0) | Accepted at v1 scale (AS-1): migrations stay short (§7); the exit path is in §21. |
| F-2 | Practitioners describe django-tenants "migration hell": migrations multiplied by schemas, one failure halting the run until that schema is understood. | [Multitenancy in django — Django Forum](https://forum.djangoproject.com/t/multitenancy-in-django/41540) | Deploy script: per-schema result log, halt on first failure, single-schema re-run (§7.3) |
| F-3 | django-tenants splits `SHARED_APPS` (public) from `TENANT_APPS` (every tenant schema), routes migrations via `TenantSyncRouter`, resolves tenants by host. Content types and permissions exist per schema. | [Using django-tenants — django-tenants documentation](https://django-tenants.readthedocs.io/en/latest/use.html) | App split follows Doc 01 §7 (§6.1); per-schema content types are one reason cross-schema queries are banned (§13.1) |
| F-4 | In transaction pooling mode each transaction may use a different backend, so session-level `SET search_path` / `SET ROLE` do not persist — a query relying on them can silently land in `public`. The author's fix: migrations direct, never through PgBouncer. | [Django + PgBouncer in Production: Pitfalls, Fixes, and Survival Tricks — dev.to](https://dev.to/artemooon/django-pgbouncer-in-production-pitfalls-fixes-and-survival-tricks-3jib) | §13.6: transaction mode chosen, but migrations and provisioning always connect directly; TN-34 is the gate test (§18). |
| F-5 | Measured (PostgreSQL 18 / PgBouncer 1.25): session-level state left by one client — settings, `search_path`, prepared statements, advisory locks — can be observed by the next client on the same backend. Transaction-scoped state (`SET LOCAL`, locks) dies with the transaction. | [PgBouncer Transaction Mode: What Leaks Between Clients — seedfa.st](https://seedfa.st/blog/pgbouncer-transaction-mode) | §13.6's rule is mechanical: tenant switching is transaction-scoped; session-scoped tenant code is a defect |
| F-6 | A production schema-per-tenant deployment uses `SET LOCAL search_path` at the start of every transaction, injected by middleware per tenant; pool wait time is the key health metric. | [PgBouncer at Scale: 10K+ Connections Multi-Tenant Postgres — DZone](https://dzone.com/articles/database-connection-pooling-at-scale-pgbouncer-mul) | The §13.6 pattern is proven practice; pool wait time joins §17. |
| F-7 | Scanners trigger on-demand issuance for junk hostnames; Let's Encrypt has announced heuristics against unrestricted-looking issuance. Rule: an `ask` endpoint answers 200 only for pre-approved hostnames, never deeply nested subdomains. | [Blocking some on-demand issuance caused by internet scanning — Let's Encrypt Community](https://community.letsencrypt.org/t/blocking-some-on-demand-issuance-caused-by-internet-scanning/245553) | §6.4: exact-match lookup in `domain`, one label only, negative answers cached; no wildcard path. The one fixed exception is the apex itself, pre-approved so the platform admin's certificate can issue. |
| F-8 | With Caddy `ask` configured, the built-in issuance limits no longer apply; `on_demand_tls` takes its own `interval` and `burst` throttles. | [How to serve secure custom domains with Caddy — Honeybadger](https://www.honeybadger.io/blog/secure-custom-domains-caddy/); [Trying to use Caddy to provide SSL for custom domains — Caddy Community](https://caddy.community/t/trying-to-use-caddy-to-provide-ssl-for-custom-domains/5128) | A-12 adds `interval` / `burst` to Doc 01's Caddyfile; the ask endpoint is not the only throttle |
| F-9 | Let's Encrypt per-account limits do not rise automatically with usage; an increase must be requested. Exact figures not re-verified — **Unverified**. | [Do Let's Encrypt per-account rate limits automatically increase with high-volume usage? — Let's Encrypt Community](https://community.letsencrypt.org/t/do-lets-encrypt-per-account-rate-limits-automatically-increase-with-high-volume-usage/245393/3) | Provisioning never loops issuance retries (Doc 01 §8); a burst of new tenants is planned work (§6.4) |
| F-10 | FOLIO dumps each tenant's schemas separately (`pg_dump --schema=…`), so one tenant restores without restoring all. | [FOLIO wiki — tenant backup and restore approach (Atlassian)](https://folio-org.atlassian.net/wiki/plugins/viewsource/viewpagesrc.action?pageId=1400942) | §14: per-schema dumps — the same unit as provisioning, migration and deletion (TP-5) |
| F-11 | Offboarding practice: export first (first days, not last), with a manifest (files, counts, checksums); revocation log; close billing; then delete; confirm in writing. A worked example runs 30 days. | [Customer offboarding playbook for SaaS apps — AppMaster](https://appmaster.io/blog/customer-offboarding-playbook-saas-apps-export-revoke-delete); [Cancellation Process: Managing Customer Offboarding Gracefully — Rework](https://resources.rework.com/libraries/post-sale-management/cancellation-process) | §4.3 follows it: suspend → export + manifest → 30-day grace → drop → written confirmation. |
| F-12 | Noisy-neighbour control combines per-tenant rate limits keyed by tenant (not IP), queue isolation or priority lanes, and quotas. | [How to Design a Multi-Tenant SaaS Architecture That Won't Collapse at 10,000 Users — DevOpsSchool](https://www.devopsschool.com/blog/how-to-design-a-multi-tenant-saas-architecture-that-wont-collapse-at-10000-users/) | §13.5 implements all three at v1 weight; per-tenant queues are the named upgrade (§21) |
| F-13 | Celery workers are long-lived: tenant context must travel in the task payload and be entered per task (tenant-schemas-celery exists for this); a kept context leaks into the next task. | [Django Configuration — tenant-schemas-celery (DeepWiki)](https://deepwiki.com/maciej-gol/tenant-schemas-celery/6.1-django-configuration) | §13.2: `tenant_slug` in every payload; the base task enters context and resets in a `finally` block |
| F-14 | Django caches content types and permissions in-process; django-tenants tooling flushes them on schema switch to stop cross-tenant leakage. | [django-rest-pgtenants — PyPI](https://pypi.org/project/django-rest-pgtenants/0.1.0/) | §13.3: all app cache keys carry the tenant prefix; framework caches are a named test item (§18) |
| F-15 | Hub-and-spoke lab networks are established practice: collection sites capture and transport samples to a staffed hub with analysers, which analyses and returns results (e.g. Uganda's referral network). | [National Sample Referral Network — Uganda Ministry of Health / CPHL (PDF)](https://cphl.go.ug/uploads/library/1782711691486-bca02834cee7.pdf); [Making In-House PCR Work for Your Urgent Care: The Hub-and-Spoke Model — Streamline](https://www.streamlinesci.com/blog/making-in-house-pcr-work-for-your-urgent-care-the-hub-and-spoke-model) | §8/§9's shape: centres are spokes, processing branches hubs; exception reports are per branch pair (§9.4). |
| F-16 | `pg_dump` reads from one snapshot and holds locks blocking schema changes on the dumped tables until it finishes — long dumps are an operational event. | [Export from PostgreSQL — TerraScale documentation](https://docs.terrascale.tech/ar/guides/import-postgresql) | §14.1: nightly per-schema dumps, never concurrent with the migration window |

## 3. Design principles

Doc 03's principles P-1 to P-10 govern the lab modules. These govern tenancy and branches. Where they meet, Doc 03's P-1 (patient safety first) still outranks everything.

| # | Principle | What it means here |
| --- | --- | --- |
| TP-1 | Isolation comes from the schema, never from a filter. | No tenant table carries a tenant column (Doc 02 §3) — there is nothing to filter. Filtering is the mechanism only for *branch* scope, built once (§8.5). |
| TP-2 | The host is the only tenant selector. | No path, query, header or body field may name a tenant (Doc 01 §8, Doc 03 §6.1). |
| TP-3 | Provisioning is a resumable state machine, not a script. | Schema creation, migrations, seeding and an email cannot be one transaction, so each step is idempotent: a crash or retry resumes, not restarts (§5). |
| TP-4 | The public schema holds the registry, never tenant data. | `tenant`, `domain`, `plan`, `subscription`, `platform_user`, `platform_audit` — and nothing else (Doc 02 §3). No platform feature may need to read a tenant table (§12). |
| TP-5 | One tenant is the blast radius. | Provisioning, migration, backup, restore, suspension and deletion all operate on exactly one schema. A job looping over tenants enqueues one unit of work per tenant (§13.2), so one tenant's failure cannot roll back others. |
| TP-6 | Suspension is reversible; deletion is forever. Keep them far apart. | Different states, endpoints and confirmations, with a 30-day grace period between them (§4). Non-payment never deletes data automatically (§11). |
| TP-7 | The Super Admin has no silent powers. | Every platform write lands in `platform_audit` (Doc 02 §4.1); there is no impersonation (§12.3). |
| TP-8 | Patient documents outrank billing disputes. | A report link already issued keeps working while the tenant is suspended or read-only (§4.2, §11.2): a billing dispute must not strand a patient holding a clinical result. |

## 4. Tenant model and lifecycle

### 4.1 The tenant row

One `tenant` row per lab or chain (Doc 02 §4.1): `id`, `slug` (unique; subdomain and schema suffix), `name`, `schema_name` (unique; `tenant_<slug>`, stored, never recomputed), `status`, timestamps. The plan is **not** a column: it resolves through the one active `subscription` row. Hosts live in `domain` (one primary row per tenant in v1).

### 4.2 States

```
stateDiagram-v2
  [*] --> provisioning: Super Admin creates tenant
  provisioning --> provisioning: task retries a failed step
  provisioning --> active: provisioning task completes
  provisioning --> deleted: abandoned, Super Admin cleans up
  active --> suspended: Super Admin suspends
  suspended --> active: Super Admin reactivates
  suspended --> deleted: offboarding completes after grace
  active --> deleted: offboarding completes after grace
  deleted --> [*]
```

Tenant states (Doc 02 §4.1). No transition is automatic except provisioning → active, which only the provisioning task may make. Non-payment never moves a tenant by itself (§11).

| State | Who may enter it | Staff app and API | Patient report links | Celery work | TLS ask (§6.4) |
| --- | --- | --- | --- | --- | --- |
| `provisioning` | Super Admin (create); task (→ active); Super Admin (cleanup → deleted) | Host resolves; API returns `503 tenant_provisioning` except `tenant-status`; SPA shows "setting up" | None yet | Provisioning task only | 200 — certificate ready before activation |
| `active` | Provisioning task; Super Admin (reactivate) | Full, subject to subscription mode (§11.2) | Work normally | Normal | 200 |
| `suspended` | Super Admin only, with a reason | Staff API returns `403 tenant_suspended`; SPA shows notice and platform contact; staff cannot log in | **Keep working** (TP-8) — issued tokens serve the current report version | Retries for issued reports continue; new work refused at the API, so queues drain | 200 — host must serve for patient links and reactivation |
| `deleted` | Super Admin, only via completed offboarding (§4.3) or abandoned-provisioning cleanup | Host no longer resolves (`domain` rows deleted at offboarding) — platform 404 | Stop working — tokens lived in the dropped schema (stated to the owner before grace starts) | None; queued tasks for the slug fail fast, discarded | Non-200 — no `domain` row |

**The apex is an exception to the "TLS ask" column.** The apex host `labflow.app` is not a tenant host — it serves the platform admin — yet the ask endpoint answers `200` for it: it is a fixed pre-approved entry in the ask endpoint's allow list (§6.4), not a `domain` lookup. Without that entry its certificate would never issue, because Doc 01's Caddyfile places the apex in the on-demand block.

**Who may change state.** Only the Super Admin, through §15's endpoints. A Lab Owner may *request* cancellation (no self-service cancel in v1, AS-3) — correspondence, not a state. Every transition writes a `platform_audit` row, with the reason where required.

### 4.3 Offboarding

Offboarding is a procedure, not a button. It follows the order in F-11: export first, then closure, then deletion, with a grace period between the last two.

1. **Start.** Super Admin calls `POST /api/v1/platform/tenants/{id}/offboard`. The tenant is suspended — staff access stops at once, not at month-end: departing staff must not keep writing into a record about to be exported. `platform_audit`: `tenant.offboarding_started`.
2. **Export.** A Celery task (`tenants.export_tenant`, maintenance queue) runs in the tenant context and produces the owner's copy: one CSV per tenant table (the full record, not a summary), every report PDF at its stored `pdf_key`, and a `manifest.json` naming every file with row count or byte size and SHA-256 checksum. **Secrets are never exported.** The following columns are excluded from every CSV, without exception: `password_hash` (in `staff_user`), `totp_secret_encrypted` and `totp_backup_codes_hash` (in `staff_user`), and every `token_hash` column — in `password_reset_token`, `report_access_token` and any other token table. An export that carried password hashes or live token hashes would hand anyone holding the bundle working credentials and report links. The manifest records exactly which columns were excluded and why — excluded for security, not missing through corruption — so an absent column is never mistaken for lost data. The bundle sits under the tenant's storage prefix (§13.4), delivered to the Lab Owner via a signed download link valid 7 days — the report-link pattern. The Super Admin triggers it but never receives it (§12.2). `platform_audit`: `tenant.export_generated` with file count and total bytes — counts only.
3. **Grace period: 30 days.** The tenant stays `suspended`, data intact; reactivation is one Super Admin action (§16, workflow 2). The owner is told in writing the exact drop date, and that patient links stop that day.
4. **Schema drop.** After grace, the Super Admin calls `POST /api/v1/platform/tenants/{id}/complete-offboarding` with an explicit confirmation flag. The call returns only when the work is done or has failed (owner decision, 2026-12-26: a failure is reported, never “deleted”). It takes a final per-schema `pg_dump` (§14.1 format) into the backups prefix; verifies it exists and is non-empty; runs `DROP SCHEMA tenant_<slug> CASCADE`; deletes the tenant's storage prefix except the final export bundle, kept for Doc 08's retention period (OQ-32, OQ-38); sets `tenant.status = deleted`; deletes the `domain` rows. `platform_audit`: `tenant.schema_dropped`. The `tenant` row itself is never deleted — it records that this lab existed, and its export and drop dates.
5. **Confirmation.** The owner receives written confirmation naming the export date, the drop date, and what was retained (`platform_audit` rows, backup rotation §14.1).

**Backups are not an escape hatch.** After the drop, nightly dumps age out on the normal rotation (Doc 01 §15); restoring a deleted tenant inside that window is a Super Admin decision recorded in `platform_audit`. After rotation the data is gone — stated in the confirmation.

## 5. Provisioning in detail

Provisioning turns a Super Admin's form into a working lab. It is one Celery task, `tenants.provision` (default queue, Doc 01 §13), in steps P-1 to P-9. The API request does P-1 and P-2 only, then enqueues the task and returns `202` with the tenant in `provisioning`. Every later step is idempotent and checks before it acts, so a re-run — retry or the Super Admin's retry action (§15) — resumes, not restarts (TP-3). The run is measured against **G4: ≤ 3 minutes**, timed per step (§17).

| Step | Action | Idempotent because | If it fails |
| --- | --- | --- | --- |
| P-1 | **Validate.** Slug format + reserved list (§5.1), plan exists and `plan.is_active = true`, owner email well-formed | No writes | `422` with the specific code (`slug_invalid`, `slug_reserved`, `plan_inactive`). Nothing is created |
| P-2 | **Register.** Insert the `tenant` row (`status = provisioning`, `schema_name = tenant_<slug>`), primary `domain` row, first `subscription`. Audit: `tenant.created` | `uq_tenant_slug` and `uq_domain_domain`: a replay returns the existing tenant; `Idempotency-Key` also accepted (§15) | Unique violation = taken: `409 slug_taken`. The three inserts are one transaction — no partial state |
| P-3 | **Create schema.** `CREATE SCHEMA IF NOT EXISTS tenant_<slug>` on a direct connection (never through PgBouncer, §13.5) | `IF NOT EXISTS` | Task retries with backoff; tenant stays `provisioning` |
| P-4 | **Migrate the one schema.** Tenant migrations, this schema only (`migrate_schemas --tenant --schema=tenant_<slug>`) | Per-schema `django_migrations`: re-runs apply only what is missing | Retries; a deterministic failure stops after the queue policy (3 attempts), tenant stays `provisioning`, failure in `platform_audit` (`tenant.provisioning_failed`). Fix = code fix + Super Admin retry; never hand-edit `django_migrations` |
| P-5 | **Revoke.** Doc 02 §6 in this schema: `REVOKE UPDATE, DELETE` on `payment`, `sample_event`, `report_version`, `critical_notification`, `audit_log`, `share_ledger_entry` from the app role | `REVOKE` of an unheld privilege is a no-op | Retries. Provisioning never proceeds past a failed REVOKE |
| P-6 | **Seed.** In `tenant_context`: default branch, role permissions, starter catalogue with components and ranges, EN + UR `notification_template` rows (Doc 02 §16). The 0% rule is **not** seeded as a row — finding 3 (A-10, accepted in Doc 02 v1.3) | `get_or_create` on natural keys throughout (Doc 02 §16) | Retries; a half-seeded catalogue completes next run |
| P-7 | **Settings defaults.** Insert §10 registry defaults into `tenant_setting` (A-7, accepted in Doc 02 v1.3 §5.12) | `get_or_create` per key; re-runs never overwrite existing values | Task retries. A missing key falls back to the registry default at read time (§10.2), so a soft failure is acceptable — still retried |
| P-8 | **Create the Lab Owner.** Owner `staff_user` (`role = owner`, `branch_id = NULL`, `is_active = false`) + an activation token: a `password_reset_token` row with `purpose = 'activation'`, the token stored hashed (A-14 revised, accepted in Doc 02 v1.3 §5.11 — no separate activation table). Email links to the tenant's subdomain: set-password flow, single use, 72-hour expiry | Owner keyed by unique email (`uq_staff_user_email`); a re-run re-issues a fresh token, not a second owner | Email failure does not block completion — activation is re-sendable (§15) |
| P-9 | **Activate.** Set `tenant.status = active`, emit `TenantProvisioned` (Doc 01 §8), write `platform_audit`: `tenant.provisioned` with total run duration | Status write is guarded: only fires from `provisioning` | If this write fails, the next run finds all steps complete and performs only this step |

### 5.1 Slug rules and reserved subdomains

The slug does two jobs — subdomain label and schema suffix — so it gets one conservative alphabet: `^[a-z][a-z0-9]{2,29}$` (lowercase letters/digits, starts with a letter, 3–30 chars). **No hyphens:** legal in a subdomain, not in an unquoted PostgreSQL identifier. Allowing them would need a permanent slug→schema mapping.

Reserved slugs are refused at P-1 even if unused: platform/service names (`www`, `api`, `admin`, `app`, `platform`, `internal`, `static`, `media`, `assets`, `cdn`, `n8n`, `sentry`, `minio`, `staging`, `health`, `metrics`), account words (`login`, `signup`, `register`, `account`, `billing`, `support`, `help`), mail/protocol names (`mail`, `smtp`, `imap`, `ftp`), system words (`public`, `tenant`, `tenants`, `system`, `root`, `labflow`, `test`, `demo`, `example`, `null`). One constant in the tenants app, checked by set membership; TN-02 pins the list so it cannot quietly shrink.

### 5.2 Timing and failure posture

Per-step durations are logged with the tenant slug (§17); P-4 dominates, P-6 is second. A run over 3 minutes alerts but is **not** killed. A stuck tenant shows on the platform list, failed step named — no silent stuck state. Cleanup for abandoned provisioning is the `provisioning → deleted` transition (§4.2): the ops script drops any created schema; registry rows stay as the record.

## 6. Request-time tenant resolution

### 6.1 Host to tenant

Resolution is django-tenants' `TenantMainMiddleware`, first in the chain (Doc 01 §11): the host is matched exactly against `domain.domain` (`uq_domain_domain`), the tenant's schema becomes the `search_path`, the URLconf is selected. Two URLconfs exist (F-3):

- **Public URLconf** (`PUBLIC_SCHEMA_URLCONF`) — served on the apex host and any unmatched host that is still ours: the platform API (§15.1), platform admin screens, `/internal/tls-check` (§6.4). Runs against the `public` schema.
- **Tenant URLconf** — served on tenant hosts: the whole Doc 03 API, staff auth, the patient report-access endpoint — inside the tenant's schema. Platform routes do not exist here: a platform path on a tenant host is a plain `404`.

The app split mirrors the URL split: `SHARED_APPS` = django-tenants, the tenants and platform\_admin apps, contenttypes; `TENANT_APPS` = the Doc 01 §7 tenant modules (accounts, patients, branches, catalog, billing, samples, results, reports, partners, notifications, audit, automation). A model in the wrong list puts its table in the wrong schema.

### 6.2 Unknown host

A host with no `domain` row gets a generic `404` — never a fallback to a default tenant, never a redirect to a "nearest" one.

### 6.3 Provisioning and suspended tenants at request time

After tenant resolution, one middleware check reads `tenant.status`:

- `provisioning` → `503` `tenant_provisioning` for every tenant-API path except `GET /api/v1/tenant-status`, which returns `{slug, name, status}` so the SPA can render its "setting up" page. That endpoint is unauthenticated; it returns only what the host already reveals.
- `suspended` → `403` `tenant_suspended` for staff paths. Two exemptions: `GET /api/v1/tenant-status` (the SPA renders the suspension notice) and the patient report-access path (TP-8). The check runs before JWT authentication: suspended staff get the suspension answer, not a login prompt, and no session work happens against a suspended schema.
- Read-only mode (§11.2) is a second, separate gate, running after authentication: it blocks writes, not access.

### 6.4 The TLS ask endpoint

Caddy obtains certificates on demand (Doc 01 §8, §15). Before issuing, it calls `GET http://backend:8000/internal/tls-check?domain=<host>` on the internal network. The Caddyfile refuses external access to `/internal/*` with a `404` (Doc 01 §15), so the only caller is Caddy. The logic is deliberately tiny — one fixed allow-list entry, then one indexed lookup:

1. **The apex is pre-approved.** If the host is exactly `labflow.app`, answer `200`. The apex is a fixed entry in the ask endpoint's allow list — a constant in code, not a `domain` lookup and not a wildcard. It must be there: Doc 01 serves the platform admin on the apex, and Doc 01's Caddyfile places the apex in the on-demand block — without this entry the platform admin's own certificate would never issue.
2. Otherwise, the host must be exactly one label under the platform base domain (`<label>.labflow.app`). Anything else — two labels deep, a foreign domain — is refused (F-7: no nested subdomain is ever approved).
3. The host must exist in `domain` with tenant status `provisioning`, `active` or `suspended`. (A `deleted` tenant has no `domain` rows left, so it fails by construction.)
4. Step 1 true, or steps 2 and 3 both true → `200`; anything else → `404`, no body, no reason.

**Abuse protection**, in layers (F-7, F-8): (a) exact-match only — no code path approves an unregistered host; (b) negative answers cached in Redis for 60 s (`platform:tls-ask:miss:<host>`), so scans cannot hammer the database; (c) Caddy's `on_demand_tls` gets `interval` and `burst` limits (A-12) — with `ask` set, the only throttle on issuance itself (F-8); (d) misses counted hourly and alerted (§17) — a spike means a scan or a DNS mistake; (e) issuance failures (F-9) logged, never retried by provisioning.

### 6.5 Custom domains (v2)

Custom domains (`reports.citylab.pk`) are a Doc 01 non-goal for v1. The door stays open cheaply: `domain` already holds many rows per tenant, so resolution needs no change. What v2 must add first is **ownership verification** (a DNS TXT challenge): the ask endpoint must never return `200` for an unverified host. Until then, §6.4 steps 2–3 refuse every non-platform host; the only fixed approval is the apex itself (§6.4 step 1).

## 7. Migrations across tenants

Fleet migrations are the deploy script's job, never a Celery task (§1.4, finding 6) and never a request-path event. The order is Doc 01 §8.6 and Doc 02 §15, made operational:

### 7.1 Deploy script order

1. **Gate checks.** Last night's backup exists (§14.1); no other deploy running (CI lock — one at a time); the tag passed the staging rehearsal (§7.4), timings attached.
2. **Shared migrations.** `migrate_schemas --shared` against the `public` schema, on a direct PostgreSQL connection (§13.5).
3. **Tenant migrations.** `migrate_schemas --tenant`, schema by schema in alphabetical order (Doc 02 §15), each schema's result (applied list, duration) in the deploy log. Application containers are **not** yet updated: old code runs on new schemas, safe only because every migration obeys §7.2.
4. **Data commands.** Backfills run now, as separate management commands after the schema migrations (Doc 02 §15) — batched (§7.2), per schema, logged per schema.
5. **Roll out the new code.** Application and worker containers update. Beat restarts last, so no scheduled task fires against a half-deployed fleet.
6. **Smoke check.** One `tenant-status` request per tenant host (§6.3) plus the platform tenant list. A failing tenant is named in the deploy report, never skipped silently.

### 7.2 Long-migration rules

- **Backward-compatible only.** Every migration must run safely under the previous release's code (expand → migrate data → contract, per Doc 02 §15: add-new + backfill + drop-old across two deploy cycles; never a bare rename, never `ALTER COLUMN TYPE` in place, never `NOT NULL` without a cheap default)
- **Per-schema time budget: 30 seconds.** A migration whose rehearsal exceeds 30 s of lock time on the largest schema does not ship as a normal migration: split it (schema now, batched data command after) or make it a maintenance-window job. Fleet cost is per-schema time × tenant count (F-1).
- **Indexes are built concurrently, per schema.** `CREATE INDEX CONCURRENTLY` cannot run inside a transaction or a normal migration, so it goes through Doc 02 §15's dedicated command (worked example 2): `add_index_concurrently --app … --index …` loops the schemas, checks `pg_indexes` first (resumable after a crash), builds outside a transaction. `DROP INDEX CONCURRENTLY` is the rollback.
- **No data work inside schema migrations.** A `RunPython` that also alters schema is forbidden (Doc 02 §15). Backfills are commands: batched at 5,000 rows, each batch its own transaction, progress logged per schema, safe to kill and re-run.

### 7.3 When one tenant fails

The fleet run **halts on the first failing schema**: migrations in one release can depend on each other, the fleet is small (AS-1), and old code is safe against both shapes (§7.2) — stopping costs little, hides nothing. The failing schema keeps serving on old code; migrated schemas serve old code on the new shape; the rest are untouched The report names schema, migration and error (F-2).

Recovery is fix-forward: fix the data or the migration, then re-run the script — applied schemas are no-ops (`django_migrations` is per schema) — or re-run one schema (`migrate_schemas --tenant --schema=tenant_<slug>`). Nobody edits tenant data to "make it pass" without recording the fix in the deploy report.

### 7.4 Rollback and staging rehearsal

**Rollback.** Every migration states its rollback (Doc 02 §15). Fleet rollback = redeploy the previous tag, then `migrate_schemas` backwards per schema (tenant schemas first, then shared, so no schema sits behind the code that reads it). Irreversible migrations need Doc 10 sign-off before they merge; the contract step of a two-phase change is the usual point of no return, so it waits a full deploy cycle.

**Staging rehearsal.** Before a tag is pushed, every migration is replayed on staging against a copy of production data (Doc 02 §15) — all schemas, in order, timed per schema, with the report attached to the tag.

## 8. Branch model

Doc 03 §4 fixed the branch rules (BS-1 to BS-6) and the permission matrix. This section fixes the model underneath them: what a branch is, what each kind can do, how branches open and close, how staff are assigned, and how scope is enforced in code.

### 8.1 One table, two kinds

A branch is a `branch` row (Doc 02 §5.1): `id`, `code` (3 chars, unique per tenant — `uq_branch_code` — used in MRNs, Doc 02 §9), `name`, `address`, `phone`, `is_collection_centre` (boolean, default false), `deleted_at` (soft delete). A collection centre is the same row with `is_collection_centre = true` (OQ-27). There is no second table, no type hierarchy: the kinds differ in *capabilities*, not shape — a centre that grows an analyser is promoted by flipping one boolean, history, MRNs and samples untouched.

| Capability | Processing branch | Collection centre |
| --- | --- | --- |
| Register patients, bill, take payment | Yes | Yes |
| Collect samples, print labels | Yes | Yes — its purpose |
| Transfer samples out | Yes | Yes |
| Receive transfers | Yes | **No** — samples flow out of a centre, never into it (§9.1) |
| Bench receipt and processing | Yes | No |
| Enter results | Yes, per Doc 03 roles | No — unless the owner enables it (column A-8, accepted in Doc 02 v1.3; default false) |
| Deliver reports to patients | Yes | Yes — a link, not bench work |

The hub-and-spoke shape of real lab chains (F-15). The model records no centre's "hub" — any processing branch may receive from any centre (§9.1).

**`result_entry_enabled` semantics (A-8).** A processing branch enters results per the Doc 03 role rules regardless of `branch.result_entry_enabled`. Only when `is_collection_centre = true` does the flag gate entry — default false, owner must turn it on (Doc 03 OQ-27, Doc 02 v1.3 A-8). So the default does not break a fresh tenant: a new processing branch enters results from day one, and only a collection centre is held back until the owner enables it. Doc 03 RS-3 enforces the gate: at a collection centre with the flag off, entry is refused with `403 result_entry_disabled_at_branch`.

### 8.2 Branch codes

`code` is exactly 3 characters, uppercase letters and digits, chosen by the Owner at creation, and **immutable once any patient or sample references the branch**: it sits inside every issued MRN (`MRN-{code}-{seq}`, Doc 02 §9). Name, address and phone are editable (audited). A lab needing a new code opens a new branch and closes the old one (§8.3).

### 8.3 Closing a branch

Closing is Doc 02's soft delete: the Owner sets `deleted_at` (§15). Preconditions, checked in the close transaction: no open transfers in or out (§9.2), no samples held there in `collected`, `received` or `in_process`. Effects: the branch leaves pickers and default queries (the scope layer filters `deleted_at IS NULL`, §8.5); its `staff_branch` rows remain but grant nothing; its invoices, samples and reports stay readable by ID (FKs are `RESTRICT`). Reopening: the Owner clears `deleted_at` (audited), allowed whenever the row exists.

### 8.4 Staff assignment

Assignments live in `staff_branch` (Doc 02 §5.1): composite PK `(staff_user_id, branch_id)`, `is_primary`. Rules:

- **SB-1.** Branch-scoped roles (`manager`, `reception`, `technician`) need at least one row: creating or updating such an account with zero assignments is refused (`422 staff_branch_required`, Doc 03 BS-2). An account losing its last assignment can still log in but sees empty lists and gets `403 branch_scope_denied` on writes (Doc 03 BS-2).
- **SB-2.** Tenant-wide roles (`owner`, `pathologist`) take no assignments. The API refuses `staff_branch` writes for them (`422 tenant_wide_role`): a row would mean nothing — their scope is the tenant (Doc 03 BS-1).
- **SB-3.** `staff_user.branch_id` is the home branch: a display default (which worklist opens first), never the scope source — scope comes from `staff_branch` only. Two fields that both look like scope is how scope bugs happen, so one is named display-only.
- **SB-4.** Exactly one `is_primary = true` per staff member. Setting a new primary clears the old one in the same transaction.
- **SB-5.** Only the Owner writes assignments (§15). A Manager reads the roster of their own branches; they cannot grant anyone — including themselves — a new branch.
- **SB-6.** Assignment changes are audited in the tenant's `audit_log` (actor, staff member, branch set before/after) — access changes are security events.

### 8.5 How branch scope is enforced in code

Doc 03 P-7: scope is enforced in the query, not the UI — one implementation, in three layers: one place to audit, one place to test.

**Layer 1 — the queryset mixin.** Every branch-scoped model declares one class attribute naming its scope path:

```
# branches/scoping.py — the only place branch scope is implemented
class BranchScopedQuerySet(models.QuerySet):
    scope_field = None  # e.g. "branch_id", or "sample__branch_id"

    def scoped_to(self, user):
        if user.is_tenant_wide:            # owner, pathologist (BS-1)
            return self
        branch_ids = user.assigned_branch_ids()   # staff_branch, open branches only
        return self.filter(**{f"{self.scope_field}__in": branch_ids})

class BranchScopedManager(models.Manager):
    def get_queryset(self):
        return BranchScopedQuerySet(self.model, using=self._db)

    def scoped_to(self, user):
        return self.get_queryset().scoped_to(user)
```

Scope paths: `patient.branch_id` (registering branch, BS-3), `invoice.branch_id`, `sample.branch_id` (the *holding* branch — moves on transfer receipt, BS-3/SM-7), `result`/`report` via `sample__branch_id`. Catalog models declare no scope path — tenant-wide reference data (BS-5). `assigned_branch_ids()` excludes closed branches, so closing a branch revokes access everywhere at once (§8.3).

**Layer 2 — the base viewset.** Every viewset for a scoped model inherits one base class whose `get_queryset()` returns `Model.objects.scoped_to(request.user)` — lists, details and actions alike. Detail views fetch through the same queryset, so an out-of-scope object is simply not found: `404`, indistinguishable from a missing one (Doc 03 P-7); no scoped viewset touches the unscoped manager.

**Layer 3 — the permission class.** `IsInBranchScope` sits on the same viewsets as defence in depth, re-checking an object's scope branch against the caller's assignments It covers what the queryset cannot see — actions receiving a branch in the body (transfer destination, staff assignments) — and Doc 03's explicit refusal: a zero-assignment write returns `403 branch_scope_denied`, not a misleading `404` (BS-2).

**The one exception is named, not hidden:** BS-4's identifiers-only search is a separate method, `identifiers_only_across_branches()`, used by exactly one endpoint, returning exactly the BS-4 fields through a restricted serializer — the only method allowed to cross branch scope.

**How it is tested** (§18, TN-19–TN-24): a generated scope matrix, a structural test that fails if a viewset skips the base class, and Doc 03's BS scenarios as integration tests.

## 9. Sample transfer between branches

Transfer mechanics — the `sample_transfer` row, the `TRANSFERRED_OUT` / `TRANSFERRED_IN` events, custody, the state guards — are Doc 03 §5.4 (SM-7) and its workflow 3, not repeated here. This section adds only what Doc 03 left to Doc 04: routing rules, late and lost definitions, and the exception reports.

### 9.1 Routing rules

- **TR-1.** Transfers exist only inside one tenant: the schema makes a cross-tenant transfer inexpressible — no endpoint, at any layer, moves a sample between schemas.
- **TR-2.** The destination must be an open (`deleted_at IS NULL`) processing branch (`is_collection_centre = false`) different from the source. Anything else is refused at creation: `422 branch_cannot_receive` (a centre or closed branch), `422 same_branch`. A centre can be a source, never a destination (§8.1).
- **TR-3.** Any processing branch may receive from any branch; there is no fixed hub assignment in the data model (§8.1). A strict hub pattern is a tenant's rota, not a schema constraint.

### 9.2 Late and lost — definitions on the A-9 columns

The lifecycle is read from the columns Doc 02 v1.3 stores (A-9, §1.4 finding 4): `sample_transfer.status` is `open | received | cancelled | lost` (application-enforced); `dispatched_at` is the moment the sending branch hands the sample to the courier, set when the transfer is created; `received_at` is set at receipt. Cancel and mark-lost also write the `sample_event` values `TRANSFER_CANCELLED` and `TRANSFER_LOST`, each naming the transfer ID in the event `note` — the audit trail Doc 03 §5.4 expects. Rows written before A-9 are read by the old rule (dispatch time = `created_at`; open = `received_by IS NULL` and no closing event) until the backfill sets their `status`.

- **Late.** An open transfer older than `transfer_late_after_hours` (default 24, §10) is late. Late is a report state, not a sample state: no status moves, no auto-receipt, no auto-loss (Doc 03 §5.4). The sample sits on both branches' and the Owner's exception lists (§9.4) until resolved by a human.
- **Cancel.** Only the sending branch (Manager or Owner) may cancel an open transfer (`POST /api/v1/transfers/{id}/cancel`, §15). Cancellation sets `status = cancelled` and writes `TRANSFER_CANCELLED`; the sample stays at the sender, in its prior status (`collected` or `received`), transferable again or processed locally. A cancelled transfer is terminal: it cannot be received or marked lost. The receiver cannot cancel a transfer it never agreed to hold.
- **Lost.** Only the sending branch (Manager or Owner) may declare a transfer lost (`POST /api/v1/transfers/{id}/mark-lost`, with a mandatory note). The declaration sets `status = lost` and writes `TRANSFER_LOST`. **Marking a transfer lost does not change `sample.status`. The sample is then resolved through reject-sample (Doc 03 SM-8) and recollect (SM-9) on the same invoice. A lost transfer is terminal: it cannot be cancelled or received.** In Doc 03's terms: the sender rejects the sample with reason code `other` and a note naming the loss (SM-8), and recollection (SM-9) creates the replacement against the same invoice. There is no "lost" sample status in v1 (Doc 02's CHECK list has none) and none is invented here — a developer must not assume a lost transfer auto-closes the sample.
- **Custody is never ambiguous.** Exactly one branch holds the sample at every moment (SM-7): the sender, until receipt, cancellation or loss. "In transit" is a custody state of the sender, which is why late and lost are the sender's to raise.

### 9.3 The receiver's view before receipt

Before receipt, `sample.branch_id` still names the sender, so branch scope (§8.5) hides the sample from the destination. The destination's "expected arrivals" list queries `sample_transfer` rows addressed to it (open only), showing accession ID, source branch, dispatch time and ordered tests — for bench planning and spotting a missing dispatch. On receipt, Doc 03 SM-7 takes over and scope moves with the sample.

### 9.4 Exception reports

Three read-only reports, all computed from `sample_transfer` and `sample_event` — no new tables. Owner sees all branch pairs; a Manager sees pairs touching their assigned branches.

| Report | Contents | Used for |
| --- | --- | --- |
| In-transit over threshold | Open transfers older than `transfer_late_after_hours`: accession, source → destination, age, collected-by contact | The daily chase list (Doc 03 §11) — a courier problem found in hours, not at the patient's phone call |
| Lost transfers | `TRANSFER_LOST` events in a period, by branch pair, with the resolution (recollected / refunded) from the sample's later events | Loss rate per route — the evidence for changing a courier |
| Route health | Per branch pair per month: transfer count, median and p90 transit time (dispatch → receipt) | Hub-and-spoke planning (F-15): which spokes are too far from their hub to meet turnaround promises |

## 10. Tenant settings

Doc 03 needs per-tenant settings (billing hold, OQ-33) and Doc 02 v1.2 had no settings table. **Amendment A-7** proposed one; Doc 02 v1.3 accepted it as §5.12. This section is the design on top of that table, built so that adding a setting never needs a migration.

### 10.1 The table (A-7, accepted in Doc 02 v1.3 §5.12)

`tenant_setting`, in the tenant schema: `id` uuid PK · `key` text NOT NULL UNIQUE (`uq_tenant_setting_key`) · `value` text NOT NULL · `updated_by` uuid NULL, FK → `staff_user(id)` RESTRICT (Doc 02 v1.3 §5.12; NULL for provisioning defaults — no staff user exists yet at seed time) · `created_at` / `updated_at`. No JSONB (Doc 02 §2 sanctions it in four named places; this is not one), no `value_type` column: a key's type is declared once, in code, in the registry.

### 10.2 The key registry

Every legal key is declared in one registry in the tenants app: key, type, default, validation. Reads go through one accessor: stored row → parse by declared type → validate → return; **missing row or unparsable value → registry default, plus an error log**. A bad row degrades a feature to its default; it never crashes a request or invents a value. Writes validate before storing.

| Key | Type | Default | Validation | Used by |
| --- | --- | --- | --- | --- |
| `billing_hold_enabled` | bool | `false` | `true`/`false` only | Doc 03 RP-7: blocks patient delivery while unpaid. Default OFF (OQ-33) |
| `report_default_language` | enum | `en` | `en` | `ur` | Language of every patient-facing message produced by the reports and notifications modules, and of the report's Urdu patient-summary block (A-16). This one key therefore covers report delivery messages (Doc 03 RP-6) and rejection notices (Doc 03 §5.4) alike — no separate key exists for either. Tenant default only; per-patient preference is OQ-30 (Doc 07), not resolved here |
| `report_link_validity_days` | int | `7` | 1–30 | Expiry of newly issued `report_access_token` rows (Doc 03 RP-8); never alters tokens already issued — `expires_at` is stored on the row (Doc 02 §5.7). When the row is absent, the platform default is 7 |
| `transfer_late_after_hours` | int | `24` | 1–168 | §9.2 late threshold and the §9.4 exception report |
| `brand_display_name` | text | `tenant.name` | 1–120 chars, trimmed | Lab name on report headers (Doc 03 §9.1) when it differs from the legal tenant name |
| `brand_accent_colour` | text | platform default | `#RRGGBB` | Accent colour of the PDF template and SPA theme |

**Removed in v1.1:** `brand_logo_key`. v1.0 listed it as the report-header logo key, but no upload endpoint exists anywhere in Docs 01–04, so the key could never be set — a dead row. Logos are a Doc 07 feature, added once the report template is stable; the key returns then, together with its upload endpoint.

**Not a setting:** timezone. Asia/Karachi for every tenant in v1 (Doc 01 §13, Doc 03 §10); a key that does nothing is worse than no key.

### 10.3 Who writes, and the audit

Only the Lab Owner (§15). The Super Admin cannot edit tenant settings — they are tenant data (TP-4, §12.2). Every write produces an `audit_log` row in the tenant schema (entity `tenant_setting`, key, before/after). Reads use a cached accessor keyed `tenant:<slug>:settings` (§13.3), invalidated on every write; the cache is an optimisation over the table, never the source of truth.

## 11. Plans and limits

### 11.1 The plan and subscription rows

Doc 02 §4.1: a `plan` has `name` (unique), `price` (`numeric(12,2)` PKR/month), `max_branches` (int, NULL = unlimited) and `is_active`. A tenant's plan is its one active `subscription` — the partial unique index `uq_subscription_one_active_per_tenant` makes "two active subscriptions" inexpressible. A tenant without an active one is judged by its newest row. Lists, totals, the overdue count and the access mode all use that one row per lab, so an old overdue row never counts against a lab that has a newer plan. `subscription.status`: `active | past_due | cancelled | expired`.

**Plan rows are effectively immutable.** Once a subscription references a plan, its `price` and `max_branches` are not edited in place — a price change creates a new plan row; tenants move to it at renewal by a new subscription. Editing in place would silently re-price every lab on that plan (Doc 03 P-2 applies to platform money too). Retiring a plan is `is_active = false`: existing subscriptions keep working; no new ones.

**Billing cycle and due date.** `subscription.billing_cycle` is `monthly`, `annual` or `lifetime`; anything else is refused. An annual contract costs exactly ten monthly prices. A lifetime plan is always `lifetime` and other plans never are: it is paid once, has no next payment and is not part of MRR, which counts running monthly contracts plus a twelfth of each annual one. Labs pay at the start of a period, so a new lab's first `next_due` is the day it is created. A payment moves `next_due` one period on from the current due date, not from the day it is recorded. One payment `reference` can be recorded once per lab (`uq_sub_payment_tenant_reference`); a second try is `409 duplicate_reference`.

**Yearly maintenance of a lifetime licence.** Owner decision: from the second year a lifetime licence costs `annual_maintenance_pct` (15%) of its price a year. The first fee is due one year after the licence is paid (`subscription.maintenance_due`), and recording a payment of kind `maintenance` moves that date one year on from the date it was due. It is never charged automatically, is not part of MRR and never changes the licence's cycle, status or access; an unpaid fee is listed under Needs attention.

### 11.2 What subscription states do to a tenant

| Subscription | Tenant access | Notes |
| --- | --- | --- |
| `active` | Full | — |
| `past_due`, within 14 days of the change | Full, with a payment banner to the Owner on every page | Grace. The 14 days run from `subscription.updated_at` when the status became `past_due`; the transition is in `platform_audit` |
| `past_due`, after 14 days | **Read-only mode** (below) | Automatic — a mode, not a punishment someone must remember to apply |
| `expired` or `cancelled` | **Read-only mode** at once | After 30 days in read-only, the Super Admin *may* suspend (§4) — manually, always: suspension for non-payment is a human decision about a lab holding clinical records, never a timer |

**How `active` becomes `past_due`.** The daily job `platform.mark_overdue_subscriptions` (03:10) moves every active subscription whose `next_due` has passed, and writes `subscription.past_due` to `platform_audit`. A subscription without a due date is left alone; the Overview lists the lab as having no payment on record. A plan change does not restart the 14 days. The lab's app reads the banner, and everything else LabFlow has switched for it, from `GET /api/v1/lab-status`; what is owed is sent to the Owner only.

**Read-only mode, defined exactly.** All GET endpoints work for all staff roles — a lab can always read its own records. Every write returns `403 subscription_read_only`, with these exemptions: patient report-access (TP-8); the Owner's data export (§15) — a tenant that cannot pay must still leave with its data; platform actions, which are not tenant writes; and delivery receipts for messages already sent, because refusing one would make the retry sweep send a patient the same report twice. Report *generation* and new deliveries are writes and stop; sent links keep working.

**Lock vs read-only — why not a full lock.** A hard lock (no reads) was rejected: these are clinical records patients and regulators may need, the data is the lab's, and reads cost almost nothing. Read-only keeps the pressure — no new work — without the hostage optics.

**Who enforces it, and where.** One service function, `tenant_access_mode(tenant)`, computes `full | read_only` from the subscription. The §6.3 middleware calls it (after authentication); the result is cached per tenant in Redis (`tenant:<slug>:access-mode`, §13.3), 60-second TTL, invalidated immediately by any platform write to that subscription — so fixing a subscription unblocks the lab within seconds. No view re-implements the check.

**Maintenance mode.** While the operator has it on (`platform_toggles.maintenance_mode`), the same middleware refuses every lab's writes with `403 maintenance_mode`, with the same exemptions; reads and patient links keep working. The second switch, `new_signups_enabled`, refuses `POST /api/v1/platform/tenants` with `409 new_labs_disabled` while it is off.

**Feature switches.** The operator can switch `referral_partners`, `settlements`, `advanced_analytics` and `automated_whatsapp` off for one lab. The API of that feature then answers `403 feature_disabled`, and the lab's app hides it. A lab has every feature until one is switched off, so a missing row means on. While settlements are off none are generated; what partners earn stays pending and is in the first settlement afterwards.

### 11.3 max\_branches enforcement

Enforcement point: the branch-create service (§15), inside the create transaction. The count is `branch` rows with `deleted_at IS NULL` — **collection centres count**: a site holds staff, samples and scope. At the limit: `409 plan_limit_reached` with count and limit in the body. Concurrent creates racing the last slot are serialised by a transaction advisory lock keyed on the tenant (`pg_advisory_xact_lock` — transaction-scoped, so PgBouncer-safe, F-5). Raising the limit unblocks at once. A lab cannot be moved to a plan that is smaller than what it uses: both plan-change endpoints answer `409 plan_below_current_use` and name the use and the limit, for open branches and for staff accounts (deactivated ones hold a seat). Provisioning refuses branches or staff seats above the plan with 422 `branch_limit_exceeded` / `staff_limit_exceeded`. Moving to a smaller plan that fits also lowers the lab's own seat limit to the plan's.

## 12. Platform admin

### 12.1 The surface

The Super Admin works on the apex host, in the public URLconf (§6.1), as a `platform_user`. TOTP is mandatory (Doc 01 §14): an account with `totp_enabled = false` may log in and enrol, but every write returns `403 totp_required` until enrolment is done. Login attempts go to `platform_audit` (`auth.login_succeeded` / `auth.login_failed`, `actor_id` NULL on failure — nullable by design, Doc 02 §4.1).

### 12.2 What the Super Admin can and cannot see

| Can see and do | Cannot see or do |
| --- | --- |
| The tenant registry: slug, name, status, domains, plan, subscription, `platform_audit` status history | Any tenant row content: patients, invoices, results, reports, staff lists; the public URLconf contains no tenant-module routes (§6.1) |
| Platform metadata: schema size (PostgreSQL catalogues), migration state (applied count per schema vs the release's), provisioning step and failure detail | Tenant settings (§10.3), tenant audit logs, backup contents |
| Create, suspend, reactivate tenants; retry provisioning; start/complete offboarding; trigger an export *delivered to the Lab Owner* | Receive a tenant's export; reset a tenant staff password (owner uses the tenant-side reset flow, Doc 02 §5.11); edit anything inside a tenant schema via the API |
| Plans and subscriptions (§11); the platform audit trail | Delete a `platform_audit` row — UPDATE/DELETE revoked (Doc 02 §6), from the Super Admin too |

The line is deliberate: schema size and migration state come from PostgreSQL's catalogues — the *platform's* machinery, not the lab's business. Tenant row counts (patients per month) would cross it; not shown in v1 (OQ-41). Two totals and one time are the exception, because plans are sold by them: open branches, staff accounts, and when the Owner last signed in. They are counted live in the lab's schema; no row leaves it.

### 12.3 Impersonation is NOT allowed

There is no "log in as this lab" feature, and none may be added without an amendment to this document and Doc 01 §4. Three reasons, in order of weight:

1. **Audit integrity.** Every tenant audit row names a staff actor (Doc 03 P-3). An impersonated session writes real actions under a borrowed name — from that day, "who did this?" is "maybe us, maybe support" for every tenant, and the audit trail is worth less for all of them.
2. **The role is defined without patient data.** Doc 01 §4 gives the Super Admin "no tenant patient data"; impersonation is precisely that access with a friendlier name, quietly repealing the platform's clearest privacy promise.
3. **Support does not need it.** Platform metadata (§12.2), the owner-sent export, and screen-sharing with the owner driving cover real support needs.

## 13. Isolation and noisy-neighbour

### 13.1 The isolation model, restated as rules

- Isolation is the schema (TP-1). Cross-schema SQL exists in exactly three platform-side places — provisioning, fleet migration, backup — each on one named schema at a time (TP-5)
- Content types and permissions exist per schema (F-3); Django caches them per process (F-14). So nothing framework-cached is tenant truth across a context switch; app caching follows §13.3's prefix rule, and the suite includes a cache-poisoning scenario (TN-33).
- Goal G5 (zero cross-tenant leakage, proven by tests on every merge, Doc 01 §3) is discharged by the suite in §13.6, not code review.

### 13.2 Celery tenant context

Doc 01 §8's rule, made mechanical: every tenant task's payload carries `tenant_slug` first. All tenant tasks inherit one base class: `__call__` looks the tenant up by slug (unknown slug raises — fail loudly, not in the worker's current context), enters `tenant_context(tenant)`, and resets to public in a `finally` block (F-13: a surviving context is the next task's leak). Beat fan-out (TP-5): one child task per `active` tenant, never a schema loop, so one tenant's exception cannot abort the rest.

### 13.3 Cache key prefixing

Redis is shared (broker and cache, Doc 01 §15), so cache isolation is a naming discipline enforced by construction: all tenant cache access goes through one wrapper prefixing every key with `tenant:<slug>:` (`tenant:citylab:settings`, `tenant:citylab:access-mode`); platform keys use `platform:`. Raw cache access from tenant apps is banned mechanically — a CI import-linter rule (Doc 01 §7) fails any build importing the raw client outside the wrapper. No patient data is cached at all (Doc 01 §15); cached values are settings, access mode and other inert state.

**The wrapper (2026-12-24, PR 96).** It is `apps/core/tenant_cache.py`. It builds the prefix from the active connection, as `tenant:<schema_name>:` (`schema_name` is `tenant_<slug>`, equally unique), refuses to run in the public schema, and requires an expiry on every entry. It is on the raw-client allow-list only because it *is* the wrapper. First user: the WhatsApp bot's failed-lookup limiter, `tenant:<schema_name>:whatsapp:<conversation uuid>:failed_at` and `…:blocked`, both expiring after one hour. They hold timestamps or a flag, never a phone number or patient id; two labs cannot collide even with the same phone and the same conversation id (tested). New tenant code uses the wrapper; the older allow-listed call sites still await migration.

### 13.4 Storage prefixes

Every object a tenant owns lives under `tenants/<slug>/` in the bucket. Each row stores the full path of its file: a report PDF's `pdf_key` is `tenants/<slug>/reports/{report_id}/{version}.pdf`, a statement's is `tenants/<slug>/settlements/…`. Rows written before December 2026 hold a path outside the prefix (`reports/…`, `settlements/…`); those files stay where they are and keep opening, and offboarding deletes them by their recorded path. Export bundles are the one exception: they stay under `exports/`, because the final one must outlive the lab (§4.3 step 4). Pre-signed URLs are minted only after Doc 03 RP-8's tenant-context and token checks. Deleting a tenant deletes exactly its prefix (§4.3).

### 13.5 Rate limits and fairness per tenant

- **API.** A DRF throttle keyed by tenant slug — not IP (a chain's branches share one NAT address). Separate budgets: staff API per tenant; the unauthenticated report-access path by token + IP; the platform. Values are configuration (§17).
- **Queues.** Doc 01's queues are shared by design; fairness inside them is a per-tenant concurrency cap on the reports queue (at most 2 concurrent `generate_pdf` tasks per tenant, counted in Redis; a task finding the cap full re-queues with a short countdown instead of failing) (F-12). Settlements and exports already fan out per tenant (§13.2).
- **Database.** `statement_timeout` is set for the app role, so one tenant's runaway query dies instead of holding the shared PostgreSQL — set generously, as catastrophe insurance, not query tuning.

### 13.6 Connection pooling: the PgBouncer decision

Doc 01 §16's scaling order puts PgBouncer second, after a reports worker on a second VPS. It is **not** in the day-one Compose stack; until it lands, Django connects directly, connections capped well under `max_connections`. The decision is recorded now, so no code is written a pooler would break:

**Decision: when PgBouncer is introduced, it runs in transaction pooling mode** (`pool_mode = transaction`). Session mode was rejected: it pins one backend per client for the connection's life, which at tenant scale recreates the connection-count problem PgBouncer exists to solve.

**The risk, stated exactly:** django-tenants switches tenants by setting `search_path`. In transaction mode a backend serves a different client at every transaction boundary, so a *session-level* `SET search_path` does not survive the transaction — and session-level state can be observed by the next client on that backend (F-4, F-5). That failure mode is not "wrong results"; it is one tenant reading another tenant's schema.

**Guardrails:** (1) tenant switching must be transaction-scoped (`SET LOCAL`) before PgBouncer is enabled — verified by gate test TN-34 (§18); if it fails, PgBouncer does not ship; the fallback is session mode with a small pool, recorded as a new decision; (2) `CONN_MAX_AGE = 0`; (3) migrations and provisioning always connect directly (F-4); (4) server-side prepared statements disabled at the driver unless the deployed PgBouncer's `max_prepared_statements` support is enabled and covered by the same gate test.

### 13.7 The cross-tenant test suite

The suite (Doc 01 §8's two-tenant proof, generalised) is **generated from the model registry**: every `TENANT_APPS` model gets tenants A and B with one factory row each — A's row ID on B's host → `404`; B's lists never contain A's key; a B-context query returns only B's row. New models are covered on landing. Opting out needs an allow-list entry with a written reason, reviewed like a schema change. The named §18 scenarios sit on top (tokens across hosts, callback slug mismatch, cache poisoning, context reset).

## 14. Backup, restore and disaster recovery per tenant

### 14.1 Backup unit: one schema, one file

Nightly, from the maintenance path (never in the migration window, F-16): `pg_dump --schema=public`, then one `pg_dump --schema=tenant_<slug> --format=custom` per tenant, each encrypted (age, Doc 01 §14) and uploaded as `backups/<date>/…`, with a manifest of sizes and checksums. Retention: 7 daily, 4 weekly (Doc 01 §15) Per-schema files (F-10) mean one tenant's dump can fail, be re-run or be restored without touching another, and a restore never loads another lab's data to get one lab back. A schema missing from the manifest is an alert (§17), not a log line

### 14.2 Restoring one tenant

Procedure (workflow in §16):

1. Suspend the tenant (§4) so nothing writes during the restore.
2. Rename the live schema aside: `ALTER SCHEMA tenant_<slug> RENAME TO tenant_<slug>_quarantine_<date>` — kept for diagnosis, nothing dropped yet.
3. Create a fresh `tenant_<slug>` schema and `pg_restore` the chosen night's per-schema dump into it.
4. Re-apply the Doc 02 §6 REVOKEs (a dump may carry privileges; the script runs unconditionally) and migrate that schema forward to the current release — the dump may predate it (§7.3's single-schema command).
5. Smoke checks: row counts for the core tables against the dump manifest, owner login, one report PDF opens.
6. Reactivate. The quarantine schema is dropped after 7 days by the ops script, the drop recorded in `platform_audit` (`tenant.restored` covers the event).

No other tenant is suspended, dumped, restored or locked at any point in this procedure — the entire reason for §14.1's file layout.

### 14.3 Targets and the monthly drill

**RPO: 24 hours** — nightly dumps lose at most a day of data, the honest number for a free-tier single VPS (Doc 01 §5); PITR via WAL archiving would lower it and is not built in v1 (§21). **RTO: one tenant within 1 hour; the whole platform within 4 hours** (new VPS, Compose up, public dump, then tenants alphabetically; object storage is already off-VPS in R2). Both are *targets proven by drill*, not guarantees: monthly, the largest tenant plus public are restored into a scratch database and smoke-tested, duration recorded; an overrun changes the RTO or the procedure, in writing. Full-platform recovery: same procedure at fleet scale, public first — the registry must exist before any host resolves.

## 15. API reference — tenancy and platform endpoints

Conventions: Doc 03 §6.1 unchanged — problem+json errors, `code` machine-stable, cursor pagination, money as strings. New codes introduced here: `tenant_suspended` (403), `tenant_provisioning` (503), `slug_taken` (409), `slug_invalid` / `slug_reserved` (422), `plan_limit_reached` (409), `subscription_read_only` (403), `totp_required` (403), `branch_cannot_receive` (422), `staff_branch_required` (422), `tenant_wide_role` (422). Roles: SA = Super Admin (`platform_user`); O/M/R/T/P per Doc 03 §4.1.

### 15.1 Platform endpoints (apex host, public schema)

| Endpoint | Roles | Request → Response | Errors · Idempotency · Audit |
| --- | --- | --- | --- |
| `POST /api/v1/platform/tenants` | SA | Body: `name`, `slug`, `plan_id`, owner `email` + `name` → `202`, `status: provisioning` (§5, P-1/P-2) | 422 `slug_invalid` / `slug_reserved` / `plan_inactive`; 409 `slug_taken`. Idempotency: `Idempotency-Key` header accepted; unique slug is the backstop. Audit: `tenant.created` |
| `GET /api/v1/platform/tenants` · `GET /api/v1/platform/tenants/{id}` | SA | Filters: `status`. Detail adds domains, subscription, provisioning step/failure, schema size, migration state (§12.2) | Read-only. Audit: none |
| `POST /api/v1/platform/tenants/{id}/retry-provisioning` | SA | Re-enqueues `tenants.provision` (§5) → `202` | 409 `invalid_state_transition` unless `status = provisioning`. Safe to repeat (steps idempotent). Audit: `tenant.provisioning_retried` |
| `POST /api/v1/platform/tenants/{id}/suspend` | SA | Body: `reason` (required) → tenant `suspended` | 409 unless `active`. Audit: `tenant.suspended` + reason |
| `POST /api/v1/platform/tenants/{id}/reactivate` | SA | → tenant `active` | 409 unless `suspended`. Audit: `tenant.reactivated` |
| `POST /api/v1/platform/tenants/{id}/offboard` | SA | Starts §4.3: suspends, enqueues owner export → `202` | 409 if already `deleted` or offboarding started. Audit: `tenant.offboarding_started`; export adds `tenant.export_generated` |
| `POST /api/v1/platform/tenants/{id}/complete-offboarding` | SA | Body: `confirm_schema_drop: true` (required, so this cannot fire from a generic form post). Runs §4.3 step 4 → tenant `deleted` | 409 unless suspended via offboarding and grace elapsed (or `waive_grace` with reason — audited). Audit: `tenant.schema_dropped` |
| `POST /api/v1/platform/tenants/{id}/resend-activation` | SA | Re-issues owner activation token and email (§5, P-8) → `202` | 409 once owner is active. Audit: `tenant.activation_resent` |
| `GET /api/v1/platform/plans` · `POST /api/v1/platform/plans` · `POST /api/v1/platform/plans/{id}/retire` | SA | Create: `name`, `price` (Decimal string, PKR), `max_branches` (nullable). Retire sets `is_active = false` (§11.1) | 422 on negative price or duplicate name; referenced plans uneditable (§11.1) — 409 `plan_in_use`. Audit: `plan.created` / `plan.retired` |
| `POST /api/v1/platform/tenants/{id}/subscription` | SA | Body: `plan_id`, `status`, optional `billing_cycle` and `ends_at`. Creates the new subscription row; the previous active row is closed in the same transaction (one-active partial unique index is the backstop) | Invalidates the cached access mode at once (§11.2). Audit: `subscription.changed` with before/after plan IDs |
| `GET /api/v1/platform/audit` | SA | `platform_audit` list, 100 a page (`cursor` → `next_cursor`); filters: `action`, `entity_type`, `entity_id`, dates. A plain date is that whole day in Pakistan. `auth.session_refreshed` is left out unless asked for by name | Read-only; the audit is never writable via the API |

### 15.2 Tenant-side tenancy endpoints (tenant host)

| Endpoint | Roles | Request → Response | Errors · Idempotency · Audit |
| --- | --- | --- | --- |
| `GET /api/v1/tenant-status` | Unauthenticated | → `{slug, name, status}` (§6.3) — the only tenant endpoint the suspension and provisioning gates exempt | Read-only; returns nothing else — no plan, no counts |
| `GET /api/v1/branches` · `POST /api/v1/branches` | GET: O M R T P · POST: O | List excludes closed branches unless `include_closed=true` (O only). Create: `code`, `name`, `address`, `phone`, `is_collection_centre` → 201 | 409 `plan_limit_reached` (§11.3); 409 duplicate `code`; 422 bad code format (§8.2). Audit: `branch.created` |
| `PATCH /api/v1/branches/{id}` | O | Body: `name`, `address`, `phone`, `is_collection_centre`; `code` not accepted once referenced (§8.2) | 422 `branch_code_immutable`. If-Match supported (Doc 03 §6.1). Audit: field-level before/after |
| `POST /api/v1/branches/{id}/close` · `POST /api/v1/branches/{id}/reopen` | O | Close sets `deleted_at` (§8.3) → branch | 409 `branch_has_open_work` with blocking counts (open transfers, live samples). Idempotent by state guard. Audit: `branch.closed` / `branch.reopened` |
| `GET /api/v1/staff/{id}/branches` · `PUT /api/v1/staff/{id}/branches` | O (GET also M, own branches) | PUT replaces the set: `[{branch_id, is_primary}]` → assignments | 422 `staff_branch_required` (empty set, branch-scoped role); 422 `tenant_wide_role`; 422 two primaries. Atomic: validated whole or nothing changes. Audit: before/after (SB-6) |
| `GET /api/v1/settings` · `PATCH /api/v1/settings` | GET: O · PATCH: O | (Table: A-7, accepted in Doc 02 v1.3 §5.12.) PATCH body: `{key: value}` pairs, validated by the §10 registry. → the full effective settings (stored value or default, marked which) | 422 `unknown_setting_key`; per-key validation errors. Audit: one `audit_log` row per key changed (§10.3) |
| `GET /api/v1/transfers/exceptions` | O M | → §9.4 reports: late list, lost list (period filter), route health (month filter). Managers see pairs touching their branches | Read-only. Computed from `sample_transfer` + `sample_event` |
| `POST /api/v1/transfers/{id}/cancel` · `POST /api/v1/transfers/{id}/mark-lost` | O M (sending branch scope) | §9.2; mark-lost body: `note` (required) → transfer + closing event | 409 `invalid_state_transition` if already received or closed; 404 if caller not scoped to the sending branch. Audit + the `TRANSFER_CANCELLED` / `TRANSFER_LOST` event row |
| `POST /api/v1/exports` · `GET /api/v1/exports/{id}` | O | The §4.3 export outside offboarding (same task, same manifest) → `202`; owner gets the signed link on completion | Allowed in read-only mode (§11.2) — leaving with your data is not a tenant write. Audit: `tenant.export_requested` in `audit_log` |

### 15.3 Internal endpoint

| Endpoint | Caller | Behaviour | Protection |
| --- | --- | --- | --- |
| `GET /internal/tls-check?domain=<host>` | Caddy only | §6.4: `200` iff the host is the apex `labflow.app` (fixed pre-approved entry, no DB lookup), or one label under the base domain and exists in `domain` for a non-deleted tenant; else `404`, empty body | External `/internal/*` 404'd by Caddy (Doc 01 §15); negatives cached 60 s; miss rate alerted (§17) |

## 16. Workflows

### 16.1 Provision a tenant

```
sequenceDiagram
  participant SA as Super Admin
  participant API as Platform API
  participant PUB as Public schema
  participant W as Celery worker
  participant TS as Tenant schema
  participant OWN as Lab Owner
  SA->>API: POST platform tenants with slug, plan, owner email
  API->>API: validate slug, reserved list, plan active
  API->>PUB: insert tenant provisioning, domain, subscription
  API->>PUB: platform audit tenant created
  API->>W: enqueue tenants provision
  API-->>SA: 202 tenant provisioning
  W->>TS: create schema if not exists
  W->>TS: run tenant migrations for this schema only
  W->>TS: revoke update and delete on append-only tables
  W->>TS: seed branch, catalogue, ranges, templates
  W->>TS: insert owner inactive plus activation token hashed
  W->>OWN: activation email with link to tenant subdomain
  W->>PUB: set tenant status active, audit tenant provisioned
  OWN->>API: open activation link, set password
  API->>TS: owner active
```

Workflow 1 — Provisioning (§5): retries resume at the first incomplete step.

### 16.2 Suspend and reactivate

```
sequenceDiagram
  participant SA as Super Admin
  participant API as Platform API
  participant PUB as Public schema
  participant STF as Lab staff browser
  participant PAT as Patient
  SA->>API: POST suspend with reason
  API->>PUB: tenant status suspended, audit with reason
  API-->>SA: 200 tenant suspended
  STF->>API: any staff API request on tenant host
  API-->>STF: 403 tenant suspended
  PAT->>API: open report link issued before suspension
  API-->>PAT: 302 to the current report PDF
  SA->>API: POST reactivate
  API->>PUB: tenant status active, audit tenant reactivated
  STF->>API: staff API request
  API-->>STF: 200 normal service
```

Workflow 2 — Suspend and reactivate (§4.2): staff stop at once, patient links keep working (TP-8).

### 16.3 Offboard and export

```
sequenceDiagram
  participant SA as Super Admin
  participant API as Platform API
  participant W as Celery worker
  participant TS as Tenant schema
  participant STORE as Object storage
  participant OWN as Lab Owner
  SA->>API: POST offboard
  API->>API: tenant suspended, audit offboarding started
  API->>W: enqueue tenants export tenant
  W->>TS: read every tenant table in tenant context
  W->>STORE: write CSV per table plus report PDFs
  W->>STORE: write manifest with counts and checksums
  W->>OWN: signed download link, valid 7 days
  Note over SA,OWN: 30 day grace - tenant stays suspended, reactivation still possible
  SA->>API: POST complete offboarding with confirm flag
  API->>STORE: verify final schema dump exists
  API->>TS: drop schema cascade
  API->>API: tenant status deleted, domain rows deleted, audit schema dropped
  API->>OWN: written deletion confirmation
```

Workflow 3 — Offboarding (§4.3): export first, grace second, drop last (F-11).

### 16.4 Deploy with migrations

```
flowchart TD
  A[Tag pushed, staging rehearsal attached] --> B{Backup from last night exists}
  B -->|no| X[Abort deploy]
  B -->|yes| C[Run shared migrations on public]
  C --> D[Run tenant migrations schema by schema]
  D --> E{Any schema failed}
  E -->|yes| F[Halt. Fix forward, re-run script]
  F --> D
  E -->|no| G[Run data commands, batched, per schema]
  G --> H[Roll out new app and worker containers]
  H --> I[Restart Beat last]
  I --> J[Smoke check tenant-status on every tenant host]
  J --> K[Deploy report with per-schema results]
```

Workflow 4 — Deploy (§7): old code runs on new schemas until step H (§7.2).

### 16.5 Restore one tenant

```
flowchart TD
  A[Tenant data damaged or lost] --> B[Suspend the tenant]
  B --> C[Rename live schema to quarantine with date]
  C --> D[Create fresh schema with the tenant name]
  D --> E[Restore the chosen nightly per-schema dump]
  E --> F[Re-apply REVOKEs on append-only tables]
  F --> G[Migrate this schema to the current release]
  G --> H{Smoke checks pass}
  H -->|no| I[Keep tenant suspended, diagnose from quarantine schema]
  H -->|yes| J[Reactivate tenant, audit tenant restored]
  J --> K[Drop quarantine schema after 7 days]
```

Workflow 5 — Restore one tenant (§14.2): no other tenant is touched.

### 16.6 Branch transfer exception handling

```
flowchart TD
  A[Transfer created, custody with sender] --> B{Received by destination}
  B -->|yes| C[Custody moves, sample received - Doc 03 SM-7]
  B -->|no| D{Older than transfer late threshold}
  D -->|no| B
  D -->|yes| E[Appears on exception lists of both branches and Owner]
  E --> F{Sender decision}
  F -->|courier still moving| B
  F -->|call it back| G[Cancel transfer, sample stays at sender]
  F -->|declare lost| H[TRANSFER LOST event with note]
  H --> I[Reject sample, reason other, note names the loss]
  I --> J[Recollect against the same invoice - Doc 03 SM-9]
```

Workflow 6 — Transfer exceptions (§9.2): late triggers no automatic action.

## 17. Observability

Doc 01 §16 already puts `tenant_slug` in every JSON log line; Doc 03 §11 covers the lab's own metrics. This section is the platform's view: per-tenant signals the operator needs, all from logs, catalogues and the public schema — none reads tenant row content (§12.2).

| Signal | Source | Alert / use |
| --- | --- | --- |
| Provisioning duration per step, per tenant | Task logs (§5.2) | Alert when a run exceeds G4's 3 minutes, or P-4 grows release over release (F-1) |
| Tenants stuck in `provisioning`, with failed step | `tenant` + `platform_audit` | Any tenant in `provisioning` over 15 minutes pages the operator |
| Migration drift: applied count per schema vs the release's count | Per-schema `django_migrations` (platform metadata, §12.2) | Alert when any schema is behind 24 hours after a deploy |
| API latency and error rate per tenant | Request logs by `tenant_slug` | G3 watch per tenant; the noisy-neighbour tripwire: one tenant rising alone points at that tenant, all rising at the platform |
| Reports-queue time share per tenant | Task logs by `tenant_slug` | Alert when one tenant takes over half the queue's time in an hour (§13.5) |
| Schema size and growth per tenant | PostgreSQL catalogues, weekly job | Capacity planning toward OQ-40; a schema growing 10× faster than peers signals a data bug or abuse |
| TLS ask hits and misses per hour | Ask-endpoint logs (§6.4) | Miss spike = scan or DNS mistake (F-7); issuance failures logged separately (F-9) |
| Backup completeness | Nightly manifest (§14.1) | Alert when any active schema is missing from last night's manifest |
| Access-mode census | `subscription` states | Tenants in grace or read-only — billing health at a glance |
| Restore drill age | Drill log (§14.3) | Alert at 35 days without a drill |

**Cardinality note:** per-tenant labels are cheap at tens of tenants; at hundreds, aggregate by plan tier.

## 18. Test plan

40 named scenarios. Types: U unit, I integration, X tenant/branch isolation, O ops. X scenarios run in CI on every merge (G5); §13.7's generated suite sits underneath TN-31 and runs with them.

| ID | Scenario | Type | What it proves |
| --- | --- | --- | --- |
| TN-01 | Slug validation: uppercase, hyphen, leading digit, 2 chars, 31 chars all refused; `citylab`, `lab2` accepted | U | §5.1 format rule |
| TN-02 | Every reserved slug refused; deleting one from the list constant fails this test | U | §5.1 — the list cannot shrink |
| TN-03 | Provisioning happy path on staging-shaped data inside 3 minutes; per-step timings recorded | O | G4 |
| TN-04 | Provisioning task twice concurrently → one schema, one owner, one domain, one subscription; second run is a no-op resume | I | §5 idempotency (TP-3) |
| TN-05 | Worker killed mid-step at each of P-3…P-9 in turn → tenant stays `provisioning`, retry completes, no duplicated seed rows | I | §5 failure table, step by step |
| TN-06 | Seed: four panels with components and ranges; templates in `en` and `ur`; NO `revenue_share_rule` row exists | I | Doc 02 §16 + finding 3 (A-10) |
| TN-07 | App role cannot UPDATE or DELETE any of the six append-only tables in the new schema | I | §5 P-5; Doc 02 §6 |
| TN-08 | Activation link sets password and activates; reuse refused; expired token refused with resend path; token stored hashed only, as `password_reset_token` with `purpose = 'activation'` (A-14 revised) | I | §5 P-8 |
| TN-09 | Abandoned provisioning cleanup: schema dropped, tenant `deleted`, host 404s, audit shows the full history | O | §4.2, §5.2 |
| TN-10 | Unknown host → generic 404, no redirect; apex serving a tenant path → 404; tenant host serving a platform path → 404 | I | §6.1, §6.2 — no fallback tenant |
| TN-11 | Provisioning tenant: staff API → 503 `tenant_provisioning`; `tenant-status` → 200 with slug, name, status only | I | §6.3 |
| TN-12 | Suspended tenant: staff API → 403 before auth; a pre-suspension report token still opens the current PDF; `tenant-status` works | I | §4.2, §6.3, TP-8 |
| TN-13 | TLS ask: registered host → 200; apex `labflow.app` → 200 (fixed pre-approved entry, no `domain` row needed); unknown, two-labels-deep, deleted tenant's host, foreign domain → 404 | I | §6.4 (F-7) |
| TN-14 | 1,000 random ask hosts → all 404; negative cache keeps the DB query count flat; miss alert fires | I | §6.4 abuse layers |
| TN-15 | One poisoned schema: run halts there; earlier schemas migrated, later untouched, old code serves all shapes; fix + re-run completes | O | §7.1, §7.3 (F-2) |
| TN-16 | Concurrent-index command run twice, once killed mid-build → exactly one index, no table lock, resumable | O | §7.2; Doc 02 §15 |
| TN-17 | Rollback: full deploy, then migrate backwards per schema and redeploy old tag → healthy on the old shape | O | §7.4 |
| TN-18 | Branch code change after a patient exists → 422; before any reference → allowed; format enforced | I | §8.2 |
| TN-19 | Scope matrix (generated): every scoped model × every role, two branches — list, detail and action visibility match BS-1…BS-3 | X | §8.5 (Doc 03 P-7) |
| TN-20 | Dummy viewset over a scoped model without the base class → suite fails | U | §8.5 structural guard |
| TN-21 | Zero-assignment account: lists empty, writes → 403 `branch_scope_denied`; assignments written for a tenant-wide role → 422 `tenant_wide_role` | X | SB-1, SB-2 (BS-2) |
| TN-22 | Close with an open transfer → 409 with counts; clean close revokes scope there at once, history stays readable by ID; reopen restores scope | I | §8.3, §8.5 |
| TN-23 | Collection centre: receive transfer → 422 `branch_cannot_receive`; result entry refused; collect, transfer out, report delivery work | I | §8.1, §9.1 TR-2 |
| TN-24 | Cross-branch patient search returns exactly name, MRN, sex, year of birth — receptionist and manager alike (OQ-26) | X | §8.5 named exception (BS-4) |
| TN-25 | Late flag at exactly the tenant threshold, moving when the setting moves; sender cancels → sample actionable at sender; receiver cancel → 404 | I | §9.2, §10 |
| TN-26 | Mark lost: note required; `TRANSFER_LOST` written; sample rejected with `other` + loss note; recollection succeeds on the same invoice | I | §9.2 via SM-8/SM-9 |
| TN-27 | Destination sees the open transfer in expected arrivals while the sample itself is still 404 in its scope; after receipt, scope moves | X | §9.3, BS-6 |
| TN-28 | Settings (A-7, accepted in Doc 02 v1.3): defaults served with no rows; invalid value → 422; unknown key → 422; corrupted stored value → registry default + error log; writes audited; billing-hold flip changes RP-7 behaviour | I | §10 |
| TN-29 | max\_branches: at limit → 409 with count and limit; centres count; closing frees a slot; two concurrent creates for the last slot → exactly one succeeds; plan raise unblocks | I | §11.3 |
| TN-30 | past\_due day 13 → full access + banner; day 15 → writes 403 `subscription_read_only`, reads, links and export fine; SA fix → full access within seconds | I | §11.2 |
| TN-31 | Generated cross-tenant suite: every `TENANT_APPS` model — A's row on B's host → 404; B's lists exclude A's keys; B-context ORM returns only B's rows | X | §13.7, G5 |
| TN-32 | A's report token on B's host → 404; n8n callback slug mismatch → 403; task with missing slug raises, writes nothing | X | §13.1, §13.2 |
| TN-33 | Task raising mid-work leaves worker on public schema; next task sees only its own tenant. A's cache value invisible under B's prefix; raw cache import fails CI | X | §13.2, §13.3 (F-13, F-14) |
| TN-34 | **PgBouncer gate (staging, when enabled):** two tenants interleaved over one pooled backend → each sees only its own schema; migrations run direct only | X | §13.6 guardrails (F-4–F-6) |
| TN-35 | Tenant A floods the reports queue; tenant B's single PDF still completes inside G1; A's excess re-queue, none fail | I | §13.5 (F-12) |
| TN-36 | SA token on a tenant host returns nothing; any login-as path → 404; SA without TOTP → writes 403 `totp_required`, enrolment allowed | X | §12.1, §12.3 |
| TN-37 | Every §15.1 platform write produces exactly one `platform_audit` row; the app role cannot UPDATE or DELETE `platform_audit` | I | §12, TP-7; Doc 02 §6 |
| TN-38 | Offboarding: manifest counts match the DB for every table; checksums verify; no CSV contains `password_hash`, `totp_secret_encrypted`, `totp_backup_codes_hash` or any `token_hash` column, and the manifest lists those exclusions with their reason; grace reactivation restores service; completion drops schema and domains; tenant row and audit remain | O | §4.3 (F-11) |
| TN-39 | Restore drill: last night's fixture-tenant dump into scratch DB → counts match manifest, REVOKEs verified, owner login works, duration recorded | O | §14.2, §14.3 |
| TN-40 | Tenant A restored per workflow 5 while tenant B's latency and writes are unaffected throughout | O | §14, TP-5 |

## 19. Resolved and open questions

### 19.1 Resolved in this document

| Item | Resolution | Where |
| --- | --- | --- |
| Tenant status list (Doc 01 §9 vs Doc 02 §4.1) | Doc 02's four statuses govern; Doc 01's ERD is amended (A-11) | §1.4, §4.2 |
| What `past_due` does | 14 days full access with banner → read-only mode (§11.2 definition); `expired`/`cancelled` → read-only at once; suspension stays manual | §11.2 |
| Suspended tenant behaviour | Staff blocked (`403 tenant_suspended`); issued patient report links keep working (TP-8) | §4.2, §6.3 |
| Slug charset | `[a-z][a-z0-9]{2,29}`, no hyphens — one string serves as subdomain and schema suffix | §5.1 |
| Do collection centres count toward `max_branches`? | Yes — a site is a site | §11.3 |
| PgBouncer mode | Transaction mode, when introduced, with the §13.6 guardrails and the TN-34 gate; session mode is the recorded fallback | §13.6 |
| Transfer late / lost | Late = open beyond `transfer_late_after_hours` (default 24); since A-9 (Doc 02 v1.3) `status`, `dispatched_at` and `received_at` are columns, and cancel/lost also write `sample_event` values. A lost transfer never changes `sample.status` — resolution is reject (SM-8) + recollect (SM-9) | §9.2 |
| The seeded 0% rule conflict | Not seeded as a row (it cannot be — §1.4 finding 3); the 0% default is a code fallback Doc 05 inherits; A-10 amends Doc 02 §16 | §1.4, §5 P-6 |

### 19.2 New open questions

| ID | Question | Owner doc | Needed by |
| --- | --- | --- | --- |
| OQ-36 | While a tenant is `past_due` or in read-only mode, do monthly settlement generation and partner statement emails keep running? Money owed to referral partners is the tenant's obligation, but the work runs on platform queues. This document defines read-only mode (§11.2) for the tenant's own writes; Doc 05 must rule on its scheduled money jobs. | Doc 05 | **Doc 05 — answer before writing it** |
| OQ-37 | Is the offboarding export (CSV per table + report PDFs + manifest, §4.3) sufficient as the lab's copy of its clinical record, or must the owner also be offered a full per-schema `pg_dump`? A dump is complete but useless without PostgreSQL skills; CSV is usable but loses constraints and audit shape. | Doc 08 | Doc 08 |
| OQ-38 | After schema drop, how long are the final export bundle and the tenant's rotating backups retained before they too are destroyed? (Extends OQ-32's retention question to platform-held copies.) | Doc 08 | Doc 08 |
| OQ-39 | Custom domains (v2, §6.5): is DNS TXT the verification method, and does the feature wait for the first tenant who asks, or ship proactively? Pricing it into plans is a Doc 10 decision. | Doc 10 | Doc 10 |
| OQ-40 | At what measured point — tenant count, total schema size, migration wall time — does PostgreSQL move to its own host, and later become managed? This needs a load-test number from the staging harness, not a guess (OQ-17 owns the VPS choice itself). | Doc 10 | Doc 10 |
| OQ-41 | May the Super Admin ever see per-tenant row counts (patients, samples per month) for support triage, or is catalogue metadata (schema size, migration state) the permanent line (§12.2)? Counts are not content, but they are the tenant's business volume. | Doc 08 | Doc 08 |

OQ-32 (retention periods for tenant records) stays with Doc 08, as recorded in Doc 03 §13.2; §4.3 and OQ-38 above depend on its answer but do not pre-empt it.

## 20. Proposed amendments to Docs 01, 02 and 03

Each amendment takes effect only when accepted into the named document, the way A-1 to A-3 were accepted into Doc 02 v1.2. Doc 02 v1.3 accepted A-7, A-8, A-9, A-10 and A-14 (revised); A-11, A-12 and A-13 are accepted for Doc 01 and Doc 03 respectively. A-15 and A-16 are accepted in Doc 03 and Doc 04 — both are locked by Doc 03 v1.3. Numbering continues Doc 03's series (A-1 to A-6 exist there; A-4, A-5, A-6 are still Proposed).

| ID | Status | Amendment | Reason | Affects |
| --- | --- | --- | --- | --- |
| A-7 | Accepted in Doc 02 v1.3 (§5.12) | New table `tenant_setting` (`key` UNIQUE, `value` text, `updated_by` FK → `staff_user(id)` RESTRICT) in the tenant schema | Doc 03 OQ-33 made billing hold a per-tenant setting and no settings store existed anywhere in Doc 02 | Doc 02 §5.12 · Doc 04 §10 |
| A-8 | Accepted in Doc 02 v1.3 (§5.1) | Add `result_entry_enabled` boolean NOT NULL DEFAULT false to `branch` | Doc 03 OQ-27 lets the owner enable result entry at a collection centre; the switch had no column (§1.4 finding 5) | Doc 02 §5.1 · Doc 03 · Doc 04 §8.1 |
| A-9 | Accepted in Doc 02 v1.3 (§5.5) | Add `status` (open | received | cancelled | lost, application-enforced), `dispatched_at` and `received_at` to `sample_transfer` | Doc 03 R-6 expects dispatch/receipt times on the transfer row; before A-9, "open" was inferred from `received_by` plus event notes (§1.4 finding 4) | Doc 02 §5.5 · Doc 04 §9.2 |
| A-10 | Accepted in Doc 02 v1.3 (§16) | Doc 02 §16: correct the seed list — remove the tenant-level 0% `revenue_share_rule` row (impossible: `referral_partner_id` is NOT NULL and no partner exists at provisioning); state instead that the 0% default applies by rule resolution when no rule matches, and that a partner's first real rule is created by the owner | §1.4 finding 3 — the seed as written could not be inserted | Doc 02 §16 · Doc 04 §5 P-6 · Doc 05 inherits |
| A-11 | Accepted (Doc 01) | Doc 01 §9 ERDs: tenant status string gains `deleted`; the branch entity's `type` string becomes `is_collection_centre` boolean | §1.4 findings 1–2 — the diagrams lagged Doc 02 | Doc 01 §9 |
| A-12 | Accepted (Doc 01) | Doc 01 §15 Caddyfile: add `interval` and `burst` to the `on_demand_tls` block | With `ask` configured, Caddy's built-in issuance limits do not apply (F-8); the throttle must be explicit | Doc 01 §15 · Doc 04 §6.4 |
| A-13 | Accepted (Doc 03) | Doc 03 §2 R-6 and §5.4: replace the parenthetical "(Proposed in Doc 02)" on transfer times with a reference to A-9, since Doc 02 v1.2 accepted `sample_transfer` without those columns | Keeps Doc 03's wording honest about what the accepted schema holds | Doc 03 §2, §5.4 |
| A-14 | **Revised — accepted in Doc 02 v1.3** (`password_reset_token.purpose`, no new table) | Add a `purpose` text column to `password_reset_token`, CHECK in ('password\_reset', 'email\_verification', 'activation'), default 'password\_reset'. Owner activation (§5 P-8) is a row in this table with `purpose = 'activation'`. The original proposal — a separate activation-token table — was withdrawn: OWASP requires single-use, expiring, hashed tokens, and one token table with a purpose column is simpler than a second table with duplicate cleanup logic | Provisioning needs an activation token; Doc 02 v1.2 had only the reset flow's table to point at | Doc 02 §5.11 · Doc 04 §5 P-8 |
| A-15 | Accepted in Doc 03 and Doc 04 (locked by Doc 03 v1.3) | Test-plan additions for transfer cancel and mark-lost: Doc 03 §12 gains T-50 (transfer cancel) and T-51 (transfer mark-lost), covering terminal-state behaviour, the sending-branch-only rule, and resolution by reject + recollect on the same invoice | Doc 04 §9.2/§15 defined cancel and mark-lost behaviour that no test scenario pinned down | Doc 03 §12 · Doc 04 §9.2 |
| A-16 | Accepted in Doc 03 and Doc 04 (locked by Doc 03 v1.3) | `report_default_language` scope broadening (§10.2): the key is the language of every patient-facing message produced by the reports and notifications modules, and of the report's Urdu patient-summary block — not only of the report summary | Doc 03 §5.4's rejection notices use the tenant default language; without this broadening, that wording needed a second setting key that does not exist | Doc 03 §5.4, RP-6 · Doc 04 §10.2 |

## 21. What is NOT built in v1 and why

| Not built | Why not |
| --- | --- |
| Custom domains per tenant | Doc 01 non-goal. Needs ownership verification before the ask endpoint may approve a host (§6.5) — a security feature, not a DNS record |
| Self-service tenant signup | Super Admin-driven (AS-3). Public signup adds a payment flow, abuse surface and support load not needed before the first paying labs exist. |
| Per-tenant Celery queues or workers | Queue count grows with tenants; the fleet is one VPS. The §13.5 concurrency cap buys fairness at v1 scale; dedicated queues are the named upgrade when a tenant's volume justifies them (F-12). |
| Database-per-tenant for large tenants ("silo" tier) | Doc 01 ADR-003 rejected N databases on one VPS. The per-schema backup/restore machinery (§14) is already the unit a later paid silo tier would use. |
| Point-in-time recovery (WAL archiving) | Nightly dumps give an honest RPO of 24 h (§14.3). WAL archiving adds a second backup system to operate and drill. |
| Automatic suspension or deletion for non-payment | Read-only applies automatically (§11.2); anything harsher is a human decision about a lab holding clinical records (TP-6). |
| Cross-tenant platform analytics | Any aggregate over tenant rows means reading tenant schemas platform-side, crossing the §12.2 line. If ever needed: an explicit, audited export pipeline — never a quiet reporting query. |
| Tenant migration between hosts / rebalancing | One VPS (AS-1). The per-schema dump + restore path (§14.2) is the manual version, already drilled monthly. |
| Renaming a tenant's slug | The slug is a subdomain, schema name, storage prefix and cache prefix at once. Renaming is a migration between two identities, not an edit; v1 tenants keep their slug. |

## 22. Interview talking points

The eight decisions in this document worth being able to defend out loud. Each states the decision, the defence, and the alternative that was rejected.

1. **Schema-per-tenant, with its ceiling named (§2 F-1, §7).** Isolation is strong and per-tenant operations (backup, restore, delete) are clean, but costs are linear in tenant count: every migration runs N times, catalogues grow with N schemas. At tens of tenants the trade is obviously right; the document says where it stops being right. *Rejected:* shared tables with `tenant_id` — one missed filter is a breach — and database-per-tenant, whose ops cost a solo developer cannot carry.
2. **Provisioning is an idempotent, resumable state machine (§5).** Schema DDL, migrations, seeding and an email cannot be one transaction, so pretending provisioning is atomic just moves the failure into a half-built tenant. Each step checks before it acts, re-runs are safe, and G4 is measured per step so slowness has an address. *Rejected:* one big provisioning script run by hand — unrepeatable, unresumable, and exactly how tenant number nine ends up different from tenants one to eight.
3. **The host is the only tenant selector (§6, TP-2).** No request field can name a tenant, so an entire class of cross-tenant bugs — swapping an ID or a header to reach another lab — has no surface to live on. Credentials issued inside one schema simply do not exist in another. *Rejected:* a tenant header or claim trusted from the client — flexible for APIs, and a permanent invitation to test whether every endpoint really checks it.
4. **PgBouncer in transaction mode — with the `search_path` risk stated, not waved away (§13.6).** Transaction pooling is the only mode that scales, but it makes session state unreliable, and tenant switching *is* session state in django-tenants. So the decision comes with guardrails: transaction-scoped switching, direct connections for migrations, and a two-tenant interleave gate test that must pass before the pooler ships. *Rejected:* session mode (safe, and quietly re-creates the connection ceiling), and enabling transaction mode on faith.
5. **Branch scope lives in one queryset mixin, one base viewset, one permission class (§8.5).** Scope bugs are born in the tenth hand-written filter, not the first. A single implementation, a structural test that fails if a viewset skips it, and 404-not-403 answers mean the property "staff see only their branches" is enforced by architecture. *Rejected:* per-view filtering (drifts immediately) and UI hiding (not access control at all).
6. **Past-due becomes read-only, never a lock, and suspension never deletes (§11.2, §4).** The lab's data is the lab's — clinical records its patients may need. Read-only mode applies real commercial pressure (no new work) while keeping every record readable and every issued patient link alive. Deletion sits at the end of a 30-day grace with an export in the owner's hands. *Rejected:* hard lockout on a missed payment — maximum pressure, and the platform holding patient records hostage to a billing dispute.
7. **No impersonation, even though support will ask for it (§12.3).** "Log in as the lab" would write real actions under a borrowed identity and quietly devalue every tenant's audit trail, and it hands the Super Admin the patient data Doc 01 promises they never see. Metadata, owner-driven exports and screen-sharing cover real support needs. *Rejected:* impersonation with an audit flag — the flag records that the trail is unreliable, which is the problem, not the fix.
8. **Backups are per-schema so restore is per-tenant (§14).** One `pg_dump` per schema means the worst day — restoring a lab — never touches another lab's data, and the monthly drill proves the 1-hour RTO on the largest tenant rather than asserting it. *Rejected:* one full-database dump — simpler to write, and it makes every restore an all-tenants event with all-tenants risk.

## 23. Glossary

**Tenant** one lab or chain on the platform; one `tenant` row, one schema, one subdomain · **Slug** the tenant's short identifier — subdomain label and schema suffix in one string (§5.1) · **Schema** a PostgreSQL namespace; `tenant_<slug>` holds one tenant's tables · **Provisioning** step-wise creation of a tenant (schema, migrations, REVOKEs, seed, owner) by the `tenants.provision` task · **Suspension** reversible blocking of staff access by the Super Admin; patient links keep working · **Read-only mode** the subscription-driven state where reads work and writes return `403 subscription_read_only` · **Offboarding** the ordered exit: suspend → export → 30-day grace → schema drop → written confirmation · **Branch scope** the branches a staff member may see, from their `staff_branch` rows, enforced in the query layer · **Collection centre** a `branch` row with `is_collection_centre = true`: collects and dispatches, never receives · **Hub and spoke** the lab-chain shape: spokes (centres) capture samples, hubs (processing branches) analyse them · **search\_path** the PostgreSQL setting deciding which schema unqualified table names resolve to — the mechanism of tenant switching · **Transaction pooling** PgBouncer mode sharing one backend between clients transaction by transaction · **Ask endpoint** `/internal/tls-check`, which Caddy consults before issuing a certificate on demand · **On-demand TLS** certificate issuance at first visit, gated by the ask endpoint · **Manifest** the file inventory (names, counts, SHA-256 checksums) shipped with every export and backup · **Quarantine schema** a damaged tenant schema renamed aside during restore, kept 7 days for diagnosis · **RPO / RTO** recovery point / time objective: how much data a disaster may lose (24 h) and how long recovery may take (1 h per tenant) · **Proposed** anything beyond Docs 01–03 as written — listed in §20, not yet ground truth.

End of Doc 04. Next: Doc 05 — Revenue-Share Module, which inherits §11's subscription modes, the §1.4 note on the 0% rule, and open question OQ-36.
