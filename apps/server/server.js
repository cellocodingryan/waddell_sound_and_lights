import express from 'express'; // or const express = require('express');
import path from 'path';
const app = express();
import { fileURLToPath } from 'url';

import https from 'https';
import fs from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.join(path.dirname(__filename), '..');
const dist = path.join(__dirname, "client/dist");
app.use(express.static('../client/dist'));

app.get('/api/v1/test', (_req,res) => {
    res.json(
        {'test':1}
    )
});

app.use(express.static(dist, { index: false }));

app.get('/{*splat}', (_req, res) => {
  console.log("dirname",__dirname);
  res.sendFile(path.join(__dirname, 'client/dist', 'index.html'));
});

app.listen(3000, () => {
  console.log('Listening on port 3000');
});

// === Cloudflare Origin certs ===
// env or defaults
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