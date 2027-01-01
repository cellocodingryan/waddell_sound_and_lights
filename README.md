# Waddell Sound & Lights

Operations and booking software for Waddell Sound & Lights, including the public site, quotes, shows, packages, analytics, media workflows, and internal admin tools.

## Demo

Live demo: https://waddellsoundandlights.com

## Apps

- `apps/client`: React/Vite frontend.
- `apps/server`: Express API, auth, sessions, analytics, quotes, shows, and integrations.
- `apps/cloudflare-email-worker`: Cloudflare worker for inbound email handling.
- `apps/klassic-clickup-autofill`: Local helper for Klassic labor summaries and ClickUp form autofill.

## LinkedIn

The onboarding logo and public privacy-policy draft are documented in
[docs/linkedin.md](docs/linkedin.md).

## Development

Keep all database definitions and upgrades in `apps/server/schema.sql`. Apply that
file for both new and existing databases; feature-specific schema files should not
be added. Integration tests also use this shared schema.

Set `MAIL_FROM_ADDRESS=ryan@waddellsoundandlights.com` and
`MAIL_FROM_NAME=Ryan Waddell` in the server environment (`apps/server/.env` locally,
`ops/.env` in production). Messages use this identity for email delivery and the
sender shown in the UI, independently of your login email. New messages preserve
their actual sender; older sent records fall back to the configured address.
Apply the shared schema before upgrading to add `messages.email_from_header`.

Only the account whose ID matches `MASTER_USER_ID` can send email. Other users
send messages to registered users on the platform, with their account identity.
Replies to platform messages stay on the platform, including replies from the
master account. Quote, invoice and contract email delivery also requires the
master account. If `MASTER_USER_ID` is unset, user messaging stays on the platform.

Each user can edit their own plain-text signature in **Settings → Email signature**
(`/settings?tab=email`). A blank signature disables it. Email composers and AI
draft reviews preview the signature; it is appended once and saved with the
delivered message. Platform messages do not include email signatures. Changing a
signature invalidates approvals for email drafts created with the old signature.
Apply the shared schema to add `users.email_signature`, `messages.delivery_channel`
and `messages.reply_to_message_id` before deploying this update.

Older replies with missing or replaced headers are grouped with a unique earlier
conversation when the correspondent and subject match and the subject starts
with `Re:`. Ambiguous matches, empty subjects and conflicting provider thread IDs
stay separate. Recovered conversations are marked as having incomplete history.

```bash
docker compose -f docker-compose.dev.yaml up --build
```

Or run the main pieces directly:

```bash
cd apps/server
npm install
npm start
```

```bash
cd apps/client
npm install
npm run dev
```

With `NODE_ENV=development` (the default), other devices on the local network can
open `http://<server-lan-ip>:3000` for the built client or
`http://<server-lan-ip>:5173` for Vite. Development CORS allows this machine's
network addresses on the configured API `PORT` and Vite's port `5173`, including
login requests. Restart the API after its network address changes.

In production, list each permitted browser origin (including scheme and port) in
`CLIENT_ORIGINS`, separated by commas, or use `CLIENT_ORIGIN` for one origin.
For example, `CLIENT_ORIGINS=https://waddellsoundandlights.com,http://192.168.1.69:3000`.
`0.0.0.0` is a listen address; it does not allow every browser origin in CORS.

Contract emails include a PDF attachment and a unique online signing link valid for
30 days. Clients can review the emailed contract and type or draw their signature
without logging in. The signed PDF is saved privately in the show's Media section,
with a signature record and the original PDF's SHA-256 hash. Each email preserves
its contract snapshot, so later show edits do not change that signing request.

Apply `apps/server/schema.sql` to the database when upgrading (including the new
`contract_signing_requests` table). Set `PUBLIC_SITE_URL` to the client-facing URL
used in emails; for local Vite development, use `http://localhost:5173`.
PDF generation uses the existing Chrome/Chromium installation and `CHROME_PATH`.

## Business analytics

The authenticated `/analytics` page opens the Business view; site traffic remains
available under Site activity (`/analytics?view=site`). Filter by year or all time
to review revenue by client, monthly revenue, show expense details, upcoming
bookings, quoted opportunities, recorded payments, and business overhead.

