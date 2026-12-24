# WhatsApp Inbox and patient bot

What was built, how to switch it on, and where it departs from Docs 01–10.
Built from the owner-approved design of 5 Dec 2026. No campaigns, no marketing.

## How a message travels

1. Meta calls `POST https://<platform domain>/api/v1/webhooks/whatsapp` on the
   apex host. The body must carry a valid `X-Hub-Signature-256`; otherwise 401.
2. `phone_number_id` picks the lab from the public table `whatsapp_number`.
   Unknown numbers and suspended labs are acknowledged and ignored.
3. The message is stored once (Meta's message id is unique per lab) in that
   lab's own schema, then a Celery task decides on the bot's reply.
4. Staff see it in **WhatsApp Inbox** (Owner, Manager, Receptionist).

`message` and `message_event` are append-only, enforced by the database.

## Bot rules

| Situation | What the bot does |
| --- | --- |
| Asks about a report, number is on a patient record | Says whether it is ready |
| Asks for the PDF, report approved, patient agreed to WhatsApp | Sends the existing 7-day link |
| Asks for the PDF, no recorded agreement | Points to reception and leaves it for staff |
| Number not on any record, or number hidden by WhatsApp | One neutral reply that reveals nothing |
| Number shared by several patients | Asks for the MRN |
| Five failed lookups from one number in an hour | Silent to that number for an hour; staff still see messages |
| Any question about what a result means, symptoms or medicine | "Please contact the lab", left for staff |
| Timings or location | The hours typed in WhatsApp settings, and the branch address |
| Anything else, or any message with a word the bot does not know | Says nothing; left waiting for staff |

"On a patient record" means `patient.phone`, or a patient contact of kind
`whatsapp`. Correcting a patient's phone moves a WhatsApp contact that was
copied from it, so the old number loses access at once. A separate WhatsApp
number is changed or removed in **Edit patient**, with the same effect.

**Consent belongs to the patient, not to a number** (owner decision, 24 Dec
2026). Correcting either number keeps recorded consent, so the corrected number
can get the PDF link. Without consent, no number gets a PDF. Only staff
recording or withdrawing it, in **Edit patient** or the Inbox, changes consent.

**Known words only.** A list of medical words is never complete, so the bot
answers only when it recognises every word of a message. "Do *not* send my
report" or "chest hurts, send report" therefore reach a person. The cost is
that some ordinary questions, such as ones that name a person, also wait for
staff. The word lists are in `backend/apps/whatsapp/intents.py`.

The bot trusts only the sender number Meta attached to that same
message. It sends at most 20 replies an hour in one conversation.

**Takeover.** A staff reply, or **Take over**, silences the bot in that
conversation until someone presses **Hand back to bot**. There is no timer.

**24-hour window.** Free text is allowed for 24 hours after the patient's last
message. The API enforces it (`409 window_closed`); the screen only explains it.
Afterwards staff can send an approved template, if every patient on that number
has agreed.

**Branches.** A chat is visible to the branches of the patients on that number;
a number on no record is visible to every front desk until it is registered.

**Failures.** A message is attempted once and never retried automatically,
because a retry could send twice. The failure shows on the message. Anything
stuck for ten minutes is marked as interrupted by a five-minute sweep.

## Live updates

React Query polling, as on the platform overview: conversation list and unread
badge every **15 s**, the open chat every **5 s**. It pauses while the browser
tab is hidden. The numbers live in `frontend/src/features/inbox/inboxTime.ts`.

## Switching it on

1. In Meta: a business app with WhatsApp, a real number, and a permanent System
   User token (`whatsapp_business_messaging`, `whatsapp_business_management`).
2. Fill in `WHATSAPP_*` and `REPORT_STORAGE_HOST` in `.env` (notes are in
   `.env.example`) and restart backend, worker and beat.
3. In Meta's webhook settings enter the URL above and the same verify token,
   and subscribe to the `messages` field.
4. Connect the lab (platform operator, on the server):
   `python manage.py configure_whatsapp <lab-slug> --phone-number-id … --display-number … --waba-id …`
5. After Meta approves templates: `python manage.py sync_whatsapp_templates <lab-slug>`.
   Only utility templates with a text body are copied; marketing ones are skipped.
6. The lab's Owner or Manager opens **WhatsApp settings**, types the hours and
   switches it on. It is off until then.

## Why n8n does not classify messages

Doc 06 (AP-1, §4) says n8n makes no decisions and holds no patient data, and in
Compose n8n sits only on the `edge` network, so it cannot reach Django. Sending
patient messages through it would break both rules and add a second place where
patient text is stored. Classification therefore runs in Django, from fixed
rules, and no n8n workflow is shipped or implied.

The seam is `WHATSAPP_CLASSIFIER`: a dotted path to `fn(text) -> intent`.
It is asked only about messages the rules did not understand, an unknown answer
or an error counts as "other", it can never override the clinical rule, and it
can never release a report link. An
n8n or model-backed function can go there later without touching the bot.

## Where this changed the docs

- **Doc 06 §16 and ADR-012** (Doc 01 §18) were amended on 2026-12-24: the locked
  design of 5 Dec 2026 allows the Cloud API and bot replies. Ships switched off.
- **Doc 02** §4.1, §5.13 and §6 describe the new tables; **Doc 04 §13.3** the
  tenant cache wrapper the lookup limit uses.
- **Opt-in** reuses `patient_consent` (Doc 02 §5.2) instead of a new table.

## Known limits

- Photos, voice notes and documents are recorded but not downloaded.
- Meta may hide a sender's number behind a business-scoped id. Staff can still
  reply; the bot cannot match such a sender to a patient.
- A report link already sent to a wrong number keeps working until it expires
  (7 days) or an Owner or Manager revokes it on the report.
- A phone shared by patients of two branches is one chat, so both branches read
  all of it.
- The Inbox shows at most the latest 500 messages of a chat and 500 chats; older
  chats are found by search.
- Matching a number to patients reads the whole patient list. Fine for one lab's
  size today; add an index if a lab passes roughly 100,000 patients.
- The Urdu wording awaits a native reader:
  `frontend/src/locales/ur/REVIEW-NEEDED-inbox.md`.
