> Converted from `docs/LabFlow Doc 08_ Security and Cross-Cutting.html` (LabFlow repo, `main`) on 2026-12-03.
> Inline SVG diagrams in the original are shown as their text labels —
> see the original HTML file for the visual diagram.

# LabFlow — Doc 08: Security and Cross-Cutting

Doc 08 of 10 · v1.1 · 2026-10-20 · Depends on Doc 01 v2.2, Doc 02 v1.3, Doc 03 v1.3, Doc 04 v1.1 · Doc 05 v1.0, Doc 06 v1.0, Doc 07 v1.0

Security: authentication, sessions, authorization boundaries, secrets, network, headers. Cross-cutting: audit implementation, rate limits, Sentry scrubbing, backups, retention, incident response, threat model.
Audience: the developer building LabFlow v1. Module behaviour, API contracts and UI come from Docs 03–07 — none is re-decided here. Doc 02 remains the only source of truth for tables, columns and status values.

**How this document treats earlier docs.** Docs 01–07 are ground truth. This document answers the questions they deferred to Doc 08 — fifteen of them, R1–R15, each with one decision, one reason, and the failure mode. Anything a control needs that does not exist in Docs 01–07 is a **Proposed amendment** in §17, never a silent assumption. Where an earlier doc already decided something (the TLS ask endpoint, the impersonation ban, per-schema backups), this document references it and does not re-specify it.

**Changes in v1.1 (2026-10-20).** A fix pass only — nothing else changed. (1) TOTP requirement confirmed against Doc 01 §14: §4.4 now requires TOTP for Owner, Manager, Pathologist and Super Admin, and §1.4 records the check as item 11. (2) Separate age key per purpose (backup vs archive): §6 splits the age recipient into `AGE_RECIPIENT_BACKUP` and `AGE_RECIPIENT_AUDIT_ARCHIVE`, §9.4 states the archive key's custody, and §12.2 gives each identity its own rotation rule. (3) Redis marker check narrowed to privileged writes: §4.6 and §10.3, with test SE-28b added. (4) Sentry source tag added: §11.1. Also in §4.4: a stray reference to Doc 04 P-8 in the enrolment flow is deleted — P-8 is password-set activation only. The Proposed amendments in §17 are unchanged (A-24 to A-27 remain Proposed); the two defects were Doc 08 corrections, not amendments to earlier docs.

## 1. Purpose, scope, inputs, consistency check

### 1.1 Purpose

Docs 01–07 each deferred their security and cross-cutting questions to this document: Doc 03 §6.1 deferred the auth mechanism, Doc 04 §1.2 assigned auth design, token policy and the threat model here, Doc 05 left statement retention here, Doc 06 left webhook-adjacent security here, and Doc 07 wrote its login screens against an auth contract (A-21) that only this document could confirm. This document fixes those decisions. It does not redesign module behaviour, API contracts, or screens.

### 1.2 Scope

| In scope (this document) | Out of scope (owner document) |
| --- | --- |
| Authentication contract, token lifetimes, TOTP, password policy and reset | Login screen layout and auth-module code shape (Doc 07 §5) |
| Authorization boundaries and the server-side rule | The permission matrix itself (Docs 03 §4.3, 04 §15, 05 §4) |
| Secrets inventory, network shape, security headers | The Caddyfile itself (Doc 01 §15) — this document owns the header values only |
| Audit write contract, rate limits, Sentry scrubbing | Module audit points (Docs 03 §6.1, 04 §15, 05 §10 name them; §9 here fixes the shared contract) |
| Backup encryption and restore, retention and deletion, incident response, threat model | Per-tenant backup mechanics (Doc 04 §14); capacity and launch decisions (Doc 10) |
| Webhook and callback secret handling rules | The n8n protocol itself (Doc 06 §13) |

### 1.3 Inputs

- **Doc 01 — Architecture Overview v2.2.** ADR-005 (JWT access 15 min, refresh 7 days, rotating), §11 (JSON logs with `request_id`, `X-Request-ID` correlation), §14 (report links, Sentry `before_send` strips patient fields), §15 (Caddy as ingress, SPA and API on one origin, nightly encrypted `pg_dump` to R2 — 7 daily, 4 weekly — monthly restore rehearsal, Redis holds rate limits and no patient data, the partial env list).
- **Doc 02 — Database Schema v1.3.** The only source of truth for tables and columns. §5.11 (`password_reset_token` with the A-14 `purpose` column), `staff_user.totp_secret_encrypted` / `totp_backup_codes_hash`, `login_event`, §6 (REVOKE list), §13 (`audit_log`: append-only, 24 months hot, archive path deferred here), §14 (the preliminary session and token storage table).
- **Doc 03 — Core Lab Modules v1.3.** §4.1 roles, §4.3 permission matrix, P-3 (every write is audited), §6.1 (audit points, read-audit for patient detail and report download, auth mechanism deferred here), OQ-32 (retention, owned here).
- **Doc 04 — Multi-Branch and Tenancy v1.1.** §6.1 tenant isolation, §6.3 `GET /api/v1/tenant-status`, §6.4 TLS ask endpoint, §8.5 branch scope, §11.2 read-only mode, §12 platform admin limits, §12.3 impersonation ban, §14 per-schema backup and restore, §15 platform endpoints, OQ-37, OQ-38, OQ-41.
- **Doc 05 — Revenue-Share Module v1.0.** §4 partner access rules, §10 audit points, OQ-31 (refund ceiling, resolved there), OQ-43 (statement retention, owned here).
- **Doc 06 — Automation Layer (n8n) v1.0.** §13 signed webhook protocol (HMAC-SHA256, `N8N_WEBHOOK_SECRET`, 5-minute timestamp rule, `N8N_CALLBACK_KEY` plus `_NEXT`), §14 security, §15 networks (n8n cannot reach postgres).
- **Doc 07 — Frontend Architecture v1.0.** §1.5 (SPA Sentry build strips patient fields), §5 (auth module written against A-21), §6.4 (read-only mode discovered lazily — the gap R14 closes), FP-6 (hidden by role, enforced by the API), §17 A-21 (the three auth routes, Proposed).
- **Research for Doc 08** (2026-10-20): §2, with citations.

### 1.4 Consistency check against Docs 01–07

Result: PASS — no conflicts. Every mechanism this document specifies was checked against the earlier docs. Fifteen deferred questions (R1–R15) are answered in §16.1. Four gaps were found where a control needs something no earlier doc defines; each is a Proposed amendment in §17, with the interim behaviour stated where it is used. Nothing in Docs 01–07 needs to change for this document to hold, except through those amendments if accepted.

| # | Item checked | Result | Where settled |
| --- | --- | --- | --- |
| 1 | Auth route shapes. Doc 07 §5 was written against three routes (A-21, Proposed); only `POST /api/v1/auth/refresh` exists in Docs 01–06 | **Confirmed, not amended.** The three routes and shapes are adopted exactly as Doc 07 §5 states them. The TOTP challenge is carried by a server-set cookie, which is invisible to the SPA contract, so Doc 07 §5 needs no edit | §4.1 (R1) |
| 2 | Token lifetimes. Doc 01 ADR-005 (access 15 min, refresh 7 days, rotating) vs Doc 02 §14 (same values) | **Agree.** Confirmed and specified: rotation-on-use, reuse detection, Redis denylist — all consistent with Doc 02 §14's "Redis only, no database table" | §4.3 (R2) |
| 3 | Session storage. Doc 02 §14 is labelled preliminary | **Finalised, no contradiction.** §4.7 keeps every Doc 02 §14 row and adds the rows it lacked (login\_event retention, challenge TTL, denylist TTL, per-purpose token expiry). No stored location changes | §4.7 (R12) |
| 4 | Read-only discovery. Doc 07 §6.4 learns read-only mode only from a failed write; Doc 04 §6.3's `tenant-status` returns `{slug, name, status}` with no mode field | **Gap — amendment.** A-24 (Proposed) adds `mode` to `GET /api/v1/tenant-status`. Doc 07 v1.1 already anticipates A-24 as Proposed. Until accepted, Doc 07 §6.4's lazy discovery is the interim | §5.5, §17 (R14) |
| 5 | TOTP enrolment and password-reset routes exist in no earlier doc | **Gap — amendments.** A-25 and A-26 (Proposed) add the enrolment and reset route pairs in the same `/api/v1/auth/` namespace. The flows are fully specified here so acceptance is a paperwork step | §4.4, §4.5, §17 |
| 6 | Password-reset email. Doc 06's event catalogue has six events; none carries a password reset. Doc 02 §5.9 seeds no `password_reset` template key | **Gap — amendment.** A-27 (Proposed) adds the template key and the Doc 06 event. Interim: the reset flow in §4.5 is specified against A-27; nothing else in Doc 06 changes | §4.5, §17 |
| 7 | Super Admin tenant visibility. Doc 04 §12 draws the interim line (machinery metadata only) and defers row counts as OQ-41 | **Answered NO**, matching Doc 04 §12's interim and TP-4 (no platform feature reads a tenant table). No endpoint is added | §5.4 (R13) |
| 8 | Retention. Doc 01 §15 says reports are not deleted in v1; Doc 02 §13 keeps audit 24 months hot and defers the archive path; OQ-32, OQ-37, OQ-38, OQ-43 all point here | **Agree, completed.** §13 keeps "not deleted while the tenant is active" and fixes the archive and destruction periods the earlier docs left open | §13 (R11) |
| 9 | Env list. Doc 01 §15 lists some variables; Doc 02 §14 names `LABFLOW_TOTP_ENCRYPTION_KEY`, which Doc 01's list omits; the age key appears in neither list | **Completed here.** §6 is the full inventory. Doc 01's list is partial by its own wording, so there is no conflict | §6 |
| 10 | Impersonation. Doc 04 §12.3 forbids it with three reasons | **Agree.** Restated as a security decision in §5.4 with its audit consequence; not re-decided | §5.4 (R7) |
| 11 | TOTP role requirement. Doc 01 §14 says {Owner, Manager, Pathologist, Super Admin} | **No conflict** — Doc 08 §4.4 confirms it. This section enforces the same set | §4.4 |

### 1.5 Assumptions

- **AS-1.** The platform operator is one person — the solo developer who also wrote Docs 01–07. Every operational rule in this document (key custody, incident response, restore drills) is written for a team of one, honestly, not for an imaginary ops department.
- **AS-2.** The VPS, Docker Compose layout, Caddy ingress and R2 storage are as Doc 01 §15 states them. This document adds no new infrastructure.
- **AS-3.** All state that must be fast and disposable (denylist, throttles, challenges, revocation markers) lives in Redis, following Doc 02 §14's precedent. Losing Redis loses that state; §4.3 and §10 state what that means for each control.
- **AS-4.** Money, clinical and identity facts cited from earlier docs (the PKR 5,000 refund threshold, the 7-day report link, the 30-day offboarding grace) are inherited, not re-derived.

## 2. Research findings

Ten findings, each from a real source checked on 2026-10-20. Anything that could not be sourced is marked **Unverified** in the text where it is used, not silently asserted.

