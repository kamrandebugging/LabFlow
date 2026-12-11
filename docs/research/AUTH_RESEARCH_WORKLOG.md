# LabFlow AUTH Research — Work Log

> Companion to `AUTH_PRODUCTION_RESEARCH.md`. Written as the work happened (Asia/Karachi timestamps), not reconstructed at the end. Source numbers `[S#]` match the report's source log. Only what actually happened is logged, including dead ends and failures.

## 1. Task understanding

**Restatement.** Research-only task: research how real production systems (100k to millions of users, especially multi-tenant B2B SaaS) handle authentication and authorization; identify 10 distinct, documented, source-backed production AUTH strategies/architectures; compare LabFlow's current AUTH design against them; and deliver two Markdown files — a research report (`docs/research/AUTH_PRODUCTION_RESEARCH.md`, 9 sections) and this work log (`docs/research/AUTH_RESEARCH_WORKLOG.md`, 10 sections) — on branch `docs/auth-research` as a PR containing only those two files, with CI status reported. No merge.

**In scope topics:** session vs JWT vs opaque tokens; refresh rotation and reuse detection; token revocation at scale; MFA/TOTP/WebAuthn/passkeys/step-up; account lockout, rate limiting, credential-stuffing defense; password storage and breach checks; tenant isolation and tenant resolution; RBAC vs ABAC vs ReBAC and centralized policy engines; service-to-service auth and audit logging; account recovery, SSO/SAML/OIDC, SCIM, impersonation/support access; key rotation, secrets handling, incident response. The 10 known gaps from the context brief §2.8 must each be marked already known / confirmed in code / changed since the brief.

**Out of scope:** any change to code, config, tests, migrations, or infrastructure; implementing recommendations; marketing/opinion without technical substance; billing logic; UI theme.

**Assumptions.**
- The context brief (`~/workspace/labflow-claude-brief-auth.md`, §2 AUTH, §2.8 known gaps) and code notes (`~/workspace/labflow-auth-flow-main-2fb9638.md`) are starting points only; the `main` branch code is the source of truth, and any disagreement is reported and resolved in favour of the code.
- "Consumed" means actually read: full text, excerpt/preview, or transcript/captions. Anything not actually accessed is marked "not accessible" and never claimed as read/watched.
- Books are used only where a preview, official excerpt, or open chapter is actually readable; nothing is quoted from memory.
- Source target: at least 40 sources, mixed types (standards, engineering blogs, talks/videos with transcripts, book excerpts, courses), dates marked, practices preferably from the last 3 years, older material acceptable for foundational standards.
- If 10 strategies cannot be supported with real sources, fewer are delivered and that is stated plainly.

## 2. Plan

1. Verify live `main` head on GitHub and confirm the local clone matches; record the HEAD SHA used for all code verification. Create local branch `docs/auth-research`; create this work log first.
2. Fan out parallel research clusters: (a) standards — NIST SP 800-63B, OWASP ASVS + cheat sheets, OAuth 2.1/OIDC RFCs; (b) identity vendors — Auth0/Okta, Keycloak realms, Clerk/WorkOS/Stytch if sourced; (c) big-tech practices — Google, Cloudflare, GitHub, Stripe, Slack, AWS, Zanzibar/ReBAC; (d) YouTube talks/courses on AUTH — real videos, transcripts/captions via yt-dlp; (e) books — accessible previews/official excerpts/open chapters only; (f) topics sweep — passkeys/WebAuthn, credential stuffing, SSO/SAML/SCIM, impersonation, key rotation/IR, service-to-service auth, audit logging. Each cluster returns sources (exact title/author/type/date/URL copied from tool output, how consumed, own-words findings), discarded/inaccessible items, and timestamped activity entries.
3. Spot-verify LabFlow claims and the 10 known gaps against code on `main`; log every file opened and every disagreement with the brief.
4. Merge cluster results into one numbered source log (≥40), select 10 strategies, write the report's 9 sections with source numbers on external claims and file paths on LabFlow claims.
5. Complete this work log's remaining sections (rejected items, code verification, strategy trail, claim audit, git/CI record, limitations, effort summary).
6. Push only the two `.md` files to remote branch `docs/auth-research` via the GitHub connector snapshot-push procedure, open a PR against `main`, read it back, report CI status. Do not push to `main`; do not merge. If a write is denied/fails, stop that step, record it here, and do not retry via another route.