Revenue uses the same current pricing rules as Shows, including fixed prices and
discounts. Confirmed shows dated through today count as performed; future shows
and quotes are separate. Undated, cancelled, and deleted shows are excluded from
revenue. Each show is attributed to its primary client, falling back to the earliest
linked client; multiple contacts at one company remain separate client records.
Payment totals belong to the selected shows, not payment transaction dates.

Apply `apps/server/schema.sql` before using this feature to create
`overhead_expenses`. Enter actual overhead once per charge on its incurred date;
future-dated entries are rejected. Show expenses are managed on each show's detail
page. Reimbursements are excluded from service revenue and added back when
calculating the balance after recorded costs. Labor billing rates and equipment
rental prices are revenue, not payroll or asset expenses. Enter all costs before
using the remaining balance to assess profitability.

Focused checks:

```bash
node apps/server/analytics/businessSummary.test.js
node apps/server/analytics/business.controller.test.js
npm --prefix apps/client test -- Analytics.spec.ts
npm --prefix apps/client run build
```

The schema update copies legacy selected bonuses with surviving definitions into saved
name/amount snapshots before removing all old selection-array columns. Every
selection becomes a row in `applied_labor_bonuses`, including deleted definitions
whose names and amounts remain explicitly unknown. These rows appear as a warning
on the show and are excluded from totals rather than assigned a fictitious zero price.
Restore missing definitions (with their original IDs) from a verified backup and
reapply the schema to recover them. Existing snapshots, including disabled bonuses,
are never overwritten. If an earlier upgrade already dropped the selection columns,
restore the selections from a pre-upgrade backup first; deleted data cannot be
reconstructed from the current database. Verify historical amounts before billing.

**Flat minimum only** uses the greater of scheduled and actual hours, rounds up
to the next configured minimum, and caps at the highest minimum.

Run the database regressions against an isolated test database:

```sh
LABOR_BONUS_TEST_DATABASE_URL=postgresql://user:password@localhost/test_db npm --prefix apps/server run test:labor
```

The show's **LLM** section accepts date and time changes such as “move the first
event to next Friday” or “start at noon,” venue changes, and event or general show
notes. Dates are interpreted in America/New_York. Moving an event preserves its
elapsed duration unless you request a new end time or duration; a new event with
no end defaults to ten hours. Review the proposed fields, remove any unwanted
changes, then approve and save. AI failures keep the editor and description open
so you can retry or edit manually. With several events, identify which event to
change. This editor applies one scheduled-event change per request.

Parsing regressions: `node --test apps/server/quote/*.test.js` and
`npm --prefix apps/client test -- ShowAi.spec.ts`.

## Automatic reply drafts

Email and Instagram can automatically prepare unsent replies for business administrator
review. Apply `apps/server/schema.sql` before deployment. Drafts require explicit
approval before sending; manual replies remain available when drafting is unavailable.

The master account can also open **Messages → New → Draft email with AI** and
describe a new email. AI prepares an editable subject and message using the same
model and editor as reply drafts. Review the recipient and signature, revise or
regenerate the text, then choose **Approve and send email**. Generating a draft
never sends email and works even when automatic replies are disabled. Platform-only
accounts do not have email generation or delivery controls.

## Instagram messaging

Open **Messages → Instagram** to read recent conversations and send text replies.
The inbox reuses the account connected in **Settings → Instagram** and checks for
new messages when you select **Refresh**. Tokens stay on the server; DMs are read
from Meta rather than stored locally. Clients use Instagram normally and do not
need website accounts or app roles.

