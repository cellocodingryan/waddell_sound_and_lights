# Waddell Sound & Lights

Operations and booking software for Waddell Sound & Lights, including the public site, quotes, shows, packages, analytics, media workflows, and internal admin tools.

## Demo

Live demo: https://waddellsoundandlights.com

## Apps

- `apps/client`: React/Vite frontend.
- `apps/server`: Express API, auth, sessions, analytics, quotes, shows, and integrations.
- `apps/cloudflare-email-worker`: Cloudflare worker for inbound email handling.
- `apps/klassic-clickup-autofill`: Local helper for Klassic labor summaries and ClickUp form autofill.

## Development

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

Labor bonuses are stored in `applied_labor_bonuses` as scheduled or actual records
with a saved name and amount. Removing a bonus sets `is_applied` to false; adding
actual time inherits the scheduled bonus states. The API continues to accept
`selected_labor_bonus_ids`: omit it to preserve/inherit state, or send an empty
array to disable all bonuses for that entry. Responses also include the stored
`labor_bonuses`, including disabled records.

Apply `apps/server/schema.sql` with this release before starting the updated
server. It copies existing bonus selections into snapshots and retains the old
arrays for recovery. Existing snapshot IDs, names, amounts, timestamps, and disabled
states are preserved on every update. If a legacy selection has no surviving
definition or saved price, the migration stops rather than assigning a zero price.
Restore missing historical details from a backup before retrying.

`copy-to-server.sh` builds the image before stopping the old application, saves a
private PostgreSQL backup under `ops/backups/`, and applies the schema with
`psql -X -v ON_ERROR_STOP=1 --single-transaction`. A migration failure rolls back
and restarts the previous container. A successful update must pass `/api/health`
before deployment reports success. The script uses `REMOTE_PATH` and the database
container's configured user/database; backups are excluded from file syncing.
Do not run the schema without the transaction and error-stop flags against
production. A backup cannot recover changes made before that backup was taken.

Run deployment failure tests and the upgrade regressions against a disposable database with:

```sh
LABOR_BONUS_TEST_DATABASE_URL=postgresql://wsl_test:wsl_test@127.0.0.1:55433/wsl_test npm --prefix apps/server run test:upgrade
```

Run the database regression tests against a test PostgreSQL database (the tests
create and remove an isolated schema):

```sh
LABOR_BONUS_TEST_DATABASE_URL=postgresql://user:password@localhost/test_db npm --prefix apps/server run test:labor-bonuses
```

## Browser workflow tests

For the real browser/API/PostgreSQL suite:

```sh
docker compose -f docker-compose.test.yaml up -d --wait
npm --prefix apps/client run test:live
docker compose -f docker-compose.test.yaml down
```

This suite uses the actual API routes, authentication, SQL, and pricing code.
Each run creates and removes its own database schema. It uses a disposable
PostgreSQL database on port 55433, API on 3137, and Vite on 5174. Override
`E2E_DATABASE_URL` to use another test database. It never reads the application's
`DATABASE_URL` or `.env`. Test sessions are stored in memory, and external LLM
requests are disabled. Install Chromium once with
`cd apps/client && npx playwright install chromium` if needed.

Coverage includes adding/editing shows, deletion/restore/permanent deletion,
editing labor rates without repricing existing shows, minimum-hour boundaries,
hourly rounding, overtime tiers, date/time windows, effective dates, early clock-ins,
bonuses, overlapping windows, and daylight-saving transitions. Totals are checked
in the browser, show list, quotes, and invoices.

Shows save rate terms in `show_labor_rates` the first time they use a rate.
Apply `apps/server/schema.sql` before starting the updated API: it backfills
existing shows with the current catalog terms and does not overwrite saved terms
on subsequent runs. Catalog changes apply to new shows; applied bonuses retain
their original amounts. Prices from catalog edits made before this migration
cannot be recovered. Run the migration regression test against the same test DB:

```sh
LABOR_BONUS_TEST_DATABASE_URL=postgresql://wsl_test:wsl_test@127.0.0.1:55433/wsl_test npm --prefix apps/server run test:show-rates
```

Run the labor-rate and event workflows with:

```sh
npm --prefix apps/client run test:labor-events -- --workers=2
```

These Playwright tests cover labor-rate creation, edits, deletion, billing rules,
bonuses, quote creation, scheduled-event edits, overnight work, actual hours,
clocking, and failed-request retries. They use stateful API mocks and check
submitted payloads and values after navigation/reload; they do not run the API or
verify PostgreSQL persistence. Playwright starts Vite automatically. Run the full
browser suite with `npm --prefix apps/client test -- --workers=2`.

## License

This project is licensed under AGPL-3.0-or-later. See [LICENSE](LICENSE).
