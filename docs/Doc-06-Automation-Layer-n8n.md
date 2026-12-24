> Converted from `docs/LabFlow Doc 06_ Automation Layer (n8n).html` (LabFlow repo, `main`) on 2026-12-03.
> Inline SVG diagrams in the original are shown as their text labels —
> see the original HTML file for the visual diagram.

# LabFlow — Doc 06: Automation Layer (n8n)

Doc 06 of 10 · v1.0 · 2026-10-20 · Depends on Doc 01 v2.2, Doc 02 v1.3, Doc 03 v1.3 · Doc 04 v1.1, Doc 05 v1.0

Signed webhooks from Django to n8n, the event and workflow catalogues, delivery callbacks on the tenant host, PDF attachment handling, bounce handling, and retry behaviour.
Audience: the developer building LabFlow v1. Stack comes from Doc 01, the schema from Doc 02, report behaviour from Doc 03, tenancy behaviour from Doc 04, settlement behaviour from Doc 05 — none is re-decided here.

## 1. Purpose, scope, inputs, consistency check

### 1.1 Purpose

Doc 01 fixed the architecture and the n8n protocol in outline (§13). Doc 02 fixed the delivery tables. Doc 03 fixed how reports reach patients. Doc 05 fixed how statements reach partners, and left the n8n workflow internals to this document (OQ-42). This document fixes the automation layer: what happens between Django and n8n, and back.

After reading it, a developer should be able to build the webhook emitter, the four callback endpoints, and the n8n workflows without inventing rules. Anything this document needs that Doc 01 or Doc 02 does not have is marked **Proposed** and listed in §15.

**n8n is a transport, not a brain.** Every decision — who gets a message, what it says, when a delivery has failed for good — is made in Django and recorded in Doc 02 tables. n8n carries out one instruction at a time and reports back. If n8n vanished tomorrow, no LabFlow data would be lost: every unsent message would still be a row in a tenant schema, waiting.

### 1.2 Scope

| In scope here | Owned elsewhere |
| --- | --- |
| The signed webhook contract: payload, HMAC, timestamp, idempotency (§5) | Report delivery behaviour and state machine (Doc 03 §5.6) |
| The event catalogue: every event Django emits to n8n (§6) | Settlement lifecycle and delivery behaviour (Doc 05 §7, §9) |
| The n8n workflow catalogue and node chains (§7) | Tables, columns, status values (Doc 02 §5.7, §5.9, §5.10) |
| PDF attachment handling for statement email (§8) | Report PDF content and layout (Doc 03 §9) |
| Delivery outcomes: success, soft failure, hard bounce (§9) | Statement PDF content and layout (Doc 05 §8) |
| The callback endpoints n8n calls (§10) | Tenant lifecycle, read-only mode (Doc 04 §11) |
| Answers to OQ-42 (settlement email internals) and OQ-28 (critical escalation) (§14) | n8n configuration values (Doc 10); n8n operations and runbooks (Doc 09) |

### 1.3 Inputs

**Doc 01 — Architecture Overview v2.2.** §12 Flow A (sample collected webhook), Flow B (report delivery), Flow C (settlement delivery); §13 in full (payload shape, HMAC-SHA256 with `N8N_WEBHOOK_SECRET`, 5-minute timestamp rule, idempotency keys, callback on the tenant host, `N8N_CALLBACK_KEY` plus `_NEXT`, wa.me click-to-send, Beat retry schedule, no custom dead-letter queue); §14 (security, Sentry strips patient fields); §15 (Compose services and networks: edge and internal; n8n cannot reach postgres).

**Doc 02 — Database Schema v1.3.** The only source of truth for tables, columns and status values. §5.7 (`report_delivery`), §5.9 (`notification`, `notification_template` — seeded keys `sample_collected`, `report_ready`, `report_link_resend`, `settlement_ready`), §5.10 (`webhook_delivery`), §8 (service API keys live in env only, no table).

**Doc 03 — Core Lab Modules v1.3.** §5.4 (`samples.notify_rejection`), §5.5 (`results.notify_critical`), §5.6 RP-6 (`reports.deliver`, delivery rows per channel, template in the tenant default language), §6.7 (report endpoints, unchanged), §6.8 (patient link access marks `OPENED`), §8.5 (critical results and the 30-minute rule), §11 (exceptions list), §13.2 (OQ-28, assigned here).

**Doc 04 — Multi-Branch and Tenancy v1.1.** §10.2 (`report_default_language` covers all patient-facing messages, A-16), §11 (subscription states; past-due read-only mode), §13.2 (every tenant Celery task carries `tenant_slug` first, enters `tenant_context`, resets in `finally`; Beat fans out one child task per active tenant, never a schema loop), §13.3 (cache prefixes), §13.4 (storage prefix `tenants/<slug>/`).

**Doc 05 — Revenue-Share Module v1.0.** §7.3 (settlement `APPROVED → SENT` only on the delivery callback), §9 DL-1 to DL-7 (email only, `settlement_ready` notification row, 15-minute Beat sweep, manual re-send creates a fresh row, PDF always downloadable), §11 workflows 5 and 6, §12.8 (delivery-failure observability), §13.2 (OQ-42, assigned here).

### 1.4 Consistency check against Docs 01, 02, 03, 04 and 05

Result: PASS. No conflict with Docs 01–05.

Every event name, status value and column named in this document was checked against a real section of Docs 01–05. The four tables below are the ground truth this document builds on.

| Table (Doc 02) | Columns used here | Key constraint |
| --- | --- | --- |
| `webhook_delivery` (§5.10) | `id`, `event`, `idempotency_key`, `payload_jsonb`, `status`, `attempts`, `next_attempt_at`, `last_error`, `created_at`/`updated_at` | `idempotency_key` UNIQUE (`uq_webhook_delivery_idempotency_key`). `status`: `PENDING | SENT | FAILED` |
| `notification` (§5.9) | `id`, `template_key` NULL, `recipient_type`, `recipient_id` NULL (plain UUID, no FK), `channel`, `status`, `attempts`, `next_attempt_at`, `last_error`, `idempotency_key` | `idempotency_key` UNIQUE. `recipient_type`: `patient | partner | staff`. `status`: `PENDING | SENT | FAILED` |
| `notification_template` (§5.9) | `key`, `locale` (`en | ur`), `channel` (`email | whatsapp`), `subject` NULL (email only), `body`, `template_context_schema` | UNIQUE (`key`, `locale`, `channel`). Seeded keys: `sample_collected`, `report_ready`, `report_link_resend`, `settlement_ready` |
| `report_delivery` (§5.7) | `id`, `report_id` FK → `report`, `channel`, `status`, `whatsapp_url` NULL, `attempts`, `next_attempt_at`, `last_error`, `created_at`/`updated_at` | `channel`: `email | whatsapp`. `status`: `PENDING | SENT | FAILED | BOUNCED | OPENED`. Partial index on (`status`, `next_attempt_at`) drives the 15-minute retry task |

**Section numbering.** The brief for this document named the proposed-amendments section as §14 in one paragraph and §15 in its detailed section list. This document follows the detailed list: observability is §13, resolved and open questions are §14, proposed amendments are §15. The test plan sits inside §12, following Doc 05's shape, so the numbering holds.

**Two gaps found.** Both are small. Both are listed as Proposed amendments in §15. Neither blocks the design.

| # | Gap | Amendment | Interim behaviour |
| --- | --- | --- | --- |
| 1 | The callback routes `/api/v1/webhooks/n8n/*` (§10) are not defined in Doc 03 or Doc 04. They are a new route namespace. | A-19 (Proposed): the callback namespace, four routes specified, three built in v1 | The routes are specified in full in §10 and built as specified; acceptance folds them into the Doc 03 §6 route list |
| 2 | The rejection notice (Doc 03 §5.4) is rendered from `notification_template`, but Doc 02 §5.9 seeds only four keys and none of them is a rejection key. | A-20 (Proposed): seed key `sample_rejected`, `en` and `ur` rows | The notice is specified in §6; the key name is used consistently until Doc 02 accepts it |

**Three things that look like gaps and are not.**

- **Hard-bounce marker.** §9 distinguishes a hard bounce from a soft failure with a `last_error` prefix sentinel (`hard_bounce:`) plus `next_attempt_at = NULL`. Doc 02 already gives both columns on `notification` and `report_delivery`. No new column is needed, and none is proposed (§15).
- **`message_id`.** The notification callback body (§10) accepts an optional `message_id`. No Doc 02 column stores it, and Doc 06 does not propose one: in v1 it is accepted, logged with the callback, and not persisted on the row. Its exact meaning is OQ-48 (§14).
- **Drafts-ready notice.** Doc 05 ST-8 notifies the Owner that settlement drafts are ready, using the `notification` pattern. Doc 05 names no event and no template key for it, and Doc 06 does not invent either. In v1 that notice is an in-SPA item only. No n8n delivery is catalogued for it.

**Event check.** Every event in §6 traces to a source: `sample.collected` to Doc 01 Flow A, `report.ready` and `report.amended` to Doc 03 §5.6, `sample.rejected` to Doc 03 §5.4, `result.critical` to Doc 03 §8.5, `settlement.approved` to Doc 05 §9. No other section of Docs 01–05 names a delivery through n8n, so no other event exists. Two of the six (`report.amended`, `result.critical`) deliberately cause no n8n delivery in v1; §6 says why for each.

### 1.5 Assumptions

- **AS-1.** One n8n instance serves all tenants (Doc 01 §15 runs one n8n Compose service). There is no per-tenant n8n (§16).
- **AS-2.** Platform staff operate n8n. Tenants never see it, log into it, or configure it (§4).
- **AS-3.** Django and n8n run on the same VPS (Doc 01 §15) with clocks kept in step by the host OS. The 5-minute timestamp window assumes skew stays well under 5 minutes (§5, §12).
- **AS-4.** Email leaves through one SMTP provider account for the whole platform. Which provider is OQ-46 (§14); the choice changes no rule in this document.
- **AS-5.** Message text is rendered by Django from `notification_template` before the webhook fires. n8n never reads a LabFlow table, so it cannot fetch a template (§4, §7).
- **AS-6.** Dates and times in payloads are UTC, ISO 8601. Display converts to Asia/Karachi in the SPA, as everywhere else.

## 2. Research findings

Each finding states what was found, the source, and what it changes here. One topic is covered by Doc 01 and is referenced, not re-researched: WhatsApp Business API pricing (F-6).

