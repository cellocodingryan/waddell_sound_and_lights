import express from 'express'; // or const express = require('express');
import path from 'path';
import "dotenv/config";
import https from 'https';
import fs from 'fs';
import helmet from "helmet";
import cors from "cors";
import session from "express-session";
import connectPgSimple from "connect-pg-simple";
import { pool } from "./db/pool.js";
import { authRouter } from "./auth/auth.routes.js";
import { requireAuth } from "./auth/requireAuth.js";
import { fileURLToPath } from 'url';

const app = express();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.join(path.dirname(__filename), '..');
const dist = path.join(__dirname, "client/dist");

const {
  NODE_ENV = "development",
  CLIENT_ORIGIN = "http://localhost:3000",
  PORT = 3000,
  SESSION_SECRET
} = process.env;

if (!SESSION_SECRET) {
  console.log(process.cwd());       // current working directory
  console.log(import.meta.url);     // URL of current module (ESM)
  console.log(process.env.PWD);     // sometimes set by shell
  console.log(process.env.HOME);    // home directory of the user
  throw new Error("SESSION_SECRET missing");
}

const isProd = NODE_ENV === "production";

// security + parsers
app.use(helmet());
app.use(cors({ origin: CLIENT_ORIGIN, credentials: true }));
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
      secure: isProd,
      sameSite: "lax",
      maxAge: 1000 * 60 * 60 * 24 * 7
    }
  })
);


app.use(express.static('../client/dist'));

app.get('/api/v1/test', (_req,res) => {
    res.json(
        {'test':1}
    )
});

app.get("/api/test-dev", (req, res) => {
  if (process.env.DEV) {
    const value = process.env.TEST_DEV ?? null;
    res.json({ test_dev: "wat:"+value }); 
    return;
  }
  const value = process.env.TEST_DEV ?? null;
  res.json({ test_dev: value });
});

// routes
app.use("/api/auth", authRouter);



app.use(express.static(dist, { index: false }));

app.get('/{*splat}', (_req, res) => {
  console.log("dirname",__dirname);
  res.sendFile(path.join(__dirname, 'client/dist', 'index.html'));
});

app.listen(3000, () => {
  console.log("env exists:", fs.existsSync(path.join(__dirname, ".env")));
  console.log('Listening on port 3000');
});

// === Cloudflare Origin certs ===
// env or defaults
if (isProd) {
  const keyPath  = process.env.TLS_KEY  || '/app/apps/secrets/cf-origin/origin.key';
  const certPath = process.env.TLS_CERT || '/app/apps/secrets/cf-origin/origin.pem';
  // optional: Authenticated Origin Pulls (set TLS_CA to CF Origin Pull CA)
  const caPath   = process.env.TLS_CA;

  const httpsOpts = {
    key:  fs.readFileSync(keyPath),
    cert: fs.readFileSync(certPath),
    ...(caPath ? { ca: fs.readFileSync(caPath), requestCert: true, rejectUnauthorized: true } : {})
  };

  // replace app.listen with HTTPS
  const PORT = Number(process.env.HTTPS_PORT || 443);
  https.createServer(httpsOpts, app).listen(PORT, () => {
    console.log(`Listening on HTTPS port ${PORT}`);
  });
}
