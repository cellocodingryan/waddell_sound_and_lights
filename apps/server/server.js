import { articleAdminRouter } from "./site-content/articles.js";
import { createSiteContentHtmlMiddleware } from "./site-content/siteContentHtml.js";
import { siteContentRouter } from "./site-content/siteContent.js";

import { recoverSavedQuoteGenerations } from "./quote/savedQuoteGeneration.js";

import { outreachRouter } from "./outreach/routes.js";
import { startOutreachWorker } from "./outreach/outreach.js";
import { prospectsRouter, startMarketingTracking } from "./prospects/prospects.js";
import express from 'express'; // or const express = require('express');
import path from 'path';
import "dotenv/config";
import helmet from "helmet";
import cors from "cors";
import session from "express-session";
import connectPgSimple from "connect-pg-simple";
import { pool } from "./db/pool.js";
import { createCanonicalMiddleware } from './seo/canonical.js';
import { createSpaFallback } from './seo/spaFallback.js';
import { authRouter } from "./auth/auth.routes.js";
import { fileURLToPath } from 'url';
import { quickRouter } from "./contact/quick.routes.js";
import { messagesRouter } from "./contact/messages.routes.js";
import { clientsRouter } from "./clients/clients.routes.js";
import { googleCalendarRouter } from "./google-calendar/googleCalendar.routes.js";
import { recoverEmailDrafts } from "./reply-drafts/runtime.js";
import { replyDraftRouter } from "./reply-drafts/routes.js";
import { instagramRouter } from "./instagram/instagram.routes.js";
import { startInstagramPublishingSchedule } from "./instagram/instagram.publishing.js";
import { inventoryRouter } from "./inventory/inventory.routes.js";
import { laborRatesRouter } from "./labor-rates/laborRates.routes.js";
import { packagesRouter } from "./packages/packages.routes.js";
import { quoteRequestsRouter } from "./quotes/quotes.routes.js";
import { showParametersRouter } from "./show-parameters/showParameters.routes.js";
import { showsRouter } from "./shows/shows.routes.js";
import { settingsRouter } from "./settings/settings.routes.js";
import { ballparkRouter } from "./quotes/ballpark.routes.js";
import { maxMediaUploadFileSizeMb, startMediaUploadCleanupSchedule } from "./shows/media.controller.js";
import { venuesRouter } from "./venues/venues.routes.js";
import { eventPagesRouter } from "./event-pages/eventPages.routes.js";
import { openApiSpec, renderOpenApiPage } from "./docs/openapi.js";
import { analyticsRouter } from "./analytics/analytics.routes.js";
import { marketingRouter } from "./marketing/marketing.routes.js";
import { contractSigningRouter } from "./shows/contractSigning.routes.js";
import { recordBotPageView, recordHoneypotHit, recordUnknownPathProbe } from "./analytics/analytics.controller.js";
import {
  logProcessError,
  logRequestError,
  requestLoggingMiddleware,
} from "./utils/logging.js";
import { privateIndexing } from './seo/indexing.js';
import { createPublicHtmlMiddleware, httpsRedirect } from './seo/publicHtml.js';
import { expensesRouter } from "./expenses/expenses.routes.js";
import { aiJobRouter } from "./reply-drafts/jobRoutes.js";
import { startEmailAiJobs } from "./reply-drafts/jobs.js";
const app = express();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.join(path.dirname(__filename), '..');
const dist = path.join(__dirname, "client/dist");

const {
  NODE_ENV = "development",
  CLIENT_ORIGIN = "http://localhost:3000",
  CLIENT_ORIGINS,
  DIRECT_LAN_ALLOWED_IPS = "",
  DIRECT_LAN_HOSTS = "",
  HOST,
  PORT = 3000,
  SESSION_SECRET,
} = process.env;

if (!SESSION_SECRET) {
  console.log(process.cwd());       // current working directory
  console.log(import.meta.url);     // URL of current module (ESM)
  console.log(process.env.PWD);     // sometimes set by shell
  console.log(process.env.HOME);    // home directory of the user
  throw new Error("SESSION_SECRET missing");
}

const isProd = NODE_ENV === "production";
const listenHost = HOST || (isProd ? "0.0.0.0" : "0.0.0.0");
const allowedOrigins = new Set(
  (CLIENT_ORIGINS || CLIENT_ORIGIN)
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean)
);
const directLanHosts = new Set(
  DIRECT_LAN_HOSTS
    .split(",")
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean)
);
const directLanAllowedIps = new Set(
  DIRECT_LAN_ALLOWED_IPS
    .split(",")
    .map((ip) => ip.trim())
    .filter(Boolean)
);

function normalizeIp(ip) {
  if (!ip) return "";
  if (ip.startsWith("::ffff:")) return ip.slice(7);
  return ip;
}

process.on("uncaughtException", (error) => {
  logProcessError("Uncaught exception", error);
});

process.on("unhandledRejection", (reason) => {
  logProcessError("Unhandled promise rejection", reason);
});

app.set("trust proxy", 1);
app.use(httpsRedirect({ siteUrl: process.env.PUBLIC_SITE_URL || 'https://waddellsoundandlights.com', production: isProd }));

app.use(privateIndexing);

