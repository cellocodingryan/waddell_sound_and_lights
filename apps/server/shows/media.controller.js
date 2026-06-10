import fs from "fs";
import fsp from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import multer from "multer";
import { pool } from "../db/pool.js";
import { logRequestError } from "../utils/logging.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const defaultUploadRoot = process.env.NODE_ENV === "production"
  ? path.join(__dirname, "..", "..", "..", "ops", "uploads", "media")
  : path.join(__dirname, "..", "uploads", "media");
const uploadRoot = process.env.MEDIA_UPLOAD_DIR || defaultUploadRoot;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

fs.mkdirSync(uploadRoot, { recursive: true });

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
    fileSize: 250 * 1024 * 1024,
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

async function selectShowByEventDate(date) {
  const result = await pool.query(
    `
      with params as (
        select
          spv.show_id,
          max(
            case
              when spd.key = 'date' and spv.value ~ '^\\d{4}-\\d{2}-\\d{2}$'
                then spv.value::date
              else null
            end
          ) as event_date
        from show_parameter_values spv
        join show_parameter_definitions spd on spd.id = spv.parameter_id
        group by spv.show_id
      ),
      schedule as (
        select
          show_id,
          max(starts_at::date) filter (where starts_at is not null) as latest_schedule_date
        from show_schedule_items
        group by show_id
      )
      select
        s.id,
        s.venue_id,
        s.title,
        coalesce(schedule.latest_schedule_date, params.event_date) as event_date
      from shows s
      left join params on params.show_id = s.id
      left join schedule on schedule.show_id = s.id
      where s.deleted_at is null
        and coalesce(schedule.latest_schedule_date, params.event_date) = $1::date
      order by
        case s.status when 'CONFIRMED' then 0 when 'QUOTE' then 1 else 2 end,
        s.updated_at desc
      limit 1
    `,
    [date]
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
    const uploaded = [];
    const unmatched = [];

    for (const [index, file] of (req.files ?? []).entries()) {
      const captureDate = dateValues[index];
      const show = captureDate ? await selectShowByEventDate(captureDate) : null;

      if (!show) {
        unmatched.push({
          filename: safeOriginalName(file.originalname),
          capture_date: captureDate,
        });
        await fsp.unlink(file.path).catch(() => {});
        continue;
      }

      uploaded.push(await insertMediaRow({
        file,
        show,
        uploadedByUserId: req.session?.user?.id,
        takenAt: cleanTimestamp(takenAtValues[index]),
      }));
    }

    return res.status(201).json({ media: uploaded, unmatched });
  } catch (err) {
    await removeUploadedFiles(req.files);
    logRequestError(req, err, "Auto-matching show media failed");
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
