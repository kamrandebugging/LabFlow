> Converted from `docs/LabFlow Doc 07_ Frontend Architecture.html` (LabFlow repo, `main`) on 2026-12-03.
> Inline SVG diagrams in the original are shown as their text labels —
> see the original HTML file for the visual diagram.

# LabFlow — Doc 07: Frontend Architecture

Doc 07 of 10 · v1.1 · 2026-10-20 · Depends on Doc 01 v2.2, Doc 02 v1.3, Doc 03 v1.3 · Doc 04 v1.1, Doc 05 v1.0, Doc 06 v1.0

The React 18 + TypeScript + Vite single-page app: the app shell, auth flow, tenant and role gates, the data layer, every screen and what it calls, i18n and RTL, formatting, barcode label printing, PDF access, SPA notifications, and the Playwright test plan.
Audience: the developer building LabFlow v1. Stack comes from Doc 01, the schema from Doc 02, module behaviour and API contracts from Docs 03–06 — none is re-decided here.

**Changes in v1.1 (2026-10-20).** §6.4: read-only mode is now known at cold load from the `tenant-status` `mode` field (A-24, Proposed); the lazy `403` path remains as the mid-session backstop. §17 gains A-24; §1.4 records it as gap 4. §6.2: the cancellation/expiry sentence corrected to match Doc 04 §11.2 — read-only mode at once, not suspension. §3.1: dark-mode tokens enumerated in a second table. §8.4: the approval note requirement now names the NULL-flag case explicitly (RS-7, RS-10). Nothing else changed; no decision re-opened.

## 1. Purpose, scope, inputs, consistency check

### 1.1 Purpose

Docs 01–06 fixed everything behind the API. This document fixes everything in front of it: the single-page application (SPA) that lab staff use all day, and the one public page a patient ever sees.

After reading it, a developer should be able to build the SPA without inventing rules: what screens exist, what each screen shows and calls, what state each screen holds, how auth flows, how English and Urdu (RTL) work, how errors surface, how labels print, and how PDFs open. Anything this document needs that Docs 01–06 do not have is marked **Proposed** and listed in §17.

**The SPA is a display surface, not a second brain.** Every rule — money, state transitions, permissions, share percentages — is decided and enforced by the API. The SPA renders what the API returns, sends what the staff member did, and explains what the API answered. Where the SPA and the API disagree, the API is right and the SPA has a bug.

### 1.2 Scope

| In scope here | Owned elsewhere |
| --- | --- |
| App shell, route tree, route guards (§4) | API contracts and endpoint behaviour (Doc 03 §6, Doc 04 §15, Doc 05 §10, Doc 06 §10) |
| Auth flow in the browser: token in memory, refresh, logout (§5) | Auth design, token policy, threat model (Doc 08; Doc 03 §6.1 defers the mechanism there) |
| Tenant and role gates as the user sees them (§6) | Tenant lifecycle and subscription states (Doc 04 §4, §11) |
| Data layer: TanStack Query, Zod, forms, error mapping (§7) | Tables, columns, status values (Doc 02) |
| Screen inventory (§8), i18n/RTL (§9), formatting (§10) | Business rules behind every screen (Docs 03–05) |
| Barcode rendering choice and label print layout (§11) | Label data and its rules — SM-4 (Doc 03 §5.4, §6.5) |
| How PDFs open in the browser (§12) | PDF content and layout (Doc 03 §9, Doc 05 §8); generation (Doc 03 §5.6, Doc 05 §7) |
| The meaning of “SPA notification”: toast + badge (§13) | Email and WhatsApp delivery (Doc 06); the drafts-ready ruling (Doc 06 §1.4) |
| Playwright E2E test plan (§15) | Coding standards and CI shape (Doc 09); launch and capacity (Doc 10) |

### 1.3 Inputs

**Doc 01 — Architecture Overview v2.2.** §6 (confirmed stack: React 18, TypeScript, Vite; TanStack Query for server state, Zustand for UI state only; React Hook Form + Zod; Tailwind CSS + shadcn/ui; i18next with English + Urdu RTL); §15 (build output served by Caddy as static files; SPA and API share one origin in production — no CORS); §16 (Playwright for E2E); ADR-005 (JWT access token in memory only; refresh token an httpOnly, Secure, SameSite=Lax cookie scoped to `/api/v1/auth/`; on `401` with `code = token_expired`, call `POST /api/v1/auth/refresh` and retry the original request once); §14 (access token 15 minutes, rotating refresh cookie 7 days; TOTP 2FA required for Owner, Manager, Pathologist, Super Admin; the public verify endpoint returns nothing sensitive); §12 Flow A (label printing), Flow B (report delivery), Flow C (settlement delivery); goal G6 (patient reaches the PDF in ≤ 2 clicks).

**Doc 02 — Database Schema v1.3.** The only source of truth for tables, columns and status values. §9 (ID formats: MRN is `MRN-{branch_code:3}-{seq:06d}`; accession IDs are per-tenant sequences; report link TTL 7 days). Every status value the UI shows is a Doc 02 value, checked in §1.4.

**Doc 03 — Core Lab Modules v1.3.** §4.1 (role codes O, M, R, T, P), §4.3 (permission matrix by endpoint group), §5.4 SM-4 (labels printed from stored data; no free-text label endpoint), §6.1 (API conventions: money is a Decimal string such as `"1250.00"`; times ISO 8601 with `+05:00`; dates `YYYY-MM-DD`; errors are `application/problem+json` with a machine-stable `code` — clients branch on `code`, never on `detail`; `If-Match` versioning with `409 version_conflict`; cursor pagination), §6.2–§6.8 (endpoint groups, the worklist, patient report access), §8.2 (age and reference ranges), §8.5 (critical notification record), §8.6 (delta check), §11 (the exceptions list: critical results unrecorded after 30 minutes; transfers open over 24 hours).

**Doc 04 — Multi-Branch and Tenancy v1.1.** §6.1 (tenant resolved from the host; the SPA sends no tenant header, query param or path segment — `window.location.hostname` is the only tenant selector on the client), §6.3 (`GET /api/v1/tenant-status` returns `{slug, name, status}`, unauthenticated, the only tenant-host endpoint usable pre-auth), §10.2 (settings registry, incl. `report_default_language` and `report_link_validity_days`), §11.2 (read-only mode: all GETs work, writes return `403 subscription_read_only`, with patient report access and the Owner export exempt), §15 (platform and tenant endpoint lists).

**Doc 05 — Revenue-Share Module v1.0.** §4 (roles: Owner everything; Manager read-only settlements and statement download; Receptionist, Technician, Pathologist no access), §10 (partner, ledger and settlement endpoints; settlement actions require `If-Match`), §13 (OQ-31 resolved: Manager refunds alone up to `refund_owner_approval_threshold_pkr`, default 5000, above it Owner only with `403 owner_approval_required`; OQ-36 resolved: settlement generation continues in read-only mode, approval, delivery and mark-paid pause).

**Doc 06 — Automation Layer (n8n) v1.0.** §9 (delivery outcomes; the `hard_bounce:` prefix in `last_error` plus `next_attempt_at = NULL` marks a hard bounce), §1.4 (drafts-ready is an in-SPA item only — no event, no template key, no email), §14 (OQ-28 resolved: no automated critical-result reminder; the in-SPA exceptions list is the mechanism; OQ-42 resolved: statement PDFs travel base64 in the payload — the SPA is not involved), §10 (the n8n callback endpoints — the SPA never calls them).

### 1.4 Consistency check against Docs 01, 02, 03, 04, 05 and 06

Result: PASS. No conflict with Docs 01–06.

Every screen in §8 was checked against the endpoint lists of Doc 03 §6, Doc 04 §15 and Doc 05 §10. Every status value the UI shows was checked against Doc 02. The ground-truth values are:

| Field (Doc 02) | Values the UI may show |
| --- | --- |
| `sample.status` | `collected | received | in_process | ready | rejected | cancelled` |
| `sample_transfer.status` | `open | received | cancelled | lost` (application-enforced, Doc 02 v1.3 §5.5) |
| `result.status` | `entered | approved | rejected | amended | withdrawn` |
| `result.flag` | `low | high | critical`, or NULL (no auto flag) |
| `invoice.status` | `unpaid | partial | paid | refunded | cancelled` (derived, Doc 03 BL-6) |
| `report.status` | `draft | final | amended | void` |
| `report_delivery.status` | `PENDING | SENT | FAILED | BOUNCED | OPENED` |
| `settlement.status` | `DRAFT | APPROVED | SENT | PAID | CANCELLED` |
| `tenant.status` (public schema) | `provisioning | active | suspended | deleted` |
| `subscription.status` (public schema) | `active | past_due | cancelled | expired` — the SPA sees its effect (`subscription_read_only`), not the row |

Four gaps found. All four are small. All four are listed as Proposed amendments in §17, with interim behaviour stated there. None blocks the design of any other screen.

| # | Gap | Amendment |
| --- | --- | --- |
| 1 | Only one auth route is defined in Docs 01–06: `POST /api/v1/auth/refresh` (Doc 01 ADR-005). The login, logout and TOTP verify routes are not specified anywhere; Doc 03 §6.1 defers the auth mechanism to Doc 08, and Doc 04 §1.2 assigns auth design to Doc 08. | A-21 (Proposed): the three routes, in the existing `/api/v1/auth/` namespace, with the shapes §5 states |
| 2 | Doc 04 §15.2 defines `GET / PUT /api/v1/staff/{id}/branches` but no staff list endpoint. The staff screen (§8) needs a roster to assign branches to. | A-22 (Proposed): `GET /api/v1/staff` (list) |
| 3 | The critical half of the exceptions list (§8, §14 workflow 8) cannot be composed from existing endpoints. `GET /api/v1/worklist` lists work with no approved result — not approved critical results with no notification record. `GET /api/v1/transfers/exceptions` covers transfers only. No endpoint returns the Doc 03 §11 patient-safety exception list. | A-23 (Proposed): `GET /api/v1/exceptions/critical-results` (read-only) |
| 4 | Doc 04 §6.3 defines `tenant-status` as `{slug, name, status}`. Nothing tells the SPA at cold load whether the tenant is read-only, so an Owner signing in to a past-due lab sees a fully functional-looking app until the first write fails with `403 subscription_read_only` (§6.4). | A-24 (Proposed): `tenant-status` gains `mode: "full" | "read_only"` |

Three things that look like gaps and are not.

**Drafts-ready needs no endpoint.** The settlements nav badge is a count of `GET /api/v1/settlements?status=DRAFT` — a call the SPA already makes for the settlements list (Doc 05 §10). No notification row, no email, no new call (Doc 06 §1.4; §13).

**The exceptions screen needs no composite endpoint.** It composes existing queries — transfers from `GET /api/v1/transfers/exceptions` (Doc 04 §15.2), drafts from the settlements list, pending counts from the worklist — plus the one list that cannot be composed (gap 3). A single composite endpoint would hide four different staleness and permission profiles behind one response. §17 records this as considered and rejected, apart from A-23.

**The label has an endpoint, and it is not a text endpoint.** `GET /api/v1/samples/{id}/label` (Doc 03 §6.5) returns stored label data — accession ID, patient name, MRN, date of birth, `collected_at`, collector name, symbology `code128`. The SPA renders the barcode from that data (§11). What does not exist, and is not proposed, is a free-text label endpoint: nobody can type a label into existence (SM-4).

### 1.5 Assumptions

**AS-1.** One SPA build serves every host. On a tenant host it runs in tenant mode; on the apex host `labflow.app` it runs in platform mode (§4.4). The build is identical; the host decides.

**AS-2.** Staff work on desktop browsers at branch counters and benches. The layout targets desktop first and must not break at narrow widths, but there is no tablet-specific or phone-specific design in v1 (§18).