| # | Finding | Source | Where used |
| --- | --- | --- | --- |
| F-1 | OWASP ASVS v4.0.3 organises the controls this document leans on: Chapter 2 (authentication — including generating a new session token on authentication, v4.0.3-3.2.1's session chapter analogue), Chapter 3 (session management), Chapter 4 (access control). ASVS aligns its authentication controls with NIST 800-63. LabFlow targets ASVS Level 2 behaviour for auth and access control without claiming formal verification. | [OWASP ASVS v4.0.3 — Preface (GitHub)](https://raw.githubusercontent.com/OWASP/ASVS/v4.0.3/4.0/en/0x02-Preface.md) | §3 SP-2, §4, §5 |
| F-2 | The OWASP Top 10:2021 ranks Broken Access Control first (A01) and Identification and Authentication Failures seventh (A07). The two risks this platform can least afford — cross-tenant access and credential attacks — are the industry's top risks too, which is why §5's server-side rule and §4's token policy carry the weight they do. | [OWASP Top 10:2021 (F5 infographic of the list)](https://www.f5.com/resources/deployment-guides/owasp-top-10-2021-infographic) | §3, §15 |
| F-3 | RFC 9106 (Argon2) gives two uniformly safe Argon2id profiles: first recommended t=1, p=4, m=2 GiB; second recommended t=3, p=4, m=64 MiB, with a 128-bit salt. The second profile is the one a single shared VPS can afford per login, and it is still far above the OWASP minimum. | [RFC 9106 — Argon2 Memory-Hard Function](https://www.rfc-editor.org/rfc/rfc9106.html) | §4.5 |
| F-4 | RFC 8725 (JWT Best Current Practices, BCP 225) requires: an explicit algorithm allowlist (never `none` outside protected channels), one key per algorithm, and validation of issuer/audience and expiry on every token. LabFlow's JWT use follows it: one signing key, one algorithm (HS256), short expiry, explicit checks. | [RFC 8725 — JSON Web Token Best Current Practices (IETF Datatracker)](https://datatracker.ietf.org/doc/rfc8725/history/) | §4.3 |
| F-5 | CSP Level 3 defines a "strict" policy: `script-src 'strict-dynamic'` with a nonce or a hash, `base-uri 'self'`, `object-src 'none'`. With a nonce or hash present, `'strict-dynamic'` makes host allowlists and `'unsafe-inline'` unnecessary for scripts — trust flows from the one authorised script to the scripts it loads. | [Content Security Policy Level 3 (W3C)](https://www.w3.org/TR/2024/WD-CSP3-20240115/) | §8 |
| F-6 | MDN documents `SameSite=Lax` as: the cookie is sent on same-site requests and on cross-site top-level navigations with safe methods, but not on cross-site POSTs or subresource loads — which is exactly the behaviour that blocks classic CSRF against a cookie-carrying POST endpoint. Browsers treat a missing SameSite attribute as Lax, but the attribute must be set explicitly to be relied on. | [MDN — Set-Cookie: SameSite](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Set-Cookie/SameSite?retiredLocale=nl) | §8 |
| F-7 | Sentry's own guidance is to scrub in the SDK's `before_send` hook so sensitive data "never leaves the local environment", and it names the leak surfaces: stack-local variables, breadcrumbs, user context, HTTP context including query strings, and database-query breadcrumbs. Server-side scrubbing settings in the Sentry UI are a second layer, not a substitute. | [Sentry — Scrubbing Sensitive Data](https://docs.sentry.io/platforms/javascript/guides/sveltekit/data-management/sensitive-data) | §11 |
| F-8 | PostgreSQL's `REVOKE` removes previously granted privileges from roles; Doc 02 §6 uses it per schema so the application role keeps only INSERT and SELECT on `audit_log`. The enforcement is therefore a database fact, not an application promise: even a compromised app process cannot rewrite audit history through its own connection. | [PostgreSQL documentation — REVOKE](https://www.postgresql.org/docs/8.1/sql-revoke.html) | §9 |
| F-9 | age is a simple, modern file-encryption format and tool: X25519 recipients, ChaCha20-Poly1305 payload, small explicit keys, no configuration surface to misuse, and encryption to one or more recipient public keys. The encrypting side needs only the public recipient — the private identity never has to exist on the machine that encrypts. | [age(1) — simple, modern, secure file encryption (Debian manpages)](https://manpages.debian.org/unstable/age/age.1) | §6, §12 |
| F-10 | Pakistan has no enacted comprehensive data-protection law. The Personal Data Protection Bill 2023 is the principal legislation and remains in draft/bill stage, yet to be passed by Parliament; the Prevention of Electronic Crimes Act 2016 (PECA) is a criminal statute covering specific data misuse, not a general processing framework. Retention periods and breach-notification timings in this document are therefore platform policy, stated as such — not compliance with a statute that does not yet exist. | [ICLG — Data Protection Laws and Regulations 2026: Pakistan](https://iclg.com/practice-areas/data-protection-laws-and-regulations/pakistan) | §13, §14, §18 |

## 3. Design principles

| # | Principle | What it means here |
| --- | --- | --- |
| SP-1 | **The schema is the security boundary.** | Tenant isolation is a network fact (PostgreSQL schemas, Doc 04 §6.1), not an application habit. Application checks are the second layer, never the only one (§5, §15 threat 1). |
| SP-2 | **Every deferred question gets one answer.** | R1–R15 each close with a decision, a reason and a failure mode (§16.1). "We will see later" is not an answer this document gives for auth, retention or the threat model. |
| SP-3 | **Fail closed for identity, fail open for reading.** | If Redis is down, logins stop and reads continue (§10). A lab that cannot read its results has a patient-safety problem; a lab that cannot log in has an inconvenience. |
| SP-4 | **Secrets live in exactly one place.** | Environment on the VPS host, injected by Docker Compose (§6). Never in the database, never in the repo, never in a backup an attacker can use on its own. |
| SP-5 | **The audit log must survive the thing it audits.** | Append-only enforced by REVOKE (§9), PII hashed so the log is evidence without becoming a second patient database (Doc 02 §13). |
| SP-6 | **Patient data never leaves the process by accident.** | Sentry, logs and error responses carry identifiers that correlate (request IDs, keyed hashes), never values (§11). If a field is not on the allow list, it does not leave. |
| SP-7 | **Archive, do not delete — until the tenant leaves.** | While a lab is a customer, its clinical and financial records are kept (§13). Destruction belongs to offboarding and to fixed retention clocks, each leaving an audit row. |
| SP-8 | **One operator, honest scale.** | Controls are chosen so one person can run them: Redis over a new service, age over a KMS, a monthly drill over a DR platform. A control the operator cannot run is not a control. |

## 4. Authentication and sessions

### 4.1 The final auth contract (R1)

**Decision: A-21 is confirmed exactly as Doc 07 §5 states it.** No shape changes, no renames. Doc 07 §5 needs no edit. The three routes join the one route that already exists (`POST /api/v1/auth/refresh`, Doc 01 ADR-005) in the `/api/v1/auth/` namespace. All four are tenant-host routes: the host selects the tenant before any of them runs (Doc 04 §6.2), and the tenant-status gate runs first — a `provisioning` tenant answers `503 tenant_provisioning` and a `suspended` tenant answers `403 tenant_suspended` to every route below (Doc 04 §6.3).

| Route | Request | Success | Errors |
| --- | --- | --- | --- |
| `POST /api/v1/auth/login` | JSON `{email, password}`. No tenant field — the host is the tenant | No TOTP enrolled: `200` session shape (below) + refresh cookie set. TOTP enrolled: `200 {totp_required: true}` + challenge cookie set (§4.4), no session yet | `401 invalid_credentials` — identical for unknown email, wrong password, and deactivated account, so the route never reveals which part failed (Doc 07 §5.1). `429 rate_limited` (§10). `503 service_unavailable` when Redis is down (fail closed, §10) |
| `POST /api/v1/auth/totp/verify` | JSON `{code}` — a 6-digit TOTP code or one backup code. The challenge cookie identifies the pending login; the body carries no user identifier | `200` session shape + refresh cookie set; challenge cookie cleared | `401 invalid_totp_code` (attempts counted, §4.4). `401 totp_challenge_expired` when the challenge is missing, expired, or exhausted — the SPA returns to the login form. `429 rate_limited` |
| `POST /api/v1/auth/refresh` | No body. The refresh cookie is the credential | `200 {access, expires_in}` + a **new** refresh cookie (rotation-on-use, §4.3) | `401 invalid_refresh_token` (missing, expired, malformed, or denylisted). `401 refresh_reuse_detected` when a rotated-out token is presented again — all sessions for that staff user are revoked (§4.3) |
| `POST /api/v1/auth/logout` | No body. Bearer access token + refresh cookie | `204`. The refresh token's `jti` is denylisted and the cookie is cleared with an expired `Set-Cookie` | `401` if neither credential is present. Logout with an already-invalid refresh token still returns `204` — the end state the user asked for already holds |

The session shape, identical from login and from TOTP verify (Doc 07 §5):

```
{
  "access": "<JWT, 15 min>",
  "expires_in": 900,
  "user": { "id": "<uuid>", "name": "<staff name>", "role": "owner | manager | receptionist | technician | pathologist",
            "branch_ids": ["<uuid>", ...] }
}
```

**The refresh cookie.** Name `labflow_refresh`; `HttpOnly; Secure; SameSite=Lax; Path=/api/v1/auth; Max-Age=604800`. No `Domain` attribute: the cookie is host-only, so one tenant subdomain's refresh token is never sent to another tenant's subdomain. The cookie is the only credential the browser stores; the access token lives in SPA memory only (Doc 02 §14, Doc 07 §5.2).

**Every login writes a `login_event` row** (Doc 02): success and failure, with `staff_user_id` NULL when the email matched no account, plus IP and user agent. Every completed login, TOTP enrolment, password change and session revocation also writes an `audit_log` row (§9).

**Failure mode.** If Redis is unavailable, login, TOTP verify and refresh return `503` rather than skipping the denylist or throttle checks (SP-3). Existing access tokens keep working until they expire — at most 15 minutes — because access-token verification is stateless except for the revocation marker check (§4.3), which fails open for reads and closed for writes during a Redis outage (§10.3).

### 4.2 The login flow

```
sequenceDiagram
    autonumber
    participant U as Staff browser (SPA)
    participant A as Django API
    participant R as Redis
    participant DB as Tenant schema
    U->>A: POST /auth/login {email, password}
    A->>R: throttle check (IP + email + tenant)
    A->>DB: verify password (argon2id)
    A->>DB: INSERT login_event
    alt TOTP enrolled
        A->>R: store challenge (5 min)
        A-->>U: 200 {totp_required: true} + challenge cookie
        U->>A: POST /auth/totp/verify {code} + cookie
        A->>R: check challenge, count attempt
        A->>DB: verify code against totp_secret_encrypted
    end
    A->>R: mint refresh jti, register session family
    A-->>U: 200 {access, expires_in, user} + refresh cookie
    Note over U,A: access token in SPA memory only
    U->>A: POST /auth/refresh (cookie) near expiry
    A->>R: jti valid? not used before?
    A->>R: mark old jti used, mint new jti
    A-->>U: 200 {access, expires_in} + new refresh cookie
    U->>A: POST /auth/logout
    A->>R: denylist refresh jti
    A-->>U: 204 + cookie cleared
```

Figure 4.1 — Login → TOTP → session issuance → refresh with rotation → logout. Every step that can fail closed does (§4.1).

### 4.3 Token lifetimes, rotation, reuse detection (R2)

**Decision: Doc 01 ADR-005 is confirmed.** Access token 15 minutes, refresh token 7 days, rotating. The mechanics ADR-005 did not spell out are fixed here.

| Rule | Specification |
| --- | --- |
| Access token | JWT, HS256, signed with `JWT_SIGNING_KEY` (§6). Claims: `sub` (staff\_user id), `tenant` (slug — informational; the host, not the claim, selects the schema), `role`, `jti`, `iat`, `exp` = `iat` + 900. Verified per RFC 8725 (F-4): algorithm allowlist of exactly one, expiry and signature checked on every request, no `none`, no key confusion — the key is used for HS256 only |
| Refresh token | JWT, HS256, same key, 7-day `exp`. Claims add `fid` (session family id, minted at login) and `typ: "refresh"` — a refresh token presented as an access token, or the reverse, is rejected on `typ` alone |
| Rotation-on-use | Every successful refresh mints a new refresh token with a new `jti` in the same family, and marks the presented `jti` as **used** in Redis. The old cookie value is worthless from that moment |
| Reuse detection | A refresh token whose `jti` is already marked used, or already denylisted, is presented again → treated as theft of the family. Response `401 refresh_reuse_detected`. The server revokes **every** session of that `staff_user`: all family ids are denylisted and the per-user revocation marker (§4.6) is set to now. A `login_event` row and a Sentry alert (§11.4) record it; the audit action is `auth.sessions_revoked` with reason `refresh_reuse` |
| Denylist | Redis only — no database table (Doc 02 §14). Three key families: used `jti`s (TTL = the token's remaining life, at most 7 days), revoked `jti`s from logout (same TTL), and the paired access-token `jti` at logout (TTL = its remaining life, at most 15 minutes — this is what makes logout immediate instead of "within 15 minutes") |
| Absolute session cap | A family dies at 7 days from login no matter how often it refreshes: the refresh `exp` is never extended past the family's original deadline. Staff log in again at most weekly |

**Why reuse means "revoke everything".** A rotated-out token can resurface for two reasons: the real user's browser raced itself, or a copy exists somewhere it should not. The two are indistinguishable from the server. Revoking all of that user's sessions costs the real user one fresh login; not revoking costs a stolen session that lives for days. The race case is made rare by the SPA: Doc 07's auth module refreshes from one place, and a refresh already in flight is not duplicated.

**Failure mode.** Redis is the denylist's only home (AS-3). If Redis is flushed or down, used-token memory is lost and a stolen rotated-out token could be replayed once — bounded by the 7-day family cap and by throttles. This is accepted: the alternative (a database table) was already rejected by Doc 02 §14, and §17 records the decision again so it is not re-litigated silently.

### 4.4 TOTP enrolment and recovery (R3)

**Decided behaviour (owner decision, confirmed 2026-12-26): TOTP is mandatory for the Owner and Manager roles.** The product holds Pathologists to the same rule. Until such an account has enrolled, its session reaches only the enrolment screen; every other route answers `403 totp_enrollment_required`. For the remaining tenant roles enrolment is optional: after the dashboard lands the SPA shows a dismissible **“Enable 2FA on Your Account”** warning, and the user may enrol now or later from Settings. Only an account that *has* enrolled must present a code: login returns `totp_required` and the shared Verify Code card verifies the TOTP or a single-use backup code. For platform operators enrolment is optional at login: Super Admin TOTP is tracked on `platform_user.totp_enabled` (Doc 02 §4.1) and, once enrolled, is required at platform login; the enrolment flow has the same shape with `platform_user` as the subject. The secret lives on `staff_user.totp_secret_encrypted` and the backup codes on `staff_user.totp_backup_codes_hash` (Doc 02) — no new storage.

#### Enrolment flow

1. The signed-in user requests enrolment — `POST /api/v1/auth/totp/enroll` (A-25, Proposed). The server generates a fresh secret, stores it **pending** (not yet active), and returns the secret and `otpauth://` URI once, for the authenticator app and the SPA's QR code (Doc 07 renders it; the shape is §17 A-25).
2. The user enters a code from the app — `POST /api/v1/auth/totp/enroll/confirm {code}`. On match, the pending secret is encrypted with the Fernet key from `LABFLOW_TOTP_ENCRYPTION_KEY` (env only, never the database — Doc 02 §14) and written to `totp_secret_encrypted`; enrolment is active.
3. The server issues **10 backup codes**, shown once, in the confirm response only. Each is stored as an individual argon2 hash in the `totp_backup_codes_hash` array. A code is single-use: a successful use removes its hash.
4. Audit: `auth.totp_enrolled`. The secret, the codes and the QR payload never appear in the audit row, a log line, or a Sentry event (§9, §11).

**Verify rules.** The challenge created at login lives 5 minutes in Redis and allows **5 attempts**; the counter is a Redis key on the challenge, not a column. The fifth failure destroys the challenge (`401 totp_challenge_expired`) and the user starts again from the password step — which is itself throttled (§10). A backup code is accepted in the same `{code}` field; the response does not say which kind matched. Codes accept the current 30-second window plus one window either side, for clock drift.

**Recovery — device lost.** Three paths, in order:

1. **Backup code.** The user logs in with one of the 10 codes. They are then prompted to re-enrol (old secret and remaining codes are wiped on re-enrolment) or to finish enrolment later from settings; the account keeps working either way.
2. **Owner reset.** If no backup code remains, the tenant Owner or a Manager (Receptionist/Technician targets only) resets that staff member's TOTP from the dashboard **Staff passwords** section (Doc 04 §15.2 owns staff administration; the reset clears `totp_secret_encrypted` and `totp_backup_codes_hash`). Re-enrolment follows the role: **mandatory** at the next login for the Owner, Managers and Pathologists, optional with the same dismissible warning for the others. Identity is verified out of band by the owner/manager — they work in the same lab. Audit: `staff.totp_reset` naming both actor and target.
3. **Owner lockout.** If the Owner loses both device and codes, the platform operator resets the owner's TOTP after verifying the owner through the tenant's registered contact channel (Doc 04 §12 support metadata). This is a platform action: it writes `platform_audit`, and it can only clear TOTP — the operator cannot set a password or read the secret (§5.4). Audit on both sides.

**Key handling.** `LABFLOW_TOTP_ENCRYPTION_KEY` is a Fernet key held only in the VPS environment (§6). A database dump alone cannot mint TOTP codes (Doc 02 §14). If the key is lost, every enrolled secret is unreadable: all TOTP users fall back to backup codes or owner reset, then re-enrol under a new key. If the key leaks, it is rotated and every user re-enrols — a forced reset, because old secrets must be treated as exposed (§14).

**Failure mode.** TOTP verify fails closed: for an enrolled account, Redis down or challenge state unreadable means no session is issued. There is no "skip this code" path once enrolled. A not-yet-enrolled account is never sent to the verify step at all — it receives a session limited to enrolment where TOTP is mandatory, and a normal session plus the warning notice elsewhere.

### 4.5 Password policy and reset flow (R4)

**Policy.** Minimum length **12 characters**, maximum 128. **No composition rules** (no required digit/capital/symbol mixes): length is what resists guessing, and composition rules push users to predictable patterns — the ASVS/NIST position (F-1). Two checks apply instead: the password must not appear in a bundled common-password blocklist (checked at set time, `422 password_too_common`), and it must not equal the account email. Password managers are neither required nor blocked (§18).

**Hashing.** argon2id with the RFC 9106 second recommended profile (F-3): `m = 64 MiB, t = 3, p = 4`, 16-byte random salt, 32-byte tag — Django's `Argon2PasswordHasher` configured to these values, stored in `staff_user.password_hash` (Doc 02). The profile targets roughly half a second per verification on the VPS; login throttling (§10) bounds how often an attacker can make the server pay that cost. Hash parameters are stored in the encoded hash, so raising them later rehashes each user transparently at their next login.

#### Reset flow — `password_reset_token`, `purpose = 'password_reset'` (A-14, accepted in Doc 02 v1.3)

1. `POST /api/v1/auth/password-reset/request {email}` (A-26, Proposed) on the tenant host. The response is always `202 {accepted: true}` — for unknown emails, deactivated accounts and throttled addresses alike. Nothing about the response reveals whether the account exists.
2. If the account exists and is active: any still-live reset tokens for that user are invalidated, a fresh 32-byte random token is generated, its argon2 hash is stored in `password_reset_token` with `purpose = 'password_reset'` and `expires_at` = now + 60 minutes (Doc 02 §5.11 shape), and the plaintext token leaves the server exactly once — inside the reset email (A-27, Proposed: template key + Doc 06 event).
3. The link opens the SPA reset page on the same tenant host with the token in the URL fragment, so it is not sent to the server in a Referer or logged in access logs (§8.4). `POST /api/v1/auth/password-reset/confirm {token, new_password}` (A-26) verifies the hash, the purpose, `used_at IS NULL` and the expiry — in that order, with one error for all failures: `400 invalid_reset_token`.
4. On success: the new password is policy-checked and hashed (§4.5), `used_at` is set, **all sessions for the user are revoked** (§4.6 — a reset is a credential-compromise signal), and audit writes `auth.password_reset`. The user logs in fresh.
5. Token rows are deleted 30 days after creation by the existing Beat cleanup (Doc 02 §5.11) — used, expired and superseded rows alike.

The same table and rules serve the other two purposes (A-14): `purpose = 'activation'` (owner activation, Doc 04 P-8, 72-hour expiry) and `purpose = 'email_verification'` (24-hour expiry). Only the expiry and the completing action differ; single-use, hashed storage and invalidation of predecessors are identical (§4.7).

**Failure mode.** A reset email that never arrives (Doc 06 delivery failure) leaves the account untouched — the old password still works — and the user requests again; each request invalidates the previous token, so at most one live reset link exists per user. Reset requests are throttled per email and per IP (§10), failing closed.

### 4.6 Session invalidation

One mechanism serves every invalidation: the per-user **revocation marker** in Redis — `auth:revoked_before:<staff_user_id>` = a timestamp, TTL 7 days (the longest any token minted before it can live). Authentication rejects any token, access or refresh, with `iat` earlier than the marker. Setting the marker kills every session the user has, on every device, at once.

**Where the marker is checked.** The revocation marker is checked on privileged writes only — settlements, refunds above the tenant threshold, staff administration, exports, and any write by an Owner account. Routine clinical and financial writes (results, samples, invoices, payments, patient records) skip the marker check during a Redis outage and proceed with a WARN log and alert (§11.4). The reason: the threat the marker defends is a stolen privileged session; the harm of a stolen routine write is bounded by the same audit and idempotency the normal path relies on, while the harm of blocking every write in a lab for a Redis outage is patient-facing.

| Event | What is invalidated | Mechanism |
| --- | --- | --- |
| Logout | That session only | Refresh `jti` denylisted; paired access `jti` denylisted for its remaining ≤ 15 min (§4.3) |
| Refresh reuse detected | All sessions of the user | Revocation marker set; all families denylisted (§4.3) |
| Password change (signed-in) | All other sessions; the current session is re-issued | Revocation marker set; fresh tokens minted for the current family |
| Password reset completed | All sessions | Revocation marker set (§4.5) |
| TOTP reset by owner / operator | All sessions | Revocation marker set; secret and backup hashes cleared (§4.4) |
| Role change or branch reassignment (Doc 04 §15.2) | All sessions | Revocation marker set — the `role` and `branch_ids` claims must never outlive the change that invalidates them |
| Account deactivated | All sessions, and login itself | Revocation marker set; login answers `401 invalid_credentials` (§4.1) |
| Tenant suspended (Doc 04 §4.2) | All sessions of every account in the lab, the Owner included | The tenant-status gate answers `403 tenant_suspended` before authentication (§4.1), and the revocation marker is set for every account: on reactivation everyone signs in fresh (owner decision, 2026-12-26) |

### 4.7 Session and token storage — final table (R12)

Doc 02 §14's preliminary table, finalised. Every row Doc 02 had is kept; the additions are marked. No credential moves house.

| Credential / state | Stored where | Rule and TTL |
| --- | --- | --- |
| JWT access token | Nowhere (stateless) | 15-minute TTL; SPA memory only (Doc 01 ADR-005) |
| JWT refresh token | Nowhere in the DB | httpOnly cookie (§4.1), 7 days, rotated on use, family capped at 7 days from login (§4.3) |
| Refresh denylist + used-`jti` set | Redis only — no table (Doc 02 §14) | Entry TTL = the token's remaining life: ≤ 7 days for a refresh `jti`, ≤ 15 minutes for a paired access `jti` at logout (§4.3) *(TTL rule added)* |
| Session revocation marker | Redis only | Per staff user; TTL 7 days (§4.6) *(added)* |
| TOTP challenge | Redis + signed challenge cookie | 5 minutes, 5 attempts, destroyed on exhaustion (§4.4) *(added)* |
| TOTP secret | `staff_user.totp_secret_encrypted` | Fernet-encrypted; key in env only (§4.4). Lives until TOTP reset or account deactivation |
| TOTP backup codes | `staff_user.totp_backup_codes_hash` | Text array of argon2 hashes (Doc 02 §14); 10 codes, single-use, hash removed on use; a fresh set invalidates the old set (§4.4) *(lifecycle added)* |
| Password reset / verification / activation tokens | Database, hashed — `password_reset_token` (Doc 02 §5.11) | Single-use, argon2 `token_hash`, `used_at` set on use. Expiry by `purpose`: `password_reset` 60 min, `email_verification` 24 h, `activation` 72 h *(per-purpose expiry added)*. Rows deleted after 30 days by a Beat task (Doc 02 §5.11) |
| Report access tokens | Database, hashed — `report_access_token.token_hash` (argon2) | TTL = tenant setting `report_link_validity_days`, default 7 (Doc 03 RP-8); revocable by staff |
| Login events | Database — `login_event` (Doc 02) | Append-only in practice; kept 24 months, then destroyed in the monthly retention run (§13) *(retention added)* |
| Service API keys (n8n callbacks) | Environment only | `N8N_CALLBACK_KEY` plus `_NEXT` for rotation (Doc 02 §14, Doc 06 §13). No database table |
| Rate-limit and throttle counters | Redis only | Per-surface windows in §10; losing them loses only the current window (§10.3) *(added)* |

## 5. Authorization

### 5.1 The one rule

**Every authorization check is server-side, on every request, with no exceptions.** The SPA hides buttons and menu items a role may not use — that is a courtesy to the user, not a control (Doc 07 FP-6). A hand-crafted request from a signed-in receptionist to an owner-only endpoint gets the same `403` as any other forbidden call, and an out-of-branch object id gets a `404` (§5.3). There is no endpoint whose security depends on the client behaving.

### 5.2 Roles and scope — summary, not re-derivation

Doc 08 does not re-derive the permission matrix. It points at the three places the matrix lives and fixes the boundaries between them:

| Layer | Owner | Summary |
| --- | --- | --- |
| Roles | Doc 03 §4.1 (definitions), §4.3 (matrix) | Owner (tenant-wide), Branch Manager, Receptionist, Technician, Pathologist (assigned branches). Role codes are Doc 03's: `owner`, `manager`, `receptionist`, `technician`, `pathologist` |
| Branch scope | Doc 04 §8.5 | Scope comes from `staff_branch` rows and is enforced in the query layer by one mixin / base viewset / permission class — never per-view, never in the UI (Doc 04 §8.5, Doc 03 P-7) |
| Tenant isolation | Doc 04 §6.1 | The host selects the schema; no request field can name a tenant (Doc 04 TP-2). Credentials minted in one schema do not exist in another |
| Revenue-share access | Doc 05 §4 | Owner: everything. Branch Manager: read-only settlements + statement download. Receptionist, Technician, Pathologist: no access at all. Referral partners have no login in v1 (record-only) |
| Platform endpoints | Doc 04 §15 | Super Admin endpoints live under `/api/v1/platform/`, authenticate against `platform_user` in the public schema, and never accept a tenant session — or the reverse (§5.4) |

### 5.3 How a forbidden request is answered

- **Wrong role, right tenant:** `403 forbidden`. The object exists for this user to know about in principle; their role may not act on it.
- **Out-of-branch object:** `404 not_found`, not 403 (Doc 04 §8.5). A 403 would confirm the object exists in another branch and turn the API into an existence oracle for accession numbers.
- **Cross-tenant object:** impossible to address — the id is resolved inside the caller's schema only, so it is a `404` by construction, not by check.
- **Read-only tenant (subscription):** writes answer `403 subscription_read_only` (Doc 04 §11.2); reads, exports and patient links keep working.
- **Every denial on a sensitive route** (settlements, staff administration, exports, refunds) writes an audit row (§9) — a denial is a security signal, not noise.

### 5.4 The platform boundary, impersonation, and row counts (R7, R13)

**Impersonation is not allowed (R7).** Doc 04 §12.3 decided this with three reasons; this document restates it as a security decision, because the reasons are security reasons:

1. **Attribution dies.** Every tenant audit row names a staff actor (Doc 03 P-3). An impersonated session writes real actions under a borrowed name. From that day, "who did this?" has two answers for every row, and the audit log — the tenant's evidence in any dispute — is worth less for every tenant, forever. A flag on the row does not fix this; it records that the trail is unreliable, which is the problem.
2. **The platform would hold every tenant's keys.** Impersonation means a platform credential that can become any staff user in any lab. One compromised platform account becomes all tenants at once — the exact blast radius schema isolation exists to prevent (SP-1).
3. **It breaks the patient-data promise.** The Super Admin's access is machinery metadata only (Doc 04 §12). Impersonation hands the operator patient names, results and reports — data Doc 01 promises the platform never sees — as a routine support tool.

**Support alternatives** (all already in Doc 04): platform metadata (tenant status, schema size, migration state, §5.4 below), the owner-driven export (Doc 04 §4.3 — the owner generates it, the operator never pulls tenant data), and screen-sharing with the owner driving. If none of those can solve a support case, the case waits — that is the accepted cost, stated in advance.

**Row counts (R13): NO.** The Super Admin may not see per-tenant row counts — patients per month, samples per month, or any other content volume — in v1 or as a standing capability. Schema size and migration state (Doc 04 §12) are the permanent limit. Two reasons. First, counts are business volume: patients-per-month is a lab's commercially sensitive throughput, and the platform has no operational need to know it — capacity planning works on schema size and its growth, which measure the same load without counting records. Second, computing a count requires a platform process to read inside a tenant schema, which breaks Doc 04 TP-4 (the public schema holds the registry; no platform feature reads a tenant table). The line is drawn at machinery versus business, and counts are business. If a support case genuinely needs a count, the Owner reads it from their own screens and shares it — the tenant discloses its own volume; the platform does not take it.

### 5.5 Read-only mode discovery (R14)

Doc 07 §6.4's SPA learns the tenant is read-only only when the first write fails with `403 subscription_read_only`. That is a UX gap Doc 08 was asked to close. **Decision: option (a) — A-24 (Proposed, §17): add `mode: "full" | "read_only"` to `GET /api/v1/tenant-status` (Doc 04 §6.3).** Why (a) over (b) (a `subscription_mode` field on the login response): tenant-status is unauthenticated and stateless, so the SPA can render the Owner banner on a cold load before login; the mode can also change mid-session (a subscription is reactivated while staff are working), and tenant-status is already the endpoint the SPA polls for tenant state — a login field would go stale in exactly the case that matters. **Interim:** until A-24 is accepted, Doc 07 §6.4 stands as written — the banner appears after the first failed write, and that lazy path remains in the SPA permanently as the mid-session backstop even after A-24 lands (Doc 07 v1.1 already records this).

**Failure mode.** Read-only mode is an authorization state, not a security boundary: if the SPA never learns of it, the server still refuses every write. The worst case of the interim is a surprised user, never an unauthorised write.

## 6. Secrets management

Doc 01 §15 lists some environment variables; this section owns the full inventory and the handling rules. **Handling rules for every row:** the value lives only in the host environment file that Docker Compose injects (`.env` on the VPS, outside the repo, mode `600`); it is never in the database, never in git, never in a backup, never in a log line, a Sentry event (§11) or an error response. Rotation means: set the new value, restart the affected services, then retire the old value — in that order, so there is no window with no valid secret. A leaked secret is an incident (§14), not just a rotation.

| Variable | What it protects | Where it lives | Rotation | If it leaks |
| --- | --- | --- | --- | --- |
| `DJANGO_SECRET_KEY` | Django's signing (sessions machinery, token signing fallbacks) and the derivation root for the §9/§11 correlated hash | Host env; Django + workers | Manual, rare. Rotating invalidates anything Django signed; plan it with a `JWT_SIGNING_KEY` rotation | Attacker can forge Django-signed values. Rotate immediately, revoke all sessions (§4.6), review audit for the exposure window |
| `DATABASE_URL` | PostgreSQL credentials for the app role — every tenant schema | Host env; Django + workers only (never n8n, §7) | Change the role password in PostgreSQL, update env, restart. The app role's privileges are already minimal per schema (Doc 02 §6) | Full data access from any host that can reach PostgreSQL — mitigated by §7 (no published port, internal network only). Rotate, then treat as a platform compromise (§14) |
| `REDIS_URL` | Access to the denylist, throttles, challenges, Celery broker | Host env; Django + workers + (broker only) n8n's Celery-free path does not use it — n8n receives webhooks, not Redis (§7) | Change Redis password, update env, restart. All denylist/throttle state is lost on restart of the credential, not of the service | Attacker can clear denylists and throttles and read broker payloads (which carry no patient values beyond Doc 06's payload rules). Rotate and force a platform-wide session revocation if exposure is suspected |
| `JWT_SIGNING_KEY` | Every access and refresh token (§4.3) | Host env; Django only | Deliberately disruptive: a new key invalidates every live token, so rotation = a platform-wide forced re-login. Announce it, rotate, done. No dual-key window in v1 — a window doubles the forgery surface to save one login | Total: attacker mints tokens for any user in any tenant whose host they can reach. Rotate at once; the forced re-login is the containment |
| `N8N_WEBHOOK_SECRET` | HMAC-SHA256 signatures on Django → n8n event payloads (Doc 06 §13, with the 5-minute timestamp rule) | Host env; Django and the n8n instance (its credential store) | Set in both places, restart both. A short dual-accept window (old + new) is acceptable here because payloads are also timestamp-bounded | Attacker can forge events to n8n (fake notifications), not read data. Rotate; review `webhook_delivery` rows for the window |
| `N8N_CALLBACK_KEY` (+ `N8N_CALLBACK_KEY_NEXT`) | n8n → Django callback authentication on `/api/v1/webhooks/n8n/*` (Doc 06 §13) | Host env; Django and n8n. Environment only, no database table (Doc 02 §14) | The designed rotation: put the new key in `_NEXT`, switch n8n to it, promote it to the main variable, clear `_NEXT`. Both are accepted while `_NEXT` is set — zero-downtime by construction | Attacker can post fake delivery outcomes (mark notifications delivered/bounced). Rotate via the `_NEXT` path; delivery state is recoverable from n8n's own logs |
| `LABFLOW_TOTP_ENCRYPTION_KEY` | Every staff TOTP secret (Fernet, §4.4) | Host env; Django only. Never the database (Doc 02 §14) | Re-encryption job: decrypt with old key, encrypt with new, swap env, restart. If the old key is *lost* rather than rotated, there is nothing to re-encrypt from — all users re-enrol (§4.4) | Combined with a database dump, it mints TOTP codes for every account — the two must never leak together, which is why they never live together. Rotate the key and force TOTP reset for all staff (§14) |
| `SENTRY_DSN` | Identifies the Sentry project events are sent to. A DSN is a write-only ingest credential by design | Host env (Django) and the SPA build (Doc 07 §1.5) | Regenerate in Sentry, update both places, redeploy | Low impact: an attacker can send fake error events (noise, quota burn). The scrubber (§11) means real events carry no patient data for a DSN holder to read — reading events needs a Sentry account, which is a separate credential |
| `PLATFORM_BASE_DOMAIN` | Configuration, not a secret: the apex domain tenant subdomains hang off (Doc 04 §6). Listed here because Doc 01 §15 lists it with the secrets | Host env | Changes only with a domain migration (Doc 04 owns that) | Nothing to leak — it is public in every tenant URL. A wrong *value* breaks tenant resolution, which is an availability bug, not a breach |
| R2 credentials (`R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, bucket-scoped) | Report file storage and the backups bucket (§12) | Host env; Django (reports) and the backup job | Create a second key pair in R2, swap env, delete the old pair. Keys are scoped to the LabFlow buckets only — never an account-wide key | Attacker reaches stored report PDFs and encrypted backups. Backups stay sealed (age, §12); reports do not. Rotate, then treat exposed report objects as a tenant-data incident (§14) scoped by R2 access records |
| `AGE_RECIPIENT_BACKUP` (public) + **backup age identity** (private) | Backup encryption (§12). The recipient is a public key — safe on the server. The identity is the private key that decrypts every backup | Recipient: host env on the VPS (the backup job encrypts to it). Identity: **never on the VPS** — only on the operator's machine, with one offline copy (§12.2) | Yearly, or on suspicion: generate a new pair, swap the recipient, keep the old identity until every backup encrypted to it has aged out — at most 35 days (§12.1 retention) | Identity leak = every backup decryptable. Generate a new pair, re-encrypt nothing (old backups are already exposed), rotate all bucket credentials, and run §14 as a backup-theft incident |
| `AGE_RECIPIENT_AUDIT_ARCHIVE` (public) + **audit-archive age identity** (private) | Encryption of the archived audit objects (§9.4) — a separate keypair from the backup key, one key per purpose. The identity is the private key that decrypts every audit archive | Recipient: host env on the VPS (the monthly retention job encrypts to it). Identity: **never on the VPS** — only on the operator's machine, with one offline copy (§12.2). Held 5 years (§13) | Never rotated in v1 (§12.2): the 5-year archive clock is its own custody rule, and it is not rotated while any archive encrypted to it remains | Identity leak = the audit archives decryptable. The archives hold hashed PII only (§9.2), never patient values. Generate a new pair for future archives, rotate bucket credentials, and run §14 as an incident |

Two Doc 01 §15 values are configuration, not secrets, and are handled as such: `REPORT_LINK_TTL_DAYS=7` (superseded per-tenant by the `report_link_validity_days` setting, Doc 03 RP-8) and `REPORT_SIGNED_URL_TTL_SECONDS=900` (the 15-minute pre-signed storage URL, Doc 01 §14).

## 7. Network and transport

The network shape is Doc 01 §15's; this section states it once, as security rules, and does not change it.

- **Caddy is the only public ingress.** It terminates TLS for the apex and every tenant subdomain and is the only process with published ports (80/443). Everything else is reached through it or not at all.
- **Two Compose networks.** `edge` (Caddy ↔ Django, Caddy ↔ n8n UI paths Doc 01 allows) and `internal` (Django, workers, PostgreSQL, Redis, n8n's engine side). A container on `edge` cannot open a connection to PostgreSQL or Redis.
- **n8n never reaches PostgreSQL or Redis** (Doc 06 §15). n8n receives signed webhooks and posts signed callbacks (§6). It holds no database credential, so a compromised workflow cannot become a database read.
- **PostgreSQL and Redis publish no host port.** They listen on the `internal` network only. Database access from outside the VPS does not exist — administration happens over SSH to the host, then inside the network.
- **TLS 1.2 minimum**, Caddy's defaults above that floor. HSTS is §8's.
- **On-demand TLS authorisation is the ask endpoint only** (Doc 04 §6.4, `/internal/tls-check`): Caddy asks before issuing, the endpoint allow-lists known tenant hosts plus the pre-approved apex, and `/internal/*` is answered `404` from the public side (Doc 01 §15 Caddyfile). This document references that design and does not re-specify it — including its rate behaviour (§10).
- **The patient report path** follows Doc 01 §14: the backend checks the report token, then redirects to a pre-signed R2 URL valid about 15 minutes. The token is never sent to R2, and the redirect response carries `Referrer-Policy: no-referrer` (§8.4).

**Failure mode.** The single VPS is a single point of failure — accepted in Doc 01 and not re-litigated here. If Caddy stops, the platform is down but nothing is exposed: every other service is unreachable from the internet by construction, so an ingress failure fails closed for confidentiality while it fails open for nothing.

## 8. Headers, CSRF, CORS, CSP

### 8.1 The header set (R6)

Doc 01 §15 owns the Caddyfile; **Doc 08 owns these values**. Caddy emits them on every response from a tenant host and the apex (the consolidation is §8.6). API JSON responses get the same set — headers are cheap, and a JSON response framed or sniffed is still a bug.

| Header | Value | Why |
| --- | --- | --- |
| `Strict-Transport-Security` | `max-age=63072000; includeSubDomains` | Two years, all tenant subdomains. No `preload` in v1: preload submission is effectively irreversible, tenant subdomains are issued on demand, and the operator will not make an irreversible public commitment for a pre-launch platform |
| `Content-Security-Policy` | §8.3 — strict policy, hash-based | Below |
| `X-Frame-Options` | `DENY` | Belt and braces with `frame-ancestors 'none'` for older browsers. Nothing in LabFlow is ever framed — no embeds exist in v1 |
| `X-Content-Type-Options` | `nosniff` | Report downloads and JSON are never sniffed into HTML |
| `Referrer-Policy` | `same-origin` (app and API); `no-referrer` on the report-access redirect (§7) | A tenant subdomain must not leak its URLs — which contain object ids — to third parties; the report token URL must leak nothing at all |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()` | The SPA uses none of these. Barcode scanning is keyboard-wedge (Doc 07), not camera. Denying by default means a future dependency cannot quietly acquire them |
| `Cross-Origin-Opener-Policy` / `Cross-Origin-Resource-Policy` | `same-origin` / `same-origin` | The SPA and its assets are never loaded cross-origin; CORP also stops tenant A's page from embedding tenant B's assets (they share an apex) |
| `Cache-Control` | `no-store` on all `/api/v1/*` responses; hashed static assets `public, max-age=31536000, immutable`; `index.html` `no-cache` | API responses contain patient data and must never sit in a shared or browser cache. The CSP nonce/hash decision (§8.3) depends on `index.html` being revalidated |

### 8.2 CSRF

**API calls need no CSRF token.** They authenticate with an `Authorization: Bearer` header. A cross-site page cannot set that header without a CORS preflight, and there is no CORS (§8.5) — so a forged cross-site request arrives with no token and gets `401`. CSRF needs an ambient credential, and the API has none.

**The three cookie-carrying routes** (`refresh`, `logout`, `totp/verify` — the challenge cookie) are the exception, and they are defended in two layers:

1. `SameSite=Lax` on both cookies (§4.1): a cross-site POST does not carry them (F-6), so the forged request has no credential to ride on.
2. An **Origin check**: if an `Origin` header is present on one of these routes and is not the request's own origin, the answer is `403 csrf_origin_mismatch`. Browsers always send `Origin` on POST; its absence means a non-browser client, which the HMAC-less public routes do not serve anyway.

Together these are sufficient for a same-origin SPA; a synchroniser-token pattern would add a token-distribution problem to defend three routes that SameSite already covers. **Failure mode:** a browser too old for SameSite still gets the Origin check; a client with neither gets refused, and the SPA (a modern browser by Doc 07's support matrix) is unaffected.

### 8.3 Content-Security-Policy

The policy is a CSP Level 3 strict policy (F-5). The strategy is **hash-based**: the Vite build inlines exactly one boot script in `index.html`; the deploy script computes its SHA-256 and writes it into the Caddy configuration, so the header and the page can never drift apart — a build whose boot script changed without a header update fails the deploy smoke check (§15.2 SE-18). A per-response nonce was the alternative: it needs the edge to rewrite HTML per request, which fights the static-file serving and immutable-asset caching Doc 01 §15 chose. Hashes give the same guarantee for a static SPA.

```
Content-Security-Policy:
  default-src 'self';
  script-src 'self' 'strict-dynamic' 'sha256-<boot-script-hash>';
  style-src 'self' 'unsafe-inline';
  img-src 'self' data: blob:;
  font-src 'self';
  connect-src 'self' https://o*.ingest.sentry.io;
  worker-src 'self';
  manifest-src 'self';
  base-uri 'self';
  form-action 'self';
  frame-ancestors 'none';
  object-src 'none'
```

- `script-src`: **no `'unsafe-inline'`**. The hashed boot script may load further scripts (`'strict-dynamic'`) — those are the Vite bundles from `'self'`. Any other inline script, including an injected one, does not run.
- `style-src 'unsafe-inline'` is the deliberate exception: the component library sets inline styles at runtime, and style injection cannot execute script or exfiltrate to a network destination under `connect-src 'self'`. The script policy carries the security weight.
- `connect-src`: the API is same-origin; the one external destination is the Sentry ingest host for the SPA's error events (§11). If the Sentry project region changes, this value changes with it — it is a Doc 08 value, updated here, not in code.
- `img-src data: blob:`: label previews and generated images render from in-memory blobs (Doc 07); report PDFs are downloads and redirects, never framed content, so no storage origin is allowed anywhere in the policy.
- **Rollout: report-only first.** The policy ships as `Content-Security-Policy-Report-Only` for the first release, with violations collected as Sentry events (tagged `csp_report`, quiet — §11.4). It is promoted to enforcing when two consecutive weeks show no violation that is not a browser extension (F-5's known noise source). The promotion decision and its timing belong to the launch checklist (OQ-51, Doc 10).

### 8.4 Cookies — the complete set

The application sets exactly two cookies, both in §4: `labflow_refresh` and the TOTP challenge cookie (same flags, 5-minute `Max-Age`, `Path=/api/v1/auth`). Both are `HttpOnly; Secure; SameSite=Lax`, host-only. No analytics, preference or tracking cookies exist in v1, so no other `Set-Cookie` should ever appear — the §15.2 header test asserts the full response header set, cookies included.

### 8.5 CORS

**There is no CORS.** SPA and API share one origin (Doc 01 §15), so the server sends no `Access-Control-*` headers at all, and cross-origin browser calls fail in the browser before they matter. Server-to-server traffic (n8n callbacks) is not CORS traffic — it is HMAC-authenticated (§6, Doc 06 §13). Any future need for a second origin (a separate patient portal host, a mobile app webview) is an amendment to this section, not a configuration tweak.

### 8.6 Consolidation with Doc 01 §15

| Owned by Doc 01 §15 | Owned by Doc 08 (this section) |
| --- | --- |
| The Caddyfile: site blocks, `reverse_proxy`, SPA file serving, `/internal/*` handling | Every header **value** Caddy emits (§8.1, §8.3), the cookie flags (§8.4), and the Origin check's error contract (§8.2) |
| Where headers are attached (the Caddy `header` block per site) | What the headers say, when they change, and the CSP rollout rule (§8.3) |
| TLS issuance and the ask-endpoint wiring (with Doc 04 §6.4) | The TLS floor (1.2+, §7) and the HSTS value |

If the two documents disagree, the values here win and the Caddyfile is corrected at the next Doc 01 revision — the same ground-truth rule Docs 04–07 applied to each other.

## 9. Audit log

### 9.1 The write contract (R9)

Doc 02 §13 defines the `audit_log` row; Doc 03 P-3 states the rule ("every write is audited"); this section fixes the shared contract every module's audit points (Doc 03 §6.1, Doc 04 §15, Doc 05 §10) write under.

- **Which requests write.** Every non-GET request under `/api/v1/` that changes state writes exactly one audit row, in the **same database transaction** as the change. If the audit insert fails, the transaction rolls back — there is no such thing as an unaudited write that succeeded. Failed requests (4xx/5xx before commit) write no row, except the security denials §5.3 names, which write in their own transaction.
- **Which reads write.** Reads are not audited by default. The audited reads are the sensitive ones the modules already named: patient detail view and report download/preview (Doc 03 §6.1), settlement statement download (Doc 05 §10), and owner export download (Doc 04 §15). Read-audit rows carry `before_jsonb = NULL` and an `after_jsonb` holding only the entity reference (§9.2).
- **Platform actions** write to `platform_audit` in the public schema (Doc 02 §4.1), never to a tenant's `audit_log` — the operator's actions and the tenant's actions are separate trails with separate readers (§5.4).
- **Row shape** (Doc 02 §13, unchanged): actor (staff\_user id + role snapshot), branch id where the action is branch-scoped, `action` (the module's dotted name, e.g. `billing.payment_recorded`), `entity_type`, `entity_id`, `before_jsonb`, `after_jsonb`, IP, `request_id` (the `X-Request-ID` of Doc 01 §11 — the thread that ties an audit row to its log lines and its Sentry event, §11), `created_at`.

### 9.2 before/after shape and the PII rules

Doc 02 §13's rule is that `audit_log` must not become "a second patient database". These rules are what make that real:

| Content | Rule |
| --- | --- |
| State fields | `before_jsonb` / `after_jsonb` hold **state fields only**: status values, foreign-key ids, and the numeric/boolean fields the change touched. A field that did not change does not appear. A row's two objects together answer "what changed, from what, to what" — nothing more |
| Patient-identifying values | **Never stored.** Patient name, phone, CNIC, MRN, address, date of birth and result values do not appear in either object, in plain or encoded form. Where a change touches a patient-identifying field (a corrected phone number), the object records the field name and the **correlated hash** of the old and new values (§9.3) — enough to prove two records refer to the same value, never enough to recover it |
| Money | Amounts **are** stored, as integer paisa-as-stored / decimal strings exactly as the columns hold them. The audit log lives inside the tenant's own schema, money is the tenant's own record, and a revenue dispute (Doc 05) is exactly the case the log must answer. Money is scrubbed from Sentry (§11), not from the tenant's own audit trail |
| Secrets and tokens | Never stored: passwords, password hashes, TOTP secrets or codes, any token or token hash, signed URLs, `pdf_base64`. An action on such an object records the action and the entity id only |
| Size caps | Any string value is truncated at 200 characters (with a `…` marker in the stored value), arrays at 20 entries, nesting at 3 levels. The audit row describes a change; it is not a snapshot store |

### 9.3 The correlated hash

One function, used by the audit log (§9.2) and the Sentry scrubber (§11.3): `phash(value) = "h:" + first 16 hex chars of HMAC-SHA256(key, value)`, where the key is derived from `DJANGO_SECRET_KEY` by HKDF with the fixed label `labflow-phash-v1`. Properties that matter:

- **Correlation without recovery.** The same phone number always hashes to the same `h:…` value, so an investigator can prove that the patient in an audit row, an error event and a second audit row is the same patient — without any of those places holding the number.
- **Keyed, therefore not enumerable.** Phone numbers and MRNs have small search spaces; a plain SHA-256 of one could be reversed by trying every candidate. An HMAC cannot be tested without the key, and the key never leaves the server environment (§6).
- **Not encryption.** There is deliberately no way back. If the value itself is needed, the investigator goes to the record itself, inside the tenant schema, under the normal access rules — the hash is a signpost, not a copy.

### 9.4 Enforcement and retention

**Enforcement is the database's.** At provisioning and by migration, the application role's UPDATE and DELETE on `audit_log` are revoked per schema (Doc 02 §6, F-8). The app can INSERT and SELECT only. Even a fully compromised application process cannot rewrite or erase history through its own connection — it could only append false rows, which is why audit rows are read alongside `login_event` and platform logs in any investigation (§14).

**Retention.** 24 months hot in the tenant schema (Doc 02 §13). Monthly, the retention job (§13.3) exports rows older than 24 months to an age-encrypted archive object in R2, verifies the object, then deletes the exported rows — the one sanctioned DELETE on `audit_log`, run by the ops role, not the app role. Archived audit is kept to a total of 5 years, then destroyed (§13). Platform audit follows the same clock in the public schema.

**The archive has its own key.** Archived audit objects are encrypted with a dedicated age recipient — separate from the backup recipient — whose identity is held 5 years (§13) and never rotated while any archive encrypted to it remains. The split exists because the two clocks differ: archived audit is cold, write-once, and has a 5-year clock; backups are hot, rewritten nightly, and have a 35-day clock. One shared key would force either yearly re-encryption of 5-year-old archives or keeping every rotated backup key for 5 years — both worse than one key per purpose (§6, §12.2).

**Failure mode.** If the monthly archive export fails, rows stay hot and the job alerts — the archive never deletes what it has not verified in R2. Audit storage growth is therefore a cost problem before it can become a data-loss problem.

## 10. Rate limits and abuse

### 10.1 The throttle table (R5)

All counters live in Redis (Doc 01 §15: "Redis holds … rate limits"; Doc 02 §14 precedent). Windows are fixed; a throttled request answers `429 rate_limited` with a `Retry-After` header. Limits are per tenant host unless stated — one lab's abuse never throttles another lab.

| Surface | Key | Limit | On Redis failure |
| --- | --- | --- | --- |
| Login `POST /auth/login` | per (tenant, email) | 5 attempts / 15 min | **Fail closed** — the route answers `503`. Auth without its counters is not offered (§4.1) |
| Login | per (tenant, IP) | 20 attempts / 15 min — catches one address cycling through many emails |
| TOTP verify | per challenge; per (tenant, user) | 5 attempts per challenge (§4.4); 10 attempts / 15 min per user |
| Password reset request | per (tenant, email); per (tenant, IP) | 3 / hour; 10 / hour. The response stays `202` either way (§4.5) — throttling is invisible from outside | Fail closed (`503` is not used here — the answer stays `202` and no token is minted) |
| Patient report access (token check + redirect, Doc 01 §14) | per token | 60 requests / 10 min — a patient and their family sharing a link stay far below this | Fail closed for invalid tokens; fail open for a valid token's redirect — a Redis outage must not strand a patient holding a valid link (Doc 04 TP-8) |
| Patient report access | per IP | 120 requests / 10 min; separately, 20 **invalid**-token attempts / hour per IP — token guessing is the abuse this surface exists to resist (§15) | As above |
| General API — reads (GET) | per (tenant, user) | 600 / min | **Fail open** — reads proceed, the outage is logged and alerted (§10.3) |
| General API — writes (non-GET) | per (tenant, user); per tenant | 300 / min per user; 3,000 / min per tenant across all users — one runaway client cannot starve the tenant, one tenant cannot starve the platform | Fail open, logged and alerted — write *correctness* never depended on the counter (idempotency and audit are Docs 03/05's), only abuse resistance does |
| TLS ask endpoint | Not re-specified. Doc 04 §6.4 owns this surface, including its allow-list and issuance behaviour | | Per Doc 04 §6.4 |
| n8n callbacks | Not throttled by count. Authentication is HMAC + key (§6, Doc 06 §13); a callback that fails signature or timestamp checks is rejected and counted — 50 bad-signature callbacks / hour from one source alerts the operator (§11.4) | | n/a |

### 10.2 What throttling is not

Throttles are abuse brakes, not quotas: no tenant is billed, warned or shaped at these levels in normal use — the numbers sit far above a busy branch's real traffic, and §15.2's tests assert that legitimate flows (a reception desk at morning peak, a family opening a report link) never touch them. Plan limits (branches, users) are Doc 04 §11's, enforced as product rules, not here.

### 10.3 Failure behaviour, stated once

- **Auth surfaces fail closed.** Login, TOTP and reset without working counters would be unthrottled credential endpoints. They stop instead (SP-3).
- **Reads fail open.** A Redis outage that also blocked reads would turn a cache failure into a platform outage. Reads proceed; the gap is logged, alerted, and bounded — Redis is a Compose service on the same host, so its outages are the operator's to fix in minutes, and the denylist loss is §4.3's accepted risk.
- **The revocation-marker check (§4.6) is narrowed to privileged writes.** The revocation marker is checked on privileged writes only — settlements, refunds above the tenant threshold, staff administration, exports, and any write by an Owner account. Routine clinical and financial writes (results, samples, invoices, payments, patient records) skip the marker check during a Redis outage and proceed with a WARN log and alert (§11.4). The reason: the threat the marker defends is a stolen privileged session; the harm of a stolen routine write is bounded by the same audit and idempotency the normal path relies on, while the harm of blocking every write in a lab for a Redis outage is patient-facing. A privileged write during an outage still fails closed (`503`); read access may outlive revocation by at most the outage's length.

## 11. Sentry configuration

### 11.1 Configuration

| Setting | Django (backend) | React (SPA) |
| --- | --- | --- |
| DSN | `SENTRY_DSN` (§6) | Same project, DSN baked at build (Doc 07 §1.5) — a DSN is write-only (§6) |
| Environment tag | `production` / `staging` — set from the deploy, never from code defaults | |
| Release | The deploy's git SHA, identical on both sides, so one release page shows the API error and the SPA error from the same build | |
| `send_default_pii` | `false` on both SDKs. No user object is attached except §11.3's allow list | |
| Traces (performance) | `traces_sample_rate = 0.1` | `traces_sample_rate = 0.1`, no session replay — replay records screens, and screens hold patient data. Errors are never sampled: 100% of error events are sent |
| Tags on every event | `tenant_slug`, `request_id` (the `X-Request-ID`, Doc 01 §11), `release`, `environment`, and `source`: `'backend'` or `'spa'` — set from the SDK, so events filter by origin without relying on implicit SDK detection. Route templates, never raw URLs (§11.3) | |

### 11.2 The rule

**No patient name, phone, MRN, accession ID, result value, or money figure ever leaves the process in a Sentry event** (Doc 01 §14, Doc 07 §1.5). Neither does a password, token, secret, signed URL or PDF payload. An event answers "what broke, where, for which tenant, under which request" — and the `request_id` tag is how the operator walks from the event to the server logs, where the full (access-controlled) picture lives. Sentry is a third-party service holding none of the platform's data by design, not by trust.

### 11.3 The `before_send` scrubber (R8)

Both SDKs run the same algorithm (F-7: scrub in the SDK, before anything leaves). The Django implementation is the reference; the React one mirrors it field for field.

1. **Drop wholesale.** Stack-frame local variables are removed from every frame, on both sides. Scrubbing individual locals is a losing game — any variable can hold anything — so the category goes.
2. **Drop the request body and query string.** The Django event keeps the route template (`/api/v1/samples/{id}/`), method and status — never the raw path (it carries ids), never the query string (it carries search terms, which are patient names), never the body. The SPA event keeps the route pattern from the router, never `location.href`.
3. **Walk what remains** (extra data, contexts, breadcrumbs, exception chain) recursively, key by key, case-insensitively:
   - **Drop-list — value replaced by `[Filtered]`, never hashed:** any key containing `password`, `token`, `secret`, `authorization`, `cookie`, `pdf_base64`, `signed_url`. A hash of a low-entropy secret is a guessing oracle; these values have no correlation value worth that risk.
   - **Hash-list — value replaced by `phash(value)` (§9.3):** keys containing `patient_name`, `name` in a patient context, `phone`, `mobile`, `cnic`, `mrn`, `accession`, `email`, `result_value`, `value` in a result context, and every money key (`amount`, `total`, `discount`, `share`, `price`, `balance`, `refund` — the list is a code-level constant, reviewed when a module adds a money field). Correlation survives (the same value hashes the same), recovery does not.
   - **Allow-list — kept as-is:** `request_id`, `tenant_slug`, `staff_user_id` and `entity_id` (UUIDs — pseudonymous, and the operator needs them to find the record), `role`, status codes, exception class names, counts and durations.
   - **Anything not on a list:** strings longer than 200 characters are truncated; unknown structured values are replaced by their type name. Default is suspicion, not trust.
4. **Breadcrumbs** are kept only for navigation and API-status events, with URLs reduced to route templates as in step 2. Console breadcrumbs are disabled on the SPA — console output is uncontrolled text.
5. **The scrubber is tested like a security control** (§15.2 SE-30–SE-32): a fixture event carrying one of every forbidden field must emerge with none of them present, in either implementation.

Sentry's server-side data-scrubbing settings are also enabled as a second layer (default PII rules on), but they are not the control: they run after data has left the process, which §11.2 forbids relying on.

### 11.4 Alerting rules

| Signal | Behaviour |
| --- | --- |
| Refresh reuse detected (§4.3) | **Pages the operator** (Sentry alert → email + push). A probable stolen session is the highest-signal event the platform produces |
| New error class in production, or error rate > 5× the trailing 7-day baseline for one tenant or the platform | **Pages the operator** |
| Exhausted Celery deliveries (Doc 06's FAILED rows surface as events) | **Pages the operator** (Doc 01 §16 already alerts on exhausted tasks) |
| Bad-signature n8n callbacks > 50 / hour (§10) | **Pages the operator** — either a mis-rotation (§6) or probing |
| Backup job failure, restore-drill failure (§12) | **Pages the operator** |
| CSP reports (§8.3), 4xx spikes below the rate limits, login failure bursts below throttle thresholds | **Quiet** — recorded, counted, reviewed weekly. These are weather, not fire; paging on them trains the operator to ignore pages |

**Failure mode.** If Sentry itself is unreachable, events are dropped by the SDK after its internal retry — the application never blocks on error reporting. Losing an error event during an outage is accepted; blocking a lab's work on a monitoring service is not.

## 12. Backup, restore, disaster recovery

### 12.1 The backup unit and the job (R10)

The unit is Doc 04 §14.1's: **one `pg_dump` per schema** — the public schema and each tenant schema separately, the same unit as provisioning, migration and deletion. Nightly (Doc 01 §15), the backup job on the VPS runs, in order:

```
for each schema in (public, tenant_<slug>...):
    pg_dump --schema=<schema> --format=custom --file=<tmp>/<schema>.dump
    age --recipient "$AGE_RECIPIENT_BACKUP" --output <tmp>/<schema>.dump.age <tmp>/<schema>.dump
    sha256sum <schema>.dump.age >> manifest.txt        # name, size, SHA-256 per object
    upload to R2: backups/daily/<yyyy-mm-dd>/<schema>.dump.age
upload manifest.txt beside the objects
delete local plaintext dumps (same run — plaintext never survives the job)
```

As built, `pg_dump` is piped straight into `age`, so no plaintext dump is ever on disk. The same set also holds `report-files.tar.age` (every stored report file) and `rowcounts.json.age` (the exact row count of every table, taken from the dump's own snapshot), which the restore check compares against.

- **Where backups land:** the R2 backups bucket under one flat `backups/` prefix — `daily/<date>/` and `weekly/<date>/`. There is no per-tenant folder hierarchy above the object name: the schema name inside the filename is the unit, and nothing about the bucket layout groups or ranks tenants (tenant prefix-free, as Doc 04 §14.1's format decision set).
- **Retention:** 7 daily + 4 weekly (Doc 01 §15) — a Sunday run is also copied to `weekly/`. Maximum rotating age is therefore 35 days. Deletion of expired prefixes is part of the same nightly job and is logged.
- **A failed schema fails loudly.** The job writes one manifest line per schema; a missing or zero-size object, or an upload error, aborts the run's "success" state and pages the operator (§11.4). A partial night is recorded as partial, never presented as complete.

### 12.2 The age key (R10)

- **What exists:** two age keypairs for the platform (F-9), one per purpose (§6, §9.4). The **backup recipient** (public) sits in the VPS env as `AGE_RECIPIENT_BACKUP` — the backup job can encrypt and can never decrypt. The **audit-archive recipient** sits beside it as `AGE_RECIPIENT_AUDIT_ARCHIVE` — the retention job encrypts archived audit to it (§9.4).
- **Where the identities live:** both identities live on the operator's own machine (encrypted disk), each with one offline copy (a printed key or a USB stick in a sealed, labelled envelope, stored away from the machine). Neither is ever on the VPS, in R2, or in the repo. Losing both copies of an identity makes its objects undecryptable — which is why there are two copies, in two places, and why the drill (§12.3) verifies the backup identity's offline copy once a year by actually using it.
- **Who has it:** the platform operator only (AS-1). No tenant ever holds it; tenants' protection from backup exposure is the encryption itself, not key distribution.
- **Rotation:** yearly, or immediately on suspicion of exposure. New pair generated offline; the recipient is swapped in env; new backups encrypt to the new key. The old backup identity is kept until the last backup under it ages out — at most 35 days (§12.1) — then destroyed. Rotation never re-encrypts old backups: they expire on schedule instead. Backup identity: rotates yearly (§12.2's main rule). Audit-archive identity: never rotated in v1 — the 5-year archive clock is its own custody rule, and rotating it would force a bulk re-encryption job the platform does not need.

**Failure mode.** Stolen R2 credentials (§6) yield ciphertext only. A stolen identity is the one backup catastrophe: it is handled as an incident (§14), and the response is a new keypair plus credential rotation — the already-exposed backups cannot be un-exposed, which is exactly why the identity never touches the server.

### 12.3 Restore

- **Per-tenant restore** follows Doc 04 §14.3: download the schema object, decrypt **off the VPS copy path** (the operator supplies the identity at restore time), restore into a quarantine schema, verify (row counts against the manifest era, migration state, a login smoke test as the owner), then swap. RPO 24 h, RTO 1 h per tenant (Doc 04).
- **Monthly restore drill** (Doc 01 §15, Doc 04 §14.3): the largest tenant's latest backup is restored to a scratch schema on the VPS and verified the same way, then dropped. The drill result (schema, backup date, duration, pass/fail) is written to `platform_audit`. A failed drill pages the operator and is not retried silently — an unproven backup is treated as no backup.
- **Full-platform recovery** (Doc 04 §14.3): new VPS → install Compose stack → restore public schema → restore tenant schemas alphabetically → restore R2 report objects' bucket state (objects were never lost if R2 is intact; if the bucket is the loss, reports are re-derivable only from the database state — stated honestly: report PDFs are generated artefacts, and Doc 03's report regeneration is the recovery path) → point DNS/Caddy at the new host → on-demand TLS re-issues per tenant (§7). The env file and the age identity come from the operator's copies (§6, §12.2) — they are the two things no backup contains, by design.

### 12.4 OQ-38, answered here

After a tenant's schema is dropped (Doc 04 §4.2), two things still hold that tenant's data: the final export bundle and the rotating backups that contain the dropped schema. **The export bundle is kept 90 days, then destroyed. The rotating backups are not purged per-tenant — they age out on the §12.1 schedule, so no backup containing the schema survives past 35 days.** The full reasoning and the destruction mechanics are §13's; this section records that no special backup handling exists beyond rotation, deliberately: per-object surgery inside encrypted, shared backup sets would risk every other tenant's restore integrity to accelerate one tenant's exit by at most a few weeks.

## 13. Retention and deletion

### 13.1 The retention table (R11)

One table answers OQ-32, OQ-37, OQ-38 and OQ-43, plus the clocks set elsewhere in this document. **Legal basis:** Pakistan has no enacted comprehensive data-protection law (F-10) — the Personal Data Protection Bill 2023 remains a draft, and PECA 2016 is a criminal statute, not a retention code. Every period below is therefore **platform policy**, chosen to cover clinical-dispute and financial-dispute windows, and labelled as policy so no one mistakes it for statutory compliance. If the PDPB is enacted, this table is revisited in a Doc 08 revision — that is a future event, not a present obligation.

| Retained item | Period | Mechanism | Basis / defence |
| --- | --- | --- | --- |
| Rejected sample records (OQ-32) | Life of the tenant | Kept in place, with the rest of the sample record. Never deleted while the tenant is active; included in the offboarding export, destroyed with the schema drop | A rejection is part of the sample's clinical history — why a sample never produced a result is a question patients and auditors ask years later. Storage cost is trivial next to that risk |
| Superseded report versions (OQ-32) | Life of the tenant | Kept in place (Doc 01 §15: reports are not deleted in v1). Every issued version stays retrievable; the current version is a pointer, not a replacement | An amended report is a medico-legal event: what the patient was told first, and what changed, must both survive. Delete-on-supersede would destroy exactly the evidence |
| `audit_log` rows (OQ-32) | 24 months hot, then archived; destroyed at 5 years total | Monthly archive to age-encrypted objects in R2 (§9.4); destruction by the retention job with a count-only audit record (§13.3) | 24 months hot covers operational disputes while queries stay fast (Doc 02 §13). Five years covers the realistic fraud and clinical-dispute window; beyond it, the trail's value falls below the risk of holding even hashed PII forever |
| `login_event` rows | 24 months, then destroyed | Same monthly retention run (§9.4's clock); not archived — login history past two years has no investigative use the audit log doesn't already cover | Aligned with the audit hot period so one investigation never straddles two clocks |
| `password_reset_token` rows | 30 days | Beat cleanup deletes the rows (Doc 02 §5.11) | Doc 02 already decided this; tokens are single-use and short-lived, the rows are exhaust |
| Offboarding export — sufficiency (OQ-37) | **The export is sufficient. The owner does not also get a `pg_dump`.** The CSV + PDFs + SHA-256 manifest (Doc 04 §4.3) is the complete handover | | A raw dump would hand over every staff password hash, encrypted TOTP secrets and token hashes for the whole lab — credential material the owner has no use for and every reason not to hold. The export is the portable, safe form of the same data; a dump is the platform's internal form, and it stays internal |
| Final export bundle after schema drop (OQ-38) | 90 days from schema drop, then destroyed | Held in R2 under the tenant's storage prefix (Doc 04 §4.2 keeps it when the rest of the prefix is deleted). Destruction by the ops script, recorded in `platform_audit` (§13.3) | 90 days is one re-issue window: long enough for an owner who lost their copy to ask again, short enough that "we deleted your lab" becomes true within a quarter. The tenant row itself is never deleted (Doc 04 §4.2) — it records that the lab existed and when its data was destroyed |
| Rotating backups containing a dropped schema (OQ-38) | At most 35 days after the drop | No per-tenant purge; the 7 daily + 4 weekly rotation expires them (§12.4) | The backups are age-encrypted, prefix-free and shared sets; surgery on them risks other tenants' restores. 35 days of encrypted residue is the accepted price |
| Partner statements for departed partners (OQ-43) | Life of the tenant | Statements and settlements are tenant records in the tenant schema. A partner's departure changes nothing: the Owner keeps read access to every past statement; on offboarding they are part of the export (settlement CSVs + statement PDFs, Doc 04 §4.3); after schema drop they follow the OQ-38 clocks | Statements are the lab's financial records — the tenant's tax and dispute evidence — not the partner's property held on trust. The departing partner receives their final statement at departure (Doc 05 §9's delivery); the platform keeps no partner-accessible copy, because partners have no login (Doc 05 §4) |
| Report PDFs in R2 (active tenant) | Life of the tenant | Follow the report-version rule above; on offboarding, part of the export, then the OQ-38 clocks | Same clinical-record reasoning as superseded versions |

### 13.2 The two paths, stated plainly

**While a lab is a customer: archive, never delete.** Clinical and financial records are kept whole; the only deletions are tokens, throttles and other exhaust with short clocks. **When a lab leaves: export, grace, drop, destroy on a clock.** The difference is consent and purpose — a customer's records are held *for* them; a former customer's records are held only as long as the exit process honestly requires, and then they are gone, with the destruction itself on the record.

### 13.3 Deletion mechanics

- **Monthly retention job** (Beat, per tenant schema + the public schema): archives `audit_log` rows past 24 months (§9.4), deletes `login_event` rows past 24 months, deletes archived-audit objects past 5 years. Each action writes one summary row — action `retention.archived` / `retention.destroyed`, counts only, no content — into `audit_log` (or `platform_audit` for platform-side objects). The record of destruction survives the destroyed data; the summary rows themselves are never retention-deleted.
- **Offboarding destruction** is the Doc 04 §4.2 ops script plus one step this document adds: at drop + 90 days, the same script deletes the retained export bundle and writes `platform_audit` action `tenant.retention_completed` with the bundle's manifest hash — proving what was destroyed without keeping any of it.
- **Nothing deletes on a user's request inside an active tenant.** There is no "delete this patient" endpoint in v1 (Docs 03–05 define none). Correction flows (amend, void, supersede) are the v1 answer to bad data; erasure of a live clinical record is a legal question Pakistan's draft law has not yet settled (F-10), and the platform does not improvise it.

## 14. Incident response

**The platform operator is the solo developer** (AS-1). This plan is written for one person with full access, no team to escalate to, and tenants who must be told the truth. The order never changes: **contain → assess → notify → document → review**. Notification comes after containment and a first scope assessment — telling tenants before the hole is closed, or before the operator knows whose data is involved, helps no one — but it is measured in hours, not weeks.

| Incident | Contain (first hour) | Assess | Notify |
| --- | --- | --- | --- |
| Platform compromise (host or app-level intrusion) | Rotate `JWT_SIGNING_KEY` and `DJANGO_SECRET_KEY` (forces global re-login, §6); suspend affected tenants if scope is unknown (Doc 04 §4.2); snapshot the host state before cleaning it | `audit_log` + `login_event` per tenant, JSON logs by `request_id`, host auth logs. The append-only audit (F-8) is the evidence base | Every tenant whose schema was reachable in the window — owner, by email and phone, within **72 hours** of confirmed scope (platform policy; no statutory deadline exists, F-10). Patients are notified by their lab, not by the platform — the lab owns that relationship |
| One tenant's data exposed (bug or scoped attack) | Suspend the affected tenant if exposure is ongoing; ship the fix or disable the route | Audit reads/writes for the exposure window; read-audit rows (§9.1) bound which patient records were actually viewed — often the honest answer is narrower than the fear | That tenant's owner within 72 hours of confirmation, with the record-level scope the audit supports. Other tenants are told only if their data was involved |
| Backup stolen (R2 credentials or bucket access) | Rotate R2 credentials; if the age identity may be exposed, treat every backup as plaintext-exposed and run the platform-compromise row | R2 access records bound which objects were taken; backups without the identity are ciphertext (§12.2), which is usually the whole assessment | Tenants whose schemas were in taken, decryptable objects — otherwise a platform-level note in the changelog |
| Single credential leaked (one secret from §6) | Rotate that secret by its §6 procedure; force the matching revocations (sessions for key leaks, TOTP reset for the TOTP key) | The §6 "if it leaks" column for that secret states the blast radius; audit covers the window between leak and rotation, if the leak time is known | Affected tenants if the blast radius touches their data; otherwise documented internally |
| Staff credential theft at one lab | The tenant Owner deactivates the account / resets TOTP (§4.4); reuse detection (§4.3) may already have fired | `login_event` + read-audit for that account | The platform notifies the Owner when reuse detection fires (§11.4 pages the operator, who contacts the owner same day). The lab handles its own staff matter from there |

**Document.** Every incident gets a written note (date, scope, actions, notifications) stored with `platform_audit`'s incident rows — platform actions taken during the incident are audited like any others (Doc 04 TP-7: no silent powers, including in a crisis). **Review.** Within a week: what failed, which control in this document should have caught it, what changes. The change lands as a Doc 08 revision or an amendment — not as an undocumented tweak.

**What realistic looks like at this scale.** One person cannot run a 24/7 SOC, and this plan does not pretend otherwise: detection is Sentry alerts and throttles (§11.4), response starts when the operator sees the page, and the commitments tenants get are the 72-hour notification and an honest written account. A plan that promises more would be fiction; a plan that promises less would not be worth the tenants' data.

## 15. Threat model and security test plan

### 15.1 Threat model (R15)

The realistic threats to a Pakistani lab SaaS, in order of impact. Each lists the mitigation already in place (with its owner doc — no new mechanism is introduced here), the residual risk that remains, and the alert that would detect it.

| # | Threat | Mitigation already in place | Residual risk | Detection |
| --- | --- | --- | --- | --- |
| 1 | **Tenant data leakage** — one lab's patients, results or money visible to another lab | Schema-per-tenant isolation (Doc 01 ADR-003, Doc 04 §6.1); host is the only tenant selector (Doc 04 TP-2); branch scope in the query layer (Doc 04 §8.5); two-tenant interleave gate test (Doc 04 §13.6, TN-34); §5.3's 404-not-403 | A bug in shared application code (a query built outside the scoped layer). Isolation limits the blast radius; it cannot make shared code bug-free | Cross-tenant probe tests in CI (§15.2 SE-12); Sentry alert on cross-schema error signatures; tenant report — a lab seeing a stranger's data will say so, and §14 treats it as an incident |
| 2 | **Patient report-link abuse** — link guessed, harvested or replayed beyond its intent | Hashed bearer tokens, tenant-set TTL (default 7 days), staff-revocable (Doc 02 §9, Doc 03 RP-7/RP-8); 15-minute pre-signed storage URL behind the token check (Doc 01 §14); per-token and per-IP throttles with a hard invalid-token budget (§10) | A patient forwarding their own link is by design — the link is a bearer credential, and any holder can view until expiry or revocation. WhatsApp forwarding (the normal delivery channel, Doc 06) makes this common and mostly harmless | Invalid-token attempt alerts (§10); per-token rate hits logged with the token's `phash` (§9.3) so abuse is visible without storing links |
| 3 | **Staff credential theft** — phishing, shared passwords, a stolen phone session | argon2id hashing (§4.5); login + TOTP throttles (§10); TOTP required for Owners (§4.4); rotation-on-use with reuse detection that revokes everything (§4.3); `login_event` trail (Doc 02) | Small labs share logins informally, whatever the policy says. TOTP-on-owner bounds the worst account; it cannot fix a reception desk's shared password — only make its session revocable and auditable | Reuse detection pages the operator (§11.4); login failure bursts in `login_event`; impossible-hours logins visible in the same table on review |
| 4 | **Partner data exposure** — revenue-share figures reaching the wrong staff or another partner | Partners have no login and no surface (Doc 05 §4); settlement access is Owner + read-only Manager; statements are PDFs delivered to the tenant, per partner, one at a time (Doc 05 §9); statement downloads are audited (§9.1) | The Owner's own handling of PDFs after download is outside the platform's reach — as it should be; it is their data | Audit rows on every settlement read and statement download (Doc 05 §10); a partner complaint is itself a detection channel, routed through §14 |
| 5 | **Insider threat at a lab** — staff reading records they have no business seeing (a celebrity's results, a relative's report) | Branch scope (Doc 04 §8.5); identifiers-only cross-branch search (Doc 03 OQ-26); read-audit on patient detail and report download (§9.1) — the snooper leaves a signed record of every look | Legitimate-access misuse cannot be prevented by access control: a technician can always view the samples they process. v1 deters and detects; it does not pre-judge intent | Read-audit review: the Owner can pull any staff member's patient-view history from the audit trail. Anomaly alerting on read volume is deliberately not automated in v1 (§18) |
| 6 | **Backup theft** — R2 bucket or credentials compromised | age encryption with the identity never on the server (§12.2); bucket-scoped R2 keys (§6); flat prefix-free layout (§12.1) | Operator-machine compromise (the identity's home) is the single point the encryption cannot cover — accepted, with the offline copy as the recovery path | Weak in v1 and stated so: R2 access records reviewed after any credential event (§14). Encryption, not detection, is the control |
| 7 | **Refund fraud** — staff refunding to divert money, with share-ledger side effects | OQ-31 resolved in Doc 05: manager refunds alone only up to `refund_owner_approval_threshold_pkr` (default PKR 5,000), above it Owner only (`403 owner_approval_required`); ledger reversal is synchronous and copies the original entry (Doc 05); every refund is an audited write (§9) | Collusion or small refunds kept under the threshold. The threshold bounds size, not frequency | Audit-based: refund velocity per branch and per actor is reviewable from `audit_log`; settlement reconciliation (Doc 05's hourly sweep) surfaces ledger/payment mismatches |

### 15.2 Security test plan

Forty scenarios, SE-01–SE-40. Each names the control it proves; a failing SE test blocks the deploy that touches its area. Module test plans (Docs 03 TN/T, 05 RS, 06 AU, 07 FE) are not repeated — these are the cross-cutting proofs only.

| # | Scenario | Expected |
| --- | --- | --- |
| SE-01 | Login with unknown email, then with a real email and wrong password | Identical `401 invalid_credentials` body and timing envelope; two `login_event` rows, the first with NULL `staff_user_id` |
| SE-02 | Login as a TOTP-enrolled owner | `{totp_required: true}`, challenge cookie set with §8.4 flags, **no** refresh cookie, no access token |
| SE-03 | TOTP verify with a backup code, then reuse the same code | First: session issued, that hash removed from `totp_backup_codes_hash`. Second: `401 invalid_totp_code` |
| SE-04 | Five wrong TOTP codes on one challenge | Fifth failure destroys the challenge; a sixth attempt (even correct) gets `401 totp_challenge_expired` |
| SE-05 | Refresh once, then replay the pre-rotation refresh token | `401 refresh_reuse_detected`; every session of the user revoked (a second device's refresh now fails); audit `auth.sessions_revoked`; Sentry page event fired |
| SE-06 | Use a refresh token as an access token, and an access token at the refresh route | Both rejected on `typ` before any other check |
| SE-07 | Logout, then use the same access token and refresh cookie | Access token rejected (paired `jti` denylisted); refresh rejected; cookie cleared |
| SE-08 | Keep refreshing daily for 8 simulated days | Refresh fails at the 7-day family cap with `401 invalid_refresh_token`; fresh login works |
| SE-09 | Change password on device A while device B holds a session | B's tokens die immediately (revocation marker); A's session is re-issued and works |
| SE-10 | Complete a password reset | All prior sessions dead; token row has `used_at` set; replaying the reset link gets `400 invalid_reset_token`; a second reset request invalidates the first token |
| SE-11 | Reset request for an unknown email | `202 {accepted: true}`, no token row, no email — indistinguishable from the known-email response |
| SE-12 | Two tenants, interleaved requests (extends Doc 04 TN-34): tenant A token, tenant B object ids, swapped hosts | Every cross attempt `404` or `401`; no response contains the other tenant's data; PgBouncer transaction mode throughout |
| SE-13 | Receptionist calls an owner-only endpoint directly (no UI) | `403 forbidden`; denial audit row written (§5.3) |
| SE-14 | Manager requests a sample from an unassigned branch by id | `404 not_found` — never 403 (§5.3) |
| SE-15 | Tenant session presented at a `/api/v1/platform/` route, and a platform session at a tenant route | Both `401` — the two auth realms never mix (§5.2) |
| SE-16 | Every route in the API surface, unauthenticated | Only `tenant-status`, login, reset request, TLS ask and the patient report path respond at all (Doc 04 §6.3); everything else `401` |
| SE-17 | Header audit on tenant host, apex, API and the report redirect | Full §8.1 set present with exact values; report redirect carries `Referrer-Policy: no-referrer`; API responses carry `Cache-Control: no-store` |
| SE-18 | Rebuild the SPA with a modified boot script, deploy without regenerating the CSP hash | Deploy smoke check fails before promotion (§8.3); the old build keeps serving |
| SE-19 | Cross-site POST form to `/auth/refresh` and `/auth/logout` from a test origin | Cookie not sent (SameSite) and, with a forced cookie, `403 csrf_origin_mismatch` — both layers proven separately |
| SE-20 | Perform one write of each module (sample, payment, settlement, staff change) | Exactly one `audit_log` row each, same transaction; kill the audit insert (test hook) and the write rolls back |
| SE-21 | Change a patient's phone number | Audit before/after contain the field name and two `h:` hashes, never the numbers; equal values hash equal (§9.3) |
| SE-22 | As the app DB role: `UPDATE` and `DELETE` on `audit_log` | Both refused by PostgreSQL (REVOKE, Doc 02 §6) in every tenant schema and on `platform_audit` |
| SE-23 | View a patient detail page and download a report as staff | Two read-audit rows with entity references only (§9.1) |
| SE-24 | Audit a change touching a 500-character note field | Stored value truncated at 200 chars with the marker (§9.2); no error |
| SE-25 | Six login attempts for one email in 15 minutes (clock-injected) | Sixth is `429` with `Retry-After`; a different email from the same IP still works until the IP budget (20) is hit |
| SE-26 | Twenty-one invalid report tokens from one IP in an hour | Subsequent attempts from that IP are refused for the window; a valid token from another IP still resolves |
| SE-27 | Simulated morning peak: legitimate branch traffic replay at 3× recorded volume | No `429` on any legitimate flow (§10.2) |
| SE-28 | Stop Redis, then attempt login, a read, and a write | Login `503`; read succeeds; write with a live session fails closed on the marker check (§10.3); all three recover on Redis return |
| SE-28b | During Redis outage, write a result (routine write) and approve a settlement (privileged write) | The result write skips the marker check → succeeds, with a WARN log and alert (§11.4); the settlement approval requires the marker → fails `503` (§4.6, §10.3) |
| SE-29 | CSP in report-only: load every SPA route | No violation reports except known extension noise; promotion gate (§8.3) can be evaluated from the collected reports |
| SE-30 | Trigger a backend error with a patient name, phone, result value and amount in scope | The Sentry event contains none of them; patient/money fields appear only as `h:` hashes; frame locals are absent |
| SE-31 | Same as SE-30 from the SPA, with the report token in the URL | Event URL is the route template; token nowhere; console breadcrumbs absent |
| SE-32 | Force an exception carrying `pdf_base64` and a signed URL in its context | Both replaced by `[Filtered]` — dropped, not hashed (§11.3) |
| SE-33 | Correlate: take a user-visible error's `X-Request-ID` | The same id is found on the Sentry event, the JSON log lines and the audit row of the write — the §11.2 pivot works end to end |
| SE-34 | Nightly backup run with one schema's dump forced to fail | Run reports partial, operator paged, manifest has no success line for that schema; other schemas' objects verify against the manifest |
| SE-35 | Monthly restore drill on the largest tenant | Restore into quarantine schema passes counts + migration + login smoke inside the RTO; result in `platform_audit`; drill with the offline identity copy (annual variant) also passes |
| SE-36 | Attempt to decrypt a backup on the VPS | Impossible — no identity exists on the host (filesystem searched in the test); decryption succeeds only with the operator-supplied identity |
| SE-37 | Retention run against fixture rows aged past each §13 clock | Audit archived then destroyed at the right ages; export bundle destroyed at drop + 90 days with `tenant.retention_completed` written; summary rows contain counts only |
| SE-38 | Offboard a fixture tenant end to end (Doc 04 §4.2 + §13.3) | Owner receives export + manifest; schema dropped at grace end; no `pg_dump` is produced for the owner at any step (OQ-37) |
| SE-39 | Rotate `N8N_CALLBACK_KEY` via the `_NEXT` procedure mid-traffic | Callbacks succeed before, during and after; old key rejected once `_NEXT` is cleared |
| SE-40 | Rotate `JWT_SIGNING_KEY` | Every live session platform-wide is forced to re-login; no token signed with the old key verifies; the event is in `platform_audit` |

## 16. Resolved and open questions

### 16.1 Resolved — R1–R15 and the questions they close

| # | Question | Answer (one line) | Where |
| --- | --- | --- | --- |
| R1 | The final auth contract (Doc 07 A-21) | Confirmed exactly as Doc 07 §5 states it — three routes, session shape, error codes; Doc 07 needs no edit | §4.1 |
| R2 | Token lifetimes and rotation | ADR-005 confirmed: access 15 min, refresh 7 days, rotation-on-use, reuse revokes all sessions, denylist in Redis only | §4.3 |
| R3 | TOTP enrolment and recovery | Two-step enrolment, 10 single-use backup codes, Fernet key in env only; recovery = backup code → owner reset → operator reset for a locked-out owner | §4.4 |
| R4 | Password policy and reset | 12+ characters, no composition rules, common-password blocklist; argon2id (64 MiB, t=3, p=4); reset on `password_reset_token` purpose `password_reset`, 60-minute single-use, all sessions revoked | §4.5 |
| R5 | Rate limiting | Redis counters per surface (§10 table); fail closed for auth, fail open for reads; TLS ask left to Doc 04 §6.4 | §10 |
| R6 | CSRF, CORS, CSP, HSTS, cookies | No CORS; Bearer auth needs no CSRF token; cookie routes defended by SameSite=Lax + Origin check; hash-based strict CSP, report-only first; full header set fixed | §8 |
| R7 | Impersonation | Forbidden — restated as a security decision; alternatives are metadata, owner export, screen-share | §5.4 |
| R8 | Sentry scrubbing | One `before_send` algorithm both sides: frame locals dropped, drop-list filtered, identifiers and money replaced by the keyed correlated hash, correlation by `request_id` | §11.3 |
| R9 | Audit implementation | Every non-GET writes in-transaction; state-fields-only before/after; patient values never stored, correlated hash instead; REVOKE enforces append-only | §9 |
| R10 | Backup encryption and retention | Per-schema dumps, age-encrypted to a recipient whose identity never touches the VPS; R2 flat layout; 7 daily + 4 weekly; monthly drill | §12 |
| R11 | Retention (closes Doc 03 OQ-32, Doc 04 OQ-37 + OQ-38, Doc 05 OQ-43) | Clinical/financial records live with the tenant; audit 24 months hot → archive → destroyed at 5 years; export sufficient, no `pg_dump` for owners (OQ-37); export bundle destroyed 90 days after schema drop, backups age out in 35 (OQ-38); departed partners' statements are tenant records for the tenant's life (OQ-43) | §13 |
| R12 | Session and token storage | Doc 02 §14 finalised — every row kept; challenge TTL, denylist TTL, revocation marker, per-purpose token expiry and login\_event retention added | §4.7 |
| R13 | Super Admin row counts (closes Doc 04 OQ-41) | **No.** Counts are business volume and computing them breaks Doc 04 TP-4; schema size + migration state are the permanent limit | §5.4 |
| R14 | Read-only mode discovery | Option (a): A-24 (Proposed) adds `mode` to `GET /tenant-status`; Doc 07 §6.4's lazy discovery is the interim and the permanent backstop | §5.5 |
| R15 | Threat model | Seven threats ranked, each with its existing mitigation, residual risk and detection — no new mechanism introduced | §15.1 |

### 16.2 Open questions

No new question is opened about auth, the threat model or retention — those are decided in this document (SP-2). Three operational questions remain, all owned by Doc 10 (deployment and launch), none blocking Docs 09–10's writing:

| # | Question | Owner / needed by |
| --- | --- | --- |
| OQ-51 | CSP promotion: after the report-only period (§8.3), who reviews the collected violations and signs the move to enforcing — and does the two-clean-weeks rule hold at launch traffic levels? | Doc 10 (launch checklist) |
| OQ-52 | Sentry quota: the free tier's event budget against tenant growth — at what tenant count does error volume (100% unsampled, §11.1) force a paid plan or a self-hosted instance? | Doc 10 (capacity) |
| OQ-53 | Operator continuity: if the solo operator is unavailable for an extended period, who holds the age identity's second copy and the env file — and under what instruction? (The custody is fixed in §12.2; the succession is not.) | Doc 10 (operations) |

## 17. Proposed amendments

Four amendments, all Proposed. Everything else in this document is built from mechanisms Docs 01–07 already define. Two candidate amendments were considered and **rejected**; they are recorded below the table so the rejection is on the record.

| # | Amendment | Amends | Why |
| --- | --- | --- | --- |
| A-24 | Add `mode: "full" | "read_only"` to the `GET /api/v1/tenant-status` response (today `{slug, name, status}`) | Doc 04 §6.3 | R14 (§5.5): the SPA must know read-only mode on a cold load, before login. The endpoint is already unauthenticated and stateless; the field reveals nothing the first failed write would not. Doc 07 v1.1 already anticipates A-24 as Proposed |
| A-25 | Two TOTP enrolment routes in the existing auth namespace: `POST /api/v1/auth/totp/enroll` → `{secret, otpauth_uri}` (pending secret, once), and `POST /api/v1/auth/totp/enroll/confirm` → `{backup_codes: [10 codes]}` (once). Both require a live session (or the activation session of Doc 04 P-8) | Docs 03 §6.1 / 07 §5 (new routes; A-21's namespace pattern extended) | R3's enrolment flow (§4.4) needs server routes; none exist in Docs 01–07. The shapes follow A-21's conventions so the SPA's auth module absorbs them without new patterns |
| A-26 | Two password-reset routes: `POST /api/v1/auth/password-reset/request {email}` → always `202 {accepted: true}`, and `POST /api/v1/auth/password-reset/confirm {token, new_password}` → `200` session-less success or `400 invalid_reset_token` | Docs 03 §6.1 / 07 §5 (new routes) | R4's flow (§4.5) runs on the accepted A-14 table (Doc 02 §5.11) but no route issues or redeems a token today |
| A-27 | Seed a `password_reset` key in `notification_template` and add the matching password-reset event to Doc 06's catalogue, delivered by email via n8n with the tenant's default language (Doc 04 §10.2's patient/staff message rule) | Doc 02 §5.9 (seed list), Doc 06 §6 (event catalogue) | The reset token must reach the user by email; Doc 06's six events carry no reset, and Doc 02 seeds no template for one (§1.4, item 6). Interim until accepted: the §4.5 flow is specified against this event and cannot ship without it |

**Considered and rejected.** (1) *A database table for the refresh denylist.* Rejected: Doc 02 §14 already decided "Redis only, no database table", and §4.3's accepted failure mode (a flushed Redis loses used-token memory, bounded by the 7-day family cap) is cheaper than re-opening the schema for state that is worthless after 7 days anyway. (2) *Persisted rate-limit, session-revocation or TOTP-attempt state.* Rejected for the same reason: all three are Redis state by §4.7's final table, with TTLs, matching Doc 02 §14's precedent. If a future requirement needs any of them to survive Redis loss (for example, a second VPS), that is a new amendment with its own case — it is not smuggled in here.

**A-21's status.** Doc 07 proposed the three auth routes; §4.1 confirms them unchanged. A-21 is therefore recorded here as **Confirmed by Doc 08** — the contract is final for builders. Its paperwork acceptance into a future Doc 07 revision changes nothing in this document.

## 18. What is NOT built in v1

| Not built | Why / what happens instead |
| --- | --- |
| No SSO, no SAML, no OIDC | Pakistani labs in v1's market sign in with email + password + TOTP. One auth system, fully specified (§4), beats three half-integrated ones. A tenant asking for SSO is a post-v1 sales conversation |
| No per-tenant encryption keys | One platform TOTP key, one age keypair. Per-tenant keys multiply custody and rotation work by tenant count for a solo operator (§12.2), while schema isolation already separates the data |
| No HSM, no managed KMS | Keys live in env and on the operator's machines (§6, §12.2). An HSM is infrastructure the platform's scale cannot justify or operate; the age identity's offline copy is the v1 equivalent |
| No WebAuthn / passkeys in the browser | TOTP is the second factor in v1 (§4.4). WebAuthn enrolment, recovery and cross-device behaviour is a project of its own; the auth contract (§4.1) can grow a factor without changing shape |
| No password-manager guidance, no email-based OTP for login | Guidance: the platform neither requires nor blocks password managers (§4.5) — that is the user's tooling choice. Email OTP: email is the password-*reset* channel (§4.5); making it also a login factor would secure an account with the very channel that can reset it |
| No GDPR / PDPB compliance claims | Pakistan has no enacted comprehensive data-protection law (§2 F-10): the PDPB 2023 is a draft, cabinet-approved but not passed by Parliament. LabFlow states its actual practices (§13) and claims compliance with nothing that does not exist |
| No external SIEM, no log shipping beyond Sentry | JSON logs stay on the host (Doc 01 §11/§16); Sentry holds scrubbed error events (§11). A SIEM is a second platform to run — post-v1, if incident volume ever justifies it |
| No automated insider-anomaly detection | Read-audit exists (§9.1) and owners review it; automated flagging of "unusual" patient views is §15.1 threat 5's named residual, not a v1 feature |
| No formal penetration test in v1 | The §15.2 test plan (SE-01–SE-40) is the v1 assurance bar, run in CI and at launch. A paid pen test is a launch-readiness question for Doc 10's budget, not a control this document can conjure |
| No field-level encryption inside tenant schemas | Patient columns are plaintext inside the tenant's own schema, protected by isolation, access control and audit. Encrypting columns would break search, ranges and reporting (Docs 02/03) to defend against a database read that §7 already makes unreachable |

## 19. Interview talking points

The eight decisions in this document worth being able to defend out loud. Each states the decision, the defence, and the alternative that was rejected.

1. **JWT access + httpOnly refresh cookie + rotation-on-use + reuse detection (§4.1, §4.3).** The SPA and API share one origin, so the classic objection to JWTs (where do you store the refresh token safely?) has a clean answer: an httpOnly, host-only cookie the browser guards for us. Stateless access tokens keep every API call free of a session lookup; rotation-on-use bounds a stolen refresh token to a single use; and reuse detection turns "a token appeared twice" into a full revocation, because a rotated token resurfacing is indistinguishable from theft. Server sessions would give instant revocation but cost a stateful lookup per call and still need the same cookie — the JWT design keeps the cookie and drops the lookup. *Rejected:* opaque session tokens with a server-side session store, and refresh tokens in `localStorage` (readable by any XSS, in a document that forbids patient data in browser storage for the same reason).
2. **Impersonation is refused — as a security decision, not a support preference (§5.4).** The audit framing (Doc 04 §12.3) is that borrowed identity corrupts the trail. The security framing is sharper: impersonation is a standing privilege-escalation path from one platform account to every tenant, and it makes the platform a holder of patient data it promises never to hold. Support survives without it — metadata, owner-generated exports, screen-share. *Rejected:* impersonation with an audit flag and a time limit — the flag documents the escalation path; it does not close it.
3. **The Sentry scrubber hashes identifiers instead of dropping them (§9.3, §11.3).** Dropping is safer per-field and useless in practice: an error event that cannot be tied to a patient, an accession or an amount cannot be investigated. The keyed HMAC gives correlation — the same value always produces the same tag — with no recovery path, because testing a guess needs the key, and the key never leaves the server. Passwords and tokens are dropped outright: their correlation value is zero and their guessing space is small. *Rejected:* sending raw values to a "trusted" Sentry (a third party holding patient data by policy), and plain SHA-256 (enumerable for phone numbers and MRNs).
4. **Rate limits fail open for reads and closed for auth (§10.3).** The two failures are not symmetric. A read outage during a Redis failure strands a lab mid-clinic — a patient-safety problem. An unthrottled login endpoint during the same window is a credential-guessing invitation. So auth stops and reads continue, and the asymmetry is written down so nobody "fixes" it into uniformity later. *Rejected:* fail-closed everywhere (turns a cache failure into a platform outage) and fail-open everywhere (removes the only brake exactly when the system is already degraded).
5. **The tenancy check is the schema, not the application (§5, SP-1).** Application-level tenant filters fail the way all hand-written checks fail: the tenth endpoint forgets. Schema-per-tenant makes the database itself refuse the question — a query in the wrong schema returns nothing because the data is not there, and PgBouncer's transaction-mode risk is handled with Doc 04's guardrails and an interleave test rather than by weakening the model. *Rejected:* shared tables with a `tenant_id` column and disciplined filtering — the discipline is the vulnerability (OWASP's #1 risk is broken access control, F-2).
6. **"No password-manager guidance" is fine; "no password reset flow" would not be (§4.5, §18).** A password manager is the user's own tooling — the platform's job is to not obstruct it (long maximum length, paste allowed, no composition rules fighting the generator). A reset flow is different: it is an authentication path in its own right — it mints a session-equivalent from an email — so it gets the full treatment: hashed single-use tokens on the accepted A-14 table, purpose separation, non-enumerating responses, and total session revocation on completion. Features that authenticate get specified; preferences that don't, don't. *Rejected:* security questions and emailed temporary passwords, both weaker than the token flow and both older than the threats.
7. **Row counts are refused because they are business volume, not content-free metadata (§5.4, R13).** The Super Admin line is machinery: schema size, migration state, tenant status. Patients-per-month sounds like the same kind of number and is not — it is a lab's throughput, commercially sensitive, and reaching it requires the platform to read inside tenant schemas, breaking the rule (Doc 04 TP-4) that keeps every other platform feature honest. The line matters because it is drawn where it costs something: support would genuinely like the counts. *Rejected:* a counts endpoint "for support only" — a capability that exists will be used routinely, and its existence, not its intent, is the exposure.
8. **Retention is archive-not-delete for customers and delete-on-a-clock for leavers (§13.2).** The two paths differ because the relationship differs. A current lab's rejected samples, superseded reports and audit rows are its clinical memory — destroying them on a storage schedule would trade medico-legal evidence for disk space. A departed lab's data is held only to complete the exit honestly: export, 90 days to ask again, then destruction with the destruction itself on the record. The same platform that refuses to delete a live record also refuses to keep a dead one — both refusals are the tenant's data being treated as the tenant's. *Rejected:* uniform retention for everything (deletes live clinical history) and keep-everything-forever (makes offboarding a fiction).

## 20. Glossary

**Refresh denylist** the Redis set of refresh-token `jti`s that must never be honoured again — used, logged-out or revoked (§4.3) · **Reuse detection** treating a second presentation of a rotated-out refresh token as theft, revoking every session of that user (§4.3) · **Session family** the chain of refresh tokens descending from one login, sharing a `fid` and one 7-day deadline (§4.3) · **Revocation marker** the per-user Redis timestamp before which no token is honoured; setting it kills all of a user's sessions (§4.6) · **Challenge cookie** the short-lived signed cookie binding a TOTP verify call to the login that requested it (§4.1, §4.4) · **argon2 parameters** the memory / time / parallelism costs of the password hash — here the RFC 9106 second profile, 64 MiB / t=3 / p=4 (§4.5) · **before\_send scrubber** the SDK hook that rewrites every Sentry event before it leaves the process (§11.3) · **Correlated hash (`phash`)** a keyed HMAC tag standing in for a sensitive value: equal values tag equal, values cannot be recovered (§9.3) · **age key** the X25519 keypair sealing backups; the public half (recipient) lives on the server, the private half (identity) never does (§12.2) · **Hot vs archived audit** audit rows inside the 24-month in-database window versus their age-encrypted R2 archive, kept to 5 years total (§9.4) · **TLS ask** Caddy consulting `/internal/tls-check` before issuing an on-demand certificate (Doc 04 §6.4) · **CSP nonce / hash** the per-response random value — or, as chosen here, the build-time SHA-256 of the one inline boot script — that authorises scripts under a strict CSP (§8.3) · **Platform operator** the solo developer who runs LabFlow; the "operator" of §6, §12 and §14 · **Fail closed / fail open** on a dependency failure, refusing the request (auth) or serving it without the check (reads) — §10.3 fixes which is which · **Proposed** anything beyond Docs 01–07 as written — listed in §17, not yet ground truth.

End of Doc 08. Next: Doc 09 — Development Guidelines, which inherits §15.2's test gates and §17's amendment conventions. Doc 10 inherits OQ-51, OQ-52 and OQ-53.
