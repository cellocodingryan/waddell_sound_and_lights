import express from "express";
import session from "express-session";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { readinessHandler } from "../db/readiness.js";

// Never reads the application's DATABASE_URL or .env. Every run owns one schema
// in the dedicated test database; application controllers execute real SQL.
const connectionString = process.env.E2E_DATABASE_URL ?? "postgresql://wsl_test:wsl_test@127.0.0.1:55433/wsl_test";
process.env.DATABASE_URL = connectionString;
const schema = `e2e_${randomUUID().replaceAll("-", "")}`;
const admin = new pg.Pool({ connectionString });
const db = new pg.Pool({ connectionString, options: `-c search_path=${schema},public -c timezone=America/New_York` });
const uploadRoot = await mkdtemp(path.join(os.tmpdir(), "wsl-e2e-"));
process.env.TZ = "America/New_York";
process.env.MEDIA_UPLOAD_DIR = uploadRoot;
process.env.MAILTRAP_TOKEN = "e2e-no-email";
process.env.LOCAL_LLM_BASE_URL = "http://127.0.0.1:1";
let server;
let stopping = false;
async function cleanup() {
  if (stopping) return;
  stopping = true;
  if (server) await new Promise((resolve) => server.close(resolve));
  await db.end();
  await admin.query(`drop schema if exists ${schema} cascade`);
  await admin.end();
  await rm(uploadRoot, { recursive: true, force: true });
}
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => cleanup().then(() => process.exit()));

try {
  await admin.query("create extension if not exists pgcrypto with schema public");
  await admin.query(`create schema ${schema}`);
  const sql = await readFile(new URL("../schema.sql", import.meta.url), "utf8");
  await db.query(sql);
  // Also exercise the upgrade script's idempotency before accepting requests.
  await db.query(sql);
  const { pool } = await import("../db/pool.js");
  pool.query = db.query.bind(db);
  pool.connect = db.connect.bind(db);
  const app = express();
  app.get("/api/health", readinessHandler(db));
  app.set("trust proxy", 1);
  app.use(express.json());
  app.use(session({ secret: randomUUID(), resave: false, saveUninitialized: false }));
  for (const [prefix, module, exported] of [
    ["auth", "auth/auth.routes.js", "authRouter"],
    ["shows", "shows/shows.routes.js", "showsRouter"],
    ["labor-rates", "labor-rates/laborRates.routes.js", "laborRatesRouter"],
    ["settings", "settings/settings.routes.js", "settingsRouter"],
    ["show-parameters", "show-parameters/showParameters.routes.js", "showParametersRouter"],
    ["clients", "clients/clients.routes.js", "clientsRouter"],
    ["venues", "venues/venues.routes.js", "venuesRouter"],
    ["inventory-items", "inventory/inventory.routes.js", "inventoryRouter"],
    ["packages", "packages/packages.routes.js", "packagesRouter"],
    ["google-calendar", "google-calendar/googleCalendar.routes.js", "googleCalendarRouter"],
  ]) {
    app.use(`/api/${prefix}`, (await import(`../${module}`))[exported]);
  }
  app.get("/__e2e/health", (_req, res) => res.json({ ok: true }));
  app.use("/api", (_req, res) => res.status(404).json({ error: "api_not_found" }));
  server = app.listen(3137, "127.0.0.1", () => console.log("E2E API listening on 3137 with isolated PostgreSQL schema"));
} catch (error) {
  console.error(error);
  await cleanup();
  process.exitCode = 1;
}
