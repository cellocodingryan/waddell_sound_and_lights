import fs from "fs";
import fsp from "fs/promises";
import path from "path";
import { pipeline } from "stream/promises";
import { fileURLToPath } from "url";
import multer from "multer";
import { pool } from "../db/pool.js";
import { ensureEventPageDraftForShow } from "../event-pages/eventPages.controller.js";
import { logRequestError } from "../utils/logging.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const defaultUploadRoot = process.env.NODE_ENV === "production"
  ? path.join(__dirname, "..", "..", "..", "ops", "uploads", "media")
  : path.join(__dirname, "..", "uploads", "media");
const uploadRoot = process.env.MEDIA_UPLOAD_DIR || defaultUploadRoot;
const chunkRoot = path.join(uploadRoot, "chunks");
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const maxMediaUploadFileSizeMb = Number(process.env.MEDIA_UPLOAD_FILE_SIZE_MB || 250);
const maxMediaUploadFileSizeBytes = maxMediaUploadFileSizeMb * 1024 * 1024;

fs.mkdirSync(uploadRoot, { recursive: true });
fs.mkdirSync(chunkRoot, { recursive: true });

function safeOriginalName(value) {
  const fallback = "upload";
  const basename = path.basename(String(value || fallback)).replace(/[^\w.\- ()]/g, "_");
  return basename || fallback;
}

