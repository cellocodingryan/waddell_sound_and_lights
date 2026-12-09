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

## License

This project is licensed under AGPL-3.0-or-later. See [LICENSE](LICENSE).
