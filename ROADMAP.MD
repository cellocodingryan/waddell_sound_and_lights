# Local‑First MVP — Single Server (Express + Postgres)

**Goal:** One server process that serves the React app **and** a JSON API from the same origin (e.g., `http://localhost:8080`). Everything runs locally; caching is optional but never required to serve content.

---

## Stack

* **Frontend:** React + TypeScript (Vite)
* **Server:** **Express** (TypeScript), serves static files and `/api/*`
* **Database:** **Postgres** (local Docker container or native install)
* **Validation:** **Zod** (shared schemas usable on both sides)
* **Process:** Single image/container (multi‑stage build) or run with Node directly

---

## Folder Layout

```
apps/
  web/              # React + TS (Vite)
  server/           # Express + Zod + pg
ops/
  docker-compose.dev.yaml
  docker-compose.prod.yaml
  postgres/         # local data volume (if using Docker)
  .env              # env vars for server & DB
```

---

## Environment (.env)

```
# Server
PORT=8080
NODE_ENV=development
DATABASE_URL=postgres://wsl_dev:change-me-dev-only@localhost:5432/wsl_dev
# For production Docker compose, the host will be `db` instead of localhost:
# DATABASE_URL=postgres://wsl_user:replace-with-a-secret@db:5432/wsl
```

---

## Postgres Schema (SQL)

```sql
CREATE TABLE IF NOT EXISTS quote_requests (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT,
  event_date TEXT,
  message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

You can run this once at startup (idempotent) from the server, or apply via `psql`.

---

## Express Server (TypeScript)

```ts
// apps/server/src/index.ts
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json());

// DB
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

async function ensureSchema() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS quote_requests (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT,
      event_date TEXT,
      message TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}

// API routes
const QuoteReq = z.object({
  name: z.string().min(1),
  email: z.string().email(),
  phone: z.string().optional(),
  eventDate: z.string().optional(),
  message: z.string().max(1000).optional(),
});

app.get('/api/v1/health', (_req, res) => res.json({ ok: true }));

app.post('/api/v1/quote-requests', async (req, res) => {
  const parsed = QuoteReq.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.flatten() });
  const { name, email, phone, eventDate, message } = parsed.data;
  await pool.query(
    'INSERT INTO quote_requests (name,email,phone,event_date,message) VALUES ($1,$2,$3,$4,$5)',
    [name, email, phone ?? null, eventDate ?? null, message ?? null]
  );
  res.json({ ok: true });
});

// Static: serve Vite build output
const distDir = path.resolve(__dirname, '../../web/dist');
app.use(express.static(distDir, {
  setHeaders(res, filePath) {
    if (/\.(js|css|woff2|png|jpg|svg)$/i.test(filePath)) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    }
    if (/index\.html$/i.test(filePath)) {
      res.setHeader('Cache-Control', 'no-cache');
    }
  },
}));

// SPA fallback (for non-API routes)
app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'Not found' });
  res.sendFile(path.join(distDir, 'index.html'));
});

const port = Number(process.env.PORT || 8080);
ensureSchema().then(() => {
  app.listen(port, '0.0.0.0', () => console.log(`Server on http://localhost:${port}`));
});
```

**Server package.json (scripts)**

```json
{
  "scripts": {
    "dev": "tsx apps/server/src/index.ts",
    "build": "tsup apps/server/src/index.ts --dts --format esm --out-dir apps/server/dist",
    "start": "node apps/server/dist/index.js"
  },
  "dependencies": {
    "express": "^4",
    "pg": "^8",
    "zod": "^3"
  },
  "devDependencies": {
    "tsup": "^8",
    "tsx": "^4",
    "typescript": "^5"
  }
}
```

---

## React (Vite) minimal

```bash
pnpm create vite@latest apps/web -- --template react-ts
cd apps/web && pnpm i && pnpm build
```

A simple form can `POST` to `/api/v1/quote-requests`.

---

## Docker Compose (optional, local only)

```yaml
services:
  db:
    image: postgres:16
    environment:
      - POSTGRES_USER=postgres
      - POSTGRES_PASSWORD=postgres
      - POSTGRES_DB=wsl
    ports: ["5432:5432"]
    volumes:
      - ./ops/postgres:/var/lib/postgresql/data

  app:
    build: .
    ports: ["8080:8080"]
    env_file: ./ops/.env
    environment:
      - DATABASE_URL=postgres://wsl_user:replace-with-a-secret@db:5432/wsl
    depends_on: [db]
```

**Dockerfile (multi‑stage)**

```dockerfile
# Build web
FROM node:20 AS web
WORKDIR /app
COPY apps/web/package*.json apps/web/
RUN cd apps/web && npm ci
COPY apps/web apps/web
RUN cd apps/web && npm run build

# Build server
FROM node:20 AS srv
WORKDIR /app
COPY apps/server/package*.json apps/server/
RUN cd apps/server && npm ci
COPY apps/server apps/server
RUN cd apps/server && npm run build

# Runtime
FROM node:20-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=srv /app/apps/server/dist apps/server/dist
COPY --from=srv /app/apps/server/node_modules apps/server/node_modules
COPY --from=web /app/apps/web/dist apps/web/dist
EXPOSE 8080
CMD ["node","apps/server/dist/index.js"]
```

---

## Build & Run (without Docker)

```bash
# 1) Start Postgres locally (Docker or native)
# If using Docker: docker run --name wsl-pg -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=wsl -p 5432:5432 -d postgres:16

# 2) Frontend
pnpm -C apps/web i && pnpm -C apps/web build

# 3) Server
pnpm -C apps/server i && pnpm -C apps/server build
NODE_ENV=development DATABASE_URL=postgres://wsl_dev:change-me-dev-only@localhost:5432/wsl_dev node apps/server/dist/index.js
# → http://localhost:8080 serves SPA + /api/*
```

---

## Caching Rules (optional)

* **Static hashed assets**: `public, max-age=31536000, immutable` (already set in server)
* **index.html**: `no-cache` so reload always checks origin
* **API GETs**: you can add lightweight in‑memory caching later if needed

---

## Roadmap (Simple)

1. MVP: SPA + `POST /api/v1/quote-requests` into Postgres
2. Admin page (basic auth): list/download requests
3. Email notifications (Resend) on insert
4. Stripe payment links for invoices (no heavy billing yet)
5. Add rate‑limits and request logging
