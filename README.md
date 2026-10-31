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

## License

This project is licensed under AGPL-3.0-or-later. See [LICENSE](LICENSE).
