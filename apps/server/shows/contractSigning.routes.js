import { Router } from "express";
import rateLimit from "express-rate-limit";
import { pool } from "../db/pool.js";
import { documentHtml, renderDocumentPdf } from "../quote/quotes.controller.js";
import { contractSigning, SigningError, SIGNING_CONSENT } from "./contractSigning.js";
import { logRequestError } from "../utils/logging.js";

export const contractSigningRouter = Router();
contractSigningRouter.use((_req, res, next) => {
  res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow" });
  next();
});
contractSigningRouter.use(rateLimit({ windowMs: 10 * 60 * 1000, max: 120, standardHeaders: true, legacyHeaders: false }));
const handle = (handler) => async (req, res, next) => {
  try { await handler(req, res); }
  catch (error) {
    if (res.headersSent) return next(error);
    if (error instanceof SigningError) return res.status(error.status).json({ error: error.code });
    logRequestError(req, error, "Contract signing failed");
    res.status(500).json({ error: "server_error" });
  }
};

contractSigningRouter.get("/:token", handle(async (req, res) => {
  const row = await contractSigning.getRequest(req.params.token);
  res.json({ number: row.document_snapshot.number, title: row.document_snapshot.show.title,
    recipient_name: row.recipient_name, expires_at: row.expires_at, signed: Boolean(row.signed_at), signed_at: row.signed_at,
    consent: SIGNING_CONSENT });
}));

contractSigningRouter.get("/:token/document", handle(async (req, res) => {
  const row = await contractSigning.getRequest(req.params.token);
  res.set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; img-src data:; frame-ancestors 'self'; sandbox");
  res.type("html").send(documentHtml({ ...row.document_snapshot, client_signature: row.signature || undefined }));
}));

contractSigningRouter.get("/:token/pdf", handle(async (req, res) => {
  const row = await contractSigning.getRequest(req.params.token);
  if (!row.signed_at) {
    res.type("pdf").attachment("contract.pdf").send(row.original_pdf);
    return;
  }
  const result = await pool.query("select storage_path, original_filename from media_uploads where id = $1", [row.signed_media_upload_id]);
  const media = result.rows[0];
  if (!media) throw new SigningError(404, "signed_pdf_not_found");
  res.download(media.storage_path, media.original_filename);
}));

contractSigningRouter.post("/:token/sign", handle(async (req, res) => {
  const result = await contractSigning.sign(req.params.token, req.body,
    { ip: req.ip, userAgent: req.get("user-agent") }, renderDocumentPdf);
  res.json(result);
}));