function cleanDateOnly(value) {
  const text = String(value || "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null;
}

function cleanTimestamp(value) {
  const text = String(value || "").trim();
  if (!text) return null;
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function cleanUploadId(value) {
  const text = String(value || "").trim();
  return /^[\w-]{8,80}$/.test(text) ? text : null;
}

function cleanPositiveInteger(value, max = 10000) {
  const number = Number(value);
  return Number.isInteger(number) && number >= 0 && number <= max ? number : null;
}

function parseJsonArray(value) {
  if (Array.isArray(value)) return value;
  if (typeof value !== "string" || !value.trim()) return [];

  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function parseJsonObject(value) {
  if (!value) return {};
  if (typeof value === "object" && !Array.isArray(value)) return value;
  if (typeof value !== "string" || !value.trim()) return {};

  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function unmatchedMediaMetadata({ file, captureDate, takenAt, clientMetadata, reason }) {
  return {
    reason,
    match_date_used: captureDate,
    match_timestamp_used: takenAt,
    upload_original_filename: file.originalname || null,
    upload_sanitized_filename: safeOriginalName(file.originalname),
    upload_stored_filename: file.filename || null,
    upload_mime_type: file.mimetype || "application/octet-stream",
    upload_byte_size: file.size == null ? null : Number(file.size),
    ...clientMetadata,
  };
}

function mediaShape(row) {
  return {
    id: row.id,
    show_id: row.show_id,
    venue_id: row.venue_id,
    uploaded_by_user_id: row.uploaded_by_user_id,
    filename: row.filename,
    original_filename: row.original_filename || row.filename,
    mime_type: row.mime_type || "application/octet-stream",
    byte_size: row.byte_size == null ? null : Number(row.byte_size),
    taken_at: row.taken_at,
    uploaded_at: row.uploaded_at,
    view_url: `/api/shows/${row.show_id}/media/${row.id}/content`,
    download_url: `/api/shows/${row.show_id}/media/${row.id}/download`,
  };
}

const storage = multer.diskStorage({
  destination(_req, _file, cb) {
    cb(null, uploadRoot);
  },
  filename(_req, file, cb) {
    const ext = path.extname(safeOriginalName(file.originalname)).slice(0, 24);
    const unique = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    cb(null, `${unique}${ext}`);
  },
});

export const mediaUpload = multer({
  storage,
  limits: {
    files: 100,
    fileSize: maxMediaUploadFileSizeBytes,
  },
});

async function removeUploadedFiles(files = []) {
  await Promise.allSettled(files.map((file) => fsp.unlink(file.path)));
}

async function insertMediaRow({ file, show, uploadedByUserId, takenAt }) {
  const result = await pool.query(
    `
      insert into media_uploads (
        venue_id,
        show_id,
        uploaded_by_user_id,
        filename,
        original_filename,
        storage_path,
        mime_type,
        byte_size,
        taken_at
      )
      values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      returning
        id,
        venue_id,
        show_id,
        uploaded_by_user_id,
        filename,
        original_filename,
        mime_type,
        byte_size,
        taken_at,
        uploaded_at
    `,
    [
      show.venue_id || null,
      show.id,
      uploadedByUserId || null,
      file.filename,
      safeOriginalName(file.originalname),
      file.path,
      file.mimetype || "application/octet-stream",
      file.size || 0,
      takenAt,
    ]
  );

  return mediaShape(result.rows[0]);
}

async function selectShowShell(showId) {
  const result = await pool.query(
    `select id, venue_id from shows where id = $1 and deleted_at is null`,
    [showId]
  );
  return result.rows[0] ?? null;
}

async function selectShowByScheduledEvent(date, takenAt) {
  const result = await pool.query(
    `
      select
        s.id,
        s.venue_id,
        s.title,
        coalesce(ssi.starts_at, ssi.ends_at)::date as event_date,
        (
          $2::timestamptz is null
          or (
            ssi.starts_at is not null
            and ssi.ends_at is not null
            and $2::timestamptz between ssi.starts_at and ssi.ends_at
          )
          or exists (
            select 1
            from show_labor_entries sle
            where sle.show_id = s.id
              and sle.clock_in_at is not null
              and $2::timestamptz >= sle.clock_in_at
              and $2::timestamptz <= coalesce(sle.clock_out_at, now())
          )
        ) as is_inside_work_window
      from shows s
      join show_schedule_items ssi on ssi.show_id = s.id
      where s.deleted_at is null
        and coalesce(ssi.starts_at, ssi.ends_at)::date = $1::date
      order by
        case
          when $2::timestamptz is not null
            and ssi.starts_at is not null
            and ssi.ends_at is not null
            and $2::timestamptz between ssi.starts_at and ssi.ends_at
            then 0
          else 1
        end,
        case
          when $2::timestamptz is not null
            and exists (
              select 1
              from show_labor_entries sle
              where sle.show_id = s.id
                and sle.clock_in_at is not null
                and $2::timestamptz >= sle.clock_in_at
                and $2::timestamptz <= coalesce(sle.clock_out_at, now())
            )
            then 0
          else 1
        end,
        case
          when $2::timestamptz is not null and ssi.starts_at is not null
            then abs(extract(epoch from (ssi.starts_at - $2::timestamptz)))
          else null
        end nulls last,
        case s.status when 'CONFIRMED' then 0 when 'QUOTE' then 1 else 2 end,
        ssi.sort_order,
        coalesce(ssi.starts_at, ssi.ends_at),
        s.updated_at desc,
        s.id
      limit 1
    `,
    [date, takenAt]
  );
  return result.rows[0] ?? null;
}

async function listMediaRows(showId) {
  const result = await pool.query(
    `
      select
        id,
        venue_id,
        show_id,
        uploaded_by_user_id,
        filename,
        original_filename,
        mime_type,
        byte_size,
        taken_at,
        uploaded_at
      from media_uploads
      where show_id = $1
      order by coalesce(taken_at, uploaded_at) desc, uploaded_at desc
    `,
    [showId]
  );
  return result.rows.map(mediaShape);
}

async function processAutoMatchedFile({ file, captureDate, takenAt, uploadedByUserId, clientMetadata = {} }) {
  const media = [];
  const unmatched = [];
  const manualReview = [];
  const show = captureDate ? await selectShowByScheduledEvent(captureDate, takenAt) : null;

  if (!show) {
    unmatched.push({
      filename: safeOriginalName(file.originalname),
      capture_date: captureDate,
      metadata: unmatchedMediaMetadata({
        file,
        captureDate,
        takenAt,
        clientMetadata,
        reason: "no_scheduled_event_for_capture_date",
      }),
    });
    await fsp.unlink(file.path).catch(() => {});
    return { media, unmatched, manual_review: manualReview };
  }

  if (!show.is_inside_work_window) {
    manualReview.push({
      filename: safeOriginalName(file.originalname),
      capture_date: captureDate,
      taken_at: takenAt,
      show_id: show.id,
      show_title: show.title || null,
      reason: "outside_scheduled_and_actual_work_windows",
    });
    await fsp.unlink(file.path).catch(() => {});
    return { media, unmatched, manual_review: manualReview };
  }

  media.push(await insertMediaRow({
    file,
    show,
    uploadedByUserId,
    takenAt,
  }));

  return { media, unmatched, manual_review: manualReview };
}

function appendAutoMatchResult(target, result) {
  target.media.push(...result.media);
  target.unmatched.push(...result.unmatched);
  target.manual_review.push(...result.manual_review);
}

export async function listShowMedia(req, res) {
  const showId = String(req.params.id || "");
  if (!uuidPattern.test(showId)) return res.status(400).json({ error: "invalid_show_id" });

  try {
    const show = await selectShowShell(showId);
    if (!show) return res.status(404).json({ error: "not_found" });

    return res.json({ media: await listMediaRows(showId) });
  } catch (err) {
    logRequestError(req, err, "Listing show media failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function uploadShowMedia(req, res) {
  const showId = String(req.params.id || "");
  if (!uuidPattern.test(showId)) {
    await removeUploadedFiles(req.files);
    return res.status(400).json({ error: "invalid_show_id" });
  }

  try {
    const show = await selectShowShell(showId);
    if (!show) {
      await removeUploadedFiles(req.files);
      return res.status(404).json({ error: "not_found" });
    }

    const takenAtValues = parseJsonArray(req.body?.taken_at);
    const media = [];

    for (const [index, file] of (req.files ?? []).entries()) {
      media.push(await insertMediaRow({
        file,
        show,
        uploadedByUserId: req.session?.user?.id,
        takenAt: cleanTimestamp(takenAtValues[index]),
      }));
    }

    if (media.some((item) => item.mime_type.startsWith("image/"))) {
      await ensureEventPageDraftForShow(showId);
    }

    return res.status(201).json({ media });
  } catch (err) {
    await removeUploadedFiles(req.files);
    logRequestError(req, err, "Uploading show media failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function autoMatchShowMedia(req, res) {
  try {
    const dateValues = parseJsonArray(req.body?.capture_dates).map(cleanDateOnly);
    const takenAtValues = parseJsonArray(req.body?.taken_at);
    const fileMetadataValues = parseJsonArray(req.body?.file_metadata);
    const result = { media: [], unmatched: [], manual_review: [] };

    for (const [index, file] of (req.files ?? []).entries()) {
      const captureDate = dateValues[index];
      const takenAt = cleanTimestamp(takenAtValues[index]);
      const clientMetadata = parseJsonObject(fileMetadataValues[index]);
      appendAutoMatchResult(result, await processAutoMatchedFile({
        file,
        uploadedByUserId: req.session?.user?.id,
        captureDate,
        takenAt,
        clientMetadata,
      }));
    }

    for (const showId of new Set(result.media.filter((item) => item.mime_type.startsWith("image/")).map((item) => item.show_id))) {
      await ensureEventPageDraftForShow(showId);
    }

    return res.status(201).json(result);
  } catch (err) {
    await removeUploadedFiles(req.files);
    logRequestError(req, err, "Auto-matching show media failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function autoMatchShowMediaChunk(req, res) {
  const uploadId = cleanUploadId(req.body?.upload_id);
  const chunkIndex = cleanPositiveInteger(req.body?.chunk_index);
  const totalChunks = cleanPositiveInteger(req.body?.total_chunks, 10000);
  const originalFilename = safeOriginalName(req.body?.original_filename);
  const captureDate = cleanDateOnly(req.body?.capture_date);
  const takenAt = cleanTimestamp(req.body?.taken_at);
  const clientMetadata = parseJsonObject(req.body?.file_metadata);
  const mimeType = String(req.body?.mime_type || req.file?.mimetype || "application/octet-stream").slice(0, 255);

  if (!req.file || !uploadId || chunkIndex == null || !totalChunks || chunkIndex >= totalChunks) {
    await fsp.unlink(req.file?.path || "").catch(() => {});
    return res.status(400).json({ error: "invalid_chunk_upload" });
  }

  const chunkDir = path.join(chunkRoot, uploadId);
  const chunkPath = path.join(chunkDir, `${chunkIndex}.part`);

  try {
    await fsp.mkdir(chunkDir, { recursive: true });
    await fsp.rename(req.file.path, chunkPath);

    const chunkFiles = await fsp.readdir(chunkDir).catch(() => []);
    const receivedCount = chunkFiles.filter((filename) => filename.endsWith(".part")).length;
    if (receivedCount < totalChunks) {
      return res.status(202).json({ complete: false, received_chunks: receivedCount, total_chunks: totalChunks });
    }

    const ext = path.extname(originalFilename).slice(0, 24);
    const assembledName = `${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`;
    const assembledPath = path.join(uploadRoot, assembledName);
    await fsp.rm(assembledPath, { force: true });

    for (let index = 0; index < totalChunks; index += 1) {
      await pipeline(
        fs.createReadStream(path.join(chunkDir, `${index}.part`)),
        fs.createWriteStream(assembledPath, { flags: "a" })
      );
    }

    await fsp.rm(chunkDir, { recursive: true, force: true });
    const stat = await fsp.stat(assembledPath);
    const result = await processAutoMatchedFile({
      file: {
        filename: assembledName,
        originalname: originalFilename,
        path: assembledPath,
        mimetype: mimeType,
        size: stat.size,
      },
      uploadedByUserId: req.session?.user?.id,
      captureDate,
      takenAt,
      clientMetadata,
    });

    for (const showId of new Set(result.media.filter((item) => item.mime_type.startsWith("image/")).map((item) => item.show_id))) {
      await ensureEventPageDraftForShow(showId);
    }

    return res.status(201).json({ complete: true, ...result });
  } catch (err) {
    await fsp.unlink(req.file?.path || "").catch(() => {});
    await fsp.rm(chunkDir, { recursive: true, force: true }).catch(() => {});
    logRequestError(req, err, "Chunked auto-match media upload failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function serveShowMedia(req, res) {
  const showId = String(req.params.id || "");
  const mediaId = String(req.params.mediaId || "");
  if (!uuidPattern.test(showId) || !uuidPattern.test(mediaId)) {
    return res.status(400).json({ error: "invalid_media_id" });
  }

  try {
    const result = await pool.query(
      `
        select id, show_id, filename, original_filename, storage_path, mime_type
        from media_uploads
        where id = $1 and show_id = $2
      `,
      [mediaId, showId]
    );
    const media = result.rows[0] ?? null;
    if (!media) return res.status(404).json({ error: "not_found" });

    const filePath = media.storage_path || path.join(uploadRoot, media.filename);
    const disposition = req.path.endsWith("/download") ? "attachment" : "inline";
    res.setHeader("Content-Type", media.mime_type || "application/octet-stream");
    res.setHeader(
      "Content-Disposition",
      `${disposition}; filename="${safeOriginalName(media.original_filename || media.filename).replace(/"/g, "")}"`
    );
    return res.sendFile(path.resolve(filePath));
  } catch (err) {
    logRequestError(req, err, "Serving show media failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function deleteShowMedia(req, res) {
  const showId = String(req.params.id || "");
  const mediaId = String(req.params.mediaId || "");
  if (!uuidPattern.test(showId) || !uuidPattern.test(mediaId)) {
    return res.status(400).json({ error: "invalid_media_id" });
  }

  if (String(req.body?.confirmation || "") !== "DELETE MEDIA") {
    return res.status(400).json({ error: "confirmation_required" });
  }

  try {
    const result = await pool.query(
      `
        delete from media_uploads
        where id = $1 and show_id = $2
        returning id, filename, original_filename, storage_path
      `,
      [mediaId, showId]
    );
    const media = result.rows[0] ?? null;
    if (!media) return res.status(404).json({ error: "not_found" });

    const filePath = media.storage_path || path.join(uploadRoot, media.filename);
    await fsp.unlink(filePath).catch((err) => {
      if (err?.code !== "ENOENT") throw err;
    });

    return res.json({
      deleted: {
        id: media.id,
        original_filename: media.original_filename || media.filename,
      },
    });
  } catch (err) {
    logRequestError(req, err, "Deleting show media failed");
    return res.status(500).json({ error: "server_error" });
  }
}
