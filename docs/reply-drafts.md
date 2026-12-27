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

Email conversations now use provider thread IDs (namespaced by provider), Message-ID,
In-Reply-To, and References. Matching subjects do not link unrelated messages.
Messages are ordered by provider send date with local creation time as fallback;
causal reply order breaks equal timestamps. Original Message-ID receipts deduplicate
repeated imports, including sent emails already recorded by the app. Distinct
messages with equal bodies or subjects remain separate. Headerless legacy messages
remain separate and show a missing-history warning. Existing subject-based drafts
become stale during the upgrade and require new review.

The same normalized conversation drives both the UI and model. Each exchange shows
sent/received labels, sender, recipients and timestamp, with the latest incoming
message and whether a later outgoing message exists. Older messages collapse;
identifiable quoted history is hidden behind the full original. Inline answers,
signatures and forwarded content stay available. Missing referenced messages are
reported rather than silently assuming a complete history. Instagram retains its
supported 20-message history and account isolation.

Apply only the additive email changes with `npm --prefix apps/server run schema:email`,
or use the full shared schema during a normal upgrade. Redeploy the Cloudflare
worker entry point in use to forward reply headers, original Date, Reply-To,
To/Cc and original MIME bytes. Newly received originals can be downloaded as `.eml`
files, including attachments, by the owning mailbox user. Originals are kept as
private database bytes, not included in inbox JSON or model requests. Existing
records cannot recover headers or attachments discarded before this change.

A supported provider importer may POST externally sent messages to the existing
secret-authenticated `/api/email/inbound` endpoint with `direction: "sent"`;
`from_email` must match the business user email or configured mail sender.
Use `to_email` for the single business/customer routing address, and `to_header`
and `cc_header` to retain the full original recipient headers. Supply `message_id`,
`in_reply_to`, `references` (string or array), `sent_at` (original provider time),
and optionally `provider`, `thread_id`, `reply_to`, `raw_email_base64`. The two
Cloudflare workers already supply these fields for incoming email. This does not
add a provider mailbox-sync service. Multi-address Reply-To values require manual
composition; the app never silently adds recipients or performs reply-all.

Inbound persistence, sent imports, manual replies and draft approval use the same
mailbox lock. New activity immediately marks affected pending drafts stale. Revised
drafts require fresh approval; the approval gateway rechecks the entire normalized
history before sending. Manual and approved replies preserve In-Reply-To and the
full available References chain, and honor a validated single Reply-To recipient.
A failed or uncertain manual send retains the typed reply and asks staff to check
provider delivery before retrying. No send is automatically retried.

## Model and data handling

Provider: the application's existing OpenAI-compatible language-model service at
`LOCAL_LLM_BASE_URL` (default `http://localhost:8080`). Model: Settings → model
workflows → **Message reply drafts**, falling back to `LOCAL_LLM_MODEL`, then
`Qwen2.5-14B-Instruct-Q4_K_M`. No external provider is substituted. An optional
`LOCAL_LLM_API_KEY` is sent only from the server to that configured service.
Verify the actual deployment and its retention/logging, particularly if the URL
proxies an external provider. Use HTTPS for a remote model endpoint.

The generator sends at most 12 recent text messages. For email it labels each
message with its local message ID, direction, sender, recipient headers and timestamp,
and explicitly identifies the latest incoming message requiring a response. Older
message bodies are limited to 1,000 characters; the latest incoming email receives
up to 8,000. Oversized content retains its beginning and ending with an omission
marker. Missing history and all context limits are explicit in the model request
and reviewer checklist. Identifiable quoted duplicates are omitted, while originals
remain available in the UI. Instagram keeps its 1,000-character context limit.

Recipients, contact details and email text are private data sent only to the
configured model service. Raw MIME, attachment bytes, credentials, calendar data,
contract details and the full client record are never included. The only built-in
verified business context is the business name and sound/lighting services; prices,
availability and bookings are never inferred from internal records. Reviewer checks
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
EMAIL_TEST_DATABASE_URL=postgresql://... npm --prefix apps/server run test:email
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