Use the Facebook User-token configuration described below and include
`instagram_manage_messages` and `pages_messaging` in
addition to the publishing permissions. Reconnect in Settings after changing
permissions, share the linked Page with messaging access, and enable **Allow
access to messages** in Instagram's connected-tools settings. Configure the
app's production access according to [Meta's Instagram messaging requirements](https://developers.facebook.com/documentation/business-messaging/instagram-messaging/features/send-message).

The inbox supports one-to-one conversations, the latest 20 messages, attachment
links, and text replies up to 1,000 UTF-8 bytes. Meta enforces messaging windows.
Failed sends preserve drafts; check the conversation before retrying if delivery
was not confirmed. Replies are never retried automatically.

Run `npm --prefix apps/server run test:instagram` for server regressions and
`cd apps/client && npx playwright test InstagramMessages.spec.ts` for the inbox UI.

## Instagram publishing

For the Facebook User-token flow verified for publishing and deletion, open
**Facebook Login for Business → Configurations → Create configuration** in the
Meta developer app. Select **User access token**, include the connected Facebook
Page/Instagram assets, and add `instagram_basic`, `instagram_content_publish`,
`instagram_manage_contents`, `pages_show_list`, and `pages_read_engagement`.
If Page access is granted through Business Manager, Meta may also require `ads_read`.
Set `INSTAGRAM_LOGIN_METHOD=facebook`. Under **Facebook Login for Business →
Settings → Valid OAuth redirect URIs**, register this exact production redirect:

```text
https://waddellsoundandlights.com/api/instagram/callback
```

Set `INSTAGRAM_APP_ID`, `INSTAGRAM_APP_SECRET`, `INSTAGRAM_CONFIG_ID`, and
`INSTAGRAM_REDIRECT_URI` from `.env.example` in the server environment (`ops/.env`
for production). These are the **Meta** app credentials. Set `PUBLIC_SITE_URL` to
the site's publicly accessible HTTPS origin. Apply `apps/server/schema.sql` with
the normal schema-update workflow for both new and existing databases.
Restart/deploy the app before testing the callback.
For local development through a tunnel, use its HTTPS origin instead of the
production origin in `INSTAGRAM_REDIRECT_URI` and Meta's allowed redirects.
Open the app and log in through that same origin before connecting Instagram;
the callback needs the login session cookie. If a quick-tunnel URL changes,
update both redirect settings and `PUBLIC_SITE_URL`.
Add the tunnel's HTTPS origin to `CLIENT_ORIGINS` alongside any local origins,
then restart the server. Register the complete `/api/instagram/callback` URL in
Meta and `INSTAGRAM_REDIRECT_URI`; the tunnel homepage is not the callback.

Instagram connections use OAuth2 exclusively. In **Settings → Integrations**,
select **Connect Instagram** and share the company
professional account. The token stays on the server in the database, alongside
its expiration, business ID, and configuration ID. If Meta shares one account, it
connects automatically. If Meta shares multiple accounts, choose the account in
Settings and select **Use selected account**. Account selection is available for
10 minutes in the login session; restart Instagram login if it expires. Your
existing connection stays active until you confirm a replacement account.
`INSTAGRAM_ACCOUNT_ID` is no longer needed; account selection happens in Settings.
Reconnect if Meta revokes the token or it expires. Standard Access supports your
own managed accounts with the required app roles; serving other clients requires
Meta's Advanced Access and review.
The Facebook User flow exchanges the token server-side for a long-lived token,
checks all five grants, and discovers accounts through `/me/accounts` using
`instagram_business_account` or the Page-settings link `connected_instagram_account`.
If the exchange does not return a positive `expires_in`, the server verifies the
token's validity, app ID, and actual expiration through Meta's
[`/debug_token`](https://developers.facebook.com/docs/graph-api/reference/debug_token/)
before continuing. Only an explicit zero expiration is saved without an expiry date.
Page-settings candidates are verified by reading their Instagram profile before
they can be selected. Missing permissions do not replace a saved connection.
If discovery fails, Settings shows the Facebook Pages Meta actually shared,
whether their Instagram links were readable, and which permissions Meta granted.
The temporary verbose connection log also records each API request's path,
requested fields, timing, HTTP status, result counts, and numeric Meta error codes.
It also includes a safe `failure_reason` for local token-validation or pagination errors.
The log is available as copyable JSON on the Settings page.
These details are visible only to the user who attempted the connection for
10 minutes. Access tokens and Meta's raw error messages are not included.
Settings shows when access expires; reconnect to renew it. A long-lived User token
generally lasts [about 60 days](https://developers.facebook.com/documentation/facebook-login/guides/access-tokens/get-long-lived).

The existing Unified Login flow remains available with
`INSTAGRAM_LOGIN_METHOD=unified`: create a System-user configuration under the
Instagram use case's **API setup with Unified login**. That flow reads
`/me/assigned_instagram_accounts` and saves `client_business_id`. Deletion eligibility
for system-user tokens still needs verification; the live publish/delete test used
a Facebook User token. Saved connections retain their own login method.

In a show's **Media & Marketing** page, approve and arrange social media, review
the Instagram caption, and select **Publish to Instagram**. The app saves the
draft and queues a single JPEG photo, a carousel of up to 10 JPEG/MP4/MOV files,
or a Reel with exactly one video. A single feed video is published as a Reel.
JPEG files must be at most 8 MB; Meta also enforces its aspect ratio, codec, and
duration requirements. Stories are not supported by this initial integration.
Website publishing and Instagram publishing have separate buttons.

The server exposes only the selected social-approved media to Meta through
unguessable URLs that expire after 24 hours. It saves publication status separately
from editable drafts and resumes pending work after a server restart. Retrying a
completed post does not publish it again. If a publish response is lost, the app
blocks automatic retries and asks you to check Instagram directly; verify whether
it posted before creating another post. Editing or deleting a draft does not change
an existing Instagram post. Disconnecting here removes the local token; revoke the
integration in Meta/Instagram as well if you want to revoke its access.

Each show also lists **Published Instagram posts**, with the caption saved at the
time of publishing, even if its draft was later removed. **Unpublish from Instagram**
appears beside a published draft and in that history. It deletes the saved Instagram
media ID after confirmation and an ownership check; it does not archive the post
or change its privacy settings.
It removes the entire post/carousel, keeps the show's draft and media, and retains
the publication record marked deleted. Use **Publish to Instagram again** to publish
the same draft as a new post. Each publication keeps its own Instagram ID and deletion
history, and publishing is blocked while an undeleted publication already exists.

The app checks `/me/permissions` for granted `instagram_basic` and
`instagram_manage_contents` before enabling removal, and checks again on each
deletion. Publishing and removal both use the saved OAuth2 connection.
The login-method label alone does not
enable or disable removal. UI permission checks are cached for up to 30 seconds.
Meta's [Facebook Login for Business permissions table](https://developers.facebook.com/documentation/facebook-login/facebook-login-for-business#supported-permissions)
lists the deletion permission for both user and system-user tokens, while its
[Instagram deletion reference](https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media#delete)
specifically documents a Facebook User token and linked Facebook Page. A granted
permission is a prerequisite, not proof that Meta accepts deletion for every
token/setup. Meta still enforces token and account eligibility; the app marks a
post deleted only after checking its owner and receiving confirmation from Meta.

Manually supplied access tokens are no longer supported. Existing
`INSTAGRAM_ACCESS_TOKEN` and `INSTAGRAM_DELETE_ACCESS_TOKEN` environment variables
are ignored and can be removed. Connect through Settings if no OAuth2 connection
has been saved. OAuth consent must include the required permissions; reconnect
to approve missing grants.
For local development (`./start-dev.sh` or `cd apps/server && npm start`), these
values belong in `apps/server/.env`. Production Docker reads `ops/.env` via
`env_file`; changing it requires recreating the app container. `.env.example` is
only a template. Settings lists the specific missing or invalid values seen by
the running server, without displaying credentials.

References: [Meta Unified Login setup](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/get-started),
[content publishing](https://developers.facebook.com/documentation/instagram-platform/content-publishing).

Run the mocked API and publishing regressions with `npm --prefix apps/server run test:instagram`.
The PostgreSQL integration test additionally runs when `INSTAGRAM_TEST_DATABASE_URL`
points to an isolated test database named `instagram_test`; it creates and removes
its own schema.

## License

This project is licensed under AGPL-3.0-or-later. See [LICENSE](LICENSE).

### Scheduled Instagram posts

Choose a future local date and time beside **Publish to Instagram** to schedule a
post. The server stores that instant in UTC with a snapshot of the caption and
approved media. You can leave the page or restart the server; due work resumes on
startup and is checked every minute. Publication can take additional processing
time at Meta. Later marketing edits do not alter a scheduled snapshot.

Use **Cancel scheduled post** before processing starts, then schedule again to
change its time or content. Scheduled posts also appear in the show's publication
history if their draft was removed. Media approval, show availability, and the
connected account are rechecked before publishing. Apply the shared schema before
deploying to add `instagram_publications.scheduled_at` and cancellation support.

## Expenses and overhead receipts

Open **Expenses → Overhead** (`/expenses`) to add or edit individual purchases,
assign categories, and attach or replace one PDF receipt per expense (up to 15 MB).
The page includes year/category filters and the same overhead records used by
Business analytics. **Show expenses** links to each show's existing cost editor.

Categories can be added, renamed, and deleted. Reassign expenses before deleting
a category they use. Existing overhead records and category names are preserved
when applying the shared schema, and deleted categories stay deleted on later
schema updates. Receipts require a login, are downloaded as attachments, and are
stored in PostgreSQL with cascading deletion and ordinary database backups.

Apply `apps/server/schema.sql` before deploying. Run the database regressions with
`EXPENSES_TEST_DATABASE_URL=postgresql://user:password@localhost/expenses_test node --test apps/server/expenses/*.test.js`.
The test requires a separate database named `expenses_test` and removes its schema.

### Background email AI

New-email generation, manual reply drafting, regeneration and model revisions now
save an AI task before returning. You can leave Messages or close the browser;
the server completes the work independently and resumes queued/running tasks after
restart. Apply the shared schema to create `email_ai_jobs` before deploying.

Return to **Messages → Resume AI email draft** (or **New**) for a new email, or
reopen the original conversation for a reply. Recipient, prompt and generated
subject/body are restored. Completed new-email edits save automatically; a save
error asks you to keep the page open and retry. Generation failures retain the
previous text and show a retryable error. Starting another new-email task replaces
the prior saved task in the resume list.

All generated work remains unsent. Sending still requires review and approval;
a successful send archives its saved new-email task in the message transaction.
Dismissing also removes it from the resume list. AI tasks are visible only to the
business administrator who created them, and status reads do not wait for the
model's generation lock.

Run the integration checks with a separate `email_jobs_test` database:
`EMAIL_JOBS_TEST_DATABASE_URL=postgresql://user:password@localhost/email_jobs_test node --test apps/server/reply-drafts/jobs.integration.test.js`.

### Automatic Instagram queue

In **Settings → Integrations → Automatic Instagram posting**, the business
administrator can enable posting and choose 1–21 posts per week (default: 3,
disabled). Slots are spaced evenly using elapsed time across the week; they are
not tied to particular weekdays or a local clock time.

On a show's **Media & Marketing** page, review the Instagram captions and social
media selection, then choose **Add post to posting queue** in the Instagram
publishing section, just below **Publish to Instagram**. This saves the
current marketing edits and reserves a slot for each saved Instagram draft that
isn't already scheduled, published, failed, or awaiting outcome verification.
The first slot is one posting interval into the future. Ready shows can be queued
while posting is paused. Facebook and the other social drafts remain manual.

Each queue entry preserves its caption and approved media snapshot, including
when later edits replace draft records. While queued, the button changes to
**Remove post from posting queue**, which cancels the show's waiting entries.
Add the posts to the queue again to capture revised content.
Posts already processing continue. Failed entries require explicit retry through
the existing publishing controls; unknown outcomes require checking Instagram.

Pausing stops waiting automatic entries. Resuming or changing the rate assigns
fresh future slots in queue order. After downtime, the worker publishes one due
automatic post and moves later slots forward, avoiding a catch-up burst. Manual
publish times are independent of this rate. Settings lists the next 100 waiting
posts; each show displays its saved automatic publication statuses.

Apply `apps/server/schema.sql` before deployment to add `instagram_auto_schedule`
and `instagram_publications.auto_scheduled`. Reapplying the schema preserves the
saved schedule and queue. The existing minute-by-minute worker resumes work after
restart and rechecks the connected account, show availability and media approval.
Tokens are never included in queue responses.

Validation: `INSTAGRAM_TEST_DATABASE_URL=postgresql://user:password@localhost/instagram_test npm --prefix apps/server run test:instagram`
uses a separate database named `instagram_test` and isolated temporary schemas.
Browser checks: `npm --prefix apps/client test -- SocialSchedule.spec.ts`.

### Master permissions

`MASTER_USER_ID` is the only identity allowed to change business settings, catalog
records, shows, or marketing content. The API checks the session identity on every
mutation; client-provided role fields never grant access. An unset ID denies all
business administration. Members retain show viewing, their own labor clock,
platform messaging and personal email signatures. The browser receives a derived
`is_master` capability and hides or disables business editing controls.

Checks: `node --test apps/server/auth/masterPermissions.test.js` and
`npm --prefix apps/client test -- MasterPermissions.spec.ts`.

### Website content and About photographs

The master user can open **Media & Marketing → Website content → About** to edit
the introduction, sections, real client testimonials and SEO description. Browse
photographs from any event, select one hero image, add a gallery, edit captions
and alternative text, and move photographs up or down. Save a published page to
update it across devices immediately. Publishing a selection explicitly makes
that photograph available through the page; draft previews require login.
Removing a selection never deletes the original media record or file. HTML and
metadata are rendered before JavaScript for published managed pages.
Apply the shared schema first. It adds an owner-operated About page once and
preserves subsequent edits. Test with `node --test apps/server/site-content/*.test.js`;
set `ISSUES_TEST_DATABASE_URL` to a disposable database ending in `_test` for
persistence and source-asset preservation checks.

### Resource center and article drafting

`/learn` now answers six common production-planning questions for clients. The
master user can edit, create, unpublish and publish articles from Learn or Media &
Marketing. AI drafting first saves an unpublished article and the brief. Open its
editor and refresh generation status, review the result, choose **Use generated
text for review**, set a meaningful `/learn/...` path and save. Publication is a
separate explicit checkbox; generating text never publishes it. Generated text,
status and failures are stored in PostgreSQL and remain available across devices.
The Event pages model setting supplies the drafting model. Published articles are
rendered in the first HTML response and included in the live sitemap. Legacy Learn
URLs redirect to relevant resource articles. The starter articles and owner edits
survive schema reapplication. Plan one or two reviewed articles per month; no
automatic publication or scheduled external task is created.

### Service and event landing pages

Services navigation groups six service pages and six event-type pages on desktop
and mobile. Existing service URLs are preserved. Event-type landing pages use
`/event-types/...`, keeping them separate from published past-event case studies.
Manage each page independently in **Media & Marketing → Website content**. Choose
its hero/gallery photographs, captions, alternative text, featured published
events, related service or package links, FAQs, copy and SEO description. Homepage
photographs use the same editor and existing media references. Selecting a photo
for one page does not change another page or the source upload.

Published pages render their content and unique metadata before JavaScript and
enter the live XML sitemap. Unpublished and unknown managed pages return HTTP
404 with noindex. A draft is excluded even if its URL was in the static sitemap.
Apply the shared schema to seed pages once; existing owner edits are preserved.
The video-wall page requests an availability check rather than claiming owned
inventory. No photographs or client testimonials are fabricated or auto-selected.

### Saved generated quotes

Starting quote generation immediately saves a QUOTE draft and the original prompt
in Notes, then runs the existing background task. Open it from Quotes on any
device to review its status and generated fields. Failures keep the draft and
explanation. Edits made during generation are preserved and the generated result
is kept separately for comparison. Generation never confirms or emails a quote.
Apply `apps/server/schema.sql` before testing this feature. Running jobs retain
the existing in-memory worker behavior; restarting the server interrupts them,
but their draft and prompt remain saved and their status becomes failed with an
interruption explanation.

### Prospects and client outreach tracking

Open **Media & Marketing → Prospects and client outreach** as the master user.
Create and filter prospects independently of client accounts, record communication,
configure reminders, archive records, and convert a prospect into a client without
moving its history. Prospects default to 14 days between follow-ups; clients use
90 days. New communication resets the reminder, while opt-outs, do-not-contact,
disabled/dismissed reminders and upcoming confirmed bookings suppress outreach
reminders. Postpone reminders in the contact editor.

Download the CSV template, upload or paste a CSV, map columns and preview errors
and duplicates before importing. Choose skip or update, and set source/tags for
the batch. Updating a duplicate preserves opt-out and do-not-contact preferences.
Imports never send messages or enroll contacts in campaigns. Filtered CSV exports
escape spreadsheet formula prefixes. Imports accept 5,000 rows and 2 MB per batch.

Email records involving the configured business owner automatically enter matched
contacts' history. Startup and **Sync existing clients and email history** backfill
existing records without duplicating messages. Link an Instagram participant ID in
a contact's Communication panel to record inbox reads and confirmed replies;
Instagram remains refreshed through the existing inbox workflow. Log external
texts, calls, LinkedIn, Instagram or in-person conversations manually, or choose
**Mark contacted now** with the selected method. No integration credentials are
included in CRM responses. Only the master identity can use these APIs.

Apply `apps/server/schema.sql` before starting the server. Integration checks:
`ISSUES_TEST_DATABASE_URL=postgresql://.../crm_test node --test apps/server/prospects/*.test.js`.

### Email outreach campaigns

Open **Media & Marketing → Email outreach campaigns** as the master user. Campaigns
are separate for cold prospects, existing clients and general marketing. Create
reusable templates with `{{contact_name}}`, `{{company_name}}`, `{{previous_event}}`
and `{{location}}`. Filter contacts, explicitly enroll selected recipients, then
review each saved email. AI personalization saves its result separately using the
Message reply drafts model; choose **Use generated email for review**, edit it and
approve that email before delivery. Generating, importing or enrolling never sends.

Cold sequences default to follow-ups 14 and 30 days after the actual initial send.
Existing-client campaigns default to a 90-day recurring cycle. Each recurring cycle
creates fresh unsent drafts for approval. Configure offsets, recurrence, start time,
per-campaign limits and global delivery hours, weekdays, time zone, daily limit and
cooldown. Enter the business mailing address and enable delivery before activating
a campaign. Approved emails run once per minute on the server, including after a
restart. Paused campaigns retain their schedules; cancelled campaigns stop pending
emails. Pause a campaign to edit it; existing email text is preserved for review.

Incoming communication stops pending outreach. Manual communication and messages
from other campaigns postpone pending work and revoke approvals. Recent contacts,
upcoming confirmed bookings, opt-outs and suppressed addresses are checked again
at delivery. Changing the contact, sender signature or delivery settings requires
fresh approval. Global and campaign limits count attempted deliveries; workers use
a shared database lock. A delivery with an uncertain result is marked **unknown**
and never automatically retried. Verify the sent mailbox before starting new work.

Messages include the configured sender, signature, business mailing address and an
unsubscribe link. Public GET requests only show confirmation; POST unsubscribes
without login and suppresses the address across campaigns. One-click unsubscribe
headers use the same POST endpoint. Use `PUBLIC_SITE_URL=https://...` for these
links. Hard bounces and complaints also suppress recipients. A provider adapter can
POST `{email,status,event_id,message_id}` to `/api/outreach/delivery` with
`x-outreach-webhook-secret` matching `OUTREACH_WEBHOOK_SECRET`. Supported statuses:
`delivered`, `hard_bounce`, `soft_bounce`, `complaint`; provider event IDs deduplicate
callbacks. Configure the provider adapter explicitly; no webhook is assumed to be
connected. The dashboard shows approvals, scheduled/sent/failed/cancelled work,
responses, unsubscribe rates and associated inquiries/quotes/bookings. Associated
records do not claim causal campaign attribution. All campaign administration APIs
require the master identity and are excluded from indexing.

Apply `apps/server/schema.sql`. Test against a disposable database with
`ISSUES_TEST_DATABASE_URL=postgresql://.../outreach_test node --test --test-concurrency=1 apps/server/outreach/*.test.js`.
Tests inject a fake provider and never send real email.