**AS-3.** Every staff browser can reach the API on the same origin. There is no offline-first requirement in v1 (Doc 01 §5's patchy-connectivity case is handled by R3, §16).

**AS-4.** The lab's printers are ordinary office printers plus label printers driven by the browser's print dialog. There is no print server (§18).

**AS-5.** Sentry is wired into the SPA build the same way Doc 01 §14 wires it into the API: patient fields are stripped before an error leaves the browser.

## 2. Research findings

Each finding states what was found, the source, and what it changes here. One finding could not be sourced in this pass and is marked Unverified.

| # | Finding | Effect here |
| --- | --- | --- |
| F-1 | **TanStack Query's defaults are aggressive, and two of them are wrong for a lab.** Out of the box: cached data is stale immediately (`staleTime` 0), stale queries refetch on mount, window focus and reconnect; inactive queries are garbage-collected after 5 minutes (`gcTime`); failed queries retry 3 times with exponential backoff before the UI sees an error. Source: TanStack Query docs — *Important Defaults* ([tanstack.com/query — Important Defaults](https://tanstack.com/query/latest/docs/framework/vue/guides/important-defaults); the React guide states the same defaults). | §7 sets explicit values instead of inheriting silently: a non-zero `staleTime` per resource class, and a retry function that never retries a 4xx — retrying a `403` or a `409` three times only delays the explanation the user needs. Mutations never retry (§7.1, R3). |
| F-2 | **JsBarcode is a small, dependency-free Code128 renderer under the MIT licence.** It renders to SVG, canvas or `img`, supports CODE128 with automatic mode switching, has no browser dependencies, and the CODE128-only build is about 6.2 kB gzipped. It is a plain imperative library — call it with a DOM node and a value — so it works inside React 18 from a `useEffect` / ref with no wrapper package to go stale. Sources: JsBarcode project documentation (lindell/JsBarcode) and package records — [socket.dev — jsbarcode](https://socket.dev/npm/package/jsbarcode/overview/3.7.0). | R1 (§16): JsBarcode renders every label, into an `<svg>` element, so the printed barcode is vector-sharp at any printer resolution (§11). |
| F-3 | **bwip-js is the heavier, broader alternative — also MIT.** It is a port of Barcode Writer in Pure PostScript, supports 100+ symbologies, and ships browser, Node and React Native builds. The breadth is real and, for LabFlow, useless: v1 prints exactly one symbology. Sources: bwip-js project documentation — [bwip-js licence (MIT)](https://deepwiki.com/metafloor/bwip-js/7.3-license), [bwip-js overview](https://deepwiki.com/metafloor/bwip-js). | Considered and rejected in R1. If a future symbology (for example a 2D code on labels) is ever required, bwip-js is the named upgrade path — a swap inside one component (§11), not a redesign. |
| F-4 | **i18next knows each language's direction; the app must apply it at the root.** `i18n.dir()` returns `"rtl"` or `"ltr"` for the current language, and the standard pattern is to set `dir` and `lang` on the `<html>` element on `languageChanged`, letting CSS logical properties flip the layout. Sources: i18next / react-i18next practice as documented in the i18n frontend guideline — [memo.d.foundation — I18n frontend guideline](https://memo.d.foundation/research/topics/frontend/i18n-frontend-guideline/). | §9: Urdu sets `dir="rtl"` at `<html>`; all spacing uses Tailwind logical utilities (`ms-`, `me-`, `ps-`, `pe-`, `start-`, `end-`), never `margin-left` and friends. |
| F-5 | **shadcn/ui is not a component library; it is components you copy in and own.** The components are built on Radix UI primitives (keyboard navigation, focus management, ARIA) styled with Tailwind, added per-component by CLI, MIT-licensed, and thereafter maintained as the project's own code. Sources: shadcn/ui project documentation, summarised at [ssojet.com — What is shadcn/ui?](https://ssojet.com/blog/what-is-shadcn-ui) | §16 lists the exact v1 component set. Because the code is owned, the design tokens in §3.1 are applied inside the components, and no component is imported that v1 does not use. |
| F-6 | **Playwright runs one suite across browser engines through projects.** A `projects` array in the config runs the same tests on Chromium, Firefox and WebKit (and emulated devices). Doc 01 §16 already requires Playwright; this confirms the cross-browser shape costs no second framework. Source: Playwright documentation — *Projects*, via [docs4dev — Playwright test projects](https://www.docs4dev.com/docs/en/playwright/latest/test-projects.html). | §15: the FE suite runs on Chromium in CI for every change, and on Chromium + Firefox + WebKit nightly. Print and PDF flows (FE-02, FE-07) are Chromium-first because print behaviour differs most by engine. |
| F-7 | **WCAG 2.2 sets the two colour rules this document already needs.** Criterion 1.4.1 (Level A): colour must not be the only visual means of conveying information. Criterion 1.4.3 (Level AA): normal text needs a contrast ratio of at least 4.5:1. Source: WCAG 2.2, summarised at [getwcag.com — WCAG 2.2 contrast requirements](https://getwcag.com/en/contrast-checker). | §3.1 hard rule 2 (every status pairs colour with a letter or word) is 1.4.1 applied. §16 adopts a WCAG AA baseline for form labels, focus visibility and contrast, and defers the full audit (OQ-50). |
| F-8 | **React 18 Suspense is not needed for data in v1 — Unverified.** This pass did not re-verify the current react.dev guidance on Suspense for data fetching. The decision here does not depend on it: TanStack Query exposes loading state per query, and §7 renders skeletons from that state. `React.lazy` is used for route-level code splitting only, with a skeleton fallback. | No data-fetching Suspense in v1 (§18). If Doc 09's standards work wants Suspense boundaries later, they wrap routes, not queries. |

## 3. Design principles

Doc 03's principles P-1 to P-10 govern the lab modules, and P-1 (patient safety first) still outranks everything here. These govern the frontend.

| # | Principle | What it means here |
| --- | --- | --- |
| FP-1 | **The API is the source of truth.** | The SPA never derives a status, a total, or a permission. If the API did not say it, the screen does not show it. Derived-looking numbers on dashboards are counts of rows the API returned, labelled as such. |
| FP-2 | **The access token lives in memory only.** | Never `localStorage`, never `sessionStorage`, never a JavaScript-readable cookie (Doc 01 ADR-005). A page reload loses the token; the refresh cookie silently restores the session (§5). That trade is deliberate: a reloaded tab costs one refresh call, a stolen stored token costs a tenant. |
| FP-3 | **No patient data in browser storage. Ever.** | No patient, sample, result, invoice or partner data is written to `localStorage`, `sessionStorage` or IndexedDB — not as a cache, not as a draft, not “temporarily”. The TanStack Query cache lives in memory and dies with the tab. The only values persisted are UI preferences with no patient content: language and theme (§9). |
| FP-4 | **Branch on `code`, never on text.** | Every error decision in the SPA reads the problem+json `code` field (Doc 03 §6.1). `detail` is for humans and may be shown; it is never parsed, matched or translated by the client. |
| FP-5 | **Money is display-only text.** | Money arrives as a string and is shown as that string. The SPA does no money arithmetic — no sums, no balances, no “remaining” figures computed in the browser (R2, §16). If a screen needs a total, the API already sent it. |
| FP-6 | **Hidden by role, enforced by the API.** | Buttons and nav items a role may not use are not rendered. That is a usability rule, not a security rule: the API re-checks every call and answers `403` regardless (§6, §15). |
| FP-7 | **The host is the tenant.** | The SPA reads `window.location.hostname` once at startup and never sends a tenant identifier anywhere (Doc 04 §6.1). There is no tenant switcher. A staff member who works at two labs opens two hosts. |
| FP-8 | **Skeletons, not spinners.** | Lists and detail screens render skeleton shapes while loading, so the page does not jump when data lands. A spinner appears only inside a button whose mutation is in flight. |
| FP-9 | **No silent failure.** | Every failed call ends in one of the §7.4 surfaces: inline field error, toast, modal, banner, or the screen boundary. A button that does nothing on failure is a defect (§15). |
| FP-10 | **The SPA talks to the API, and only the API.** | The SPA never calls n8n, never calls the Doc 06 §10 callback endpoints, never calls storage directly. PDFs open through API redirects (§12). Delivery state is read from API responses, never from the automation layer. |

### 3.1 Design tokens — colors

The app has its own palette. It is not the palette of these HTML documents: Docs 01–06 use a forced-dark amber scheme for reading; the app scheme below is what staff and patients see. Light is the default; dark is an OS-following variant using the same token names, enumerated in the second table below. Tokens are Tailwind names so the palette is code, not a picture of code.

| Token | Value | Used for |
| --- | --- | --- |
| Primary | teal-600 `#0d9488` (hover teal-700 `#0f766e`) | Primary call-to-action buttons, links, active nav, focus rings |
| Accent | `#e8a33d` (the docs' amber, continued) | Reference-range highlights and review badges only. **Never** primary CTAs. **Never** money. |
| Neutrals | slate 50–900 | Backgrounds, borders, text. Body text slate-900 on white; muted text slate-600 (see rule 3) |
| Success | green-600 | Confirmations, completed states — always with a word |
| Warning | orange-600 | Needs attention, soft failures |
| Danger | red-600 | Errors, destructive actions, critical flags |
| Info | blue-600 | Informational states, sent deliveries |

**Dark variant.** Same token names; only the values change. Surfaces move to the dark end of the slate scale, status colours step one shade brighter (the 500 step) so they keep contrast on dark backgrounds, and the critical flag's pale background becomes the darkest red. Every rule below the light table — flags pair colour with a letter, delivery states render their word, money is never green or red — applies unchanged.

| Token | Dark value | Used for |
| --- | --- | --- |
| Primary | teal-500 `#14b8a6` (hover teal-400 `#2dd4bf`) | Primary call-to-action buttons, links, active nav, focus rings |
| Accent | `#e8a33d` (unchanged) | Reference-range highlights and review badges only. **Never** primary CTAs. **Never** money. |
| Neutrals | slate-900 page background · slate-800 surfaces · slate-700 borders · slate-100 body text · slate-400 muted text | Backgrounds, borders, text. Urdu muted text steps one darker still, to slate-300 (rule 3) |
| Success | green-500 | Confirmations, completed states — always with a word |
| Warning | orange-500 | Needs attention, soft failures |
| Danger | red-500 | Errors, destructive actions, critical flags |
| Info | blue-500 | Informational states, sent deliveries |
| Result flags | Low blue-500, letter `L` · High orange-500, letter `H` · Critical red-500 bold on red-950, word `CRITICAL` | Same letters and words as light; normal stays plain text; a NULL flag still shows “no auto flag” |
| Delivery states | `PENDING` slate-400 · `SENT` blue-500 · `FAILED` orange-500 · `BOUNCED` red-500 · `OPENED` green-500 | The word always renders next to the colour |
| Money | slate-100 text on slate-800 | Rule 1 unchanged: never green, never red |

**Result flags** (Doc 02 `result.flag`). Normal: plain text, no colour. Low: blue-600, letter `L`. High: orange-600, letter `H`. Critical: red-600 bold on a red-50 background, word `CRITICAL`. A NULL flag shows the text “no auto flag” (Doc 03 RS-10).

**Delivery states** (Doc 02 `report_delivery.status`). `PENDING` slate-500 · `SENT` blue-600 · `FAILED` orange-600 · `BOUNCED` red-600 · `OPENED` green-600. The word always renders next to the colour (§13.1).

#### Three hard rules

1. **Money is never green or red.** In a lab app, green and red already mean “normal” and “critical” in staff minds. Money is black text on slate-50, always. A paid invoice is not “green money”; it is the word `paid` beside a black figure.
2. **Colour is never the only signal.** Every status pairs its colour with a letter or a word, per WCAG 1.4.1 (F-7). A flag is `H` in orange, never orange alone. A delivery state is its full word, never a coloured dot alone.
3. **Urdu uses the same palette, one step darker for muted text.** Small Urdu (Nastaliq) text at muted weights is hard to read in slate-500, so muted text on Urdu pages is slate-600. Nothing else changes. Latin digits and IDs stay LTR inside RTL blocks (§9, §10).

**Print surfaces are stricter than screens.** PDF documents (Doc 03 §9, Doc 05 §8) are print-safe: black on white, flags as the letters `L` / `H` / `CRITICAL`, one amber accent line under the header. Barcode labels (§11) are black on white only. The SPA does not restyle either document; it only opens and prints them.

## 4. The app shell and routing

### 4.1 The shell

Every authenticated screen renders inside one shell. The shell has four parts:

- **Header.** Lab name (from `tenant-status`, §6), the current branch context for branch-scoped roles, the language switcher (§9), and the user menu (name, role, logout).
- **Sidebar.** Role-filtered navigation (§6.3) with count badges (§13.2). Items a role may not see are not rendered (FP-6).
- **Main.** The routed screen. One screen, one scroll region.
- **Toast container.** Fixed at the bottom inline-end corner, above everything except modals (§13.1). Banners (offline, read-only) render at the top of main, below the header, and are not dismissible while their condition holds.

Public screens (§4.3) render without the shell: no sidebar, no header, no badges — a patient holding a report link must never see staff chrome.

### 4.2 Route tree

| Route | Screen | Guard |
| --- | --- | --- |
| `/login` | Login, then the TOTP step when required (§5) | Public; redirects to `/` when a session is already live |
| `/` | Home dashboard — content varies by role (§8.1) | Auth |
| `/patients`, `/patients/new`, `/patients/:id`, `/patients/:id/edit`, `/patients/:id/history` | Patient list, create, detail, edit, history | Auth + role (Doc 03 §4.3) |
| `/invoices`, `/invoices/new`, `/invoices/:id` | Invoice list, create, detail (payment and refund entry are panels on detail) | Auth + role |
| `/samples`, `/samples/new`, `/samples/:id`, `/samples/:id/label` | Sample list, create (collect), detail with event timeline, label print | Auth + role |
| `/worklist` | The bench worklist, FIFO (Doc 03 §6.6) | Auth + role |
| `/results/entry/:sampleId`, `/results/approvals`, `/results/:id`, `/results/:id/amend` | Batch result entry, approvals queue, result detail (approve, reject, withdraw, critical notification), amend | Auth + role |
| `/reports`, `/reports/:id` | Report list, report detail with deliveries | Auth + role |
| `/exceptions` | Exceptions list (§8.5, §13) | Auth + role per section |
| `/partners`, `/partners/:id`, `/partners/:id/rules`, `/partners/ledger`, `/partners/:id/dashboard` | Partners, partner detail, rules, share ledger, partner dashboard | Auth + Owner only (Doc 05 §4) |
| `/settlements`, `/settlements/:id` | Settlement list, settlement detail with line items | Auth + Owner, or Manager read-only |
| `/settings/tests`, `/settings/tests/:id`, `/settings/panels` | Catalog: tests, prices and reference ranges, panels | Auth + role (writes Owner; ranges also Pathologist) |
| `/settings/branches`, `/settings/staff`, `/settings/tenant`, `/settings/exports` | Branches, staff and branch assignment, tenant settings, owner export (Doc 04 §15.2) | Auth + Owner (staff roster read also Manager, own branches) |
| `/report-access/:token` | Patient report access (§12.2) | **Public** — no session, no shell |
| `/link-expired` | Link expired page (Doc 03 RP-9) | **Public** — no session, no shell |
| `/platform/tenants`, `/platform/tenants/:id` | Platform admin (apex host only, §4.4) | Auth + Super Admin |

### 4.3 Guards

**Tenant gate (runs first, once).** At startup the SPA reads `window.location.hostname` and calls `GET /api/v1/tenant-status` (§6.1). Until that call answers, the SPA shows a plain loading screen — never a login form for a tenant that may not exist. Provisioning and suspended states replace the whole app (§6.2).

**Auth gate.** Every non-public route requires a live session. On a cold load there is no token in memory (FP-2), so the gate first attempts one silent refresh (§5.3). If the refresh succeeds, the user lands where they asked. If it fails, the SPA redirects to `/login?returnTo=<path>`; after login it returns to that path. The public routes never trigger a refresh attempt and never redirect to login.

**Role gate.** Each route names its roles (§8). A signed-in user who opens a route their role excludes is redirected to `/` with a toast (“That screen is not part of your role”). The redirect is a courtesy; the API would answer `403` anyway (FP-6).

**Read-only gate.** When the tenant is in read-only mode (§6.4), write controls across the app are disabled in place. Routes still load; reads still work.

### 4.4 Platform mode (apex host)

On `labflow.app` the same build runs in platform mode for the Super Admin: tenant list and tenant detail, backed by `GET /api/v1/platform/tenants` and `GET /api/v1/platform/tenants/{id}` (Doc 04 §15.1). Platform mode has no patient data, no branch context and no settlements. Tenant-mode routes do not exist on the apex, and platform routes do not exist on a tenant host — matching the API, which answers them with `404` (Doc 04 §6.2). The Super Admin never impersonates a tenant user (Doc 04 §12); there is no “view as lab” in the SPA.

## 5. Auth flow

### 5.1 The login screen

One screen, two steps. Step 1: email and password. Step 2, **only when the account has already enrolled**: the shared Verify Code card accepts a six-digit TOTP or a single-use backup code. TOTP enrolment itself is **optional after registration and the first login** for every tenant role (Doc 08 §4.4); a missing enrolment never blocks the login or limits the session. The dashboard always lands, and the shell shows at most one dismissible warning per login: **“Change Your Password”** when the account is still on a temporary password (primary “Change Now”), then **“Enable 2FA on Your Account”** when TOTP is not enrolled (primary “Enable Now”); both offer “Remind me later” and never gate the app. The owner-only portal uses the same Verify Code card for its platform 2FA step.

The **Forgot password?** link opens a chooser. **“I’m the Lab Owner”** shows the LabFlow support contact card (email, WhatsApp, copy/chat, prefilled lab name and login email). **“I’m Staff”** submits a non-enumerating request that appears on the Owner/Manager dashboard; the public endpoint always answers `202 {"accepted": true}` and is rate limited to **3/hour per email** and **5/15 minutes per IP** (`429` + `Retry-After`). Nothing is sent by email from this screen, and a request is stored only when the tenant has a staff account with that email.

The screen shows the lab name from `tenant-status` so staff can see which lab they are signing in to. It shows no other tenant data. A failed login shows one message — “Email, password or code is not correct” — for every failure kind. The SPA never reveals which part failed.

**The routes are Proposed (A-21).** The SPA calls `POST /api/v1/auth/login` with `{email, password}`. The response is either a session (`{access, expires_in, user}`) or `{totp_required: true}`, in which case the SPA calls `POST /api/v1/auth/totp/verify` with the code and receives the session. Only the refresh route exists in Docs 01–06 today (§1.4, gap 1); Doc 08 owns the final auth contract and may rename these — the SPA's auth module is one file, so a rename is one edit.

### 5.2 Where the token lives

The access token (15 minutes, Doc 01 §14) lives in a Zustand store, in memory, in a module that is never persisted:

```
authStore = {
  accessToken: string | null,   // memory only — no persist middleware, ever
  user: { id, name, role, branch_ids } | null,
  setSession(access, user), clear()
}
```

The refresh token is never visible to the SPA at all: it is the httpOnly cookie the API set at login, scoped to `/api/v1/auth/` (ADR-005). The browser sends it only to auth endpoints, which is exactly the set of calls that need it.

Logout clears the store, clears the TanStack Query cache (it holds tenant data in memory; FP-3 means it must not outlive the session), and calls `POST /api/v1/auth/logout` (Proposed, A-21) so the API invalidates the refresh cookie server-side. Clearing only the client would leave a live cookie behind on a shared counter PC — the server call is the logout; the client clear is tidiness.

### 5.3 The interceptor: refresh and retry once

Every API call goes through one fetch wrapper. No screen calls `fetch` directly. The wrapper:

1. Attaches `Authorization: Bearer <accessToken>` when a token exists, and `If-Match` when the caller supplies one (§7.4).
2. On a `401` whose problem+json `code` is `token_expired`: starts — or joins — the single in-flight refresh: `POST /api/v1/auth/refresh` (the browser sends the cookie; the SPA sends no body). “Single-flight” means ten simultaneous `401`s cause one refresh call, not ten.
3. On refresh success: stores the new access token and retries the original request **once**, with its original body and headers. If the retry also returns `401`, the wrapper does not loop — it ends the session (step 4).
4. On refresh failure: clears the auth store and the query cache, and redirects to `/login?returnTo=<current path>`.
5. Any other `401` (no token, revoked token, wrong host) goes straight to step 4 without a refresh attempt. A `401` from the login or TOTP calls themselves is returned to the login form — the interceptor never intercepts auth endpoints.

§14 workflow 1 draws this dance in full.

### 5.4 Session expiry and unsaved work

Forms hold unsaved work; a session must not eat it. Two rules:

**Warn first, when the SPA can.** Navigation away from a dirty form — by link, by the logout button, by the browser back button — opens a confirm modal (“You have unsaved changes”). Logout is behind the same modal plus an explicit confirm (§8.1).

**Keep the draft in memory, when it cannot.** A hard session end (refresh failed) cannot ask permission. Before redirecting, the wrapper copies any dirty form's values into the same in-memory Zustand store — memory only, gone when the tab closes, never written to browser storage (FP-3). After the user signs in again and the `returnTo` route loads, the form restores its values and shows a notice: “Restored what you had typed. Nothing was saved.” Result-entry screens (§8.4) use the same mechanism; a half-typed batch of results is the most expensive thing to lose in a lab.

## 6. Tenant and role gates

### 6.1 What the SPA learns at startup

One call: `GET /api/v1/tenant-status` — the only tenant-host endpoint usable before auth (Doc 04 §6.3). It returns `{slug, name, status}` today. A-24 (Proposed, §17) adds one field — `mode: "full" | "read_only"` — so the SPA knows on cold load, before login, whether writes will be accepted (§6.4). Nothing else is returned. The SPA uses `name` in the header and on the login screen, and `status` to pick one of three whole-app states:

| Tenant status | SPA behaviour |
| --- | --- |
| `active` | The app runs. Login, then the role's home screen. |
| `provisioning` | A “setting up” page: the lab name and a plain explanation. Staff API calls answer `503 tenant_provisioning` (Doc 04 §4.2), so the SPA does not offer a login form. The page re-checks `tenant-status` every 30 seconds and moves on by itself when the tenant turns `active`. |
| `suspended` | A suspension notice with the platform contact (Doc 04 §4.2). Staff API calls answer `403 tenant_suspended` before auth, so there is no login form and no session work. Patient report links are unaffected — they do not pass through this gate (Doc 04 TP-8). |

A host that is not a tenant at all never reaches the SPA's API: Caddy and the ask endpoint answer first (Doc 04 §6.4). If `tenant-status` itself fails with a network error, the SPA shows the offline surface (§15), not a tenant error.

### 6.2 Subscription states the SPA can see

The SPA never reads the `subscription` row. It sees two effects. In grace (`past_due`, Doc 04 §11.1): full access with a banner telling the Owner the account is past due — the banner is Owner-only, because only the Owner can act on it. In read-only mode (§6.4 below): the `subscription_read_only` behaviour. Cancellation and expiry are platform actions the SPA only experiences as read-only mode or non-resolution.

### 6.3 Navigation and buttons per role

Roles are Doc 03 §4.1's: **O** Owner, **M** Branch Manager, **R** Receptionist, **T** Technician, **P** Pathologist. The matrix below is the union of Doc 03 §4.3, Doc 04 §15 and Doc 05 §4, expressed as navigation. Where the three disagree, the stricter cell wins — and §1.4 records that none did.

| Nav area | O | M | R | T | P |
| --- | --- | --- | --- | --- | --- |
| Patients | Full | Full | Full | Read | Read |
| Invoices & payments | Full | Full | Create, read, payments — no refunds | Read | Read |
| Samples | Full | Full | Collect, label, transfer | Receive, process, reject, transfer | Read |
| Worklist | Read | Read | — | Full | Full |
| Results: entry | Read | — | — | Enter | Enter |
| Results: approvals | Read | — | — | — | Approve, reject, amend, withdraw |
| Critical notifications | Read | Record | — | — | Record |
| Reports | Full incl. void | Read, regenerate, deliver | Read, deliver | Read | Full incl. void |
| Exceptions | Full | Full | — | — | Critical section |
| Partners & share ledger | Full | — | — | — | — |
| Partner names (“Referred by” on patients and invoices) — names only, Doc 05 RM-8 | Read | Read | — | — | — |
| Settlements | Full | Read + statement download | — | — | — |
| Catalog | Full | Read | Read (no prices) | Read (no prices) | Read; ranges create/update |
| Branches, staff, settings, export | Full | Roster of own branches, read | — | — | — |

Branch scope sits under every cell (Doc 03 BS-1 to BS-6, Doc 04 §8): a branch-scoped role sees only its `staff_branch` branches, and an out-of-scope record answers `404` from the API. The SPA does not grey out other branches' records — it never receives them. The one deliberate widening is patient search: exact phone or MRN search shows identifiers only (name, MRN, sex, year of birth) for out-of-branch matches, to stop duplicate registrations (BS-4; §14 workflow 2).

**Home screens differ by role** (§8.1): the Owner sees a business summary; the Manager a branch summary; the Receptionist the patient queue; the Technician the worklist; the Pathologist the approvals queue. Same route (`/`), five bodies.

### 6.4 Read-only mode in the SPA (the frontend half of Doc 04 §11.2)

Read-only mode is known at cold load, not discovered by a failed write. The startup `tenant-status` call (§6.1) carries `mode` (A-24, Proposed): when it answers `"read_only"`, the SPA sets the read-only flag in Zustand before the login screen renders, and the app opens already read-only — banner up, write controls disabled, no first click wasted on a `403`. An Owner signing in to a past-due lab never sees a fully functional-looking app that is not.

The `403` path remains as the backstop, for a tenant that turns read-only mid-session: the first `403` with `code = subscription_read_only` — from any write — flips the same flag, and from then on the SPA behaves as read-only without waiting to be told again. Until A-24 is accepted, this backstop is the only path; §6.4 otherwise reads the same, only the moment of discovery differs.

- **Banner.** A persistent banner under the header, visible to the Owner: the account is read-only, why, and what to do. Other roles see a shorter form: “This lab is read-only. You can look, but not change anything.”
- **Writes disabled in place.** Create, edit and action buttons render disabled with the reason in a tooltip. Reads are untouched: every list and detail screen works (§15, FE-14).
- **What still works.** All GET endpoints; the patient report-access page (it is exempt server-side and is not part of the staff SPA anyway); the Owner's data export (`POST /api/v1/exports`, Doc 04 §15.2 — leaving with your data is not a tenant write).
- **Settlement pause.** Settlement drafts may exist — generation continues server-side (OQ-36, Doc 05 §13) — but Approve, Send and Mark-paid are disabled with the banner's reason; Cancel likewise waits, because it is a write. The drafts badge (§13.2) keeps counting.
- **Recovery.** The flag clears when the evidence changes: a fresh `tenant-status` answers `mode: "full"` (A-24), or a write succeeds again (the API stops answering `subscription_read_only`). The banner goes with it. The SPA does not poll for this; the next cold load, the next write, or the next login discovers it.

This is R5, recorded in §16.

## 7. The data layer

### 7.1 TanStack Query setup

All server state goes through TanStack Query. Zustand holds UI state only: the auth store (§5.2), the read-only flag (§6.4), badge overrides, and in-memory form drafts (§5.4). No server data lives in Zustand, and no UI state lives in the query cache.

| Setting | Value | Why |
| --- | --- | --- |
| `staleTime` (global default) | 30 s | The F-1 default of 0 refetches on every mount and focus. 30 s keeps a counter workflow calm without hiding a colleague's work for long. |
| `gcTime` | 5 min (library default, kept) | Inactive data stays in memory briefly for back-navigation, then is collected. Memory only — nothing persists (FP-3). |
| `retry` (queries) | Custom: never on 4xx; up to 2 retries with backoff on network errors and 5xx | A `403` will still be a `403` in 2 seconds. A dropped connection may not be (F-1). |
| `retry` (mutations) | 0 | Writes are never retried blindly. Creates carry the `Idempotency-Key` the API contracts define (Doc 03 §6), and the user — not the library — decides whether to send again, with the server's answer in front of them. |
| `refetchOnReconnect` | `true` | The offline story (R3): on reconnect, stale queries refetch and the banner clears. |
| `refetchOnWindowFocus` | `true` (stale queries only) | A pathologist who tabs back to the approvals queue sees the current queue, not the one from lunch. |
| `refetchInterval` | 60 s, only for badge counts and the exceptions screen, only while the tab is visible | Pending-work counts (§13.2) stay honest without polling every screen. |

**Staleness per resource class.** Queues and worklists: `staleTime` 15 s — they are the screens where a colleague's action changes your next click. Detail records (patient, sample, result, report, settlement): 30 s global default. Catalog and settings: 5 min — they change rarely and only through the Owner. `tenant-status`: fetched once at startup outside the query cache, plus its own 30 s recheck while provisioning (§6.1).

**Query keys.** One convention: `[resource, scope, filters]` — for example `["patients", { branch_id, q, cursor }]`, `["samples", id]`, `["worklist", { branch_id, status }]`, `["settlements", { status: "DRAFT" }]`. Lists use cursor pagination through `useInfiniteQuery` with the response's `next_cursor` (Doc 03 §6.1); there is no offset pagination anywhere. A mutation invalidates by resource prefix — a payment invalidates `["invoices", id]` and `["samples"]` counts, never the whole cache.

**Loading and empty.** First load of a list or detail: skeletons (FP-8). Refetch with data already on screen: the data stays, a slim progress line shows at the top of main — never a blank page. Empty results render the §13.3 empty states, which are content, not errors.

### 7.2 Zod schemas at the boundary

Every API response is parsed through a Zod schema that mirrors its contract (Doc 03 §6.1 conventions; endpoint shapes from Doc 03 §6, Doc 04 §15, Doc 05 §10). The schemas are types first: the TypeScript type of a screen's data is inferred from its schema, so the screen cannot drift from the contract without a compile error. A response that fails parsing is treated as a server error (§7.4, last row): the screen shows the error surface and Sentry receives the mismatch — a schema failure means the API and SPA have drifted, which is a bug to fix, not a state to render.

Request bodies are validated by the same schemas' input twins before sending, so a malformed request fails in the form, not at the API. The SPA never calls Doc 06 §10's endpoints — those are n8n's callbacks into Django (FP-10) — so no Zod schema exists for them.

### 7.3 Forms: React Hook Form + Zod

Create and edit flows use React Hook Form with the Zod resolver sharing the §7.2 schemas: one definition drives the form's client validation and the request body. Client validation is a courtesy layer (fast feedback, no round trip); the API re-validates everything, and its answer wins. Field rules come from the owning documents — for example patient fields follow Doc 03 PT-V1 (name 2–120 chars, phone normalised to 10–15 digits, sex `M | F`, date of birth not in the future) — the SPA mirrors them in the schema and shows the same messages the API would, in the user's language (§9).

Server field errors land back on the form (§7.4): the problem+json `errors` object maps field name to messages, and the form sets each one on its field. A form-level code (for example `refund_exceeds_payments`, Doc 03 BL-7) shows as a form-level alert above the submit button, in words, not as a toast behind the modal.

### 7.4 The problem+json error map

One table governs every error surface in the app. Screens do not invent their own handling.

| Code / failure | Surface | Behaviour |
| --- | --- | --- |
| `validation_error` (422), and per-field codes | Inline form errors | `errors` map onto fields (§7.3); focus moves to the first bad field; nothing is toasted. |
| `forbidden` / `branch_scope_denied` (403) | Toast | “You do not have access to that.” The screen re-renders from fresh data — the control that led here should already have been hidden (FP-6), so a `403` also files a Sentry note: the role map and the API disagree somewhere. |
| `owner_approval_required` (403) | Modal on the refund form | Names the ceiling and the way through: “Refunds above PKR 5,000 need the Owner.” (Doc 05 §13, OQ-31; the amount shown is the server's figure from the response, never a typed constant.) |
| `subscription_read_only` (403) | Banner + disabled writes | §6.4. Normally already known from `tenant-status` at cold load (A-24); this response is the mid-session backstop. The attempted write is not queued or retried. |
| `tenant_suspended` (403) / `tenant_provisioning` (503) | Whole-app page | §6.1. Session ends; no retry inside the app. |
| `version_conflict` (409) | Modal | R4 (§16): “Someone else changed this.” Shows the current version's key fields, offers Reload. No auto-merge, no blind retry, and the user's typed input stays visible behind the modal so it can be copied. |
| `invalid_state_transition` (409) | Toast with the winning state | “This sample was already received.” The screen refetches and shows the record as it now is. The state machine moved; the toast says who won. |
| `possible_duplicate` (409) | Modal | Lists the candidate patients (identifiers only, BS-4) with “Register anyway” and “Use this patient” (§14 workflow 2). Never auto-merges (Doc 03 PT-3). |
| `result_already_entered` (409) | Inline on result entry | The conflicting row is highlighted; the whole batch is unsaved (all-or-nothing, RS-V2) and the screen says so (§14 workflow 3). |
| `sample_not_here` / `transfer_already_open` (409) | Toast | Names the current holder or the open transfer, with a link to the record. |
| `rule_overlap` (422) | Inline on the rule form | Names the existing rule the new one collides with (Doc 05 §5). |
| `not_found` (404) | Screen-level empty state | “This record does not exist, or is outside your branches.” One message for both — out-of-scope and non-existent are the same answer (Doc 04 §8). |
| PDF `404` (not rendered yet) | Inline message | §12.1: “The PDF is not ready yet.” No polling; the staff member re-checks. |
| Network failure (no response) | Offline banner / retry prompt | §15: cached data stays on screen, writes are blocked with a toast, queries retry on reconnect (R3). |
| `500` and anything unmapped | Error panel with a support reference | Shows the response's correlation ID (`X-Request-ID`, Doc 01 §11) as “Quote this reference if you contact support”, a Retry button, and nothing technical. The same ID is in Sentry. |

**The error boundary.** A render crash must not white-screen a counter PC. A route-level boundary component (`ScreenBoundary`) wraps every routed screen: on a crash it shows a panel — what happened in plain words, a Reload button, the Sentry event reference — while the shell, header and nav stay alive, so the user can navigate away instead of restarting the browser. A second boundary at the root covers the shell itself. This decision is recorded in §16.

## 8. Screen inventory

One row per screen. Columns: route · roles that can see it · what it shows · what it calls (primary query → primary mutation) · what happens on save, action or error. Generic error behaviour is §7.4; a row names only what is special about that screen. Role codes are Doc 03 §4.1's. Every call below exists in Doc 03 §6, Doc 04 §15 or Doc 05 §10, except the three Proposed routes of §17, which are marked where used.

### 8.1 Auth and home

| Screen (route) | Roles | Shows | Calls | On save / action / error |
| --- | --- | --- | --- | --- |
| Login (`/login`) | Public | Lab name; email and password fields | `GET /tenant-status` (startup) → `POST /auth/login` *(Proposed A-21)* | Success → the session lands in the auth store; go to `returnTo` or `/`. Any failure → the one generic message (§5.1). `totp_required` → step 2 on the same screen. |
| TOTP prompt (`/login`, step 2) | O M P SA accounts | Six-digit code field; which account is signing in | → `POST /auth/totp/verify` *(Proposed A-21)* | Success → as login. Wrong code → generic message, code field cleared, no counter shown to the user (attempt limits are the API's). |
| Logout confirmation (modal, any screen) | All staff | Confirm text; unsaved-changes warning when a form is dirty | → `POST /auth/logout` *(Proposed A-21)* | Confirm → store and query cache cleared (§5.2), go to `/login`. If the logout call itself fails (offline), the client still clears and leaves — a local logout never waits on the network. |
| Home — Owner (`/`) | O | Business summary: today's invoices and collections (server totals, verbatim), samples by status, pending approvals count, DRAFT settlements count, exceptions count | Composed: `GET /invoices`, `GET /samples`, `GET /worklist`, `GET /settlements?status=DRAFT`, `GET /transfers/exceptions` | Read-only screen. A failed panel shows its own error tile; the rest of the dashboard still renders. |
| Home — Manager (`/`) | M | Branch summary for own branches: samples by status, open transfers, late transfers, settlements awaiting approval (read-only) | Composed: `GET /samples`, `GET /transfers/exceptions`, `GET /settlements` | As Owner home. No partner figures anywhere on this screen (Doc 05 §4). |
| Home — Receptionist (`/`) | R | Patient queue: today's registrations, unpaid invoices, samples awaiting collection labels | Composed: `GET /patients`, `GET /invoices`, `GET /samples` | As Owner home. “New patient” and “New invoice” are the primary actions. |
| Home — Technician (`/`) | T | The worklist, oldest first (§8.4) | `GET /worklist` | The dashboard *is* the worklist screen, embedded; the nav item opens the same screen full-size. |
| Home — Pathologist (`/`) | P | Approvals queue: entered results awaiting a decision, critical results first, with age of the oldest | `GET /worklist` (filtered to tests with an `entered` result, per Doc 03 §6.6) | As Technician home. A critical result in the queue carries the §3.1 critical treatment. |

### 8.2 Patients and billing

| Screen (route) | Roles | Shows | Calls | On save / action / error |
| --- | --- | --- | --- | --- |
| Patient list (`/patients`) | O M R T P | Search by name / phone / MRN; cursor pages; out-of-branch matches as identifiers only | `GET /patients?q=` | Read-only. Cross-branch hits are logged server-side; the row shows a lock note instead of actions. |
| Patient create (`/patients/new`) | O M R | Registration form (PT-V1 fields), contact and consent fields (PT-7); “Referred by” picker for O M only (Doc 05 RM-8) | → `POST /patients` | `409 possible_duplicate` → the §7.4 modal (§14 workflow 2); confirming re-sends with the API's confirm flag. Success → toast, go to patient detail. |
| Patient detail (`/patients/:id`) | O M R T P (scope) | Identity, contacts, consents; their invoices, samples and reports in summary | `GET /patients/{id}` | `404` → §7.4 not-found state. This GET is audited server-side (Doc 03 §6.1); the SPA says nothing about that. |
| Patient edit (`/patients/:id/edit`) | O M R | The registration form, pre-filled; identity fields locked to O M after the first finalised report (PT-4) | `GET /patients/{id}` → `PATCH /patients/{id}` with `If-Match` | `409 version_conflict` → §7.4 modal (R4). Soft delete (`DELETE /patients/{id}`) sits here, behind an alert-dialog, O only per §4.3 CRUD. |
| Patient history (`/patients/:id/history`) | O M R T P (scope) | Past visits: invoices, samples, reports over time | `GET /patients/{id}/history` | Read-only. Branch-scoped per BS-3 — the screen shows only what the caller's scope returns. |
| Invoice list (`/invoices`) | O M R T P | Invoices by status and date; money columns verbatim (§10) | `GET /invoices` | Read-only. Filters with unknown values → `422` handled as §7.4 validation. |
| Invoice create (`/invoices/new`) | O M R | Patient picker; test / panel picker with server prices; referral partner picker (optional; O M only, Doc 05 RM-8); totals exactly as the API prices them | `GET /tests`, `GET /panels`, `GET /referral-partner-names` (O M) → `POST /invoices` with `Idempotency-Key` | The SPA never totals the bill itself: line prices and the total are the API's response, shown verbatim (FP-5). A double-click or a retried submit with the same key returns the same invoice (Doc 03 §6.4). |
| Invoice detail (`/invoices/:id`) | O M R T P | Lines with price snapshots, discount with reason, payment rows, derived status (§3.1 word + colour), balance as the API states it | `GET /invoices/{id}` → `POST /invoices/{id}/cancel` (O M R, unpaid only) | Cancel sits behind an alert-dialog and is refused by the API once money exists (BL-7 path is refund, §below). |
| Payment entry (panel on invoice detail) | O M R | Amount, method, reference note (required for non-cash, BL-10) | → `POST /invoices/{id}/payments` with `kind = payment` and `Idempotency-Key` | Success → toast “Payment recorded”, invoice refetched, new status shown. The share-ledger effect is Doc 05's and invisible here except as the new invoice state. |
| Refund entry (panel on invoice detail) | O M | Amount, method, reason note; the payments total it is capped by | → `POST /invoices/{id}/payments` with `kind = refund` | `403 owner_approval_required` (above the Doc 05 ceiling) → §7.4 modal; a Manager stops there — there is no request-approval queue in v1 (OQ-31). `422 refund_exceeds_payments` → form-level alert (§7.3). |

### 8.3 Samples and transfers

| Screen (route) | Roles | Shows | Calls | On save / action / error |
| --- | --- | --- | --- | --- |
| Sample list (`/samples`) | O M R T P (scope) | Samples by status, branch, age; accession IDs monospace (§10) | `GET /samples` | Read-only. Batch label print is offered from selected rows (§11). |
| Sample create / collect (`/samples/new`) | O M R | Invoice or patient picker; tests from the invoice; collection details | `GET /invoices/{id}` → `POST /samples` | Success → straight to the label screen (§11) — printing the label is the next physical act, so it is the next screen (Doc 01 Flow A). A billing hold, when the tenant enables it (Doc 03 BL-9), surfaces as the API's refusal, in words. |
| Sample label print (`/samples/:id/label`) | O M R T | The label exactly as it will print (§11), one per accession | `GET /samples/{id}/label` | Print → browser print dialog with the §11 print stylesheet. Reprint is the same screen and the same call; prints and reprints are audit-logged server-side (Doc 03 §6.5). |
| Sample detail (`/samples/:id`) | O M R T P (scope) | Status, patient, tests, custody; the event timeline (every `sample_event`, oldest first); open transfer if any | `GET /samples/{id}`, `GET /samples/{id}/events` → actions below | The timeline is read-only and complete — it is what staff quote when a patient or a branch asks “where is my sample”. |
| Sample receive (action on detail) | O M T | Confirm panel | → `POST /samples/{id}/receive` | `409 sample_not_here` → toast naming the holding branch; `403 result_entry_disabled_at_branch` never applies here — receiving is not result entry (Doc 04 §8.1). |
| Sample reject (action on detail) | O M R T | Coded reason (Doc 02 A-2 list) + note; what happens next, in words | → `POST /samples/{id}/reject` | Success → status `rejected`, toast, and the recollect action appears. The patient notice is Doc 06's workflow, in the tenant default language (Doc 03 §5.4, Doc 04 A-16) — nothing for the SPA to send. |
| Sample recollect (action on detail) | O M R | Confirm panel linked to the rejected sample | → `POST /samples/{id}/recollect` | Success → new sample, straight to its label screen, as at collection. |
| Sample transfer (action on detail) | O M R T | Destination branch picker (open branches only); dispatch is immediate — `dispatched_at` is set at creation (Doc 02 A-9) | → `POST /samples/{id}/transfer` | `409 transfer_already_open` → toast naming the open transfer. Transfer is refused from `in_process` by the API (Doc 03 SM-7); the button is disabled in that state with the reason. |
| Transfer receive (action on detail, destination branch) | O M T | Confirm panel showing the sending branch and dispatch time | → `POST /transfers/{id}/receive` | Success → transfer `received`, sample status unchanged by the transfer itself (§9.2 of Doc 04). A stale screen's attempt → `409 invalid_state_transition` toast. |
| Transfer cancel (action on detail, sending branch) | O M | Confirm panel | → `POST /transfers/{id}/cancel` | Success → transfer `cancelled`; the sample stays where it physically is — the sending branch. Covered by test FE-16's sibling scenario in Doc 03 (T-50 lineage). |
| Transfer mark-lost (action on detail, sending branch) | O M | Required note field; plain warning that this is terminal for the transfer, not for the sample | → `POST /transfers/{id}/mark-lost` | Success → transfer `lost`; **sample status does not change** (Doc 04 §9.2). The follow-on human path — reject (SM-8) and recollect (SM-9) — is offered as the next actions on the same screen. |

### 8.4 Results and reports

| Screen (route) | Roles | Shows | Calls | On save / action / error |
| --- | --- | --- | --- | --- |
| Worklist (`/worklist`) | O M T P | Pending `sample_test` rows, oldest collection first (FIFO, Doc 03 §6.6); filters: branch, sample status, test | `GET /worklist` | Read-only list; a row opens result entry (T P) or the sample (O M). Ordering is the API's — the SPA never re-sorts a worklist. |
| Result entry (`/results/entry/:sampleId`) | T P | One row per ordered test: value, unit; the matched range shown beside each numeric test; collection-centre warning state when RS-3 applies | `GET /samples/{id}`, `GET /samples/{id}/results` → `POST /samples/{id}/results` | Batch save is all-or-nothing (RS-V2): one bad row saves nothing, the row is highlighted, the rest of the typing survives (§14 workflow 3). `403 result_entry_disabled_at_branch` → a full-screen explanation, not a toast: the branch is a collection centre with entry off (Doc 04 §8.1). |
| Approvals queue (`/results/approvals`) | P (O M read) | Entered results awaiting decision, critical first, delta warnings flagged | `GET /worklist` filtered to `entered` | Read-only list; a row opens result detail. |
| Result detail — approve / reject (`/results/:id`) | P | Value, unit, computed flag (§3.1), matched range, the delta check against the previous approved result (Doc 03 §8.6), “no auto flag” marker when the flag is NULL (RS-10) | `GET /results/{id}` → `POST /results/{id}/approve` with `{decision: approved | rejected}` | Approving against the computed flag — or approving a numeric result whose flag is NULL — requires a note (RS-7, RS-10): the form refuses to submit without one and says why; the stored flag is never rewritten. Self-approval (RS-6): the API refuses; the SPA shows the refusal as a modal naming the single-pathologist exception path, which is an audited server action, not a client toggle. Reject returns the result to the entry path with the reason shown to the technician. |
| Result withdraw (action on detail) | P | Confirm panel; only before any approval decision (RS-4) | → `POST /results/{id}/withdraw` | Success → status `withdrawn`; no `result_approval` row is implied and the SPA claims none (Doc 02 v1.2). |
| Result amend (`/results/:id/amend`) | T P (entry), P (approve) | The approved value, read-only, beside the correction form; the amendment chain | `GET /results/{id}` → `POST /results/{id}/amend` | The original is never edited (RS-9). When the amendment is approved, the original becomes `amended` and, if a report was final, the report screen shows the amended version path (RP-4) — the SPA reflects both from refetched data. |
| Critical notification record (panel on result detail) | M P | Form: who was notified (full name), when, read-back yes/no (Doc 03 §8.5); the elapsed time since approval, live | → `POST /results/{id}/critical-notifications` | Only on a `critical`-flagged result; the API answers `409` otherwise and the panel is not rendered. Success → the result leaves the exceptions list (§8.5) and the panel becomes the recorded entry, read-only (the table is append-only). |
| Report list (`/reports`) | O M R T P | Reports by status, branch, patient; current version per report | `GET /reports` | Read-only. |
| Report detail (`/reports/:id`) | O M R T P | Status, versions list, the delivery panel (§13.1: every `report_delivery` row with its state word and colour, the WhatsApp click-to-send link where the API provides one), token state — never the token or its hash (Doc 03 §6.7) | `GET /reports/{id}` → actions below | A delivery whose `last_error` starts `hard_bounce:` shows “The email address bounced permanently — check the address with the patient”, with the prefix stripped (Doc 06 §9). FAILED deliveries offer the API's retry path via Deliver. |
| Report deliver (action on detail) | O M R | Channel and contact picker, consent-aware (RP-6: no consent row, no send) | → `POST /reports/{id}/deliver` | Success → toast “Delivery queued”, delivery panel refetches. A billing hold (BL-9) refusal shows as the API's words. Delivery itself is Doc 06's; the SPA watches the rows change. |
| Report regenerate (action on detail) | O M P | Confirm panel | → `POST /reports/{id}/regenerate` | Success → the versions list refetches; a generation failure shows on the report as the API's visible failure state (Doc 03 §5.6) with a Retry — never a partial PDF. |
| Report void (action on detail) | O P | Alert-dialog with the reason field | → `POST /reports/{id}/void` | Success → status `void`. Patient links for a voided report resolve per Doc 03 RP-9 — the SPA's job is only to show the state. |
| Report PDF download (action on detail) | O M R T P | One button per version: “Download PDF” | `GET /reports/{id}/versions/{version}/pdf` (§12.1) | `404` → “The PDF is not ready yet” inline. Success → the PDF opens in a new tab. This GET is audit-logged server-side. |
| Report access token (actions on detail) | O M R | Issue / reissue and revoke controls; link state and expiry (from `report_link_validity_days`, Doc 04 §10.2) | → `POST /reports/{id}/access-token`, `POST /reports/{id}/revoke-token` | The plain token is shown once, at issue, as the patient link (§12.2) — the SPA never stores it (FP-3) and the detail screen thereafter shows state only. |

### 8.5 Exceptions, catalog and tenant settings

| Screen (route) | Roles | Shows | Calls | On save / action / error |
| --- | --- | --- | --- | --- |
| Exceptions list (`/exceptions`) | O M (P: critical section) | Three sections: **critical results** approved over 30 minutes with no notification record (Doc 03 §8.5, §11); **transfers open over 24 hours** plus the lost list (Doc 04 §9.4); **settlement drafts awaiting approval** (the Doc 06 §1.4 SPA notification, §13.2) | Composed: `GET /exceptions/critical-results` *(Proposed A-23)*, `GET /transfers/exceptions`, `GET /settlements?status=DRAFT` — loaded together, §14 workflow 8 | Each section fails alone: a failed section shows its own retry tile, the others still render. Recording a notification (M P) removes a critical row on refetch. Nothing on this screen sends anything to anyone — it is a list for humans (OQ-28). |
| Catalog — tests (`/settings/tests`, `/settings/tests/:id`) | O (write); M R T P (read) | Test list and detail: code, name, type, active state | `GET /tests` → `POST /tests`, `PATCH /tests/{id}` | Writes are Owner-only; other roles see the same screens read-only with no disabled-button clutter — write controls are not rendered (FP-6). |
| Catalog — panels (`/settings/panels`) | O (write); others read | Panels and their member tests | `GET /panels` → `POST /panels`, `PATCH /panels/{id}` | As tests. |
| Catalog — prices (tab on test detail) | O (write); M P (read); R T hidden | Effective-dated prices per branch scope as the API returns them | `GET /tests/{id}/prices` → `POST /tests/{id}/prices` | Money is entered as text and sent as a Decimal string; the SPA validates shape (digits, one dot, 2 dp) but never converts to a float (FP-5). |
| Catalog — reference ranges (tab on test detail) | O (full); P (create, update); M T (read); R hidden | Ranges with age bands in days (Doc 02 v1.2), sex, low / high, critical low / high | `GET /tests/{id}/reference-ranges` → `POST /tests/{id}/reference-ranges`, `PATCH /reference-ranges/{id}` | Every change is effective-dated and audited server-side (Doc 03 §4.3 note); the screen shows the effective-from date the API returns, and warns that existing report versions never change (P-8). |
| Branches (`/settings/branches`) | O (write); M (read) | Branch list: code, name, collection-centre flag, `result_entry_enabled` state; close / reopen | `GET /branches` → `POST /branches`, `PATCH /branches/{id}`, `POST /branches/{id}/close`, `POST /branches/{id}/reopen` | `409 plan_limit_reached` and `409 branch_has_open_work` → modals naming the blocker and its counts (the API supplies them). The branch code is shown locked once referenced (`422 branch_code_immutable`). |
| Staff and branch assignment (`/settings/staff`) | O (write); M (read, own branches) | Staff roster: name, role, branches, primary branch, TOTP state as a word | `GET /staff` *(Proposed A-22)*; `GET /staff/{id}/branches` → `PUT /staff/{id}/branches` | Assignment saves are atomic (Doc 04 §15.2): the whole branch set validates or nothing changes; `422 staff_branch_required` and `422 tenant_wide_role` land as form-level alerts. Creating staff accounts and resetting credentials are Doc 08's auth surface, not this screen (§17, A-22 note). |
| Tenant settings (`/settings/tenant`) | O | The Doc 04 §10.2 registry as a form: default language for patient messages, report link validity days, billing hold on/off, refund ceiling (A-17 in Doc 05, if accepted), each shown as stored value or default, marked which | `GET /settings` → `PATCH /settings` (per-key) | `422 unknown_setting_key` cannot happen from this form — the form is built from the registry the GET returns. Saves confirm with a toast naming the key in words. |
| Owner export (`/settings/exports`) | O | Request export; export state; the signed download link when ready (7 days, Doc 04 §4.3) | → `POST /exports`; `GET /exports/{id}` | Works in read-only mode — it is exempt (Doc 04 §11.2), and the SPA does not disable it when the §6.4 flag is set. The manifest's exclusion list (Doc 04 §4.3) is shown so the Owner can see what was withheld and why. |

### 8.6 Partners and settlements (Doc 05)

| Screen (route) | Roles | Shows | Calls | On save / action / error |
| --- | --- | --- | --- | --- |
| Partners list (`/partners`) | O only | Referral partners: name, contact, active state; no figures on the list | `GET /referral-partners` → `POST /referral-partners` | Every other role gets the route-gate redirect (§4.3) — partners are record-only businesses, and their data is Owner-only end to end (Doc 05 §4). |
| Partner detail (`/partners/:id`) | O only | Partner record; this month's position in summary; recent ledger rows | `GET /referral-partners/{id}` → `PATCH /referral-partners/{id}`, `DELETE /referral-partners/{id}` | `409 partner_has_ledger_entries` on delete → modal: the partner can be deactivated, not deleted; history stays. |
| Partner rules (`/partners/:id/rules`) | O only | Revenue-share rules in specificity order (Doc 05 §5): branch + category, branch, category, partner-wide — the screen groups them in that order so the resolution order is visible | `GET /referral-partners/{id}/rules` → `POST /referral-partners/{id}/rules`, `PATCH /revenue-share-rules/{id}` | `422 rule_overlap` → inline (§7.4). Percent is entered and sent as the API's Decimal string; the SPA does not compute what a percent means in money. |
| Share ledger (`/partners/ledger`) | O only | Append-only ledger: entry per payment, reversals linked to their original entry, derived entry state (Doc 05 §6) | `GET /share-ledger` | Read-only by design — there is no edit call to make. Zero-amount entries do not exist (Doc 05 skips them), so the screen never explains a PKR 0.00 row. |
| Partner dashboard (`/partners/:id/dashboard`) | O only | The partner's totals and trend exactly as the API computes them | `GET /referral-partners/{id}/dashboard` | Read-only. Every figure is a server figure, verbatim (FP-5) — the SPA adds no chart math of its own beyond placing the API's points. |
| Settlements list (`/settlements`) | O; M read-only | Settlements by period and status; DRAFT rows carry the review badge (§3.1 accent) | `GET /settlements` | The DRAFT count on this query is the nav badge (§13.2) — one query, two uses, no extra call. Managers see no action buttons (FP-6). |
| Settlement detail (`/settlements/:id`) | O; M read-only | Partner, period, line items ordered by payment date (Doc 05 AP-4), totals verbatim, status, delivery state | `GET /settlements/{id}` → actions below, each with `If-Match` | The screen holds the settlement's version token from the GET and sends it back on every action (§7.4). A stale token is workflow 7 (§14). |
| Settlement approve / cancel / mark-paid / send (actions on detail) | O only | Four actions, each behind a confirm that names the consequence; Send shows the partner email it will use | → `POST /settlements/{id}/approve`, `/cancel`, `/mark-paid`, `/send`, all `If-Match` | `409 version_conflict` → §7.4 modal (R4). `422 settlement_not_cancellable` → toast with the current status word. `422 partner_email_missing` on Send → inline: add the partner's email first, link to the partner. In read-only mode all four pause (§6.4). Mark-paid records confirmation only — the audit row is the record (Doc 05). |
| Statement PDF download (action on detail) | O; M | “Download statement PDF” | `GET /settlements/{id}/statement.pdf` (§12.1) | Works even when delivery has failed — delivery trouble never locks the lab out of its own document (Doc 05 §9). The PDF is English-only and states it is not a legal invoice (Doc 05 §8); the SPA adds nothing to it. |

### 8.7 Public and platform

| Screen (route) | Roles | Shows | Calls | On save / action / error |
| --- | --- | --- | --- | --- |
| Patient report access (`/report-access/:token`) | Public — token is the credential | A brief “opening your report” state, then the PDF; a fallback button if the browser blocks the automatic step | `GET /api/v1/report-access/{token}` — full browser navigation, **no credentials, no Authorization header, no session** (§12.2) | `410` → `/link-expired`. `404` → the same expired page (the API draws no distinction the patient could use, Doc 03 §6.8). Success marks the delivery `OPENED` server-side — the page itself records nothing. |
| Link expired (`/link-expired`) | Public | “This link has expired” in the tenant's default language where known, the lab name, and the lab phone number; what to do next (call the lab; staff can reissue) | `GET /tenant-status` for the lab name; the phone number comes from the API's `410` contact response (Doc 03 RP-9) | Never a login wall, never a password field (Doc 03 §6.8). If the phone number is unavailable, the page shows the lab name and the same instructions without it — it never invents a number. |
| Platform tenants (`/platform/tenants`, `/platform/tenants/:id`) | SA only, apex host | Tenant list by status; detail: domains, subscription, provisioning step or failure, schema size, migration state (Doc 04 §15.1) | `GET /platform/tenants`, `GET /platform/tenants/{id}` → the §15.1 actions (suspend, reactivate, offboard, subscription, retry) | Every action is behind a confirm naming the tenant; offboarding shows the export-first order (Doc 04 §4.3) before it can start. No tenant data of any lab is reachable from here (§4.4). |

## 9. i18n and RTL

### 9.1 Setup

i18next with react-i18next, initialised once at startup. Two locales in v1: `en` and `ur`. More languages are §18 — the structure below is what a third language would plug into, but none is built.

**Namespaces, one per feature:** `common` (buttons, states, errors), `auth`, `patients`, `billing`, `samples`, `results`, `reports`, `partners`, `settlements`, `settings`. **Files:** one JSON file per namespace per locale — `src/locales/en/patients.json`, `src/locales/ur/patients.json` — bundled with the build (no runtime fetching of translations; the SPA must render offline-cached screens in the right language, §15). Fallback language is `en`: a missing Urdu key shows English, never a raw key, and the build's i18n check fails CI when a key exists in one locale and not the other.

**Keys, not sentences.** Code asks for `results.approve.confirmTitle`, never for an English string. Error surfaces come from §7.4: the `code` selects the key; the API's `detail` is never displayed untranslated to a user who chose Urdu — server detail is a developer aid, the SPA's catalogue is the user text.

### 9.2 The RTL switch

On `languageChanged`, the SPA sets `document.documentElement.lang` and `document.documentElement.dir` from `i18n.dir()` (F-4): Urdu → `dir="rtl"`, English → `dir="ltr"`. The switch is at `<html>` level only — no per-component direction flags.

**CSS convention: logical properties only.** Spacing and positioning use Tailwind's logical utilities — `ms-*` / `me-*` (margin-inline), `ps-*` / `pe-*` (padding-inline), `start-*` / `end-*` (inset-inline), `text-start` / `text-end`. Physical utilities (`ml-`, `mr-`, `pl-`, `pr-`, `left-`, `right-`, `text-left`, `text-right`) are banned in app code; an ESLint rule fails the build on them. With that one rule, the RTL layout is the LTR layout mirrored by the browser — sidebar, tables and forms flip for free, and a screen that does not flip has a banned class in it, which the lint output names.

**What never flips.** Numbers, money, dates, and every ID — MRN, accession ID, phone — stay LTR with Latin digits, even inside Urdu text (§10). They render inside `dir="ltr"` spans (§7.2 schemas guarantee their shape). The barcode label (§11) never flips: it is a physical object, printed the same in both languages, from stored data whose patient name prints as recorded.

**Type.** Urdu renders in a Nastaliq web font (Noto Nastaliq Urdu), loaded with the build; English in the system sans stack. Muted Urdu text steps one contrast darker (§3.1 rule 3). Line-height for Urdu body text is looser than English (Nastaliq stacks tall); the token is per-locale, set once in the theme, not per screen.

### 9.3 The switcher, and what is remembered

The language switcher lives in the header, on every authenticated screen and on the login screen (a staff member chooses their language before signing in). It is a two-option control — English / اردو — never a dropdown of flags.

The choice is remembered in `localStorage` under one key (`labflow.lang`), alongside the theme preference (`labflow.theme` for a lab's app, `labflow.console-theme` for the platform console) and nothing else. This is a UI preference, not auth and not patient data (FP-3): it holds no token, no tenant, no record. The API is never told the staff UI language — it is irrelevant to the server. The language patients receive messages in is a different thing entirely: the tenant's `report_default_language` setting (Doc 04 §10.2, A-16), chosen by the Owner in settings, applied by Django when it renders messages (Doc 06 AS-5). The SPA does not confuse the two, and neither may a developer: the switcher changes the staff member's screen; the setting changes the patient's message.

### 9.4 Testing both languages

Every screen is tested in English and in Urdu before it is done — not sampled, every screen: the §15 suite runs FE-06 for the switch itself, and each screen's own review includes an Urdu screenshot. Truncation is the expected failure: Urdu strings run longer and taller, so buttons and table headers are sized by content, never by fixed pixel widths.

## 10. Formatting

One formatting module owns every function below. Screens never format inline. All inputs arrive in Doc 03 §6.1 wire shapes; all outputs follow these rules in both languages.

| Thing | Wire shape | Display rule |
| --- | --- | --- |
| Money | Decimal string, `"1250.00"` | The string, verbatim, prefixed: `PKR 1250.00` in English, `روپے 1250.00` in Urdu. No grouping separators added, no rounding, no re-formatting, no arithmetic (FP-5, R2). Digits stay Latin and LTR in Urdu. Colour: black on slate-50 (§3.1 rule 1). |
| Dates | `YYYY-MM-DD` | `DD MMM YYYY` — `20 Oct 2026` — in both languages, with Latin digits. Urdu month names are not used in v1: the date stays unambiguous to any staff member reading over a shoulder, and matches the printed report. |
| Datetimes | ISO 8601 with `+05:00` | Date as above plus `HH:mm` 24-hour, with the timezone stated once per screen (“times are PKT”) rather than repeated per row. The stored offset is honoured, never re-derived from the browser's clock or zone. |
| Age (from date of birth) | `YYYY-MM-DD`, may be NULL | Computed for display where Doc 03 §8.2's age matters: under 90 days → “`45 days`”; under 2 years → “`14 months`”; otherwise → “`34 years`”. NULL date of birth → “Age: not recorded” (Doc 03 PT-6) — never a guessed age. The API's range selection uses its own day-exact math; the SPA's rounded display never feeds it. |
| Accession ID, MRN, phone | Doc 02 §9 formats | Monospace font, `dir="ltr"`, Latin digits, letter-spacing untouched. These are identifiers staff read aloud and type into other systems; proportional fonts and RTL reordering both cause misreads. |
| Percent (share rules) | Decimal string (Doc 05) | The string plus `%`. Display only; the SPA never applies a percent to an amount (FP-5). |
| Status values | Doc 02 values (§1.4) | Translated display words from the `common` namespace, keyed by the raw value. The raw value itself is never shown to users, and a value with no translation is a build failure (§9.1), not a fallback. |

## 11. Barcode label printing

### 11.1 The rule the screen serves

Doc 03 SM-4 and Doc 01 Flow A: the label is printed client-side, from stored data, at collection and on reprint. The data comes from `GET /api/v1/samples/{id}/label`: accession ID, patient name, MRN, date of birth (nullable), `collected_at`, collector name, and symbology `code128` over the accession ID. There is no free-text label endpoint, and this screen has no editable field: what is stored is what prints (FP-1). If the stored data is wrong, the fix is to correct the record and reprint — the audit log holds every print and reprint (Doc 03 §6.5).

### 11.2 The library: JsBarcode

R1 (§16): **JsBarcode** (MIT, F-2) renders the Code128 into an `<svg>` in a `useEffect`, called with the accession ID and `format: "CODE128"`, `displayValue: true` so the human-readable accession prints under the bars. SVG, not canvas: the printed bars stay vector-sharp, and a cheap label printer cannot blur a raster it never receives. bwip-js (F-3) is the rejected alternative — broader, heavier, and pointless for one symbology; react-barcode-style wrappers were rejected with it, because a wrapper around an imperative one-call library adds a dependency whose only job is to go stale against React 18.

### 11.3 The label

One label per accession. The physical label is 100 mm × 50 mm label stock. Batch printing (from the sample list, §8.3) puts each label on its own page; where only A4 is available, the same markup flows two-across on an A4 sheet with each label kept whole. Layout, black on white only (§3.1):

#### Label layout — 100 × 50 mm

**Line 1 (top):** lab name, small, from `tenant-status`.
**Centre:** the Code128 barcode of the accession ID (SVG), with the accession ID itself printed beneath the bars in monospace.
**Line under barcode:** patient name, bold, as recorded.
**Next line:** `MRN …` · `DOB …` (or “DOB not recorded”).
**Last line:** collected `DD MMM YYYY HH:mm` · collector name.

Nothing else is on the label. No test names, no prices, no patient phone: a tube label is read at a bench and stuck on a tube, and every extra field is a chance to read the wrong one.

### 11.4 The print stylesheet

The label screen is a normal SPA screen — preview, sample summary, Print button — until print. A dedicated print stylesheet governs output:

```
@media print {
  /* everything that is not the label sheet disappears */
  body * { visibility: hidden; }
  #label-sheet, #label-sheet * { visibility: visible; }
  #label-sheet { position: absolute; inset: 0; }
  .label { page-break-after: always; page-break-inside: avoid; }
}
@page { size: 100mm 50mm; margin: 0; }   /* label stock; A4 fallback keeps the same .label box */
```

Header, sidebar, buttons and the toast container are inside `body *` and never reach paper. One label, one page-break: a batch of eight accessions is eight pages of one label each, in the order the API returned them. The screen's Print button calls `window.print()` — v1 has no silent or direct printing (§18).

### 11.5 Print failures

A label that renders wrong is a patient-safety surface (Doc 03 R-3). Two guards: the preview on screen is the print DOM itself, not a mock of it, so what staff check is what prints; and a barcode that JsBarcode refuses (invalid input — which stored accession IDs cannot be, by construction) fails the screen loudly with the §7.4 error panel instead of printing a label with no bars. Test FE-07 (§15) prints through a real print dialog against a mocked label response and asserts the accession text and the field lines are on the page.

## 12. PDF access

### 12.1 Staff download

Two buttons, one pattern. On a report: “Download PDF” calls `GET /api/v1/reports/{id}/versions/{version}/pdf` (Doc 03 §6.7). On a settlement: “Download statement PDF” calls `GET /api/v1/settlements/{id}/statement.pdf` (Doc 05 §10).

The call is an authenticated `fetch` through the §5.3 wrapper — not a bare link, because the endpoint requires the Bearer token and a plain navigation cannot send one. The API answers `302` to a pre-signed storage URL; `fetch` follows the redirect (the Authorization header is sent only to the API origin — browsers strip it on a cross-origin redirect), receives the PDF bytes, and the SPA opens them in a new tab via an object URL, revoking the URL once the tab has it. The SPA never stores the PDF, the pre-signed URL, or anything derived from them (FP-3, FP-10).

**Not rendered yet.** The endpoint answers `404` when the version's PDF does not exist yet. The SPA shows “The PDF is not ready yet — it is still being prepared” beside the button. There is no polling and no auto-retry: generation is fast (Doc 01 G1) and staff re-check with the button. A `404` that persists is a server problem and belongs in §15's failure handling, not in a spinner.

### 12.2 Patient access: two clicks, no session

The patient's link — from the delivery email or WhatsApp message, or the QR code on a printed report (Doc 03 §6.8) — opens the public page `/report-access/:token` on the lab's own host. The page holds no session and needs none. On load it navigates the browser, full-page, to `GET /api/v1/report-access/{token}`. That call sends **no credentials**: no Authorization header (there is no token in memory on a public page, by construction), no staff cookie involvement — the access token in the URL is the whole credential (Doc 03 §6.8).

The API verifies the token and answers `302` to a pre-signed URL for the current version's PDF. That is the whole flow, and it is G6 counted honestly: click 1 opens the link from the message; the page's automatic navigation is not a click; the PDF is on screen. If a browser blocks the automatic step, the page shows one button — “Open my report” — which performs the same navigation as a real click (click 2). There is no third step, no login, no app install, no “verify yourself” detour: the public verify endpoint (Doc 01 §14) is a separate, minimal surface and returns nothing sensitive, and v1's patient page does not build a flow on it.

**Expired or revoked.** The API answers `410` (Doc 03 RP-9). The public page routes to `/link-expired` (§8.7): lab name, lab phone number from the API's contact response, plain instructions. Unknown tokens answer `404` and land on the same page — the patient cannot learn anything from the difference, and neither can anyone who found the link. Staff reissue from the report screen (§8.4), which mints a fresh token; the old one stays revoked.

**Suspended and read-only tenants.** The flow above is exempt from both gates (Doc 04 TP-8, §11.2): a billing dispute must not strand a patient holding a clinical result. The SPA's tenant gate (§4.3) does not run on public routes, by design.

## 13. SPA notifications and empty states

### 13.1 The definition

Doc 06 §1.4 ruled that some notices exist only inside the SPA. This section defines what that means. **An SPA notification is one of exactly two things:**

- **A toast.** A transient message in the toast container (§4.1). Confirmation and information toasts dismiss themselves after 5 seconds. Error toasts stay until dismissed — a failure a user must act on does not vanish on a timer. A toast is never the only record of anything: the underlying state is on its screen, from the API.
- **A nav badge.** A count on a sidebar item, naming pending work. A badge persists while the work persists, and its number always comes from a real list query the SPA makes anyway (§7.1). Clicking the badge opens the list it counts.

Nothing else is an SPA notification. There is no browser Notification API, no push, no service worker, no sound, no email, no `notification` row (Doc 06 §1.4). If a future document wants one of those, it amends this definition first.

**Delivery display is not a notification.** The report screen's delivery panel (§8.4) shows `report_delivery` rows as state — word and colour per §3.1, `hard_bounce:` rendered as readable words (§8.4) — because staff open that screen to answer “did the patient get it”. It is data on a screen, not a toast, and it is read from the report GET, never pushed.

### 13.2 Every toast and badge in v1

| Toast (fires when) | Kind |
| --- | --- |
| Invoice created | Confirmation, 5 s |
| Payment recorded · Refund recorded | Confirmation, 5 s |
| Patient registered · Sample collected · Sample received | Confirmation, 5 s |
| Results saved (batch) · Result approved · Result rejected · Result withdrawn | Confirmation, 5 s |
| Report final (on the report screen after regeneration / finalisation is observed) · Delivery queued | Confirmation, 5 s |
| Delivery failed (observed on the report screen when a delivery row turns `FAILED` or `BOUNCED`) | Error, until dismissed, with “Open the report” action |
| Settlement approved · Settlement sent · Marked paid · Settlement cancelled | Confirmation, 5 s |
| Critical notification recorded | Confirmation, 5 s |
| Transfer dispatched · Transfer received · Settings saved · Export requested | Confirmation, 5 s |
| Any §7.4 toast-class error (forbidden, state conflicts, offline write attempt) | Error, until dismissed |

Two §7.4 surfaces are deliberately **not** toasts, and are listed here so nobody “simplifies” them into one: `version_conflict` is a **modal** (work must stop until the user chooses), and `subscription_read_only` is a **banner** (it describes a continuing state, not an event).

| Nav badge | Count source (existing query) | Who sees it |
| --- | --- | --- |
| Worklist | `GET /worklist` in the caller's scope | O M T P |
| Approvals | The same worklist query, filtered to `entered` results | P (O M on their home, not the nav) |
| Settlements — drafts awaiting approval | `GET /settlements?status=DRAFT` | O; M sees the count read-only |
| Exceptions | Critical list (A-23) + transfers-over-24 h list sizes | O M P |

The drafts badge is the whole of “drafts-ready notification” in v1 (Doc 06 §1.4, R6): a badge on the settlements nav item, lit by the list query the SPA already makes. No row, no email, no extra backend call.

### 13.3 Empty states

An empty list is a normal state with its own copy, an explanation, and — where the role may act — the action that fills it. Copy below is the English source text; Urdu strings live in the same keys (§9.1).

| List | Empty-state copy |
| --- | --- |
| Patients | “No patients yet. Register the first patient to start.” + Register button (O M R) |
| Patient search, no match | “No patient matches that search. Check the phone number or MRN, or register a new patient.” |
| Invoices | “No invoices for this period.” |
| Samples | “No samples yet today.” (filtered: “No samples match these filters.”) |
| Worklist | “Nothing pending. Every received sample has an approved result.” |
| Approvals queue | “No results waiting for approval.” |
| Reports | “No reports yet. Reports appear when results are approved.” |
| Exceptions — all clear | “No exceptions. Nothing is overdue.” — shown as a positive state, green word `Clear`, never as a blank page. |
| Partners | “No referral partners yet. Add the first partner to start tracking shares.” |
| Share ledger | “No share entries yet. Entries appear when a referred patient's payment is recorded.” |
| Settlements | “No settlements for this period.” |
| Settlement drafts section (exceptions) | “No drafts awaiting approval.” |
| Branches / staff | “One branch — yours — is set up. Add a branch when the lab opens a second site.” / “No staff yet beyond the owner account.” |

## 14. Key workflows

Eight workflows cover the auth dance, the money and clinical paths as the browser experiences them, printing, the patient link, and the one screen that aggregates. Each maps to screens in §8 and rules in §§5–13.

### 14.1 Workflow 1 — Login, and the refresh dance inside it

```
sequenceDiagram
  participant U as Staff browser (SPA)
  participant API as LabFlow API
  U->>API: GET /api/v1/tenant-status (no auth)
  API-->>U: 200 {slug, name, status: active}
  U->>API: POST /api/v1/auth/login {email, password} (A-21)
  API-->>U: 200 {totp_required: true}
  U->>API: POST /api/v1/auth/totp/verify {code} (A-21)
  API-->>U: 200 {access, expires_in: 900, user} + Set-Cookie refresh (httpOnly)
  Note over U: access token stored in memory only (Zustand, no persist)
  U->>API: GET /api/v1/worklist (Bearer access)
  API-->>U: 401 problem+json code=token_expired (15 min later)
  U->>API: POST /api/v1/auth/refresh (cookie sent by browser, no body)
  API-->>U: 200 {access, expires_in} + rotated refresh cookie
  U->>API: GET /api/v1/worklist (Bearer new access) — retried once
  API-->>U: 200 rows
```

Workflow 1 — Login and silent refresh (§5). One refresh, one retry, however many requests raced the expiry (single-flight, §5.3). A failed refresh ends the session and redirects to /login?returnTo.

### 14.2 Workflow 2 — Patient registration with a duplicate

```
sequenceDiagram
  participant REC as Receptionist
  participant U as SPA
  participant API as LabFlow API
  REC->>U: Fill registration form (name, phone, sex, DOB)
  U->>U: RHF + Zod validation (PT-V1 mirror)
  U->>API: POST /api/v1/patients
  API-->>U: 409 problem+json code=possible_duplicate + candidates (identifiers only, BS-4)
  U->>REC: Modal: "A patient with this phone exists" — candidates listed
  alt REC chooses "Use this patient"
    U->>API: GET /api/v1/patients/{candidate_id}
    API-->>U: 200 patient
  else REC chooses "Register anyway"
    U->>API: POST /api/v1/patients (with API confirm flag)
    API-->>U: 201 patient
    U->>REC: Toast "Patient registered"
  end
```

Workflow 2 — Registration (§8.2). The duplicate is a question, never an automatic merge (Doc 03 PT-3). Out-of-branch candidates show identifiers only.

### 14.3 Workflow 3 — Result entry batch, one row conflicts

```
sequenceDiagram
  participant T as Technician
  participant U as SPA
  participant API as LabFlow API
  T->>U: Enter values for all ordered tests of one sample
  U->>API: POST /api/v1/samples/{id}/results {results: [...]} (one call, RS-V2)
  API-->>U: 409 problem+json code=result_already_entered (one test already has a result)
  Note over U,API: All-or-nothing: nothing from the batch was saved
  U->>T: Conflicting row highlighted; banner "Nothing was saved"; other values kept on screen
  T->>U: Correct the batch (drop or fix the conflicting test)
  U->>API: POST /api/v1/samples/{id}/results {results: [...]}
  API-->>U: 201 results with computed flags and matched ranges
  U->>T: Toast "Results saved"; sample moves on per API state
```

Workflow 3 — Batch entry (§8.4). A conflict rejects the whole batch — a half-saved batch would be a clinical hazard — but never the technician's typing (§5.4).

### 14.4 Workflow 4 — Approval with If-Match, conflict case

```
sequenceDiagram
  participant P as Pathologist
  participant U as SPA
  participant API as LabFlow API
  U->>API: GET /api/v1/results/{id}
  API-->>U: 200 result + version token (updated_at-derived, Doc 03 §6.1)
  Note over U: Screen shows value, flag, range, delta check (§8.6 of Doc 03)
  P->>U: Approve (with range-override note, RS-7, if against the flag)
  U->>API: POST /api/v1/results/{id}/approve {decision: approved, note} + If-Match: token
  API-->>U: 409 problem+json code=version_conflict
  U->>P: Modal: "Someone else changed this result" — current version shown, Reload offered
  P->>U: Reload
  U->>API: GET /api/v1/results/{id}
  API-->>U: 200 current result and its state
  Note over U: No auto-merge, no blind retry (R4). If the result is already approved, the screen simply shows that.
```

Workflow 4 — Approval (§8.4). The stale screen loses loudly and informatively; it never wins silently.

### 14.5 Workflow 5 — Label print

```
sequenceDiagram
  participant R as Receptionist
  participant U as SPA (label screen)
  participant API as LabFlow API
  R->>U: Open label screen after collection (or Reprint from sample detail)
  U->>API: GET /api/v1/samples/{id}/label
  API-->>U: 200 {accession_id, patient name, mrn, dob, collected_at, collector, symbology: code128}
  U->>U: JsBarcode renders Code128 of accession_id into SVG (client-side, §11)
  U->>R: Preview = the exact print DOM
  R->>U: Print
  U->>U: window.print() with @media print stylesheet (shell hidden, one label per page)
  Note over U,API: Print and reprint are audit-logged server-side. No text endpoint exists; nothing on this screen is editable.
```

Workflow 5 — Label print (§11, SM-4). The barcode is rendered in the browser from stored data; the server never sees a label image.

### 14.6 Workflow 6 — Patient link open (public, 2 clicks)

```
sequenceDiagram
  participant PT as Patient (phone browser)
  participant U as Public page /report-access/:token
  participant API as LabFlow API
  PT->>U: Tap the link in the email or message (click 1)
  U->>API: Full navigation GET /api/v1/report-access/{token} — no credentials sent
  alt Token valid
    API-->>PT: 302 to pre-signed PDF URL (current version)
    Note over PT: PDF on screen. Delivery marked OPENED server-side. No second click was needed.
  else Token expired or revoked
    API-->>U: 410
    U->>PT: /link-expired — lab name, lab phone, what to do (RP-9)
  end
```

Workflow 6 — Patient access (§12.2, G6). Worst case is 2 clicks when a browser blocks the automatic step and the patient taps “Open my report”. Never a login wall.

### 14.7 Workflow 7 — Settlement approve with If-Match, conflict case

```
sequenceDiagram
  participant O as Owner
  participant U as SPA
  participant API as LabFlow API
  U->>API: GET /api/v1/settlements/{id}
  API-->>U: 200 settlement DRAFT + version token + line items
  O->>U: Approve
  U->>API: POST /api/v1/settlements/{id}/approve + If-Match: token
  API-->>U: 409 problem+json code=version_conflict
  U->>O: Modal: "This settlement changed since you opened it" — current state shown, Reload offered
  O->>U: Reload
  U->>API: GET /api/v1/settlements/{id}
  API-->>U: 200 current settlement (perhaps already APPROVED by another session)
  Note over U: Same R4 rule as results: refuse loudly, never merge money state.
```

Workflow 7 — Settlement approval (§8.6, Doc 05 AP-2). Money approvals and clinical approvals share one conflict behaviour — staff learn it once.

### 14.8 Workflow 8 — The exceptions screen loading

```
sequenceDiagram
  participant M as Manager
  participant U as SPA (/exceptions)
  participant API as LabFlow API
  M->>U: Open Exceptions
  par Four queries, one screen
    U->>API: GET /api/v1/exceptions/critical-results (A-23, Proposed)
    API-->>U: Critical results, approved > 30 min, no notification record
  and
    U->>API: GET /api/v1/transfers/exceptions
    API-->>U: Transfers open > 24 h; lost list
  and
    U->>API: GET /api/v1/settlements?status=DRAFT
    API-->>U: Drafts awaiting approval (Owner approves; Manager reads)
  and
    U->>API: GET /api/v1/worklist
    API-->>U: Pending counts for the nav badges
  end
  Note over U: Each section renders or fails alone (§8.5). Refetch every 60 s while visible (§7.1).
```

Workflow 8 — Exceptions (§8.5). Composition, not a composite endpoint: four queries with four permission and staleness profiles, one screen.

## 15. Failure handling and test plan

### 15.1 Failure handling

| Failure | SPA behaviour |
| --- | --- |
| Network offline mid-session | The browser's offline signal (and the first failed query) raises the offline banner. Screens keep showing the TanStack Query cache — the last known state, visibly labelled with its age once it is over 2 minutes old. Mutations are blocked at the button with a toast (“You are offline — this was not saved”); nothing is queued for later sending, because a queued clinical or money write that fires an hour later is a hazard, not a feature. On reconnect, `refetchOnReconnect` refreshes stale queries and the banner clears (R3). |
| `401 token_expired` | Workflow 1 (§14): refresh once, retry once. Unrecoverable → §5.4 (draft preserved in memory, login with return-to). |
| `403 forbidden` on a click | The rule is *hidden first*: a control the role may not use is never rendered (FP-6). If a click still earns a `403` — a stale screen, a changed assignment — the toast shows (§7.4) and Sentry notes the disagreement. The API's refusal is the enforcement; the hiding is the courtesy. Both exist, on purpose. |
| `403 subscription_read_only` | §6.4: banner, writes disabled in place, reads untouched, export still available, settlement actions paused. |
| `409 version_conflict` | §7.4 modal (R4). The user's input is preserved behind the modal. Reload is the only way forward. |
| `409 invalid_state_transition` | Toast naming the winning state; the screen refetches and shows the record as it now stands. Two staff racing one sample is a normal day (Doc 03 §10); the UI treats it as information, not as an error worth a modal. |
| `422 validation_error` | Inline per-field errors from the `errors` map (§7.3); focus to the first bad field; the rest of the form untouched. |
| `500`, or any unmapped code | Error panel with Retry and the correlation ID shown as a support reference (§7.4). The ID is the `X-Request-ID` of Doc 01 §11 — the same ID Sentry and the server logs carry, so a phone call to support starts from one string. |
| A screen crashes (render error) | `ScreenBoundary` (§7.4): panel + Reload + Sentry reference; shell stays alive. |
| Empty results | Not a failure. §13.3 copy renders. |

### 15.2 Playwright E2E test plan

Playwright, against a seeded test tenant, mocked at the API boundary where a scenario says “mock”. Projects: Chromium on every CI run; Chromium + Firefox + WebKit nightly (F-6). Tests assert on `code` values and visible words, never on `detail` text (FP-4 applies to tests too).

| # | Scenario | Proves |
| --- | --- | --- |
| FE-01 | Happy path: register patient → invoice → cash payment → collect sample | §8.2, §8.3; server totals shown verbatim; label screen follows collection |
| FE-02 | Result entry → approve → PDF download twice: staff path, then patient path in a fresh context | §12.1, §12.2; G6 click count on the patient path |
| FE-03 | Mock a `FAILED` report\_delivery (and a `hard_bounce:` last\_error) on a report | §8.4 delivery panel: state word + colour; bounce prefix shown as readable words; error toast on the report screen |
| FE-04 | Mock a critical result unrecorded for 31 minutes and a transfer open 25 hours | §8.5: both appear on /exceptions; the exceptions badge counts them |
| FE-05 | Settlement approval race: two sessions, one approves first | §14 workflow 7: `version_conflict` modal; no double approval |
| FE-06 | Switch to Urdu mid-session | §9: `dir="rtl"` on `<html>`; layout mirrors; IDs, money and dates stay LTR with Latin digits; choice survives reload (localStorage) |
| FE-07 | Label print with mocked label response, real print dialog (print-to-PDF) | §11: accession text, patient name, MRN, DOB, collected time, collector on the page; shell and buttons absent; one label per page in a batch of three |
| FE-08 | Patient link open in a fresh browser context with no session; then an expired token | §12.2: PDF reached with no login anywhere; expired → /link-expired with lab name and phone; no login form rendered |
| FE-09 | Owner home dashboard renders its composed panels; one panel's query mocked to fail | §8.1: the failed panel shows its own error tile; the rest render |
| FE-10 | Manager home + settlements: list and detail readable, statement PDF downloads | Doc 05 §4: no approve / send / mark-paid controls rendered |
| FE-11 | Receptionist home (patient queue); TOTP-step accounts walk the §5.1 two-step login | §8.1, §5 |
| FE-12 | Technician home = worklist; order asserted oldest-collection-first against seeded data | §8.4 FIFO; the SPA does not re-sort |
| FE-13 | Pathologist approvals: self-approval attempt refused; range override without a note cannot submit, with a note succeeds and the stored flag is unchanged | RS-6, RS-7 (§8.4) |
| FE-14 | Role redirect: a Technician opens /settlements by URL | §4.3: redirected to / with the role toast; a direct API call also returns 403 (asserted in the same test, defence in depth) |
| FE-15 | Read-only mode, both discovery paths: (a) `tenant-status` answers `mode = "read_only"` at cold load (A-24) — the app opens read-only before any write is attempted; (b) mid-session, mock `403 subscription_read_only` on a write | §6.4: banner appears, write controls disable, lists still load, Owner export still works, settlement actions paused |
| FE-16 | Duplicate patient flow end to end; then transfer receive at the destination branch, including a wrong-branch receive attempt (`sample_not_here`) | §14 workflow 2; §8.3 |
| FE-17 | Amend an approved result on a finalised report | RS-9 / RP-4: original becomes `amended` after the amendment approves; report shows the new version; old version still downloadable by staff |
| FE-18 | Record a critical notification from the exceptions screen path | §8.4, §8.5: the row leaves the exceptions list on refetch; toast fires |
| FE-19 | Token expiry mid-session: force `401 token_expired` on a list call | §5.3: exactly one refresh call (asserted by request count), one retry, no login screen shown, no data loss |
| FE-20 | Offline: go offline with a loaded worklist; attempt a write; reconnect | R3: cached worklist stays visible; write blocked with the offline toast and never sent; reconnect refetches and clears the banner |

## 16. Resolved and open questions

### 16.1 Resolved here

| # | Question | Resolution |
| --- | --- | --- |
| R1 | Which library renders Code128 labels client-side? | **JsBarcode** (MIT, F-2), rendering into SVG from a `useEffect`. Chosen over bwip-js (MIT, F-3 — 100+ symbologies LabFlow does not use, a larger and more complex port) and over react-barcode wrappers (an extra dependency wrapping one imperative call). Reliability in React 18: the library is framework-free DOM code, so there is no React version coupling; the label screen calls it on a ref after the label payload arrives. Label layout and print stylesheet: §11.3, §11.4. |
| R2 | How does the SPA represent money without recomputing it? | **Option (a): display server strings verbatim; no arithmetic.** A Decimal library (option b) was rejected because it exists to do precisely what the SPA must not do — the moment `decimal.js` is in the bundle, someone sums invoice lines “just for display”, and the display and the ledger disagree by a rounding rule. Money arithmetic belongs on the server, where Doc 03's derived-status rules (BL-6) and Doc 05's rounding rules live. The SPA is a display surface (FP-5). Percentages and counts the SPA does show are API values, verbatim. |
| R3 | Offline and patchy connectivity (Doc 01 §5)? | **Option (a): TanStack Query cache + offline banner + retry on reconnect.** Full offline-first with IndexedDB (option b) was rejected: it means storing patient data in the browser (forbidden, FP-3), queuing clinical and money writes for later replay (a hazard, §15.1), and building conflict resolution for a problem v1 does not have — branches work on a LAN-reachable server, and a short outage is a pause, not a second shift. Exact configuration: §7.1 (`staleTime` 30 s default / 15 s queues / 5 min catalog, `gcTime` 5 min, query retry never-on-4xx + 2 on network/5xx, mutation retry 0, `refetchOnReconnect: true`, `refetchOnWindowFocus: true`). |
| R4 | `409 version_conflict` (stale If-Match)? | **Modal, reload, no merge.** “Someone else changed this; here is the current version” — with the changed record's key fields shown, the user's own input preserved behind the modal, and Reload as the way forward (§7.4, workflows 4 and 7). Never auto-merge: the two writers may disagree about a clinical value, and software must not average them. Never retry blindly: a retried write with a fresh token is exactly the overwrite the version exists to prevent. |
| R5 | `403 subscription_read_only` (Doc 04 §11.2)? | §6.4 is the frontend half: the mode is known at cold load from `tenant-status` (A-24, Proposed) and set as an in-memory flag before the login screen renders; a mid-session `403` sets the same flag as backstop. Owner sees an explanatory banner, all roles see writes disabled in place; reads are untouched. Still working: every GET screen, patient report access (exempt, and not part of the staff SPA), and the Owner export. Settlement approval, delivery and mark-paid stay paused until the API accepts writes again (OQ-36). |
| R6 | What is an “SPA notification”? | §13.1: exactly a **toast** (confirmation and information dismiss in 5 s; errors stay until dismissed) or a **nav badge** (a count of pending work, from a list query the SPA already makes). No browser Notification API, no push, no service worker in v1. Drafts-ready is the badge on Settlements, sourced from `GET /settlements?status=DRAFT` — no row, no email, no extra call (Doc 06 §1.4). |
| D-1 | Error boundary UX: crash to a reload screen, or degrade? | **Degrade.** A route-level `ScreenBoundary` (§7.4) catches per screen: the shell, nav and other routes stay alive; the crashed screen shows a panel with Reload and the Sentry reference. A root boundary covers the shell itself. A lab counter PC mid-queue must never need a browser restart to keep working the queue. |
| D-2 | Accessibility scope in v1 | **Baseline now, audit later.** v1 commits to: every form field labelled (Radix primitives carry the ARIA, F-5), visible focus on every interactive element, keyboard navigation of every flow in §8, and the §3.1 colour rules (1.4.1 by construction, contrast per 1.4.3 for text tokens). A full WCAG 2.2 AA audit is deferred post-v1 — OQ-50 — because an audit against screens that are still changing certifies a moving target; the baseline above is the part that is expensive to retrofit, so it is not deferred. |
| D-3 | Which shadcn/ui components does v1 import? | Exactly these, copied in and owned (F-5): Alert, AlertDialog, Badge, Button, Card, Dialog, DropdownMenu, Form, Input, Label, Popover, Select, Separator, Skeleton, Table, Tabs, Textarea, Toast, Tooltip. Anything not on this list is not added ad hoc — it joins the list by amending this row, so the component surface stays reviewable. Toast behaviour in §13 is implemented on the Toast component; badges on Badge. |

### 16.2 Open questions

| # | Question | Owner | Needed by |
| --- | --- | --- | --- |
| OQ-49 | Exact Playwright test IDs (`data-testid` naming) and final UI copy ownership: do the test-ID convention and the English copy sign-off live in Doc 09 (standards) or Doc 10 (launch)? §15's tests are written against roles and visible words until this is answered; no scenario depends on the answer. | Doc 09 or Doc 10 — to be assigned | FE suite hardening; not needed to start the build |
| OQ-50 | Full WCAG 2.2 AA audit: which release carries it, and against which assistive-technology matrix (screen readers, zoom levels)? D-2 fixes the v1 baseline; the audit itself is unscoped until a release owns it. | Doc 10 | Launch readiness |

No other open questions are raised by this document. Earlier questions this document touched are already resolved where they were owned: OQ-28 and OQ-42 in Doc 06, OQ-31 and OQ-36 in Doc 05.

## 17. Proposed amendments

These need endpoints Docs 03–06 do not define. All are **Proposed**: the screens that use them are specified in full in §8 and built as specified; acceptance folds each route into its owning document's endpoint list, the pattern Doc 06 used for A-19 and A-20.

| # | Amendment | Why it is needed | Interim behaviour |
| --- | --- | --- | --- |
| A-21 | **Auth routes** (Proposed — for Doc 08 / Doc 01's auth namespace): `POST /api/v1/auth/login` → session or `{totp_required: true}`; `POST /api/v1/auth/totp/verify` → session; `POST /api/v1/auth/logout` → invalidates the refresh cookie server-side. Session shape: `{access, expires_in, user {id, name, role, branch_ids}}`. | Only `POST /api/v1/auth/refresh` is defined in Docs 01–06 (ADR-005). The SPA cannot sign a user in, verify a TOTP code, or end a server session without these three. Doc 03 §6.1 defers the auth mechanism to Doc 08; this amendment gives Doc 08 the exact client contract to ratify or amend. | §5 is written against these shapes. Failure modes are §7.4's. If Doc 08 changes a shape, the change is confined to the SPA's single auth module. |
| A-22 | **Staff list** (Proposed — for Doc 04 §15.2): `GET /api/v1/staff` → cursor page of staff summaries (id, name, email, role, TOTP state, branch count). Roles: O; M sees own branches' staff. | Doc 04 §15.2 defines branch assignment per staff member (`GET / PUT /staff/{id}/branches`) but no way to enumerate staff. The assignment screen (§8.5) cannot start from an ID it has no way to learn. No other field or route is proposed: staff account creation, credential resets and TOTP enrolment stay Doc 08's surface, and this document proposes nothing about them. | The staff screen ships against this shape. Without acceptance it can only render assignments for staff reached by direct link — which is to say, it waits for A-22. |
| A-23 | **Critical exceptions list** (Proposed — for Doc 03 §6): `GET /api/v1/exceptions/critical-results` → approved results with `flag = critical`, approved more than 30 minutes ago, with no `critical_notification` row; each row carries the result, sample and patient identifiers and the approval time. Roles: O M P. Read-only. | The one part of the exceptions screen that cannot be composed (§1.4, gap 3). The worklist lists unapproved work; the critical list is by definition approved work. No existing endpoint can produce it, and no client-side filter can fix that — the data is not on any response the SPA receives. This is a query over two Doc 02 tables (`result`, `critical_notification`) with Doc 03 §8.5's own 30-minute rule; it invents no rule and stores nothing. | The exceptions screen ships with its transfers and drafts sections live; the critical section renders from this route as specified. Doc 06 already assigned the list's UI to this document; A-23 is the read it stands on. |
| A-24 | **Tenant mode on tenant-status** (Proposed — for Doc 04 §6.3): the `GET /api/v1/tenant-status` response gains one field — `{slug, name, status, mode}`, where `mode` is `"read_only"` exactly when the tenant is in Doc 04 §11.2 read-only mode and `"full"` otherwise. No other field changes; the route stays the one pre-auth tenant call. | Without it, the SPA learns read-only mode only when the first write fails with `403 subscription_read_only`: an Owner signing in to a past-due lab sees a fully functional-looking app — every button clickable — until the first click fails. Doc 07 is where the SPA decides what to show on cold load, and this is the one field that decision needs. The alternative — a subscription-mode hint on the login response — was considered and not proposed: `tenant-status` is called before login, on every cold load, and already carries the tenant's public state; the login response is Doc 08's contract (A-21) and need not grow a second copy of the same fact. | §6.1 and §6.4 are written against this field. Until it is accepted, the lazy `403` path specified in §6.4 is the fallback: behaviour is identical once the flag is set — only the moment of discovery differs. |

**Considered and not proposed.** A composite `GET /exceptions` endpoint: rejected — the sections differ in owner document, permission profile and refresh behaviour, and composition costs the SPA four parallel queries it mostly makes anyway (workflow 8). A client-side Decimal library: rejected in R2. Any backend column for UI state (read/unread badges, toast history, dashboard preferences): refused — badges are computed from list queries, toasts are ephemeral, and no UI preference in v1 is worth a column in a tenant schema.

## 18. What is NOT built in v1

- **No browser push notifications, no Notification API, no service worker.** SPA notification means toast + badge (§13). A service worker would also be a second cache of patient-adjacent state to reason about (FP-3).
- **No offline-first.** TanStack Query's in-memory cache and the offline banner are the whole offline story (R3). No IndexedDB, no queued writes, no background sync.
- **No native mobile app.** The SPA is the only client. Staff phones are not a v1 target; patient phones get the public report page, which is a web page.
- **No tablet-specific layout.** One responsive layout; narrow widths must not break, but no screen is designed for a tablet.
- **No per-user theme customisation** beyond following the OS light/dark setting with the §3.1 tokens. No brand-colour picker, no density setting.
- **No patient portal.** The patient surface is the report link and the expired page (Doc 01 OQ-07) — no accounts, no history, no inbox.
- **No partner portal.** Partners are record-only in v1 (Doc 05 §15): no login, no dashboard of their own; the statement PDF is their interface.
- **No languages beyond English and Urdu.** The namespace structure (§9) admits more later; none ships.
- **No print server, no silent printing.** Labels print through the browser's print dialog (§11). No direct-to-printer path, no print queue.
- **No CSV / Excel exports from the SPA.** Data leaves through the Owner export path (Doc 04 §4.3, §15.2) — one audited door, with the secrets exclusion list — not through per-screen download buttons.
- **No optimistic updates on clinical or money writes.** A payment, a result, an approval: the screen waits for the server's answer and shows that. Optimistic UI on a ledger or a clinical state machine would eventually show a state that never existed.
- **No data-fetching Suspense** (F-8). Route code-splitting with `React.lazy` and skeleton fallbacks only.
- **No SPA-side PDF generation.** PDFs are the server's documents (Doc 03 §9, Doc 05 §8); the SPA opens them (§12) and prints labels (§11), nothing more.

## 19. Interview talking points

**JWT in memory, refresh in an httpOnly cookie — why not localStorage?** Because XSS is the realistic threat to a lab counter PC, and a token in `localStorage` is a token any script bug hands to an attacker, valid until it expires, usable from anywhere. In memory, the access token dies with the tab and cannot be read out of storage; the refresh token is httpOnly, so script cannot read it at all, and it is scoped to `/api/v1/auth/`, so it rides only the calls that need it. The cost is one silent refresh on reload. We pay it gladly (ADR-005, §5).

**One origin, no CORS — how much does it simplify?** Almost everything annoying about browser auth disappears: no preflight, no origin allow-lists to keep in sync, cookies behave, the refresh flow needs no cross-origin credential gymnastics, and a whole class of “works on staging, fails in production” bugs cannot exist. One Caddy, one origin, API and SPA — chosen in Doc 01 §15, cashed in here.

**Tenant from host — isolation that is structural.** The SPA cannot send the wrong tenant ID because it never sends a tenant ID. There is no header to forge, no query param to tamper with, no “lab switcher” to abuse: the host picks the schema before the SPA's first API call, and everything after is that tenant's world. Client-side, tenant safety is not a check we remember to write; it is a field that does not exist (§6.1).

**TanStack Query's cache is the offline mode — why no IndexedDB?** Because offline-first for clinical and money data is not a cache, it is a second database with a sync protocol and a conflict policy, storing patient data in a browser store we promised never to touch (FP-3). The actual v1 problem is smaller: a connection drops for ten minutes and the bench should keep seeing the worklist. An in-memory cache plus an honest banner plus blocked writes solves the real problem and refuses the fake one (R3).

**Money as strings, never recomputed — the class of bug it kills.** Every “the screen said 1,249.99 but the invoice says 1,250.00” bug ever written comes from two pieces of code doing the same arithmetic slightly differently. If the browser does no money arithmetic, that bug class has one member left — the server's — and the server has Doc 03's derived-status rules and tests guarding it. A display surface that cannot compute cannot disagree (R2).

**Barcode client-side, no label endpoint — the barcode is the record.** A label endpoint that accepted text would let anyone print a tube label for anything — a sample that does not exist, a name typed from memory. By rendering only from `GET /samples/{id}/label`, the printed barcode is guaranteed to be the stored accession of a real sample, and every print is auditable against the record. The barcode is not a picture of the data; it is the data, encoded (§11).

**Version conflict as a modal, not an auto-merge.** Auto-merge is a promise that two people's edits to a clinical result can be woven together by software. They cannot — not safely. A modal that stops the work, shows the current version, and makes a human re-decide is friction in exactly the right place: stale writes to results and settlements fail loudly, once, in front of the person who can resolve them (R4).

**SPA notification = toast + badge — why no push?** Push needs a service worker, a permission prompt, a subscription store, and a delivery guarantee story — four systems to tell a pathologist something the approvals badge already tells her when she looks at the screen she works in all day. Drafts-ready as a badge (Doc 06 §1.4) is the pattern at its best: the signal lives where the work is done, costs no infrastructure, and cannot fire at 3 a.m. When a notice truly must leave the building, that is email — Doc 06's job, with rows and retries — not a browser API (§13).

## 20. Glossary

**SPA notification** a toast or a nav badge, and nothing else (§13.1) · **Toast** a transient message in the shell's toast container; confirmations dismiss in 5 s, errors stay until dismissed · **Badge** a pending-work count on a nav item, sourced from a list query · **Return-to** the path stored in `/login?returnTo=` so a session interruption lands the user back where they were · **Single-flight refresh** the rule that any number of simultaneous `401`s share one refresh call (§5.3) · **Screen boundary** the route-level error boundary component that turns a screen crash into a panel with a Reload (§7.4) · **Skeleton** a grey placeholder shaped like the content it precedes, shown while a query loads · **Verbatim money** a money string displayed exactly as the API sent it, prefix added, nothing recomputed (§10) · **Logical property** a direction-relative CSS property (`margin-inline-start`, Tailwind `ms-*`) that mirrors automatically under RTL (§9.2) · **Label payload** the stored fields `GET /samples/{id}/label` returns, from which the label is rendered (§11) · **Read-only flag** the in-memory SPA state set at cold load from `tenant-status` `mode` (A-24), or by the first `subscription_read_only` response mid-session, driving the banner and disabled writes (§6.4) · **Design token** a named colour or style value from §3.1, shared by every component · **Platform mode** the same SPA build running on the apex host for the Super Admin (§4.4) · **Proposed** anything beyond Docs 01–06 as written — listed in §17, not yet ground truth.

End of Doc 07. Next: Doc 08 — Security, Auth and Retention, which owns the final auth contract behind A-21 and the retention answers (OQ-32, OQ-43) the frontend displays but does not decide.
