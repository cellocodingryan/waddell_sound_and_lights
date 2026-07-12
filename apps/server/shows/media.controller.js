import fs from "fs";
import fsp from "fs/promises";
import path from "path";
import { execFile } from "child_process";
import { pipeline } from "stream/promises";
import { promisify } from "util";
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
const execFileAsync = promisify(execFile);
const exiftoolPath = process.env.EXIFTOOL_PATH || "exiftool";

fs.mkdirSync(uploadRoot, { recursive: true });
fs.mkdirSync(chunkRoot, { recursive: true });

function safeOriginalName(value) {
  const fallback = "upload";
  const basename = path.basename(String(value || fallback)).replace(/[^\w.\- ()]/g, "_");
  return basename || fallback;
}

function mimeTypeFromFilename(filename) {
  const ext = path.extname(String(filename || "")).toLowerCase();
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".png") return "image/png";
  if (ext === ".gif") return "image/gif";
  if (ext === ".webp") return "image/webp";
  if (ext === ".mp4" || ext === ".m4v") return "video/mp4";
  if (ext === ".mov") return "video/quicktime";
  if (ext === ".webm") return "video/webm";
  if (ext === ".pdf") return "application/pdf";
  return "application/octet-stream";
}

function cleanDateOnly(value) {
  const text = String(value || "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null;
}

function localDateOnly(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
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

function cleanPendingFilename(value) {
  const text = String(value || "").trim();
  return /^[\w.\-]{8,120}$/.test(text) ? text : null;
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

function parseExiftoolDate(value) {
  const text = String(value || "").trim();
  const match = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:([+-]\d{2}:?\d{2}|Z))?/.exec(text);
  if (!match) return null;

  const [, year, month, day, hour, minute, second, timezone] = match;
  const dateOnly = `${year}-${month}-${day}`;
  const offset = timezone && timezone !== "Z"
    ? `${timezone.slice(0, 3)}:${timezone.slice(-2)}`
    : timezone || "";
  const isoText = `${dateOnly}T${hour}:${minute}:${second}${offset}`;
  const parsed = offset
    ? new Date(isoText)
    : new Date(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second));

  if (Number.isNaN(parsed.getTime())) return null;
  return { dateOnly, takenAt: parsed.toISOString(), raw: text };
}

async function readExiftoolMetadata(file, tags = []) {
  const args = [
    "-j",
    "-api",
    "QuickTimeUTC=1",
    ...tags.flatMap((tag) => [`-${tag}`]),
    file.path,
  ];
  const { stdout } = await execFileAsync(exiftoolPath, args, { timeout: 15000, maxBuffer: 8 * 1024 * 1024 });
  const [metadata] = JSON.parse(stdout || "[]");
  return metadata && typeof metadata === "object" ? metadata : {};
}

async function resolveMediaCreationTiming(file) {
  try {
    const metadata = await readExiftoolMetadata(file, [
      "CreateDate",
      "CreationDate",
      "MediaCreateDate",
      "TrackCreateDate",
      "DateTimeOriginal",
      "SubSecDateTimeOriginal",
    ]);
    const creationKeys = ["CreateDate", "CreationDate", "MediaCreateDate", "TrackCreateDate"];
    const originalKeys = ["DateTimeOriginal", "SubSecDateTimeOriginal"];

    for (const key of [...creationKeys, ...originalKeys]) {
      const parsed = parseExiftoolDate(metadata[key]);
      if (parsed) {
        return {
          captureDate: parsed.dateOnly,
          takenAt: parsed.takenAt,
          source: `exiftool:${key}`,
          rawValue: parsed.raw,
          metadata,
        };
      }
    }

    return { captureDate: null, takenAt: null, source: null, rawValue: null, metadata };
  } catch {
    return { captureDate: null, takenAt: null, source: null, rawValue: null, metadata: null };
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

async function selectShowsByScheduledEventDate(date, takenAt) {
  const result = await pool.query(
    `
      with candidates as (
      select
        s.id,
        s.venue_id,
        s.title,
        s.status,
        coalesce(ssi.starts_at, ssi.ends_at)::date as event_date,
        ssi.starts_at as scheduled_starts_at,
        ssi.ends_at as scheduled_ends_at,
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
        ) as is_inside_work_window,
        case
          when $2::timestamptz is not null
            and ssi.starts_at is not null
            and ssi.ends_at is not null
            and $2::timestamptz between ssi.starts_at and ssi.ends_at
            then 0
          else 1
        end as scheduled_match_rank,
        case s.status when 'CONFIRMED' then 0 when 'QUOTE' then 1 else 2 end as status_rank,
        ssi.sort_order,
        coalesce(ssi.starts_at, ssi.ends_at) as schedule_time,
        s.updated_at,
        row_number() over (
          partition by s.id
          order by
            case
              when $2::timestamptz is not null
                and ssi.starts_at is not null
                and ssi.ends_at is not null
                and $2::timestamptz between ssi.starts_at and ssi.ends_at
                then 0
              else 1
            end,
            ssi.sort_order,
            coalesce(ssi.starts_at, ssi.ends_at),
            s.updated_at desc
        ) as show_schedule_rank
      from shows s
      join show_schedule_items ssi on ssi.show_id = s.id
      where s.deleted_at is null
        and coalesce(ssi.starts_at, ssi.ends_at)::date = $1::date
      )
      select
        id,
        venue_id,
        title,
        status,
        event_date,
        scheduled_starts_at,
        scheduled_ends_at,
        is_inside_work_window
      from candidates
      where show_schedule_rank = 1
      order by
        scheduled_match_rank,
        status_rank,
        sort_order,
        schedule_time,
        updated_at desc,
        id
    `,
    [date, takenAt]
  );
  return result.rows;
}

async function selectManualReviewCandidateShows() {
  const result = await pool.query(
    `
      with candidates as (
        select
          s.id,
          s.venue_id,
          s.title,
          s.status,
          coalesce(ssi.starts_at, ssi.ends_at)::date as event_date,
          ssi.starts_at as scheduled_starts_at,
          ssi.ends_at as scheduled_ends_at,
          true as is_inside_work_window,
          row_number() over (
            partition by s.id
            order by
              abs(extract(epoch from (coalesce(ssi.starts_at, ssi.ends_at) - now()))),
              s.updated_at desc
          ) as show_schedule_rank
        from shows s
        join show_schedule_items ssi on ssi.show_id = s.id
        where s.deleted_at is null
          and coalesce(ssi.starts_at, ssi.ends_at) >= now() - interval '90 days'
      )
      select
        id,
        venue_id,
        title,
        status,
        event_date,
        scheduled_starts_at,
        scheduled_ends_at,
        is_inside_work_window
      from candidates
      where show_schedule_rank = 1
      order by
        abs(extract(epoch from (coalesce(scheduled_starts_at, scheduled_ends_at) - now()))),
        title,
        id
      limit 100
    `
  );
  return result.rows;
}

function manualReviewShape({ file, captureDate, takenAt, clientMetadata, reason, candidates = [] }) {
  return {
    filename: safeOriginalName(file.originalname),
    capture_date: captureDate,
    taken_at: takenAt,
    pending_upload_id: file.filename,
    mime_type: file.mimetype || "application/octet-stream",
    byte_size: file.size == null ? null : Number(file.size),
    preview_url: `/api/shows/media/manual-review/${file.filename}/content`,
    metadata: unmatchedMediaMetadata({
      file,
      captureDate,
      takenAt,
      clientMetadata,
      reason,
    }),
    reason,
    candidates: candidates.map((show) => ({
      show_id: show.id,
      show_title: show.title || null,
      venue_id: show.venue_id || null,
      status: show.status || null,
      event_date: show.event_date,
      scheduled_starts_at: show.scheduled_starts_at,
      scheduled_ends_at: show.scheduled_ends_at,
      is_inside_work_window: Boolean(show.is_inside_work_window),
    })),
  };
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

export async function checkAutoMatchMediaDuplicates(req, res) {
  const files = Array.isArray(req.body?.files) ? req.body.files.slice(0, 250) : [];
  if (files.length === 0) return res.json({ duplicates: [] });

  try {
    const duplicates = [];

    for (const [index, file] of files.entries()) {
      const originalFilename = safeOriginalName(file?.filename);
      const byteSize = Number(file?.byte_size);
      if (!originalFilename || !Number.isFinite(byteSize) || byteSize < 0) continue;

      const result = await pool.query(
        `
          select id, show_id, original_filename, byte_size, taken_at, uploaded_at
          from media_uploads
          where original_filename = $1
            and byte_size = $2
          order by uploaded_at desc
          limit 1
        `,
        [originalFilename, byteSize]
      );

      const media = result.rows[0] ?? null;
      if (media) {
        duplicates.push({
          index,
          filename: originalFilename,
          byte_size: byteSize,
          existing_media: {
            id: media.id,
            show_id: media.show_id,
            original_filename: media.original_filename,
            byte_size: media.byte_size == null ? null : Number(media.byte_size),
            taken_at: media.taken_at,
            uploaded_at: media.uploaded_at,
          },
        });
      }
    }

    return res.json({ duplicates });
  } catch (err) {
    logRequestError(req, err, "Checking auto-match media duplicates failed");
    return res.status(500).json({ error: "server_error" });
  }
}

async function processAutoMatchedFile({ file, captureDate, takenAt, uploadedByUserId, clientMetadata = {} }) {
  const media = [];
  const unmatched = [];
  const manualReview = [];
  const mediaTiming = await resolveMediaCreationTiming(file);
  const resolvedCaptureDate = mediaTiming.captureDate || null;
  const resolvedTakenAt = mediaTiming.takenAt || null;
  const resolvedMetadata = {
    ...clientMetadata,
    server_media_datetime_source: mediaTiming.source,
    server_media_datetime_raw_value: mediaTiming.rawValue,
    server_media_metadata: mediaTiming.metadata,
  };

  if (!resolvedCaptureDate) {
    manualReview.push(manualReviewShape({
      file,
      captureDate: resolvedCaptureDate,
      takenAt: resolvedTakenAt,
      clientMetadata: resolvedMetadata,
      reason: "manual_review_required_no_reliable_media_datetime",
      candidates: await selectManualReviewCandidateShows(),
    }));
    return { media, unmatched, manual_review: manualReview };
  }

  if (resolvedCaptureDate === localDateOnly()) {
    const candidates = await selectShowsByScheduledEventDate(resolvedCaptureDate, resolvedTakenAt);
    manualReview.push(manualReviewShape({
      file,
      captureDate: resolvedCaptureDate,
      takenAt: resolvedTakenAt,
      clientMetadata: resolvedMetadata,
      reason: "manual_review_required_today_media_date",
      candidates: candidates.length > 0 ? candidates : await selectManualReviewCandidateShows(),
    }));
    return { media, unmatched, manual_review: manualReview };
  }

  const shows = resolvedCaptureDate ? await selectShowsByScheduledEventDate(resolvedCaptureDate, resolvedTakenAt) : [];
  const show = shows.length === 1 ? shows[0] : null;

  if (shows.length > 1) {
    manualReview.push(manualReviewShape({
      file,
      captureDate: resolvedCaptureDate,
      takenAt: resolvedTakenAt,
      clientMetadata: resolvedMetadata,
      reason: "multiple_scheduled_events_for_capture_date",
      candidates: shows,
    }));
    return { media, unmatched, manual_review: manualReview };
  }

  if (shows.length === 0) {
    unmatched.push({
      filename: safeOriginalName(file.originalname),
      capture_date: resolvedCaptureDate,
      metadata: unmatchedMediaMetadata({
        file,
        captureDate: resolvedCaptureDate,
        takenAt: resolvedTakenAt,
        clientMetadata: resolvedMetadata,
        reason: "no_scheduled_event_for_capture_date",
      }),
    });
    await fsp.unlink(file.path).catch(() => {});
    return { media, unmatched, manual_review: manualReview };
  }

  if (!show.is_inside_work_window) {
    manualReview.push(manualReviewShape({
      file,
      captureDate: resolvedCaptureDate,
      takenAt: resolvedTakenAt,
      clientMetadata: resolvedMetadata,
      reason: "outside_scheduled_and_actual_work_windows",
      candidates: [show],
    }));
    return { media, unmatched, manual_review: manualReview };
  }

  media.push(await insertMediaRow({
    file,
    show,
    uploadedByUserId,
    takenAt: resolvedTakenAt,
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
    const fileMetadataValues = parseJsonArray(req.body?.file_metadata);
    const result = { media: [], unmatched: [], manual_review: [] };

    for (const [index, file] of (req.files ?? []).entries()) {
      const clientMetadata = parseJsonObject(fileMetadataValues[index]);
      appendAutoMatchResult(result, await processAutoMatchedFile({
        file,
        uploadedByUserId: req.session?.user?.id,
        captureDate: null,
        takenAt: null,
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
      captureDate: null,
      takenAt: null,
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

export async function resolveManualReviewShowMedia(req, res) {
  const items = Array.isArray(req.body?.items) ? req.body.items : [];
  if (items.length === 0 || items.length > 100) {
    return res.status(400).json({ error: "invalid_manual_review_items" });
  }

  const media = [];

  try {
    for (const item of items) {
      const showId = String(item?.show_id || "");
      const pendingUploadId = cleanPendingFilename(item?.pending_upload_id);
      if (!uuidPattern.test(showId) || !pendingUploadId) {
        return res.status(400).json({ error: "invalid_manual_review_item" });
      }

      const show = await selectShowShell(showId);
      if (!show) return res.status(404).json({ error: "show_not_found" });

      const filePath = path.join(uploadRoot, pendingUploadId);
      const resolvedPath = path.resolve(filePath);
      const resolvedUploadRoot = path.resolve(uploadRoot);
      if (!resolvedPath.startsWith(`${resolvedUploadRoot}${path.sep}`)) {
        return res.status(400).json({ error: "invalid_pending_upload" });
      }

      const stat = await fsp.stat(resolvedPath).catch(() => null);
      if (!stat?.isFile()) return res.status(404).json({ error: "pending_upload_not_found" });

      media.push(await insertMediaRow({
        file: {
          filename: pendingUploadId,
          originalname: item?.filename || pendingUploadId,
          path: resolvedPath,
          mimetype: item?.mime_type || "application/octet-stream",
          size: stat.size,
        },
        show,
        uploadedByUserId: req.session?.user?.id,
        takenAt: cleanTimestamp(item?.taken_at),
      }));
    }

    for (const showId of new Set(media.filter((item) => item.mime_type.startsWith("image/")).map((item) => item.show_id))) {
      await ensureEventPageDraftForShow(showId);
    }

    return res.status(201).json({ media });
  } catch (err) {
    logRequestError(req, err, "Resolving manual review show media failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function serveManualReviewShowMedia(req, res) {
  const pendingUploadId = cleanPendingFilename(req.params.pendingUploadId);
  if (!pendingUploadId) return res.status(400).json({ error: "invalid_pending_upload" });

  try {
    const filePath = path.resolve(path.join(uploadRoot, pendingUploadId));
    const resolvedUploadRoot = path.resolve(uploadRoot);
    if (!filePath.startsWith(`${resolvedUploadRoot}${path.sep}`)) {
      return res.status(400).json({ error: "invalid_pending_upload" });
    }

    const stat = await fsp.stat(filePath).catch(() => null);
    if (!stat?.isFile()) return res.status(404).json({ error: "not_found" });

    res.setHeader("Content-Type", mimeTypeFromFilename(pendingUploadId));
    res.setHeader("Content-Disposition", `inline; filename="${pendingUploadId.replace(/"/g, "")}"`);
    return res.sendFile(filePath);
  } catch (err) {
    logRequestError(req, err, "Serving manual review show media failed");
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
