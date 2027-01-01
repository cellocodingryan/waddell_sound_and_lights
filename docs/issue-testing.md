# Testing the open-issue branches

Each issue has its own local branch and PR definition. The branches include their
prerequisites so you can check them out and run the app directly. PRs target the
prerequisite branch to keep each review focused on one issue.

| Issue | Branch | PR base | Main place to test |
| --- | --- | --- | --- |
| #42 | `fix/issue-42-master-permissions` | `main` | Regular account versus master account in Settings and Shows |
| #40 | `feat/issue-40-saved-quotes` | `fix/issue-42-master-permissions` | Add Quote → Parse with LLM → leave and reopen saved quote |
| #43 | `feat/issue-43-about-management` | `fix/issue-42-master-permissions` | Media & Marketing → Website content → About |
| #41 | `feat/issue-41-resource-center` | `feat/issue-43-about-management` | Learn resource center and owner article editor |
| #46 | `feat/issue-46-service-event-pages` | `feat/issue-41-resource-center` | Services menu, event types and independent page media |
| #44 | `feat/issue-44-prospect-tracking` | `fix/issue-42-master-permissions` | Media & Marketing → Prospects and client outreach |
| #45 | `feat/issue-45-email-campaigns` | `feat/issue-44-prospect-tracking` | Media & Marketing → Email outreach campaigns |

`test/all-open-issues` combines all seven. The original uncommitted quote edits
were preserved, without publishing them, in
`wip/pre-existing-quote-edits-2026-12-31`.

Switch in the original repository directory:

```bash
git switch feat/issue-40-saved-quotes
# Or test everything together:
git switch test/all-open-issues
```

Stop the running development server before switching, then restart it. Use a
local development database and apply that branch's `apps/server/schema.sql`
before starting the server. Keep your existing local environment files. These
migrations are additive; switching Git branches does not roll back database
changes. Use disposable databases if you need a clean schema for each branch.
Set MASTER_USER_ID to your existing owner's UUID and test a separate regular
account as well. Use Node 20.19+ or 22.12+ for the installed Vite version.

Run the app using the existing workflow:

```bash
npm --prefix apps/server start
# In another terminal:
npm --prefix apps/client run dev
```

Open separate PRs after GitHub CLI authentication is working:

```bash
gh auth login -h github.com
./scripts/open-issue-prs.sh
```

The helper reuses an existing PR for the same branch instead of opening duplicates.
It creates seven PRs in dependency order and does not merge or deploy anything.
Retarget dependent PRs to main after their prerequisite merges if GitHub has not
already done so. PR descriptions are in `docs/issue-prs/`.

For automated database checks, point ISSUES_TEST_DATABASE_URL to a disposable
PostgreSQL database whose name ends in `_test`, after applying the shared schema:

```bash
ISSUES_TEST_DATABASE_URL=postgresql://user:password@localhost/wsl_test \
  node --test --test-concurrency=1 \
  apps/server/quote/savedQuoteGeneration.test.js \
  apps/server/site-content/*.test.js \
  apps/server/prospects/*.test.js \
  apps/server/outreach/*.test.js
npm --prefix apps/client test -- --workers=4
npm --prefix apps/client run build
```

Campaign delivery starts disabled. Use only your own test recipients when testing
actual delivery, and configure the sender address, physical business mailing
address, HTTPS public URL and provider credentials first. Database tests inject a
fake email provider. A generated draft, CSV import or enrollment never sends email
by itself. Public page photographs must be selected explicitly by the owner.

## Validation completed

- All 213 Chromium tests passed on the combined branch.
- All 79 affected server checks passed, including real PostgreSQL integration
  checks and mocked email/Meta providers; the final sitemap correction also passed
  its focused regressions and real HTTP check.
- The client production build and actual application startup passed.
- The complete schema installed on a fresh PostgreSQL database and reapplied
  successfully while preserving an edited About title. Campaign delivery stayed
  disabled by default.
- Public managed pages returned HTTP 200, missing managed pages returned 404, and
  unauthenticated CRM/campaign administration returned 401 in the running app.

Live LLM quality, actual provider delivery/webhooks and the owner's photograph
choices require the configured integrations and explicit review in your own test
workflow. No real email was sent by the automated checks.