// security + parsers
app.use(helmet({
  contentSecurityPolicy: false,
}));
app.use("/sign-contract", (_req, res, next) => {
  res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow" });
  next();
});
app.use((req, res, next) => {
  const host = String(req.headers.host || "").toLowerCase();
  const remoteIp = normalizeIp(req.socket.remoteAddress);

  if (
    directLanHosts.has(host)
    && directLanAllowedIps.size > 0
    && !directLanAllowedIps.has(remoteIp)
  ) {
    return res.status(403).send("Forbidden");
  }

  return next();
});
app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.has(origin)) {
      return callback(null, true);
    }

    return callback(new Error(`Origin ${origin} is not allowed by CORS`));
  },
  credentials: true,
}));
app.use(requestLoggingMiddleware);
app.use(recordBotPageView);
app.use("/api/email/inbound", express.json({ limit: "20mb" }));
app.use("/api/prospects", express.json({ limit: "3mb" }));
app.use(express.json()); // parses application/json
app.use(express.urlencoded({ extended: true })); // parses x-www-form-urlencoded

// sessions
const PgSession = connectPgSimple(session);
app.use(
  session({
    store: new PgSession({
      pool,
      createTableIfMissing: true
    }),
    name: "sid",
    secret: SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: isProd ? "auto" : false,
      sameSite: "lax",
      maxAge: 1000 * 60 * 60 * 24 * 7
    }
  })
);


// Public page redirects and canonical HTML must run before static index.html.
app.use(await createSiteContentHtmlMiddleware({ dist, siteUrl: process.env.PUBLIC_SITE_URL || "https://waddellsoundandlights.com" }));
app.use(await createPublicHtmlMiddleware({ dist, siteUrl: process.env.PUBLIC_SITE_URL || 'https://waddellsoundandlights.com' }));
app.use(await createCanonicalMiddleware({ dist, siteUrl: process.env.PUBLIC_SITE_URL || 'https://waddellsoundandlights.com', production: isProd }));

// routes
app.use("/api/site-content", articleAdminRouter);
app.use("/api/site-content", siteContentRouter);

app.use("/api/outreach", outreachRouter);
app.use("/api/prospects", prospectsRouter);
app.use("/api/auth", authRouter);
app.use("/api/contact", quickRouter);
app.use("/api/email/",messagesRouter);
app.use("/api/quotes", quoteRequestsRouter);
app.use("/api/settings", settingsRouter);
app.use("/api/ballpark-quote", ballparkRouter);
app.use("/api/show-parameters", showParametersRouter);
app.use("/api/shows", showsRouter);
app.use("/api/contract-signing", contractSigningRouter);
app.use("/api/event-pages", eventPagesRouter);
app.use("/api/labor-rates", laborRatesRouter);
app.use("/api/inventory-items", inventoryRouter);
app.use("/api/clients", clientsRouter);
app.use("/api/venues", venuesRouter);
app.use("/api/packages", packagesRouter);
app.use("/api/google-calendar", googleCalendarRouter);
app.use("/api/instagram", instagramRouter);
app.use("/api/email-ai-jobs", aiJobRouter);
app.use("/api/reply-drafts", replyDraftRouter);
app.use("/api/analytics", analyticsRouter);
app.use("/api/expenses", expensesRouter);
app.use("/api/marketing", marketingRouter);
app.get("/__analytics/honeypot", recordHoneypotHit);

app.get("/api-docs.json", (_req, res) => {
  res.json(openApiSpec);
});

app.get("/api-docs", (_req, res) => {
  res.type("html").send(renderOpenApiPage());
});

app.use(express.static(dist, { index: false }));
app.use(recordUnknownPathProbe);

// Unmatched API requests must not fall through to the HTML application shell.
app.use("/api", (_req, res) => {
  res.status(404).json({ error: "api_not_found", message: "This API endpoint is not available." });
});

app.use(await createSpaFallback({ dist }));

function isRequestAbortError(req, err) {
  const message = String(err?.message || "").toLowerCase();
  return Boolean(
    req.aborted
    || req.destroyed
    || err?.code === "ECONNRESET"
    || message.includes("request aborted")
    || message.includes("aborted")
    || message.includes("socket hang up")
  );
}

app.use((err, req, res, next) => {
  if (res.headersSent) {
    return next(err);
  }

  if (isRequestAbortError(req, err)) {
    return res.status(499).json({
      error: "request_aborted",
      message: "The upload connection was interrupted before the server received the full request.",
      detail: "This usually happens on mobile or unstable networks. The client can safely retry the failed chunk.",
    });
  }

  if (err?.code === "LIMIT_FILE_SIZE") {
    return res.status(413).json({
      error: "file_too_large",
      message: `One upload part was larger than the configured ${maxMediaUploadFileSizeMb} MB limit.`,
      detail: "Try selecting a smaller file or reducing the client chunk size.",
      max_file_size_mb: maxMediaUploadFileSizeMb,
    });
  }

  if (err?.code === "LIMIT_FILE_COUNT") {
    return res.status(413).json({
      error: "too_many_files",
      message: "Too many files were sent in one upload request.",
      detail: "Try selecting fewer files at once.",
    });
  }

  logRequestError(req, err, "Unhandled Express error");

  return res.status(500).json({ error: "server_error" });
});

let server;

async function startServer() {
  try {
    await pool.query("select 1");
  } catch (error) {
    const databaseUrl = process.env.DATABASE_URL || "";
    const target = databaseUrl.match(/@([^/]+)/)?.[1] || "configured database";
    console.error(`Database connection failed before startup (${target}).`);
    console.error("Start the configured Postgres service, then run the server again.");
    if (error?.message) console.error(error.message);
    process.exitCode = 1;
    return;
  }

  await recoverSavedQuoteGenerations();
  server = app.listen(PORT, listenHost, () => {
    console.log(`Listening on ${listenHost}:${PORT}`);
  });
  startMediaUploadCleanupSchedule();
  startInstagramPublishingSchedule();
  startEmailAiJobs();
  void startMarketingTracking().then(() => startOutreachWorker()).catch(error => logProcessError("Starting marketing workflows failed", error));
  void recoverEmailDrafts();
}

await startServer();

export { server };
