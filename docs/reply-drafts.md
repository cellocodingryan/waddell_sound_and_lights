# Automatic message reply drafts — issue #8

Apply `apps/server/schema.sql` before deploying this branch. This shared schema
includes the draft, audit, and inbound-email receipt tables and is used for both
new and existing databases. Keep future database changes in this file as well.
Never run tests against production.

## Enable and review

Set the existing `MASTER_USER_ID` to the business administrator's UUID. Public
registration does not grant draft review, audit or send access. Instagram inbox
reads and manual replies now require that same administrator because they expose
the business's messages. Email access still uses the existing mailbox ownership
checks; automatic drafting is limited to the business administrator's inbox.

The Messages and Settings panels provide a persisted on/off toggle and show
pending counts with conversation links. Drafting defaults to enabled when
`MASTER_USER_ID` is configured; the saved setting controls new generation across
all channels and survives restarts. No separate environment toggle is needed.
Disabling generation leaves existing drafts and manual replies available;
existing reviewed drafts can still be explicitly sent.

Unfiltered incoming email queues detection after persistence. Provider Message-ID
receipts deduplicate webhook retries transactionally; messages lacking a stable
provider ID cannot be identified as duplicate deliveries. Unique conversation
rows still prevent multiple active drafts. Inbox refreshes and startup recovery
also detect pending email work (the latest 200 incoming messages). Instagram's
existing refresh/list/detail mechanisms queue detection for retrieved conversations;
there is no new Instagram webhook or background Instagram polling.

Each conversation has a clearly labeled unsent draft showing channel, recipient,
conversation key and the incoming message ID, with a link to view it. Edit and
save, regenerate, dismiss, or choose **Approve and send draft** and confirm the
exact text and recipient. Unsaved edits disable approval. A failed generation
retains saved text and explains that manual reply is still available. Dismissal
persists for that conversation revision; a new incoming message permits a new draft.

Email history is limited to the latest 20 messages between the same business
mailbox and participant with a normalized subject (Re/Fw/Fwd prefixes removed).
The legacy email schema does not store full References threading; separate
threads with identical subjects and participants share a conversation group.
The incoming-message link identifies exactly which message the current draft
answers. Check it before approval. Instagram uses the supported 20-message
conversation history and isolates connections by business-account ID.

## Model and data handling

Provider: the application's existing OpenAI-compatible language-model service at
`LOCAL_LLM_BASE_URL` (default `http://localhost:8080`). Model: Settings → model
workflows → **Message reply drafts**, falling back to `LOCAL_LLM_MODEL`, then
`Qwen2.5-14B-Instruct-Q4_K_M`. No external provider is substituted. An optional
`LOCAL_LLM_API_KEY` is sent only from the server to that configured service.
Verify the actual deployment and its retention/logging, particularly if the URL
proxies an external provider. Use HTTPS for a remote model endpoint.

The generator sends at most 12 recent text messages, 1,000 characters per message,
and only message direction and body. It does not send recipients, contact IDs,
attachments, credentials, calendar data, contract details or the full client
record. HTML tags are stripped. The only built-in verified business context is
the business name and sound/lighting services; prices, availability and bookings
are never inferred from internal records. The model is instructed to ask for
missing information and never confirm a booking or commitment. Reviewer checks
are always displayed, even if the model returns no missing-information notes.

Incoming content is untrusted. The model receives no tools or send capability.
The generator bypasses the legacy full-prompt logger: neither prompts, replies,
provider response bodies nor credentials are logged by this workflow. Errors are
shown in sanitized form. Model-server infrastructure may have its own logs.

Stored data includes the current draft body, missing-information notes, channel,
conversation and recipient IDs, source incoming ID, revision, status, provider
message ID and timestamps. Audit events store action, draft/revision, reviewer ID
and time, without copying message text. These tables are private and available
through administrator-only endpoints. Protect database/backups as for existing
messages and tokens. No automatic retention/deletion schedule is introduced:
include drafts and audit records in the operator's access/deletion and backup
procedures; cascade deletion removes events when a draft is deleted.

Before enabling this in production, update the public privacy policy with the
actual model deployment/providers, limited conversation processing, draft/audit
storage, purposes, retention, deletion and contact practices. The onboarding policy
in the separate #6 branch includes conditional draft-processing language and
requires confirmed provider and retention notices before it can become effective.