Plan changes, if any, are recorded in §3 with reasons.

## 3. Chronological activity log

### 2026-12-11 22:59 PKT — Step 1: start, verify live main, create branch and work log

- **What:** Task received with explicit go ("Start karo bhai"). Checked local clone state and live remote `main` head.
- **Commands/queries:** `git status --short --branch`, `git log -1` in `~/workspace/labflow-auth-main`; GitHub connector `list_commits` (owner `kamrandebugging`, repo `LabFlow`, sha `main`, perPage 1).
- **Found:** Local clone clean on `main` @ `2fb9638bcdd7fc73dac185f57702517f08e3b4dc` (Merge PR #85, 2026-12-11 00:46 +0500). Remote `main` head is the identical SHA — main has not moved since the brief/notes were written. `docs/research/` already exists in the repo. No snapshot sync record exists yet at `~/workspace/labflow-auth-main.muse-github-snapshot-sync.json`.
- **How consumed:** Command output read in full.
- **Decision:** Kept — code verification will cite HEAD `2fb9638`. Created local branch `docs/auth-research` from `main` and created this work log first, per plan. No code files touched.

### 2026-12-11 22:59–23:01 PKT — Step 2: six parallel research clusters

Six child research clusters ran in parallel (standards; identity vendors; big-tech practices; YouTube talks/courses; books/guides; topics sweep). Each returned sources with exact URLs copied from tool output, how-consumed labels, discarded items, and activity entries. Their entries are merged below in condensed form; timestamps are the windows the clusters themselves verified via `TZ=Asia/Karachi date` (per-call second-level times were not captured and are not invented). Full per-query lists were returned by each cluster and are summarised here by query theme to keep this log readable; every kept/discarded source and every failure is recorded.

**Cluster A — Standards (22:59:46–23:00:43 PKT).** Searches: NIST SP 800-63B / 800-63-4 site searches; OWASP ASVS 5.0; OWASP Authentication/Session/MFA/Password Storage/Forgot Password/JWT/Authorization/SAML cheat sheets; RFC 9700; OAuth 2.1 draft; OIDC Core/Discovery; RFC 9068/7009/7662; WebAuthn Level 3; SCIM RFC 7643/7644. Opened and excerpt-read: NIST SP 800-63B-4 [S1], ASVS landing [S2], Authentication [S3], Session Management [S4], MFA [S5], SAML [S7] cheat sheets, RFC 9700 [S8], OIDC Core [S10]. **Failures:** opening Password Storage + Forgot Password cheat sheets, OAuth 2.1 draft-13 page and FIDO WebAuthn L3 announcement all failed with browser HTTP 429 rate limiting; not retried — those items are snippet-only [S6][S9][S11][S12]. One search result failed a safety check and was not used to decide next steps. Secondary vendor/blog explainers discarded as authorities where primary sources existed. Kept 12 sources.

**Cluster B — Identity vendors (22:59:46–23:00:34 PKT).** Searches: Auth0 organizations/rotation/step-up (incl. site:auth0.com), Keycloak realms/organizations (site:keycloak.org), WorkOS organizations/SSO/SCIM, Clerk organizations/impersonation/SSO (site:clerk.com), Okta refresh rotation (site:developer.okta.com), Stytch SCIM, Frontegg/PropelAuth. Opened/read: Auth0 orgs blog [S13], Auth0 rotation config [S14], Auth0 step-up [S15], Okta refresh guide excerpt [S16], Keycloak Organizations announcement [S17], Keycloak Server Admin Guide excerpt [S18], WorkOS users/organizations [S19], WorkOS modeling blog excerpt [S20], Clerk org SSO [S21], Clerk impersonation [S22], Stytch SCIM [S23]. **Failures/discards:** `site:docs.frontegg.com` search returned no results; PropelAuth docs landing opened but discarded as weak (index page only); Frontegg/PropelAuth/Clerk marketing comparisons discarded; third-party explainers snippet-only, discarded. Flags: Auth0 step-up dev-mirror possibly stale; Keycloak Organizations was tech preview in 2024. Kept 11 sources.

**Cluster C — Big-tech practices (22:59:46–23:01:08 PKT).** Searches: Google Zanzibar paper, GitHub token formats (exact title), Cloudflare Turnstile/ATO, Stripe restricted keys, AWS Cedar/Verified Permissions, Slack enterprise auth, OpenFGA/SpiceDB docs, Google passkeys, Shopify identity, Uber ABAC, AWS IAM/STS/SigV4, Google BeyondCorp. Opened/read: Zanzibar paper excerpt [S24], GitHub token formats full [S25], Cloudflare ATO excerpt [S26], Stripe plugin security full [S27], Amazon Science Cedar full [S28]. **Failures:** opens for Slack proactive [S29], Slack anomaly response [S30], Shopify Identity [S31], Uber ABAC [S32], OpenFGA Concepts [S33], Google passkeys [S34] all failed HTTP 429; not retried; downgraded to snippet-only. AWS IAM/STS search surfaced no strong primary source — discarded rather than forcing a weak citation. BeyondCorp results were older papers/mirrors/secondary synthesis — discarded, noted as a gap. Secondary explainers discarded throughout. Kept 12 sources (5 read, 7 snippet-only).

**Cluster D — YouTube talks/courses (22:59:46–23:05:11 PKT).** Method: browser.search candidate pool, then yt-dlp caption fetch. **Failures logged honestly:** yt-dlp was not on PATH (found at `~/workspace/video-tools/bin/yt-dlp`, version 2026.12.06); first metadata pass over 16 candidate URLs wrote no caption files (`--print` implied simulate) — fixed with `--no-simulate` + node JS runtime; caption batch then produced SRTs for 12/16, with 4 HTTP 429 subtitle failures (De Ryck API pitfalls, CNCF multi-tenancy RBAC — a notable on-topic loss, OWASP auth failures episode, Cedar short talk) — none claimed as watched. One downloaded transcript (DjangoCon pentester talk) was garbled/unusable and discarded. Kept 11 videos [S56]–[S66], each consumed by caption-transcript sampling (head/middle/tail + keyword context), never claimed as watched or read in full; manual-vs-auto caption labelling was not retained by yt-dlp output, so they are reported as caption transcripts, presumed auto where `en-orig` was present. Short/AI-narrated explainers discarded at search stage.

**Cluster E — Books + long-form guides (22:59:46–23:00:30 PKT).** Searches: Manning OAuth 2 in Action / API Security in Action previews, Hoffman Web Application Security, Solving Identity Management, Auth0 ebooks, Alice and Bob, DDIA, Tangled Web, Copenhagen Book, Parecki, Okta MFA whitepaper. Kept 9 sources [S36]–[S44]: 4 weak book previews/excerpts (OAuth 2 in Action Ch.2 overview+FAQ [S36]; API Security Ch.1–2 openings/headings only, auth chapters unreadable [S37]; Hoffman Ch.2 truncated preview [S38]; Tangled Web Ch.11 ~2 paragraphs [S39]) and 5 strong readable items (Auth0 Survival Guide excerpt [S40], Copenhagen MFA full [S41], Parecki excerpt [S42], Auth0 rotation full [S43], Okta MFA whitepaper excerpt [S44]). **Honest headline:** no candidate book yielded a full free auth chapter. **Failures/discards:** Wiley-VCH Alice and Bob page returned a maintenance notice; Survival Guide continuation + DDIA preview opens failed HTTP 429, not retried; Solving Identity Management was TOC/description only (discarded for claims); JWT Handbook only via unofficial mirror (not used); form-gated Auth0 guides TOC-only (discarded); non-publisher full-text copies of Hoffman (edotech.org) and Tangled Web (archive.org) deliberately not opened/used.

**Cluster F — Topics sweep (22:59:46–23:00:34 PKT).** Searches: passkeys adoption/recovery (incl. site:fidoalliance.org, NCSC), HIBP k-anonymity, SAML vs OIDC/SCIM, impersonation safety, JWT key rotation/JWKS, OWASP bot/credential stuffing, SPIFFE/mTLS, audit logging, refresh rotation/revocation, WorkOS SCIM deprovisioning, secret-leak IR playbook, session vs JWT vs opaque, M2M client credentials. Opened 13 pages, all succeeded; kept 12 [S45]–[S55] plus Auth0 rotation (duplicate of [S43], counted once in the report). Discarded: SEO/secondary blogs snippet-only; a secret-leak IR playbook read in full but dropped for count (core point noted in report §4); NCSC passkey pages not returned directly, so recovery findings rest on a secondary synthesis [S46], flagged.

### 2026-12-11 22:59–23:06 PKT — Step 3: code spot-verification (coordinator)

While clusters ran, the coordinator spot-verified the brief's AUTH claims and all 10 known gaps against code on `main` @ `2fb9638` (branch `docs/auth-research`, same tree). Detail in §5. Result: all 10 gaps confirmed, no disagreement with the brief found in spot checks. The committed dev/test TOTP key value was not read or printed (grep output redacted).

### 2026-12-11 23:05–23:06 PKT — Step 4: merge and write report

Cluster results merged and deduplicated (Auth0 Refresh Token Rotation appeared in three clusters; counted once as [S43]). Final source log: 66 sources [S1]–[S66], of which 11 snippet-only (429) and 4 weak book previews — both labelled in the report. Ten strategies selected (§6 trail). Report written with the task's exact 9 sections; this work log completed with the exact 10 sections. Only the two deliverable `.md` files were created in the repo; no code/config/test/migration files touched (git status evidence in §8).

## 4. Rejected and failed items

- **HTTP 429 rate limits (browser.open / yt-dlp subtitles):** OWASP Password Storage + Forgot Password cheat sheets, OAuth 2.1 draft page, FIDO WebAuthn L3 announcement, Slack ×2, Shopify Identity, Uber ABAC, OpenFGA Concepts, Google passkeys, Auth0 Survival Guide continuation, DDIA preview, and 4 YouTube caption fetches. None retried per instruction; affected sources downgraded to snippet-only or dropped, and marked as such in the report.
- **Books with no readable auth text:** *Solving Identity Management in Modern Applications* (TOC only), *Alice and Bob Learn Application Security* (publisher maintenance page; preview unavailable), *Designing Data-Intensive Applications* (no auth-adjacent preview; open failed), *The JWT Handbook* (official copy gated; unofficial mirror refused), Auth0 Bertocci guide (form-gated, TOC only).
- **Unauthorised copies refused:** full-text Hoffman PDF on a non-publisher site and Tangled Web on archive.org were not opened/used.
- **Weak/marketing:** PropelAuth docs landing (index only), Frontegg/PropelAuth/Clerk marketing comparisons, Clerk multi-tenancy marketing page, vendor self-rankings.
- **Empty/weak searches:** `site:docs.frontegg.com` (no results); AWS IAM/STS/SigV4 (no strong primary source surfaced); Google BeyondCorp (older papers/mirrors/secondary only — gap noted); NCSC passkey pages not returned directly.
- **Garbled transcript:** DjangoCon pentester-talk captions downloaded but unusable; discarded.
- **Safety-check failure:** one standards-cluster search result failed a safety check and was not used for next steps.
- **Read but dropped for count:** secret-leak incident-response playbook (dev.to) — core point retained in report §4, not in source log.
- **Tooling failures:** yt-dlp not on PATH (located in workspace video-tools); first yt-dlp pass wrote no captions due to simulate mode (fixed and re-run).

## 5. Code verification log

HEAD used for all verification: `2fb9638bcdd7fc73dac185f57702517f08e3b4dc` (`main`, Merge PR #85), confirmed identical to remote `main` via GitHub `list_commits` at 22:59 PKT. Local branch `docs/auth-research` created from it; tree identical to `main` for verification. Spot-checks (grep/sed reads), 22:59–23:06 PKT:

| File opened | What was checked | Matched brief? |
|---|---|---|
| `backend/apps/accounts/auth_service.py` | `MANDATORY_TOTP_ROLES` at :59 includes pathologist; login session creation ~165–188 with D1/D2 dismissible-notice comment, no onboarding derivation | Yes — gaps 1, 8 confirmed |
| `backend/apps/accounts/authentication.py` | Per-request TOTP gate ~134–152 is `{Role.OWNER, Role.MANAGER}` only | Yes — gap 1 confirmed |
| `frontend/src/features/auth/authService.ts` | Logout at :110–115 sends credentials only, no Authorization header | Yes — gap 2 confirmed |
| `backend/apps/platform/provisioning.py` | Activation URL `https://<domain>/activate#<token>` at :820 | Yes — gap 3 (with App.tsx check) |
| `frontend/src/App.tsx` | No `/activate` route match; challenge token placed in URL query at :171–173 | Yes — gaps 3, 9 confirmed |
| `backend/apps/platform/views_users.py` | `PlatformUserInvitation` row usage | Yes — gap 4 confirmed |
| `backend/apps/platform/auth_views.py` | Reset-token delivery comment at :391 (Phase 2) | Yes — gap 4 confirmed |
| `backend/apps/accounts/staff_service.py` | `reset_totp` at :788 clears secret/backup codes, docstring says re-enrolment optional, no session revocation seen | Yes — gap 5 confirmed |
| `backend/apps/accounts/views_auth.py` | `StaffTotpResetView` class at :791 (no route found); `challenge_token` in response body at :213 | Yes — gaps 5, 9 confirmed |
| `backend/apps/accounts/models.py` | Role enum :10–15 (owner/manager/reception/technician/pathologist); `assigned_branch_ids` at :98 | Yes — roles + gap 6 |
| `backend/apps/branches/scoping.py` | `effective_branch_ids` at :40, used by multiple modules | Yes — gap 6 confirmed |
| `backend/apps/core/authorization.py` | `ROLE_POLICY` at :41; deny-by-default note :282; `day-close` POST = ADMIN at :97 | Yes — gap 7 backend half |
| `frontend/src/features/auth/access.ts` | Day-close nav `/billing/day-close` :98; manager pick includes `/billing` (matches no item); manager `ALLOWED_PREFIXES` omit `/billing` | Yes — gap 7 frontend half |
| `backend/config/settings/base.py` | Committed Fernet key treated-compromised comment :48–49 (value not read/printed); `AUTH_COOKIE_NAME = "refresh_token"` :318 | Yes — gap 10 + cookie name |

**Disagreements with the brief: none found** in these spot checks. This was spot-verification of the brief's claims and the 10 gaps, not a full code audit; files not listed were not opened in this task.

## 6. Strategy selection trail

Candidates came from cluster syntheses. Selected 10, each with multiple independent sources: (1) central identity + logical organizations [S13][S17][S19][S21][S31]; (2) physical schema/realm isolation [S18] + LabFlow itself; (3) hybrid JWT + rotating refresh/reuse detection [S14][S16][S43][S54]; (4) BFF/token-handler [S56][S4]; (5) passkeys/WebAuthn + step-up [S1][S15][S44][S45]; (6) centralized policy engine deny-by-default [S28][S32][S62]; (7) ReBAC/Zanzibar [S24][S33][S35][S60]; (8) enterprise federation SSO+SCIM [S10][S21][S23][S49][S50]; (9) layered credential defense + anomaly response [S26][S29][S30][S47][S48]; (10) scoped integration/service credentials [S25][S27][S53].
Dropped as standalone strategies (folded in or insufficiently sourced): pure opaque-session-only (covered in §4 trade-offs [S54]); BeyondCorp/zero-trust (no strong primary source obtained — §4); SPIFFE/workload identity as its own strategy (folded into 10 [S53]); Clerk/WorkOS/Stytch as separate strategies (same org model as 1); book-derived strategies (previews too weak to anchor a strategy — used as supporting evidence only).

## 7. Claim audit

| Claim | Source / evidence | Status |
|---|---|---|
| LabFlow token lifetimes stricter than Auth0/Okta defaults | [S14] 30-day default, [S16] unlimited/7-day-inactivity; LabFlow 15-min/7-day per brief §2.4 + cookie name verified in code | Source-backed + verified fact |
| Schema isolation stronger than logical org-claim isolation | [S13][S19] org model; [S18] realm isolation | Source-backed; "stronger" is inference |
| All 10 known gaps confirmed at HEAD 2fb9638 | §5 code checks with file:line | Verified fact (spot-check scope) |
| Refresh family revocation on reuse is production norm | [S14][S16][S43] | Source-backed |
| TOTP is low-assurance, not phishing-resistant | [S44] vendor whitepaper; [S1] AAL definitions | Source-backed (vendor authorship noted) |
| Passkey adoption figures (~1/3 enrolment, speed/success gains) | [S45] FIDO/Liminal, self-reported member data | Source-backed with advocate caveat |
| Hybrid JWT+rotating refresh is the 2026 B2B default | [S54] single architecture guide | Source-backed (single source; treat as guidance, not census) |
| Slack anomaly response cuts response to minutes | [S30] snippet only | Source-backed, snippet-grade |
| Shopify central-identity lesson | [S31] snippet only | Source-backed, snippet-grade |
| ReBAC/BFF/central-identity timing for LabFlow | [S24][S56][S31] + LabFlow scale | Inference |
| SSO/SCIM not a small-lab v1 need | [S21][S49][S50] enterprise framing + LabFlow segment | Inference |
| Book contents beyond previews read | — | Unverified; no claims made |
| Production env/edge/key-management state | — | Unverified; listed in report §8 |

## 8. Git and CI record

- 2026-12-11 22:59 PKT: local branch `docs/auth-research` created from `main` @ `2fb9638bcdd7fc73dac185f57702517f08e3b4dc`; work log file created first.
- 2026-12-11 ~23:07 PKT: remote branch `docs/auth-research` confirmed absent (`list_commits` 404), then created from `main` via GitHub connector `create_branch` (user-approved write); branch head `2fb9638`. Selected paths confirmed absent remotely (`get_file_contents` not-found).
- 2026-12-11 ~23:08–23:10 PKT: pushed only the two deliverable files via `github push-files` with an explicit NUL-delimited manifest containing exactly `docs/research/AUTH_PRODUCTION_RESEARCH.md` and `docs/research/AUTH_RESEARCH_WORKLOG.md` (user-approved write). Confirmed commit `c1ce63f230de40442f082fa2942f3165c82efea9`; snapshot sync record written adjacent to the clone. No code/config/test/migration files in the push.
- 2026-12-11 ~23:10 PKT: PR opened — https://github.com/kamrandebugging/LabFlow/pull/87 (base `main`, head `docs/auth-research`). PR file list read back: only the two `.md` files added. Not merged.
- CI on PR #87 head `c1ce63f`: all 10 check runs completed **success** by 23:24 PKT — Lint & Format, Type Checks, Unit & Integration Tests (1/5–5/5), Secrets Scan, Dependency Vulnerability Scan, Container & Artifact Build. No failures.
- This §8 update itself is pushed as a follow-up docs-only commit on the same branch, which re-triggers CI; the rerun result is reported in the final task message (the all-green result above is for head `c1ce63f`).
- No push to `main` at any point; no merge performed.

## 9. Limitations and honesty statement

- 11 of 66 sources are snippet-only (HTTP 429); 4 book sources are weak previews. Claims resting on them are marked; they should be re-read before implementation.
- YouTube consumption was caption-transcript sampling, not watching and not full reads; auto-caption accuracy unverified. Kamran asked for lots of videos and books: 11 videos were transcript-sampled and 4 more failed caption fetch; books yielded previews/excerpts only, no full free auth chapter — the report says so plainly.
- Code verification was targeted spot-checks of brief claims/gaps at one HEAD, not a full audit; production environment, edge/CDN, Redis topology and key management were not verified.
- Several vendor sources are marketing-adjacent (Auth0/Okta/WorkOS/Clerk/Stytch docs and whitepapers); vendor authorship is noted where it matters (e.g. Okta MFA guide).
- Dates on living docs/cheat sheets are "no date shown" rather than guessed; a few page dates are in the future relative to real-world calendars because the workspace clock is Dec 2026 — reported as shown on the pages.
- Weakest part of the report: big-tech practices beyond the five opened sources rest on snippets, and book-depth is framing-grade only.

## 10. Effort summary

- Sources logged: 66 (12 standards, 11 vendor, 12 big-tech, 9 books/guides, 11 topics, 11 YouTube), deduplicated from ~68 cluster returns; plus discarded/inaccessible items in §4.
- LabFlow files inspected: 14 (listed in §5) at HEAD `2fb9638`.
- Phases: (1) verify main + branch + work log; (2) six parallel research clusters (~22:59–23:05 PKT); (3) code spot-verification in parallel; (4) merge/dedupe, strategy selection, report + work log writing; (5) push/PR/CI (see §8).