| # | Finding | Effect here |
| --- | --- | --- |
| F-1 | **HMAC is the standard way to sign a webhook.** RFC 2104 defines HMAC: a keyed hash that proves a message came from a holder of the shared secret and was not altered. HMAC-SHA256 over the raw body, sent in a header, is the pattern used by major webhook senders. Source: [RFC 2104 — HMAC: Keyed-Hashing for Message Authentication](https://www.iana.org/go/rfc2104). | Confirms Doc 01 §13 unchanged: Django signs the raw body with `N8N_WEBHOOK_SECRET` and sends the hex digest in `X-LabFlow-Signature` (§5). The signature covers the exact bytes sent — any re-serialised body fails verification (AU-33). |
| F-2 | **n8n does not verify HMAC signatures by itself.** The Webhook node accepts the request; signature verification is a step the workflow author adds immediately after the trigger, computing HMAC over the raw body and comparing in constant time, before any side effect runs. Sources: [Verify webhook signatures in n8n (Stripe, GitHub, raw body) — Lumadock](https://lumadock.com/tutorials/n8n-webhook-security); [Secure Webhooks in n8n — RapiDevelopers](https://rapidevelopers.com/n8n-tutorial/how-to-secure-webhooks-in-n8n). | Every workflow in §7 has the same shape: Webhook trigger → verify (HMAC, timestamp) → dedupe → act → callback. A failed verify stops the workflow before anything is sent. Verification is workflow code, so it is reviewed like code (§7). |
| F-3 | **A client-generated unique key makes retries of a POST safe.** The IETF HTTPAPI draft for the `Idempotency-Key` header defines the pattern: the client generates one unique value per logical operation (a UUID is recommended), the server recognises repeats of the key and does not repeat the work. Source: [The Idempotency-Key HTTP Header Field — IETF draft](https://datatracker.ietf.org/doc/html/draft-ietf-httpapi-idempotency-key-header-00). | LabFlow carries the key in the payload body rather than a header, because the same key must survive the trip Django → n8n → callback and live on the `webhook_delivery` row. The pattern is the draft's; the transport is Doc 01 §13's (§5). |
| F-4 | **SMTP failures split cleanly into temporary and permanent, and the reply class digit says which.** A 4xx reply is temporary (try again later); a 5xx reply is permanent (the same send will fail again). RFC 3463 enhanced status codes add detail: `5.1.1` is “bad destination mailbox address” — the mailbox does not exist; `4.2.2` is a mailbox over quota — full now, maybe fine later. Sources: [What SMTP replies and enhanced status codes mean — GreenArrow](https://www.greenarrowemail.com/blog/what-smtp-replies-enhanced-status-codes-mean-why-you-should-care); [A guide to email bounce codes — Mailmodo](https://www.mailmodo.com/guides/email-bounce-codes/). | §9's rule is mechanical: the SMTP reply class decides. `4xx` → soft failure, retry on the sweep. `5xx` → hard failure, `hard_bounce:` sentinel, retries stop. n8n copies the SMTP code and text into the callback's `last_error`; it does not interpret them. Django classifies. |
| F-5 | **A 5-minute timestamp tolerance is the common replay window.** Widely used webhook verifiers reject signatures whose timestamp is more than about 5 minutes old, which bounds how long a captured request stays useful to an attacker while tolerating normal clock skew. Source: [Verify webhook signatures in n8n — Lumadock](https://lumadock.com/tutorials/n8n-webhook-security) (Stripe-style verification with a 300-second tolerance). | Confirms Doc 01 §13's 5 minutes. §5 states the point plainly: the window is a replay guard, not a claim that the two clocks agree to the second (§12, AU-32). |
| F-6 | **WhatsApp Business API pricing moved to per-message in 2025 — Unverified.** Doc 01 §13 records this with “as far as I know” and instructs that pricing be checked before relying on any free tier. Per the brief for this document, the topic is not re-researched here. | No effect on v1. WhatsApp stays a staff-clicked `wa.me` link (Doc 01 §13). The Cloud API remains the upgrade path and is not built (§16). No cost figure appears anywhere in this document. |
| F-7 | **n8n's default single-process mode has a throughput ceiling; queue mode is the documented way past it.** n8n's own benchmark shows the single mode saturating under load while queue mode — webhook intake separated from workflow execution, workers pulling from Redis — handled the same load with no failures. Source: [The n8n scalability benchmark — n8n blog](https://blog.n8n.io/the-n8n-scalability-benchmark/). | Doc 01 §15 runs one n8n service in regular mode, and v1 keeps that: LabFlow's load is a handful of emails per report and one statement run per month per tenant. Queue mode needs its own Redis-backed worker topology and is a scaling decision for Doc 10, not a v1 need (§16). The retry design (§9, §12) never depends on n8n being up — that is what makes a single instance acceptable. |

## 3. Design principles

Doc 03's principles P-1 to P-10 govern the lab modules, and P-1 (patient safety first) still outranks everything here. These govern the automation layer.

| # | Principle | What it means here |
| --- | --- | --- |
| AP-1 | **n8n is a transport, not a brain.** | n8n makes no decisions. It does not choose recipients, templates, or retries. Django decides, records the decision as a row, and hands n8n one instruction. |
| AP-2 | **Every send is a row first.** | No row, no send. The `webhook_delivery` row and the `notification` or `report_delivery` row exist before the webhook fires. If the process dies between deciding and sending, the row is the recovery. |
| AP-3 | **The callback is the truth.** | A send is not done when n8n accepts the webhook, and not done when n8n sends the email. It is done when the callback lands and Django records it. Doc 05 DL-3 states the same rule for settlements; §9 applies it everywhere. |
| AP-4 | **Idempotency at both ends.** | The same `idempotency_key` travels out with the webhook and back with the callback. Retries are safe in both directions: n8n does not send twice for one key, and Django does not apply one outcome twice (§5). |
| AP-5 | **Failure is a state, not an exception.** | Every failure lands as a visible row state — `FAILED` with `last_error` set — that a sweep can retry and a person can inspect. There is no dead-letter queue and no silent drop (Doc 01 §13). |
| AP-6 | **Least data in flight.** | A payload carries only what its message needs: a link, a name, an address, a rendered text. n8n holds nothing after the workflow ends. Sentry strips patient fields before an error leaves the platform (Doc 01 §14). |
| AP-7 | **One n8n, and tenant isolation does not depend on it.** | The same workflows serve every tenant. Isolation comes from the callback landing on the tenant's own host, the `tenant_slug` match, and the row living in that tenant's schema — never from n8n-side routing or n8n-side data. |
| AP-8 | **Money never rides this layer.** | No event payload carries a share amount, an invoice amount, or any money figure. A settlement payload carries identifiers, a period, and the rendered statement PDF — the figures are inside the PDF, which LabFlow rendered. If a future payload ever must carry money, it is Decimal-as-string, per Doc 03 §6.1. |

## 4. The n8n role and the trust boundary

n8n sits outside the trust boundary of LabFlow data. It is a delivery tool the platform operates, in the same class as the SMTP provider itself: it sees a message because it is asked to carry it, and it keeps nothing.

### 4.1 What n8n is allowed to do

- Receive a signed webhook from Django, verify it, and run the one workflow the `event` names (§5, §7).
- Send email through the platform's SMTP credential, with the subject, body, recipient and attachment exactly as given in the payload.
- Build a `wa.me` click-to-send URL for WhatsApp events and return it in the callback. Building the URL is all it does; a staff member clicks it and sends from their own WhatsApp (Doc 01 §13).
- Call back to the `callback_url` in the payload — one of the §10 endpoints, on the tenant's own subdomain — and report the outcome.
- Keep its own execution logs for operations (Doc 09). Those logs are platform operations data, not LabFlow records.

### 4.2 What n8n is never allowed to do

- **Never read PostgreSQL.** n8n has no database credential and no network path to postgres. Doc 01 §15 defines two Compose networks, edge and internal, and states it plainly: n8n cannot reach postgres. The boundary is enforced by the network, not by politeness.
- **Never write to a LabFlow table** except through the callback endpoints in §10. Those endpoints are the only doors, and each one checks the callback key and the tenant slug before it touches a row.
- **Never hold patient data beyond the in-flight payload.** A workflow receives the fields its message needs, uses them, and ends. No workflow stores patient data in n8n, writes it to a file, or passes it to any other service.
- **Never send a message LabFlow did not ask for.** Every send begins with a signed webhook that names a `webhook_delivery` row. n8n has no schedules of its own for LabFlow messages, no lists, and no templates of its own — the message text arrives rendered, in the payload (AS-5).
- **Never render a PDF.** Reports and statements are rendered by Django with WeasyPrint (Doc 03 §9, Doc 05 §8). n8n transports bytes; it does not create them (§8, §16).

### 4.3 Ownership

Platform staff own n8n: the instance, the workflows, the SMTP credential, and the two secrets (`N8N_WEBHOOK_SECRET`, `N8N_CALLBACK_KEY`). Tenants never touch it — no tenant login, no tenant workflow, no tenant-visible setting. A tenant experiences n8n only as “the email arrived” or “the delivery shows FAILED”. Workflow definitions are platform code: they are reviewed and deployed like code (Doc 09 owns operations, Doc 10 owns configuration values).

**Why the boundary is this strict.** n8n is a general automation tool with a broad plugin surface, running outside Django's permission system. If it could read the database, every tenant's data would depend on the security of a tool that was never designed to hold it. The design instead gives n8n exactly two capabilities — receive a signed instruction, report an outcome — and takes everything else away at the network layer, where a workflow mistake cannot undo it.

## 5. The signed webhook contract

This is Doc 01 §13's protocol, written out in full. It does not change the protocol; it pins the details a developer needs: headers, check order, error codes, rotation.

### 5.1 Outbound: Django → n8n

When a module decides a message must go out, Django does three things in order:

1. Writes the delivery rows: one `webhook_delivery` row (status `PENDING`, `attempts = 0`) and the matching `notification` or `report_delivery` row (status `PENDING`). Both carry the same `idempotency_key`.
2. Builds the payload and stores it, unchanged, in `webhook_delivery.payload_jsonb`. A retry re-sends this exact payload. Nothing is rebuilt.
3. POSTs the payload to the n8n webhook URL for the event, signed as below.

```
{
  "event": "settlement.approved",
  "tenant_slug": "city-diagnostics",
  "callback_url": "https://city-diagnostics.labflow.app/api/v1/webhooks/n8n/settlement-delivery",
  "idempotency_key": "3f8c2e1a-7b4d-4e5f-9a1c-0d2b3e4f5a6b",
  "timestamp": "2026-10-20T08:15:30Z",
  "data": { }
}
```

The payload shape is Doc 01 §13's, unchanged. `data` is per-event; §6 defines it for each event.

| Part | Rule |
| --- | --- |
| Signature | HMAC-SHA256 over the **raw request body**, keyed with `N8N_WEBHOOK_SECRET` (env only, Doc 02 §8). The hex digest travels in the header `X-LabFlow-Signature`. Both sides sign and verify the exact bytes; a re-serialised body with different spacing fails (F-1, AU-33). |
| `timestamp` | ISO 8601 UTC, set when the payload is built. n8n rejects a webhook whose timestamp is more than **5 minutes** old. This is a replay guard, not a clock-accuracy claim (§5.2). |
| `idempotency_key` | A UUID generated by LabFlow, stored on the `webhook_delivery` row, UNIQUE in the database. n8n de-duplicates on it (§5.3). |
| `callback_url` | One of the §10 endpoints, on the tenant's own subdomain, chosen by event. n8n calls exactly this URL back. It does not build callback URLs itself. |
| n8n's reply to the POST | A 2xx reply means “webhook accepted”. Django then sets the `webhook_delivery` row to `SENT` — the *webhook* was delivered. It says nothing about the email. The email's outcome arrives later, by callback (AP-3). A non-2xx reply or a timeout leaves the row `PENDING` with `attempts` incremented and `next_attempt_at` set; the sweep retries it (§12). |

### 5.2 The timestamp rule

- **TS-1.** n8n's verify step reads `timestamp` first. If it is more than 5 minutes in the past, the workflow stops. No side effect, no callback. The webhook is treated as a replay or a stale retry.
- **TS-2.** A rejected-stale webhook is not retried by re-sending the same payload — its timestamp would only get older. When the Beat sweep retries a `webhook_delivery` row, Django re-stamps `timestamp` at send time and re-signs. The stored `payload_jsonb` keeps the original `timestamp` for audit; the wire copy is re-stamped. The `idempotency_key` never changes, so n8n still recognises the delivery.
- **TS-3.** The window is generous on purpose. Both processes run on one VPS (AS-3). A skew large enough to break a 5-minute window is a host fault, and it shows up as verify failures in n8n's log and a rise in `PENDING` rows — both alerted (§13).

### 5.3 The idempotency key

- **IK-1.** One key names one logical delivery. A manual re-send is a *new* logical delivery: new rows, new key (Doc 05 DL-6). A sweep retry is the *same* logical delivery: same rows, same key.
- **IK-2.** n8n's dedupe step checks the key against the keys it has already processed, before any side effect. A key it has seen ends the workflow with no send and no second callback. This is what makes the §12 crash case safe.
- **IK-3.** The hard guarantee lives in LabFlow, not in n8n. The key is UNIQUE on `webhook_delivery` and on `notification`, and every callback is idempotent by key (§5.4). If n8n's own dedupe record is ever lost, a duplicate send is possible but a duplicate *state change* is not: the second callback returns the row's current state and applies nothing (§10).

### 5.4 Inbound: n8n → Django (the callback)

The callback is a POST to the payload's `callback_url`. It carries the header `X-LabFlow-Callback-Key` with the value of `N8N_CALLBACK_KEY` (or `N8N_CALLBACK_KEY_NEXT` during rotation, §5.5). The body carries `tenant_slug` and the same `idempotency_key` as the outbound webhook. Django checks, in this order:

| Order | Check | Failure |
| --- | --- | --- |
| 1 | The path is one of the §10 routes | `404 not_found` |
| 2 | `X-LabFlow-Callback-Key` matches the current key or, during rotation, the `_NEXT` key | `401 unauthorized_callback` |
| 3 | The host resolves to a tenant (normal subdomain resolution, Doc 04) | `404 not_found` |
| 4 | The body's `tenant_slug` equals the resolved tenant's slug (Doc 01 §13) | `403 tenant_slug_mismatch` |
| 5 | A row exists for the `idempotency_key` in this tenant's schema | `409 row_not_ready` — the callback outran the outbound write; n8n retries the callback (§12) |
| 6 | The reported outcome can apply to the row's current state (§9) | `409 state_conflict` if it contradicts a final state; `200` with the current state if the row is already final and the outcome agrees |

- **CB-1.** A callback delivered twice must not double-apply. The second delivery of the same outcome returns `200` with the row's current state and changes nothing (IK-3).
- **CB-2.** A failed check changes no state. A `401` or `403` callback is logged with its source and counted; a non-zero rate of either is an alert, because in normal operation it never happens (§13).
- **CB-3.** The callback key is a platform secret in env only (Doc 01 §13, Doc 02 §8). No database table holds it, and it is never sent anywhere except this header.

### 5.5 Key rotation

Two secrets exist: `N8N_WEBHOOK_SECRET` (Django signs, n8n verifies) and `N8N_CALLBACK_KEY` (n8n presents, Django checks). They rotate independently.

**Callback key rotation** uses the `_NEXT` slot, with a defined cutover:

1. Set `N8N_CALLBACK_KEY_NEXT` on Django to the new key and restart the backend. Django now accepts **both** keys at check 2 above. n8n still presents the old key; nothing changes yet.
2. Update n8n's callback credential to the new key. **This is the cutover.** From this moment, new callbacks present the `_NEXT` key. Callbacks already in flight may still present the old key, and are accepted.
3. Watch the callback `401` rate (§13) for 24 hours. It must stay zero: zero means every callback is presenting one of the two accepted keys.
4. Promote: set `N8N_CALLBACK_KEY` to the new key, clear `N8N_CALLBACK_KEY_NEXT`, restart the backend. The old key is no longer accepted; a callback presenting it gets `401` (AU-25).

**Webhook secret rotation** has no dual-accept slot in Doc 01 §13, and Doc 06 does not invent one. It is a coordinated change in one maintenance window: set the new `N8N_WEBHOOK_SECRET` in n8n's verify step and in Django's env, restart both, and confirm with one test event. During the window, deliveries wait as `PENDING` rows and the sweep sends them after (§12). The window is minutes, and no message is lost by it.

## 6. Event catalogue

These are all the events LabFlow emits to n8n in v1. The `event` value is the payload's `event` field. The `data` shapes below are the full contents of `data` for each event; common envelope fields are in §5. Message text (`subject`, `body`) is always rendered by Django from `notification_template` before the webhook fires (AS-5), in the locale the owning module specifies. No `data` shape carries a money figure (AP-8).

| Event | Trigger | `data` payload | Callback outcome(s) | Owning module |
| --- | --- | --- | --- | --- |
| `sample.collected` | A sample is created at collection. Doc 01 Flow A enqueues `notify_sample_collected`; the worker fires this webhook. It is best-effort and never blocks the collection response. | `sample_id`, `accession_id`, `patient_name`, recipient `email` (nullable), `phone` (nullable), `template_key: "sample_collected"`, `subject`, `body`, `whatsapp_text` | On `/notification`: `SENT` or `FAILED` for the email. If a WhatsApp hand-off is built, the built URL returns on the same event's WhatsApp leg (§7). Failure changes nothing in the samples module. | Samples (Doc 01 Flow A; Doc 03 §5.4) |
| `report.ready` | A report version is final and the patient link is issued. `reports.deliver` (Doc 03 §5.6 RP-6) creates one `report_delivery` row per channel and fires one webhook per channel row. | `report_id`, `channel` (`email | whatsapp`), recipient `email` or `phone`, `patient_link` (the signed link, valid 7 days — the same URL as the QR code, Doc 03 §9.3), `verify_url`, `template_key` (`report_ready`, or `report_link_resend` for a staff re-send), `subject`, `body` | On `/report-delivery`: `SENT` or `FAILED`; the WhatsApp leg's success callback also carries `whatsapp_url`, which Django stores on the row (Doc 02 §5.7). A hard email bounce leaves the row `BOUNCED` (§9). | Reports (Doc 03 §5.6) |
| `report.amended` | A new report version becomes ready after an amendment (Doc 03 §5.6). | `report_id`, `version`. Recorded on a `webhook_delivery` row for audit and staff visibility — and **no webhook is sent to n8n**. | None. **v1 does not auto-redeliver on amendment.** Staff re-send from the report screen; the re-send creates fresh `report_delivery` and `notification` rows and travels as a normal `report.ready` with `template_key = report_link_resend`. | Reports (Doc 03 §5.6) |
| `sample.rejected` | A sample is rejected. `samples.notify_rejection` (Doc 03 §5.4) fires one webhook per notice: the branch notice always, the patient notice only under EV-4. | `sample_id`, `accession_id`, `reason_code` (Doc 03 SM-8 list), `branch_id`, recipient (branch staff address, or patient `email`), `template_key: "sample_rejected"` (A-20, Proposed), `subject`, `body`; the patient leg's context also carries `branch_phone` when the branch has one | On `/notification`: `SENT` or `FAILED` per notice. Failure retries on the sweep; it never changes the sample's `rejected` state. | Samples (Doc 03 §5.4) |
| `result.critical` | A result is approved with `flag = critical` (Doc 03 §8.5). `results.notify_critical` fires inside LabFlow to prompt for the notification to be recorded. | None leaves LabFlow. **No webhook is emitted for this event in v1.** | None. **No automated delivery; the exceptions list is the channel** (OQ-28, resolved in §14). A critical result with no `critical_notification` record after 30 minutes appears on the Doc 03 §11 exceptions list and stays there until a human records the notification. Doc 06 changes neither the list nor the 30 minutes. | Results (Doc 03 §8.5) |
| `settlement.approved` | The finalize task has rendered and stored the statement PDF and set `statement_pdf_key` (Doc 05 ST-11). PDF first, webhook second — the webhook never fires for a PDF that does not exist. | `settlement_id`, `partner_id`, `partner_name`, recipient `email`, `period` (`YYYY-MM`), `template_key: "settlement_ready"`, `subject`, `body` (English only, Doc 05 §8.1), `pdf_base64`, `pdf_filename` (§8) | On `/settlement-delivery`: `SENT` (which also moves the settlement `APPROVED → SENT`, Doc 05 §7.3) or `FAILED`. The settlement stays `APPROVED` on any failure (§9). | Referral partners (Doc 05 §9) |

- **EV-1.** `report.amended` sends nothing, and that is deliberate. Most amendments are small corrections — a fixed typo, a re-worded comment. Auto-sending every one would spam patients and train them to ignore the lab's messages. The signed link already points at the report, so a patient who opens it again sees the current version. Whether an amendment is material is a clinical judgement; the pathologist or pathologist-facing staff make it, and the re-send button is how they act on it.
- **EV-2.** A staff re-send is not a retry. A retry re-fires the same rows with the same key (IK-1). A re-send creates fresh rows with a fresh key, because the lab chose to send again — possibly to a corrected address. The old rows stay as the record of the first attempt.
- **EV-3.** The collecting branch **always** gets the rejection notice. It is a staff notification (`recipient_type = staff`): the sample could not be processed, a recollection is needed, here is the reason code. Branch staff act on it the same day.
- **EV-4.** The patient gets a rejection message **only if** the tenant permits patient rejection notices **and** a patient contact exists. If either is missing, no patient row is created. Silence is better than a message the lab did not choose to send.
- **EV-5.** The patient rejection message is plain and short. It says the sample could not be processed. It asks the patient to contact the lab about a new sample. It gives the branch phone when one is in the template context. It contains **no result values and no clinical detail** — a rejection is a logistics fact, not a result. Its language is the tenant default language (`report_default_language`, Doc 04 §10.2, whose scope is all patient-facing messages; Doc 03 v1.3 §5.4).
- **EV-6.** No other event exists. In particular there is no event for password resets, activation, or drafts-ready (§1.4): those flows are not delivered through n8n in v1, and Doc 06 does not add them.

## 7. n8n workflow catalogue

One workflow per delivery kind. Every workflow has the same skeleton, because every event has the same contract (§5):

**Webhook trigger** (receives the POST, raw body preserved) → **Verify** (a code step: recompute HMAC-SHA256 over the raw body with `N8N_WEBHOOK_SECRET`, compare in constant time, check `timestamp` is within 5 minutes; any failure stops the workflow — no send, no callback) → **Dedupe** (check `idempotency_key` against processed keys; a seen key stops the workflow) → **Act** (the one side effect) → **Callback** (an HTTP request to `callback_url` with the `X-LabFlow-Callback-Key` header and the outcome body). If the Act step fails, the workflow still runs the Callback step with a `FAILED` outcome — a failure that is never reported is the one failure mode this design refuses (§12).

The workflows use only built-in n8n nodes: the Webhook trigger, a code step for verify and dedupe, the email node with the platform SMTP credential, a set step to build the `wa.me` URL, and an HTTP request node for the callback. No community nodes. No workflow reads a database (§4). Workflow configuration values — URLs, credential names, the SMTP account — live in Doc 10; running and changing workflows lives in Doc 09.

| Workflow | Subscribes to | Side effect | Success callback | Failure callback | Idempotency | Retry |
| --- | --- | --- | --- | --- | --- | --- |
| `WF-EMAIL-REPORT` | `report.ready`, `channel = email` | Send the report-link email to the patient via SMTP. The email contains the signed link. No PDF is attached (§8). | `{report_id, idempotency_key, channel: "email", status: "SENT", message_id?}` | Same body with `status: "FAILED"` and `last_error` carrying the SMTP reply | Dedupe on `idempotency_key` before the send | None in n8n. The Beat sweep re-fires the webhook; n8n treats it as the same delivery |
| `WF-WHATSAPP-HANDOFF` | `report.ready`, `channel = whatsapp`; `sample.collected` when the tenant uses the WhatsApp leg | Build the `wa.me` URL from the phone and the rendered `whatsapp_text`. **n8n sends nothing.** A staff member clicks the URL later and sends from their own WhatsApp. | `{report_id, idempotency_key, channel: "whatsapp", status: "SENT", whatsapp_url}` — Django stores `whatsapp_url` on the row | `status: "FAILED"` with `last_error` (for example a missing or malformed phone) | Dedupe on `idempotency_key`; rebuilding the same URL is harmless by construction | None in n8n; the sweep re-fires |
| `WF-EMAIL-SETTLEMENT` | `settlement.approved` | Send the statement email to the partner via SMTP, with the statement PDF attached from `data.pdf_base64` (§8). This workflow is the OQ-42 answer; §8 and §9 give its full behaviour. | `{settlement_id, idempotency_key, status: "SENT", message_id?}` — moves the settlement to `SENT` | `status: "FAILED"` with `last_error` carrying the SMTP reply; a hard bounce carries the `hard_bounce:` prefix (§9) | Dedupe on `idempotency_key` before the send | None in n8n; the Beat sweep re-fires the stored payload (Doc 05 DL-5) |
| `WF-EMAIL-REJECTION` | `sample.rejected` | Send the rejection email via SMTP — to the collecting branch (always) or to the patient (only the leg Django created under EV-4). One webhook is one notice; the workflow does not decide who gets one. | `{event, idempotency_key, status: "SENT", message_id?}` on `/notification` | `status: "FAILED"` with `last_error` | Dedupe on `idempotency_key` | None in n8n; the sweep re-fires |
| `WF-EMAIL-SAMPLE-COLLECTED` | `sample.collected` | Send the collection email to the patient via SMTP (best-effort, Doc 01 Flow A). The optional WhatsApp leg is `WF-WHATSAPP-HANDOFF`. | `{event, idempotency_key, status: "SENT", message_id?}` on `/notification` | `status: "FAILED"` with `last_error` | Dedupe on `idempotency_key` | None in n8n; the sweep re-fires. A permanently failed collection email is a dead row nobody acts on — acceptable for a courtesy message (AU-36) |
| `WF-EMAIL-CRITICAL-ESCALATION` | — | **Not built in v1.** OQ-28 is resolved as “no automated reminder” (§14). There is no workflow, no event delivery, and no callback endpoint for critical-result escalation. The Doc 03 §11 exceptions list is the mechanism. | | | | |

- **WF-1.** A workflow never retries a send on its own. Retry policy lives in one place — Django's rows and the Beat sweep — so there is exactly one backoff rule to reason about (Doc 05 DL-5: the notifications queue policy in Doc 01 §13, 5 retries with backoff). An n8n-side retry would double-send against the sweep's retry.
- **WF-2.** A workflow never branches on tenant. The payload's `tenant_slug` is data for the callback body, not a routing input. The same workflow file serves every tenant (AP-7).
- **WF-3.** If the callback itself fails (Django down, network error), the workflow's execution ends in error in n8n's log, and nothing else happens. The LabFlow rows are still `PENDING`, so the sweep re-fires the webhook; n8n's dedupe then decides whether the side effect repeats (§12).

## 8. PDF attachment handling

First, a correction to a natural assumption: **report emails carry no PDF attachment in v1.** Doc 03 delivery is the signed patient link; the PDF sits behind that link, served by LabFlow after the token check (Doc 03 §6.8). Only one email in v1 carries an attachment: the settlement statement (Doc 05 DL-1 — “the statement PDF is attached to the email”). This section decides how that PDF reaches n8n. It is the first half of OQ-42.

### 8.1 The two options

|  | (a) Base64 in the payload | (b) n8n fetches a pre-signed URL |
| --- | --- | --- |
| How it works | Django base64-encodes the rendered PDF and puts it in `data.pdf_base64`, with `data.pdf_filename`. The email node decodes it into a binary attachment. | Django mints a short-lived pre-signed URL. n8n fetches it over HTTP, then attaches the bytes. |
| Leak surface | No URL exists. The bytes travel inside an HMAC-signed body on the platform's internal path. Nothing fetchable exists after the send. | The URL is a bearer credential for a financial document. It lands in n8n's execution logs and is visible to any network observer. It needs a strict TTL (about 2 minutes) to be safe at all. |
| Extra machinery | None. No fetch endpoint, no TTL, no expiry race. | A new signed-URL minting path for statements, TTL handling, and a fetch-failure branch in the workflow. |
| Cost | Base64 adds about 33% to the payload, and HMAC signs the whole body. Statement PDFs are small monthly files (Doc 05 §8), rendered once per partner per month. The cost is trivial at this volume. | Smaller webhook payload; one extra HTTP fetch per send. |
| Failure modes | Missing or corrupt base64 → the workflow fails before sending → `FAILED` callback → sweep retry. | Fetch fails or the URL expires mid-workflow → `FAILED` callback → sweep retry — plus the TTL race as a second way to fail. |

### 8.2 Decision: option (a), base64 in the payload

- **PDF-1.** Django renders the statement PDF with WeasyPrint (Doc 05 §8), base64-encodes it, and puts it in the `settlement.approved` payload as `data.pdf_base64`, with the attachment name in `data.pdf_filename` (for example `statement-2026-09.pdf`). The bytes are inside the signed body: the HMAC covers them, so what n8n attaches is provably what Django rendered.
- **PDF-2.** In `WF-EMAIL-SETTLEMENT`, the email node takes its attachment from the binary data decoded out of `data.pdf_base64`, named by `data.pdf_filename`. There is no fetch step in the workflow. There is no URL anywhere in the flow.
- **PDF-3.** The defence is the leak surface. A statement is a financial document (Doc 05 DL-4 makes the same point about WhatsApp). Option (b) turns every send into a short-lived public capability URL for that document and writes it into a third-party tool's logs. Option (a) creates nothing that outlives the request. The costs of (a) — payload size and signing — are real but trivial for a small monthly PDF, and they buy the simpler failure model: one step that can fail (the send), not two.
- **PDF-4.** Failure path. If `pdf_base64` is missing or does not decode, the workflow fails before the send and calls back `FAILED`. The `notification` row becomes `FAILED` with `last_error` set. The 15-minute Beat sweep re-fires the webhook, re-sending the stored payload from `webhook_delivery.payload_jsonb` — the PDF bytes are in that stored payload, so the retry needs nothing re-rendered and nothing re-fetched. There is no fetch, so there is no fetch-failure path.
- **PDF-5.** The same mechanism is available to any future attachment-bearing email, unchanged. Report email does not use it in v1 (link only, above).

## 9. Delivery outcomes and state

This section maps every callback outcome onto the Doc 02 rows. It does not change Doc 03's report-delivery states or Doc 05's settlement states; it says which callback moves which row, and what a failure leaves behind. It is the second half of OQ-42: bounce handling for statements.

### 9.1 Success

| Row | On a `SENT` callback |
| --- | --- |
| `notification` | `status = SENT`. `next_attempt_at = NULL`. The row is final. |
| `report_delivery` (email) | `status = SENT`. `next_attempt_at = NULL`. Not final in one sense: the patient's first link use still moves it to `OPENED` (§9.4). |
| `report_delivery` (whatsapp) | `status = SENT` and `whatsapp_url` stored from the callback body. `SENT` here means “the hand-off URL exists and staff can click it” — no message has been sent to the patient yet, and the row does not claim otherwise. |
| `settlement` | On the settlement notification's `SENT` callback only: `APPROVED → SENT` (Doc 05 §7.3). Set by the callback, never at send time, never by hand. |
| `webhook_delivery` | Already `SENT` from the outbound POST (§5.1). The callback does not change it. |

### 9.2 Soft failure — temporary, retry

- **DO-1.** A soft failure is a temporary SMTP refusal: a `4xx` reply — mailbox full (`452 4.2.2`), receiving server busy, temporary rejection (F-4). n8n calls back `FAILED` with the SMTP code and text in `last_error`.
- **DO-2.** Django sets the row `status = FAILED`, increments `attempts`, and sets `next_attempt_at` from the retry policy (Doc 01 §13 notifications queue policy, as Doc 05 DL-5 states: 5 retries, backoff from 30 seconds to 30 minutes; the 15-minute Beat sweep performs the re-fires). While `next_attempt_at` is set and `attempts` is under the cap, the row is retryable and the sweep will re-fire its webhook with the same `idempotency_key`.
- **DO-3.** A soft failure moves nothing else. The settlement stays `APPROVED`. The report stays final. Only the delivery row knows anything went wrong.
- **DO-4.** When retries are exhausted, the row stays `FAILED` with `last_error` set and `next_attempt_at = NULL`. It does not disappear and it is not queued anywhere else — there is no dead-letter queue (Doc 01 §13). It surfaces where §13 says it surfaces, and staff recover by the owning module's re-send path (EV-2, Doc 05 DL-6).

### 9.3 Hard failure — permanent, stop

- **DO-5.** A hard failure is a permanent SMTP refusal: a `5xx` reply — the mailbox does not exist (`550 5.1.1`), the address is invalid, the domain does not resolve (F-4). Retrying the same send will fail the same way, so retries stop.
- **DO-6. The sentinel.** n8n recognises the `5xx` class and writes the callback's `last_error` starting with the exact prefix `hard_bounce:`, followed by the SMTP code and text — for example `hard_bounce:550 5.1.1 mailbox does not exist`. On a hard-failure callback Django sets `status = FAILED`, stores that `last_error`, and sets `next_attempt_at = NULL`. The Beat sweep **skips** any row whose `last_error` starts with `hard_bounce:`. That is the whole mechanism: a prefix on an existing text column, plus a NULL that already means “not scheduled”. No new column, no new status value, no amendment (§1.4, §15). A sentinel is the right tool here because “hard” is a fact about the error, not a state of the row — the row's state is `FAILED`, like any other failure; what differs is whether a retry can help, and `next_attempt_at` already encodes that.
- **DO-7.** Classification rule, stated once: the SMTP reply class decides. `4xx` → soft (DO-1). `5xx` → hard (DO-5). n8n applies the class rule and the prefix; Django trusts the prefix, not a re-parse of free text. A failure with no SMTP reply at all (SMTP server unreachable, connection refused) is soft: the platform's own sending path is down, and a retry after recovery is exactly right.
- **DO-8. Statements.** A hard bounce on a statement leaves the `notification` row `FAILED` with the sentinel, and the settlement stays `APPROVED` (Doc 05 DL-5: a delivery failure never un-approves money). The Owner is alerted (§13) and sees the failure on the settlement. The fix is a corrected partner email on the partner record, then a manual re-send (Doc 05 DL-6), which creates a fresh `notification` row; the bounced row stays as the record. The statement PDF is downloadable throughout (Doc 05 DL-7), so the lab is never locked out of its own document.
- **DO-9. Reports.** A hard bounce on a report email moves the `report_delivery` row to `BOUNCED` — a status Doc 02 §5.7 already defines for exactly this. `BOUNCED` is terminal for that row: no sweep retry. The row also keeps the `hard_bounce:` text in `last_error`, so the report screen can show *why*. The bounced delivery lists on the report screen (§13); staff re-send through the report screen (EV-2), typically after correcting the patient's contact. The WhatsApp leg, if any, is a separate row and is unaffected.

### 9.4 OPENED

- **DO-10.** `OPENED` belongs to `report_delivery` only. It is set by the patient's first use of the signed link (Doc 03 §6.8) — a LabFlow request, not a callback. A callback body that claims `OPENED` is not accepted: the callback endpoints take `SENT` or `FAILED` only (§10). `OPENED` is not applicable to settlements or notifications; email open-tracking does not exist in v1 (§16).

### 9.5 The outcome map, in one table

| Outcome | `notification` | `report_delivery` | `settlement` |
| --- | --- | --- | --- |
| Success callback | `SENT`, final | `SENT` (+ `whatsapp_url` on the WhatsApp leg) | `APPROVED → SENT` |
| Soft failure | `FAILED`, `attempts` +1, `next_attempt_at` set; sweep retries | `FAILED`, `attempts` +1, `next_attempt_at` set; sweep retries | Stays `APPROVED` |
| Retries exhausted | `FAILED`, `next_attempt_at = NULL`; Owner-visible; manual re-send | `FAILED`, `next_attempt_at = NULL`; listed on the report screen; staff re-send | Stays `APPROVED` |
| Hard bounce | `FAILED`, `last_error` = `hard_bounce:…`, `next_attempt_at = NULL`; sweep skips | `BOUNCED`, terminal; `last_error` keeps the `hard_bounce:` text | Stays `APPROVED`; Owner alerted |
| Patient opens link | — | `OPENED` (Doc 03 §6.8, not a callback) | — |

## 10. API reference — callback endpoints

These are the **only** endpoints in the LabFlow API that an external service calls. They live on the tenant subdomain, because n8n calls the `callback_url` from the payload, which is the tenant host (Doc 01 §13). They are not session endpoints: no JWT, no cookie. The only credential is the callback key.

### 10.1 Conventions for all callback endpoints

- **Authentication.** Header `X-LabFlow-Callback-Key` carrying `N8N_CALLBACK_KEY` (or `N8N_CALLBACK_KEY_NEXT` during rotation, §5.5). Missing or wrong → `401 unauthorized_callback`.
- **Tenant check.** The tenant resolves from the host. The body's `tenant_slug` must equal it → otherwise `403 tenant_slug_mismatch`. Check order is §5.4's.
- **Idempotency.** Every endpoint is idempotent on (`idempotency_key`, `event`). Repeating a callback with the same key and the same outcome returns `200` with the row's current state and applies nothing (CB-1).
- **Success response.** `200` with a body stating the new state of the row, for example `{ "idempotency_key": "…", "status": "SENT" }`.
- **Errors.** `401 unauthorized_callback` · `403 tenant_slug_mismatch` · `404 not_found` (unknown path, unknown tenant host, or no row for the named object in this tenant) · `409 state_conflict` (the outcome contradicts a final row state) · `409 row_not_ready` (no row yet for the `idempotency_key`; the caller retries the callback, §12). Error bodies are `{ "error": "<code>" }`, matching Doc 03 §6.1's shape.
- **Nothing else is callable.** These routes are the entire n8n surface. A request bearing the callback key to any other path on the tenant host, with no session, returns `404`. Holding the callback key grants no session, no staff endpoint, and no read access of any kind.

#### POST /api/v1/webhooks/n8n/notification

Callback for a `notification` row that is not a report delivery and not a settlement delivery — in v1, the `sample.collected` and `sample.rejected` notices. Proposed as part of A-19 (§15).

**Body:** `{ event, tenant_slug, idempotency_key, status, message_id?, last_error? }` — `status` is `SENT` or `FAILED`. `message_id` is optional and is not persisted on the row in v1 (§1.4, OQ-48). `last_error` is required when `status` is `FAILED`, and starts with `hard_bounce:` for a hard failure (§9).

**Applies:** the §9 outcome map to the `notification` row found by `idempotency_key` in this tenant's schema.

**Responses:** `200 { idempotency_key, status }` with the row's new (or existing final) state · `401 unauthorized_callback` · `403 tenant_slug_mismatch` · `404 not_found` · `409 state_conflict` · `409 row_not_ready`.

#### POST /api/v1/webhooks/n8n/report-delivery

Callback for a `report_delivery` row. Proposed as part of A-19 (§15).

**Body:** `{ report_id, tenant_slug, idempotency_key, channel, status, whatsapp_url?, message_id?, last_error? }` — `channel` is `email` or `whatsapp` and must match the row's channel (a mismatch is `409 state_conflict`). `whatsapp_url` is required on a `SENT` callback for the WhatsApp channel and is stored on the row.

**Applies:** the §9 outcome map to the `report_delivery` row. A hard failure on the email channel leaves the row `BOUNCED` (DO-9). `OPENED` is never accepted here (DO-10).

**Responses:** `200 { idempotency_key, status }` · `401 unauthorized_callback` · `403 tenant_slug_mismatch` · `404 not_found` · `409 state_conflict` · `409 row_not_ready`.

#### POST /api/v1/webhooks/n8n/settlement-delivery

Callback for a settlement's `notification` row (Doc 05 DL-3). Proposed as part of A-19 (§15).

**Body:** `{ settlement_id, tenant_slug, idempotency_key, status, message_id?, last_error? }` — `status` is `SENT` or `FAILED`.

**Applies:** the §9 outcome map to the `notification` row. On `SENT`, in the same transaction, the settlement moves `APPROVED → SENT` (Doc 05 §7.3). If the settlement is not `APPROVED` when a `SENT` callback lands — for example it was cancelled after the send — the callback returns `409 state_conflict` and the notification row is left for staff to inspect; a delivery fact is never silently forced onto a settlement in the wrong state.

**Responses:** `200 { idempotency_key, status, settlement_status }` · `401 unauthorized_callback` · `403 tenant_slug_mismatch` · `404 not_found` · `409 state_conflict` · `409 row_not_ready`.

#### POST /api/v1/webhooks/n8n/critical-escalation — NOT BUILT

**This route is not built in v1.** It is named here only so the namespace in A-19 is complete and nobody treats its absence as an oversight. OQ-28 is resolved as “no automated reminder” (§14): there is no `result.critical` delivery, no escalation workflow, and therefore nothing to call back to. A request to this path returns `404 not_found`, like every other unbuilt path. If a later version reverses OQ-28, this route, the workflow, the event delivery and a template key are designed together in that version's document — not improvised here.

## 11. Workflows

Sequence diagrams in the style of Doc 04 §16 and Doc 05 §11. Each shows one path end to end: the rows written, the webhook, the side effect, the callback, and the state the path leaves behind.

```
sequenceDiagram
  autonumber
  participant W as Celery Worker (reports.deliver)
  participant API as Django API
  participant DB as PostgreSQL
  participant N as n8n
  participant P as Patient (email)
  participant S as Staff (SPA)
  W->>DB: INSERT report_delivery (email, PENDING) + (whatsapp, PENDING)
  W->>DB: INSERT webhook_delivery x2 (same idempotency keys)
  W->>N: signed webhook report.ready (email leg)
  N->>N: verify HMAC + timestamp, dedupe on key
  N->>P: email with signed report link (no attachment)
  N->>API: callback /report-delivery SENT (tenant host, key + slug checked)
  API->>DB: UPDATE report_delivery SET status = SENT (email)
  W->>N: signed webhook report.ready (whatsapp leg)
  N->>N: verify, dedupe, build wa.me URL (sends nothing)
  N->>API: callback /report-delivery SENT + whatsapp_url
  API->>DB: UPDATE report_delivery SET whatsapp_url (whatsapp leg SENT)
  S->>S: staff clicks the wa.me URL and sends from their own WhatsApp
```

Workflow 1 — Report ready (Doc 03 §5.6 RP-6). Two channel rows, two webhooks, two callbacks. The email carries the link only (§8). The WhatsApp leg ends when the URL is stored; the send is a human's click.

```
sequenceDiagram
  autonumber
  participant N as n8n
  participant API as Django API
  participant DB as PostgreSQL
  participant Beat as Celery Beat (15-min sweep)
  participant P as Patient (email)
  N->>API: callback /report-delivery FAILED (452 4.2.2 mailbox full)
  API->>DB: UPDATE report_delivery SET status = FAILED, attempts +1, next_attempt_at set
  Beat->>DB: sweep finds the row due (tenant fan-out, Doc 04 section 13.2)
  Beat->>N: re-fire webhook, same idempotency key, re-stamped timestamp
  N->>N: verify, dedupe (new attempt of a known key)
  alt mailbox now accepts mail
    N->>P: email with signed report link
    N->>API: callback SENT
    API->>DB: UPDATE report_delivery SET status = SENT
  else mailbox does not exist (550 5.1.1)
    N->>API: callback FAILED, last_error = hard_bounce:550 5.1.1 ...
    API->>DB: UPDATE report_delivery SET status = BOUNCED (terminal, listed on report screen)
  end
```

Workflow 2 — Report delivery failure, retry, and bounce (§9). A soft failure retries on the sweep. A hard failure ends the row as `BOUNCED`. Staff recovery is a re-send from the report screen (EV-2), not a retry of this row.

```
sequenceDiagram
  autonumber
  participant W as Celery Worker (finalize)
  participant DB as PostgreSQL
  participant S3 as Storage (R2 / MinIO)
  participant N as n8n
  participant API as Django API
  participant P as Partner (email)
  W->>S3: WeasyPrint PDF stored (statement_pdf_key set, Doc 05 ST-11)
  W->>DB: INSERT notification (settlement_ready, PENDING) + webhook_delivery
  W->>N: signed webhook settlement.approved (data.pdf_base64 inside)
  N->>N: verify HMAC + timestamp, dedupe on key
  N->>N: decode pdf_base64 to the email attachment (no fetch, section 8)
  N->>P: email with statement PDF attached
  N->>API: callback /settlement-delivery SENT
  API->>DB: UPDATE notification SET status = SENT; UPDATE settlement SET status = SENT
```

Workflow 3 — Settlement approved → statement delivered (Doc 05 §9, OQ-42). PDF first, webhook second. The settlement becomes `SENT` only on the callback — never at send time (Doc 05 §7.3).

```
sequenceDiagram
  autonumber
  participant N as n8n
  participant API as Django API
  participant DB as PostgreSQL
  participant Beat as Celery Beat (15-min sweep)
  participant O as Owner (SPA)
  N->>API: callback /settlement-delivery FAILED (soft, 4xx)
  API->>DB: UPDATE notification SET status = FAILED, attempts +1, next_attempt_at set
  Beat->>N: re-fire webhook from stored payload_jsonb (same key, same PDF bytes)
  N->>API: callback FAILED ... (retries run out)
  API->>DB: notification stays FAILED, next_attempt_at = NULL; settlement stays APPROVED
  API-->>O: failure visible on the settlement; Owner alert (section 13)
  O->>API: POST /settlements/{id}/send (Doc 05 DL-6, after fixing the partner email)
  API->>DB: INSERT fresh notification row (new idempotency key); failed row kept
  API->>N: signed webhook settlement.approved (new delivery)
```

Workflow 4 — Settlement delivery failure and Owner re-send (§9, Doc 05 DL-5, DL-6). Exhaustion is a visible end state, not a queue. The re-send is a new delivery; the failed row remains the record of the failure.

```
sequenceDiagram
  autonumber
  participant Op as Platform operator
  participant API as Django API
  participant N as n8n
  Op->>API: set N8N_CALLBACK_KEY_NEXT = new key, restart backend
  Note over API: Django now accepts BOTH keys (check 2, section 5.4)
  Op->>N: update callback credential to the new key
  Note over N,API: CUTOVER: new callbacks present the _NEXT key
  N->>API: callbacks with new key: 200; in-flight callbacks with old key: 200
  Op->>Op: watch callback 401 rate for 24 hours: must stay zero (section 13)
  Op->>API: promote: N8N_CALLBACK_KEY = new key, clear _NEXT, restart
  N->>API: any callback still presenting the old key now gets 401
```

Workflow 5 — Callback key rotation (§5.5). Both keys are accepted during the window; the cutover is the moment n8n's credential changes; promotion ends the window.

**Workflow 6 is not drawn.** The brief for this series lists a sixth diagram — critical result flagged → 30-minute timer → reminder — for the case where OQ-28 decides a reminder exists. OQ-28 is resolved the other way (§14): no automated reminder in v1. There is no timer, no reminder, and no workflow to draw. What happens instead is entirely inside LabFlow and already drawn in Doc 03: the result is flagged, `results.notify_critical` prompts staff, and an unrecorded critical appears on the §11 exceptions list after 30 minutes. Drawing an n8n diagram for it would invent a flow that does not exist.

## 12. Concurrency and failure

n8n has no database access (§4), so no failure in this layer can corrupt LabFlow data. Every failure reduces to the same shape: **a LabFlow row sits in a visible, retryable state; Sentry sees the error; the Beat sweep retries; an exhausted row stays `FAILED`; staff recover by re-send.** The cases below are the ways reality produces that shape.

### 12.1 n8n is unavailable when the webhook fires

The POST times out or is refused. The `webhook_delivery` row stays `PENDING` with `attempts` incremented and `next_attempt_at` set. The Beat sweep re-fires it — re-stamped, re-signed, same key (TS-2). When n8n returns, the delivery proceeds as if nothing happened. A long outage shows up as `PENDING` rows ageing past 15 minutes, which alerts (§13). Nothing is lost, because the row was written before the first attempt (AP-2).

### 12.2 n8n accepted the webhook, but the side effect failed

n8n replies 2xx to the POST, so the `webhook_delivery` row becomes `SENT` — and then the SMTP send fails inside the workflow. The workflow still runs its callback step with `FAILED` (the §7 skeleton makes the callback unconditional). This is how LabFlow distinguishes “n8n failed” from “n8n never heard”: the `webhook_delivery` row's own state and `attempts`. Row `SENT` + a `FAILED` callback = received and failed. Row still `PENDING` with rising `attempts` = never accepted. The two cases never share a state, so nobody has to guess which one happened.

### 12.3 n8n crashes after sending, before the callback

The email went out; the callback never arrived. The `notification` or `report_delivery` row stays `PENDING`. The sweep re-fires the webhook with the same `idempotency_key`. n8n's dedupe step recognises the key and does not send a second email (IK-2); it re-runs only the callback. The patient gets one email, late. If n8n's dedupe record itself was lost in the crash, one duplicate email is possible — annoying, not harmful — and the duplicate callback still cannot double-apply state (IK-3).

### 12.4 The callback arrives before the row exists

The outbound write and the webhook fire are fast; n8n can, in principle, call back before the transaction that wrote the rows is visible. The callback endpoint looks the row up by `idempotency_key` inside the resolved tenant's schema. Not found → `409 row_not_ready`, no state change. n8n treats a `409` callback response as “retry the callback” and retries it on its own short backoff until it lands or the workflow execution is marked errored — by which time the row exists and the sweep provides the second chance (§12.3's path). Found but already final → `200` with the current state (CB-1). The `409` is what buys correctness here: the endpoint never guesses, never creates a row to match a callback, and never applies an outcome to a row it cannot see.

### 12.5 HMAC verification failure

n8n's verify step stops the workflow: no send, no callback, and the mismatch is logged with the event name and source. LabFlow's rows stay `PENDING` and the sweep keeps re-firing until the cause — a rotated secret not yet updated on one side, a proxy rewriting the body — is fixed. A burst of verify failures after a deploy is a config bug, and it is loud: n8n's error log plus ageing `PENDING` rows (§13). Django never sees the bad request at all; there is nothing to roll back.

### 12.6 Replay

Two guards, either of which is enough. A replayed webhook carries its original `timestamp`: older than 5 minutes, the verify step rejects it (TS-1). A replay inside the window carries an `idempotency_key` that already exists: the database refuses a second `webhook_delivery` row (UNIQUE), and n8n's dedupe refuses a second send. A replayed *callback* is handled by CB-1: `200`, current state, nothing applied twice.

### 12.7 Clock skew

The assumption (AS-3) is one VPS, one OS clock source, two processes. Skew of seconds is normal and the 5-minute window absorbs it (AU-32). The failure mode if the assumption breaks — a host clock fault — is total and obvious: every verify fails, no sends happen, rows age, alerts fire (§13). It cannot produce a *wrong* send, only delayed ones, because verification fails closed.

### 12.8 Read-only and past-due tenants

Doc 05 resolved OQ-36: settlement generation continues while a tenant is past due or read-only; approval, statement delivery and mark-paid pause in read-only mode and resume on reactivation. This layer follows that decision mechanically. While a tenant is read-only, Django fires no new delivery webhooks for it and the sweeps skip it; its rows wait in `PENDING`. A callback already in flight when the tenant became read-only is still applied — it records a fact about an email that was already sent, and dropping it would falsify the delivery record. On reactivation, the sweeps pick the waiting rows up in the normal way. Report delivery follows the same rule: Doc 04 §11 read-only mode blocks writes, and patient-facing delivery is a write-driven flow, so it pauses and resumes the same way.

### 12.9 Test plan

Forty scenarios, prefixed `AU-`. Each is one test with one expected outcome. “Row” means the `notification` or `report_delivery` row for the event under test.

| ID | Scenario | Expected |
| --- | --- | --- |
| AU-01 | Webhook with a valid HMAC signature and a fresh timestamp | Verify passes; the workflow acts; the callback applies; the row becomes `SENT` |
| AU-02 | Webhook with a signature computed over a tampered body | Verify stops the workflow. No send, no callback. Rows stay `PENDING`; the sweep re-fires |
| AU-03 | Webhook with a `timestamp` 6 minutes old, valid signature | Rejected at verify as a replay. No side effect |
| AU-04 | Webhook with a `timestamp` 4 minutes old, valid signature | Accepted. The delivery proceeds |
| AU-05 | The same webhook delivered twice (same key, fresh re-stamp) | One email sent. The second delivery ends at dedupe: no send, no second callback |
| AU-06 | The same `SENT` callback delivered twice | First applies. Second returns `200` with the current state and changes nothing |
| AU-07 | Callback arrives before the delivery rows are visible | `409 row_not_ready`. No row created. The retried callback then applies normally |
| AU-08 | Callback body `tenant_slug` does not match the host's tenant | `403 tenant_slug_mismatch`. No state change in either tenant |
| AU-09 | Callback with a wrong `X-LabFlow-Callback-Key` | `401 unauthorized_callback`. No state change |
| AU-10 | Callback with the key header missing | `401 unauthorized_callback` |
| AU-11 | Callback POST to an unknown path under `/api/v1/webhooks/n8n/` | `404 not_found` |
| AU-12 | Request bearing the callback key to a staff endpoint, no session | `404`. The key grants nothing outside §10 |
| AU-13 | Callback reports `SENT` for a row already final as hard-bounced | `409 state_conflict`. The row keeps its final state |
| AU-14 | `settlement.approved` happy path | The email's attachment decodes from `data.pdf_base64`, is named by `data.pdf_filename`, and its bytes hash-match the stored statement PDF |
| AU-15 | `pdf_base64` corrupted in transit | HMAC verification fails (the bytes are signed) — or, if the payload was built corrupt, the workflow fails before sending. Either way: `FAILED` path, row `FAILED`, sweep re-fires the stored payload |
| AU-16 | `report.ready` email leg | The email contains the signed link and the verify URL, and **no attachment** |
| AU-17 | Soft bounce on a statement: SMTP `452 4.2.2` | Notification `FAILED`, `attempts` +1, `next_attempt_at` set, `last_error` without the `hard_bounce:` prefix. Settlement stays `APPROVED` |
| AU-18 | Hard bounce on a statement: SMTP `550 5.1.1` | Notification `FAILED`, `last_error` = `hard_bounce:550 5.1.1 …`, `next_attempt_at = NULL`. The sweep skips the row on every later run. Settlement stays `APPROVED`; Owner alerted |
| AU-19 | Hard bounce on a report email | `report_delivery` becomes `BOUNCED`, terminal, with the `hard_bounce:` text kept in `last_error`. It lists on the report screen |
| AU-20 | Soft failure on a report email, then success on retry | Row `FAILED` → sweep re-fires → `SENT`. One row, `attempts` reflects both tries |
| AU-21 | Soft failures on every attempt until the retry cap | Row stays `FAILED`, `next_attempt_at = NULL` after the cap. Sentry records it. No further sweep re-fires |
| AU-22 | n8n down when the webhook fires; n8n returns 20 minutes later | `webhook_delivery` stays `PENDING`, the sweep re-fires after recovery, exactly one email is sent |
| AU-23 | n8n crashes after the SMTP send, before the callback | Row stays `PENDING`. Sweep re-fires; dedupe on the key prevents a second send; the callback then applies |
| AU-24 | n8n replies 2xx to the webhook POST, then the send fails | `webhook_delivery` is `SENT` (received) and the callback marks the row `FAILED` — the two facts are distinguishable from the rows alone |
| AU-25 | Key rotation, end to end | During the window, callbacks with the old key and with `_NEXT` both return `200`. After promotion, the old key returns `401` and `_NEXT` (now current) returns `200`. `401` rate stays zero during the window |
| AU-26 | WhatsApp hand-off for a report | The callback stores `whatsapp_url` on the row and marks it `SENT`. n8n sent no WhatsApp message and no email. The URL opens a `wa.me` chat with the rendered text |
| AU-27 | Patient opens the report link; separately, a callback claims `OPENED` | Link access sets `OPENED` (Doc 03 §6.8). The callback claiming `OPENED` is not applied — callbacks carry `SENT` or `FAILED` only |
| AU-28 | A report is amended | No delivery webhook fires and no new `report_delivery` row is created by the amendment. A staff re-send then creates fresh rows and travels as `report.ready` with `template_key = report_link_resend` |
| AU-29 | Sample rejected: (a) tenant permits patient notices, contact exists; (b) tenant does not permit; (c) no patient contact | (a) Branch notice and patient notice are both created and sent; the patient body has no result values and no clinical detail. (b) and (c): branch notice only. The branch notice is created in all three cases |
| AU-30 | A result is approved with `flag = critical`; no `critical_notification` is recorded | No webhook is emitted and no email is sent by this layer. After 30 minutes the result appears on the Doc 03 §11 exceptions list. Recording the notification removes it |
| AU-31 | Tenant is read-only (past due) during a settlement cycle | Settlement generation continues (Doc 05, OQ-36). Approval and delivery pause: no `settlement.approved` webhook fires while read-only. On reactivation, the delivery proceeds from the waiting rows |
| AU-32 | Django and n8n clocks differ by 3 minutes, then by 6 minutes | At 3 minutes: webhooks verify and deliver. At 6 minutes: verify rejects, rows age, the §13 signals fire |
| AU-33 | Body re-serialised with different whitespace after signing | HMAC verification fails. Only the exact signed bytes verify |
| AU-34 | `SENT` callback for a settlement delivered twice | The settlement moves `APPROVED → SENT` exactly once. The second callback returns `200` with `settlement_status: "SENT"` and writes nothing |
| AU-35 | Owner re-sends a statement after a hard bounce, partner email corrected | A fresh `notification` row with a new key is created and delivered. The hard-bounced row is unchanged and still `FAILED` with its sentinel (Doc 05 DL-6) |
| AU-36 | `sample.collected` email fails permanently | The `notification` row ends `FAILED`. Sample creation, labels and the collection response were never blocked and are unaffected |
| AU-37 | Inspect every event payload in §6 | No payload carries a money figure. The settlement payload carries identifiers, the period, rendered text and the PDF — the figures exist only inside the PDF |
| AU-38 | WhatsApp leg callback for a `sample.collected` event | The callback carries the built `whatsapp_url`; no message was sent by n8n; the row records the hand-off as `SENT` |
| AU-39 | Sweep runs with two tenants having due rows | Beat fans out one child task per tenant (Doc 04 §13.2). Each task enters its own tenant context and touches only its own rows; tenant A's sweep never reads or writes tenant B's rows |
| AU-40 | Sweep runs over a hard-bounced row whose `next_attempt_at` was left set by a bug | The sweep still skips it: the `hard_bounce:` prefix check is independent of `next_attempt_at`, so the sentinel alone stops retries |

## 13. Observability

One signal per row: what it watches, and the alert it raises. Delivery health is read from the Doc 02 rows — the rows are the record, so they are also the metrics. n8n-side signals come from n8n's own execution log, aggregated to Sentry, the platform's one error surface (Doc 01 §15).

| Signal | What it watches | Alert |
| --- | --- | --- |
| Stuck webhooks | `webhook_delivery` rows `PENDING` for more than 15 minutes | Platform alert. n8n is down, unreachable, or rejecting signatures (§12.1, §12.5) |
| Stuck notifications | `notification` rows `PENDING` older than 30 minutes | Platform alert. The callback path is broken — sends may be happening with no state returning (§12.3) |
| Bounced report deliveries | `report_delivery` rows `BOUNCED` | Listed on the report screen for staff. Owner alert if the tenant enables it. A bounce usually means a wrong patient email — a data fix, then a re-send |
| Settlement delivery failures | `notification` rows for settlements `FAILED` after retries (including hard bounces) | Owner alert (Doc 05 §12.8). Money documents do not fail silently; the Owner re-sends (Doc 05 DL-6) |
| Callback authentication failures | Rate of `401 unauthorized_callback` and `403 tenant_slug_mismatch` on the §10 endpoints | Alert if non-zero. In normal operation the rate is zero; any occurrence is a rotation in progress gone wrong or a configuration bug (§5.5, CB-2) |
| Signature verification failures | Verify-step failures in n8n's execution log, per workflow | Aggregated to Sentry; platform alert on any burst. The usual cause is a secret rotated on one side only (§12.5) |
| Workflow error rate | Errored executions per workflow (`WF-*`, §7), from n8n's own monitoring | Aggregated to Sentry with the workflow name. A rising rate on one workflow with healthy rows elsewhere points at that workflow, not the platform |
| Hard bounces | `notification` and `report_delivery` rows whose `last_error` starts with `hard_bounce:` | Counted per tenant. A rising count is a data-quality signal — wrong addresses being recorded — and is shown to the Owner with the settlement and report signals above |

## 14. Resolved and open questions

### 14.1 Resolved here

| ID | Question | Answer |
| --- | --- | --- |
| OQ-42 | From Doc 05 §13.2: what are the exact n8n workflow internals for the settlement email — PDF attachment handling, and what happens when a partner's mailbox bounces or is full? | **Resolved.** The workflow is `WF-EMAIL-SETTLEMENT` (§7). The PDF travels **base64-encoded inside the signed payload** (`data.pdf_base64`, `data.pdf_filename`); the email node decodes it into the attachment; nothing is fetched and no URL exists to leak (§8, PDF-1 to PDF-5). Bounces are classified by SMTP reply class: `4xx` (mailbox full, temporary) is a soft failure — `FAILED`, `attempts` +1, `next_attempt_at` set, 15-minute Beat sweep retries; `5xx` (mailbox does not exist) is a hard failure — `FAILED` with the `hard_bounce:` sentinel in `last_error` and `next_attempt_at = NULL`, so retries stop (§9, DO-1 to DO-8). On every failure path the settlement stays `APPROVED`; only a `SENT` callback moves it to `SENT`. The Owner recovers by correcting the partner email and re-sending, which creates a fresh notification row (Doc 05 DL-6). |
| OQ-28 | From Doc 03 §13.2: what is the critical-notification channel, and what escalation fires if no `critical_notification` is recorded in 30 minutes? | **Resolved: no automated reminder in v1.** The channel is the in-SPA exceptions list (Doc 03 §11), with its 30-minute rule unchanged, and `results.notify_critical` prompting staff inside LabFlow (Doc 03 §8.5). No email reminder fires — not to the pathologist, not to the owner, not to anyone. The defence: a `critical_notification` record means a human phoned the result through and, where required, got a read-back (Doc 03 §8.5). An email cannot create that record, cannot confirm a human heard the value, and must not create the false assurance that the escalation “was handled” because a message left the building. The people an email would reach are the same staff already watching the exceptions list in the SPA where they work; the list is in front of them, live, and cannot be filtered into a spam folder. And an n8n email would add a failure mode — a down n8n, a bounced mailbox, a full inbox — to a patient-safety path that today depends on nothing outside LabFlow. Consequences, all stated where they belong: `result.critical` has no n8n delivery (§6), `WF-EMAIL-CRITICAL-ESCALATION` is not built (§7), the critical-escalation callback route is not built (§10), workflow diagram 6 is not drawn (§11), and no template key is proposed for a reminder (§15). |

### 14.2 New open questions

| ID | Question | Owner doc | Needed by |
| --- | --- | --- | --- |
| OQ-45 | What is the exact Beat clock entry for the `webhook_delivery` sweep? **Stated here as a rule:** the sweep runs every 15 minutes (Doc 01 §13), as its own task distinct from the `notification`/`report_delivery` retry sweep, fanned out one child task per active tenant (Doc 04 §13.2), re-firing rows that are `PENDING` or due, skipping `hard_bounce:` rows. Only the exact crontab entry (minute offsets against the other 15-minute sweeps, so they do not collide) is left open. | Doc 10 | Doc 10 |
| OQ-46 | Which SMTP provider sends LabFlow email in v1? Doc 01 §15 budgets “Email provider SMTP / free tier” and §13 fixes the mechanics; the provider's identity changes no rule in this document, so the choice is deferred rather than guessed here. | Doc 10 | Doc 10 |
| OQ-47 | What are the sending limits of the chosen provider's free tier, and what happens operationally when a growing tenant base approaches them? The limits decide when the platform must move tiers; the delivery design (rows, sweeps, alerts) is unaffected, because a provider-side throttle presents as soft failures and ageing rows — both already visible (§13). | Doc 10 | Doc 10 |
| OQ-48 | What exactly is `message_id` in a callback? **Interim rule, fixed here:** the field is optional; when the SMTP provider returns a Message-ID, n8n includes it and Django logs it with the callback; when the provider exposes none, the field is omitted — never invented, never required, and not persisted on the row in v1 (§1.4). What remains open is only the final confirmation against the provider chosen under OQ-46. | Doc 10 | Doc 10 |

## 15. Proposed amendments

Two amendments. Both are **Proposed**: they take effect only when the owning document accepts them. Everything else this document needs already exists in Doc 02 v1.3 — in particular, the hard-bounce sentinel (§9, DO-6) needs **no** amendment: it is a prefix convention on the existing `last_error` text column plus `next_attempt_at`, both already on `notification` and `report_delivery`. No critical-escalation template key is proposed, because OQ-28's answer makes one unnecessary (§14).

| ID | Amendment | Why | Status |
| --- | --- | --- | --- |
| A-19 | **New callback route namespace** (for Doc 03 §6's route list): `POST /api/v1/webhooks/n8n/notification`, `POST /api/v1/webhooks/n8n/report-delivery`, `POST /api/v1/webhooks/n8n/settlement-delivery` — specified in §10 and built in v1. A fourth route in the same namespace, `POST /api/v1/webhooks/n8n/critical-escalation`, is specified as **not built** (§10) so the namespace is complete. No table, column, or status value changes. | Doc 01 §13 defines the callback concept but no paths; Doc 03 §6 defines staff-facing routes only. The paths n8n calls must exist in exactly one place, and the route list is Doc 03's to own. | Proposed |
| A-20 | **New `notification_template` seed key** (for Doc 02 §5.9 / §16): `sample_rejected`, seeded in `en` and `ur`, for the email channel — used by the branch and patient rejection notices (§6, EV-3 to EV-5). Context: `accession_id`, `reason_code`, `branch_phone` (patient leg). No schema change; a seed addition only. | Doc 03 §5.4 renders the rejection notice from `notification_template`, but Doc 02 seeds only `sample_collected`, `report_ready`, `report_link_resend` and `settlement_ready`. The other three events in §6 use those seeded keys; the rejection notice is the one message with no key. Inventing the key silently would break the “Doc 02 is the source of truth” rule, so it is proposed, and named once, here. | Proposed |

## 16. What is NOT built in v1

> **Amended 2026-12-24 — WhatsApp.** The owner-approved locked design of **5 Dec 2026** replaces the two WhatsApp items below, and any other line in this document that says no unattended WhatsApp sending exists.
>
> - The approved design is the Meta WhatsApp Cloud API with a rule-based bot **in Django** (`docs/WhatsApp-Inbox.md`). Django calls Meta directly.
> - **n8n's role does not change:** it still makes no decisions, holds no patient data (AP-1, §4), and takes no part in WhatsApp chats.
> - The feature **ships switched off**. Without Meta credentials the webhook refuses every request and nothing can be sent; each lab must then also switch it on.
> - The staff-clicked `wa.me` hand-off (§7) stays for staff report delivery. Meta's per-message pricing (F-6) is still unverified.

- **No inbound n8n-created data.** n8n originates nothing: no patient records, no results, no rows of any kind. Its only writes are outcome reports through §10.
- **No direct n8n writes to tenant tables.** Ever, for any workflow (§4). The callback endpoints are the only doors.
- *(Superseded 5 Dec 2026, see above.)* **No WhatsApp unattended sending.** WhatsApp in v1 is a staff-clicked `wa.me` link (§7). No message leaves WhatsApp without a human clicking.
- *(Superseded 5 Dec 2026, see above.)* **No WhatsApp Cloud API.** It is the upgrade path (Doc 01 §13), with per-message pricing to check first (F-6, Unverified). Not built, not stubbed.
- **No SMS channel.** No Doc 01–05 section defines one. Email and the WhatsApp hand-off are the channels.
- **No partner portal, no partner login** (Doc 01 OQ-07, Doc 05 §15). Partners receive a statement by email and nothing else.
- **No in-n8n PDF rendering.** WeasyPrint in Django renders every PDF (Doc 03 §9, Doc 05 §8). n8n transports bytes (§8).
- **No two-way sync with any external system.** The flow is one instruction out, one outcome back. Nothing polls, imports, or reconciles an outside system.
- **No custom dead-letter queue** (Doc 01 §13). Exhausted deliveries are `FAILED` rows. That is the end state, by design (AP-5).
- **No per-tenant n8n instance.** One n8n serves all tenants (§4, AP-7).
- **No n8n queue mode.** The single instance runs in regular mode (F-7). Scaling topology is a Doc 10 decision.
- **No critical-escalation automation** (OQ-28): no workflow, no event delivery, no callback route, no reminder template (§7, §10, §14).
- **No automatic re-delivery on report amendment** (EV-1). Staff re-send is the mechanism.
- **No email open-tracking.** `OPENED` means “the patient used the report link” (Doc 03 §6.8), nothing more (DO-10). No tracking pixels, no per-message open receipts for settlements.
- **No asynchronous bounce (DSN) processing.** v1 classifies a bounce from the SMTP reply at send time (§9). Parsing later bounce emails from a mailbox is not built; a mailbox that accepts a message and bounces it afterwards shows as `SENT` until staff learn otherwise — a known, accepted limit of send-time classification.

## 17. Interview talking points

- **Why HMAC + timestamp + idempotency key, and not just a shared secret in a header?** A bare secret in a header proves the caller knew the secret once; it does not prove the body was not altered, and a captured request can be replayed forever. The three parts do three different jobs: the HMAC binds the signature to the exact bytes, so tampering fails; the timestamp bounds a capture's useful life to 5 minutes; the idempotency key makes the retries — which this design relies on everywhere — safe. Remove any one and a specific attack or a specific double-send becomes possible (§5, F-1, F-3).
- **Why can n8n not reach the database?** Because it is a trust-boundary decision enforced by the network, not a convenience. Doc 01 §15 puts n8n on networks from which postgres is unreachable. n8n is a general tool with a broad plugin surface, operated outside Django's permission system; the moment it held a database credential, all tenant isolation would rest on its security. Instead it gets two capabilities — receive a signed instruction, report an outcome — and the callback endpoint checks key, host, slug and row before it applies anything. A fully compromised n8n can send spam until the credential is revoked; it cannot read a single patient's record (§4).
- **Why does the callback return 409 when the row does not exist yet?** Because the alternatives are worse. Creating a row to match the callback would let an external caller mint LabFlow records. Guessing — applying the outcome to “the latest delivery for this report” — can mark the wrong attempt. The 409 says one true thing: “not yet; ask again”. The caller retries, the row appears, the outcome applies, and at no point did the system invent state. It costs one retry in a rare race and buys a callback endpoint that can never be tricked into writing fiction (§12.4).
- **Why base64 for the statement PDF, not a pre-signed URL?** A pre-signed URL is a bearer credential for a financial document, and it would be written into n8n's execution logs on every send. Base64 inside the signed body creates nothing that outlives the request, needs no fetch endpoint and no TTL, and lets the HMAC vouch for the exact bytes attached. The price — about 33% size overhead and signing cost on a small monthly PDF — is trivial. Simplicity and leak surface both point the same way (§8).
- **Why one n8n for all tenants?** Because n8n holds no tenant data, there is nothing per-tenant to isolate inside it. Isolation is enforced where the data lives: the callback lands on the tenant's own host, the body's slug must match that host's tenant, and the row it touches sits in that tenant's schema. A workflow bug cannot leak across tenants because the workflow has no cross-tenant state to leak — the worst a mix-up produces is a 403. Per-tenant instances would multiply the operations burden (Doc 09) to protect a boundary that is already enforced in Django (§4, AP-7).
- **Why is settlement email email-only — and how does that connect to the trust boundary?** Doc 05 DL-4 decided it: a statement is a financial document that needs the PDF attached and a delivery record the lab can point to. WhatsApp in v1 is a human clicking a link, with no receipts — the lab could never prove a statement was delivered, and a doctor's personal WhatsApp is not a filing system. The same instinct runs through §4: the further a thing sits outside LabFlow's record-keeping, the less it may carry. Statements stay on the channel that produces a `notification` row, an SMTP outcome, and a callback — a complete, auditable trail (§9).
- **Why is the 5-minute window a replay guard and not clock accuracy?** Because the two processes share one VPS clock source; if their clocks ever disagreed by 5 minutes, the host would be broken in ways that matter more than webhooks. The window exists to cap the value of a captured request: after 5 minutes, a replay is rejected on timestamp alone, and inside 5 minutes the idempotency key and the database UNIQUE constraint stop it. Stating the purpose matters operationally — a team that thinks the window measures clock health will widen it when alerts fire, and quietly disarm the guard (§5.2, §12.6).
- **Why does a hard bounce stop retries, marked by a text prefix instead of a column?** Because “hard” is a fact about the error, not a state of the row. The row's state is `FAILED`, like every failure; what differs is whether a retry can help, and `next_attempt_at` already encodes the schedule — NULL means “not scheduled”. The `hard_bounce:` prefix on `last_error` records the reason in the column Doc 02 already provides, the sweep checks the prefix independently of the schedule (AU-40), and no schema change was needed for a distinction one sweep query expresses (§9, DO-6).

## 18. Glossary

| Term | Meaning |
| --- | --- |
| Webhook delivery | One Django → n8n webhook attempt, recorded as a `webhook_delivery` row (Doc 02 §5.10) before it is fired. `SENT` on the row means n8n accepted the webhook — not that the message was delivered. |
| Callback | n8n's POST back to the payload's `callback_url` on the tenant host, reporting the outcome of one delivery. The only way n8n writes anything in LabFlow (§10). |
| Callback key | `N8N_CALLBACK_KEY`: the platform secret n8n presents in the `X-LabFlow-Callback-Key` header. Env only; `_NEXT` is its rotation slot (§5.5). |
| Idempotency key | The UUID that names one logical delivery end to end: generated by LabFlow, UNIQUE on `webhook_delivery` and `notification`, de-duplicated by n8n, and carried back by the callback (§5.3). |
| Replay guard | The 5-minute `timestamp` rule (§5.2): a captured webhook older than 5 minutes is rejected, so a capture quickly becomes worthless. |
| Dedupe | n8n's check, before any side effect, that an `idempotency_key` has not already been processed. Prevents a second send when the sweep re-fires a webhook (§7, IK-2). |
| Soft failure | A temporary delivery failure (SMTP `4xx`): the row becomes `FAILED` with `next_attempt_at` set, and the sweep retries (§9.2). |
| Hard bounce | A permanent delivery failure (SMTP `5xx`, for example `550 5.1.1`): retrying cannot help, so retries stop (§9.3). |
| `hard_bounce:` sentinel | The exact prefix written at the start of `last_error` on a hard failure. The sweep skips any row whose `last_error` starts with it. A convention on an existing column — no schema change (DO-6). |
| Beat sweep | The 15-minute Celery Beat retry pass (Doc 01 §13): one child task per tenant (Doc 04 §13.2) re-fires due `webhook_delivery`, `notification` and `report_delivery` rows. |
| WhatsApp hand-off | The v1 WhatsApp pattern: n8n builds a `wa.me` URL and returns it; a staff member clicks it and sends from their own WhatsApp. No unattended sending exists (§7). |
| Trust boundary | The line n8n sits outside of (§4): inside it, LabFlow data and decisions; outside it, a transport that receives signed instructions and reports outcomes, with no database path. |
| Cutover | The moment in key rotation when n8n starts presenting the `_NEXT` callback key (§5.5). Before it, only the old key is in use; after it, both are accepted until promotion. |
| Re-send | A staff-initiated new delivery: fresh rows, fresh idempotency key (EV-2). Distinct from a *retry*, which re-fires the same rows with the same key. |

End of Doc 06. Next: Doc 07 — Frontend Architecture, which owns the report screen's delivery display and the exceptions list UI referenced here. Doc 06 stops here for review; no later document is started.