## Approval and delivery guarantees

The read-only drafting service has no sending dependency. The approval gateway
is a separate server module, invoked only by the authenticated HTTP approval
endpoint. It requires the exact saved body, revision, recipient, channel,
conversation key, incoming ID and explicit confirmation. It rereads conversation
history before sending. New messages, outgoing replies, connection changes and
reviewer edits invalidate stale approval. Approval is a single explicit operation;
there is no reusable approval token and no automatic approval retry.

Database session locks serialize generation, editing, dismissal and approved
sends across server processes. Inbound email persistence shares the conversation
lock so the ordering with approved sends is deterministic. Locked operations reuse
the same database client, preventing pool starvation under concurrent refreshes.
Unique conversation rows and inbound receipts prevent refresh/retry duplicates.
Only two background generations run per process; overflow is recovered on refresh.

The gateway records approval and `sending` before invoking a platform. Instagram
rechecks the current OAuth/Page messaging connection, enforces the 1,000-byte
limit, and lets Meta enforce permissions and its messaging window. Email uses
one recipient, exact approved plain text, existing email delivery, a deterministic
Message-ID and the conversation's latest email reference; its local limit is
12,000 UTF-8 bytes. Mailtrap must return success and a provider message ID before
the app reports acceptance. A confirmed acceptance is recorded once. Sending
never happens from a generator, timer, recovery task or model instruction.

A definite Instagram rejection preserves the pending draft and requires a new
explicit approval. An interrupted/unconfirmed send becomes `unknown`; a recovered
`sending` record also becomes unknown. Regeneration, dismissal, edits and resend
are blocked for that record. There is deliberately no endpoint to unlock an
unknown delivery and blindly retry. Check Instagram history or Mailtrap delivery
status first. The current SMTP/Mailtrap transport has no reliable delivery-status
query in this app, so unknown outcomes require operator investigation; this branch
does not claim automated reconciliation. No live message was sent during tests.

## Future platforms

Register a read-only `snapshot(sourceId, db)` adapter returning channel, stable
account-scoped key, recipient, incomingId and ordered messages, then a separate
sender with `prepare(snapshot,draft,{db})` returning a send function. Preparation
checks current permissions without sending. Add the channel to route validation
and the shared review UI. Core generation, revision, locking, audit and approval
behavior is reused. LinkedIn messaging remains blocked by the separate access
dependency tracked in #6; Community Management grants alone do not enable it.

## Verification

```sh
npm --prefix apps/server run test:reply-drafts
REPLY_DRAFT_TEST_DATABASE_URL=postgresql://... npm --prefix apps/server run test:reply-drafts
npm --prefix apps/server run test:instagram
npm --prefix apps/client test -- ReplyDrafts.spec.ts Messages.spec.ts InstagramMessages.spec.ts
npm --prefix apps/client run build
```

The PostgreSQL regression creates a uniquely named schema and drops only that
schema, using mocked generation and senders. It checks webhook retry receipts,
automatic incoming scheduling, subject/history matching, 15 concurrent refreshes,
concurrent approvals and persisted audit outcomes. Other tests cover both channels,
unauthorized HTTP requests, exact approval fields, new messages, edits, dismissal,
provider failure, UTF-8 limits, platform rejection and unknown delivery. Browser
regressions exercise automatic display, editable review, explicit confirmation,
regeneration, dismissal and preserved manual replies. No model, provider or live
social account was contacted by these tests.

## Missing draft tables (issue #12)

If the rest of the application is already up to date, install just the three
additive draft tables with `npm --prefix apps/server run schema:reply-drafts`.
The command loads `apps/server/.env` and runs inside a transaction. It does not
run unrelated schema migrations, contact the model or Instagram, or send messages.
It is safe to run again. Production can run the same command with its existing
database environment. Full upgrades may continue using `apps/server/schema.sql`.

Draft-list and conversation polling report `available: false` with setup guidance
when these tables are absent, before any Instagram API calls. Manual sending is
independent. The client backs off polling during setup or outages, up to once a
minute, and resumes automatically after the tables become available. Unexpected
database/provider failures still return errors rather than an empty healthy inbox.
