import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdir, writeFile, unlink } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pool } from "../db/pool.js";

export const SIGNING_CONSENT = "I have reviewed this contract and agree to its terms. I consent to use this electronic signature to sign this contract.";
const defaultUploadRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)),
  process.env.NODE_ENV === "production" ? "../../../ops/uploads/media" : "../uploads/media");

export class SigningError extends Error {
  constructor(status, code) { super(code); this.status = status; this.code = code; }
}
export const sha256 = (value) => createHash("sha256").update(value).digest("hex");

export function normalizeSignature(input) {
  const name = typeof input?.name === "string" ? input.name.trim() : "";
  if (!name || name.length > 150 || /[\x00-\x1f\x7f]/.test(name)) throw new SigningError(400, "invalid_signer_name");
  if (input.consent !== true) throw new SigningError(400, "consent_required");
  if (!["typed", "drawn"].includes(input.method)) throw new SigningError(400, "invalid_signature_method");
  if (input.method === "typed") return { name, method: "typed", consent: SIGNING_CONSENT };

  const strokes = input.strokes;
  if (!Array.isArray(strokes) || !strokes.length || strokes.length > 80) throw new SigningError(400, "invalid_drawing");
  let count = 0;
  let distance = 0;
  const normalized = strokes.map((stroke) => {
    if (!Array.isArray(stroke) || !stroke.length) throw new SigningError(400, "invalid_drawing");
    return stroke.map((point, i) => {
      if (++count > 3000 || !Array.isArray(point) || point.length !== 2
        || point.some((n) => typeof n !== "number" || !Number.isFinite(n) || n < 0 || n > 1)) {
        throw new SigningError(400, "invalid_drawing");
      }
      if (i) distance += Math.hypot(point[0] - stroke[i - 1][0], point[1] - stroke[i - 1][1]);
      return point.map((n) => Math.round(n * 10000) / 10000);
    });
  });
  if (distance < 0.02) throw new SigningError(400, "invalid_drawing");
  return { name, method: "drawn", strokes: normalized, consent: SIGNING_CONSENT };
}

// Only validated coordinates become SVG; no client-provided markup or image URLs.
export function signatureDrawingDataUrl(signature) {
  const paths = signature.strokes.map((stroke) => `<polyline points="${stroke.map(([x, y]) => `${x * 900},${y * 240}`).join(" ")}"/>`).join("");
  return `data:image/svg+xml;base64,${Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 240"><g fill="none" stroke="#111827" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">${paths}</g></svg>`).toString("base64")}`;
}

export function contractSigningOrigin() {
  const url = new URL(process.env.PUBLIC_SITE_URL || process.env.CLIENT_ORIGIN || "https://waddellsoundandlights.com");
  if (!["https:", "http:"].includes(url.protocol)) throw new Error("Invalid public site URL");
  return url.origin;
}

export function createContractSigningService({ db = pool, uploadRoot = process.env.MEDIA_UPLOAD_DIR || defaultUploadRoot } = {}) {
  async function createRequest({ document, recipient, pdf }) {
    const origin = contractSigningOrigin();
    const token = randomBytes(32).toString("hex");
    const result = await db.query(`
      insert into contract_signing_requests
        (show_id, recipient_user_id, recipient_name, recipient_email, token_hash, document_snapshot, original_pdf, original_sha256)
      values ($1, $2, $3, $4, $5, $6, $7, $8) returning id, expires_at`,
    [document.show.id, recipient.id, recipient.name, recipient.email, sha256(token), JSON.stringify(document), pdf, sha256(pdf)]);
    return { ...result.rows[0], token, url: `${origin}/sign-contract/${token}` };
  }

  async function getRequest(token, client = db, lock = false) {
    if (!/^[a-f0-9]{64}$/.test(token || "")) throw new SigningError(404, "signing_link_not_found");
    const result = await client.query(`select * from contract_signing_requests where token_hash = $1${lock ? " for update" : ""}`, [sha256(token)]);
    const row = result.rows[0];
    if (!row || row.revoked_at) throw new SigningError(404, "signing_link_not_found");
    if (new Date(row.expires_at).getTime() <= Date.now()) throw new SigningError(410, "signing_link_expired");
    return row;
  }

  async function sign(token, input, audit, renderPdf) {
    const signature = normalizeSignature(input);
    const client = await db.connect();
    let outputPath;
    try {
      await client.query("begin");
      const row = await getRequest(token, client, true);
      if (row.signed_at) throw new SigningError(409, "contract_already_signed");
      const signedAt = new Date().toISOString();
      const signedSignature = { ...signature, signed_at: signedAt, recipient_email: row.recipient_email,
        request_id: row.id, original_sha256: row.original_sha256 };
      const pdf = await renderPdf({ ...row.document_snapshot, client_signature: signedSignature });
      const filename = `${randomUUID()}-signed-contract.pdf`;
      const originalFilename = `${row.document_snapshot.number}-signed-contract.pdf`.replace(/[^a-z0-9._-]/gi, "-");
      await mkdir(uploadRoot, { recursive: true });
      outputPath = path.resolve(uploadRoot, filename);
      await writeFile(outputPath, pdf, { flag: "wx", mode: 0o600 });
      const media = await client.query(`insert into media_uploads
        (show_id, filename, original_filename, storage_path, mime_type, byte_size, is_public_approved, is_social_approved)
        values ($1, $2, $3, $4, 'application/pdf', $5, false, false) returning id`,
      [row.show_id, filename, originalFilename, outputPath, pdf.length]);
      await client.query(`update contract_signing_requests set signed_at = $2, signature = $3,
        signer_ip = $4, signer_user_agent = $5, signed_media_upload_id = $6, signed_sha256 = $7 where id = $1`,
      [row.id, signedAt, JSON.stringify(signedSignature), String(audit.ip || "").slice(0, 100),
        String(audit.userAgent || "").slice(0, 1000), media.rows[0].id, sha256(pdf)]);
      await client.query("commit");
      outputPath = null;
      return { signed_at: signedAt, signed: true };
    } catch (error) {
      await client.query("rollback").catch(() => {});
      if (outputPath) await unlink(outputPath).catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  async function revokeRequest(id) {
    await db.query("update contract_signing_requests set revoked_at = now() where id = $1 and signed_at is null", [id]);
  }
  return { createRequest, getRequest, sign, revokeRequest };
}

export const contractSigning = createContractSigningService();
