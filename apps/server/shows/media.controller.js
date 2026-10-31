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
import { logProcessError, logRequestError } from "../utils/logging.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const defaultUploadRoot = process.env.NODE_ENV === "production"
  ? path.join(__dirname, "..", "..", "..", "ops", "uploads", "media")
  : path.join(__dirname, "..", "uploads", "media");
const uploadRoot = process.env.MEDIA_UPLOAD_DIR || defaultUploadRoot;
const defaultAutoMatchFolder = process.env.NODE_ENV === "production"
  ? path.join(__dirname, "..", "..", "..", "ops", "uploads", "media-auto-match-inbox")
  : path.join(__dirname, "..", "uploads", "media-auto-match-inbox");
const autoMatchFolder = process.env.MEDIA_AUTO_MATCH_FOLDER || defaultAutoMatchFolder;
const chunkRoot = path.join(uploadRoot, "chunks");
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const maxMediaUploadFileSizeMb = Number(process.env.MEDIA_UPLOAD_FILE_SIZE_MB || 250);
const maxMediaUploadFileSizeBytes = maxMediaUploadFileSizeMb * 1024 * 1024;
const execFileAsync = promisify(execFile);
const exiftoolPath = process.env.EXIFTOOL_PATH || "exiftool";
const configuredMediaCleanupHour = Number(process.env.MEDIA_UPLOAD_CLEANUP_HOUR);
const configuredChunkCleanupHours = Number(process.env.MEDIA_UPLOAD_CHUNK_CLEANUP_HOURS);
const configuredOrphanFileCleanupHours = Number(process.env.MEDIA_UPLOAD_ORPHAN_FILE_CLEANUP_HOURS);
const configuredAutoMatchFolderBatchSize = Number(process.env.MEDIA_AUTO_MATCH_FOLDER_BATCH_SIZE);
const mediaCleanupHour = Number.isFinite(configuredMediaCleanupHour)
  ? Math.min(23, Math.max(0, configuredMediaCleanupHour))
  : 3;
const autoMatchFolderBatchSize = Number.isFinite(configuredAutoMatchFolderBatchSize)
  ? Math.min(25, Math.max(1, configuredAutoMatchFolderBatchSize))
  : 5;
const mediaCleanupChunkMaxAgeMs = (Number.isFinite(configuredChunkCleanupHours)
  ? Math.max(0, configuredChunkCleanupHours)
  : 24) * 60 * 60 * 1000;
const mediaCleanupOrphanFileMinAgeMs = (Number.isFinite(configuredOrphanFileCleanupHours)
  ? Math.max(0, configuredOrphanFileCleanupHours)
  : 1) * 60 * 60 * 1000;
const mediaCompressionImageCommand = process.env.MEDIA_IMAGE_COMPRESSOR_PATH || "convert";
const mediaCompressionVideoCommand = process.env.MEDIA_VIDEO_COMPRESSOR_PATH || "ffmpeg";
const mediaCompressionProbeCommand = process.env.MEDIA_VIDEO_PROBE_PATH || "ffprobe";
const mediaCompressionMinSavingsBytes = Number(process.env.MEDIA_COMPRESSION_MIN_SAVINGS_BYTES || 1024);
const configuredImageMaxBytes = Number(process.env.MEDIA_IMAGE_MAX_BYTES);
const mediaImageMaxBytes = Number.isFinite(configuredImageMaxBytes)
  ? Math.max(512 * 1024, configuredImageMaxBytes)
  : 3 * 1024 * 1024;
const configuredCompressionConcurrency = Number(process.env.MEDIA_COMPRESSION_CONCURRENCY);
const mediaCompressionConcurrency = Number.isFinite(configuredCompressionConcurrency)
  ? Math.min(4, Math.max(1, configuredCompressionConcurrency))
  : 1;
let mediaCleanupPromise = null;
let mediaCleanupTimer = null;
const compressionJobs = new Map();
const compressionJobQueue = [];
let activeCompressionJobs = 0;
const mediaCompressionStatuses = new Map();
const diagnosticTextLimit = 4000;

fs.mkdirSync(uploadRoot, { recursive: true });
fs.mkdirSync(chunkRoot, { recursive: true });
fs.mkdirSync(autoMatchFolder, { recursive: true });

void checkCompressionCommandAvailable("image", mediaCompressionImageCommand);
void checkCompressionCommandAvailable("video_probe", mediaCompressionProbeCommand);
void checkCompressionCommandAvailable("video", mediaCompressionVideoCommand);

function safeOriginalName(value) {
  const fallback = "upload";
  const basename = path.basename(String(value || fallback)).replace(/[^\w.\- ()]/g, "_");
  return basename || fallback;
}

function compressedOriginalName(value) {
  const original = safeOriginalName(value);
  const parsed = path.parse(original);
  const base = parsed.name.endsWith("_compressed") ? parsed.name : `${parsed.name}_compressed`;
  return `${base}${parsed.ext}`;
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

function truncateDiagnosticText(value, limit = diagnosticTextLimit) {
  const text = String(value || "").trim();
  if (text.length <= limit) return text;
  return `${text.slice(0, limit)}... [truncated ${text.length - limit} chars]`;
}

function commandDiagnostic(error) {
  const missingCommand = error?.code === "ENOENT";
  return {
    name: error?.name || "Error",
    message: truncateDiagnosticText(missingCommand ? "Compression command was not found on the server." : error?.message || "Command failed", 1000),
    code: error?.code ?? null,
    signal: error?.signal ?? null,
    killed: Boolean(error?.killed),
    timed_out: Boolean(error?.killed && error?.signal === "SIGTERM"),
    missing_command: missingCommand,
    stdout_tail: truncateDiagnosticText(error?.stdout || "", 2000),
    stderr_tail: truncateDiagnosticText(error?.stderr || "", 3000),
  };
}

function publicCompressionDiagnostic(diagnostic = {}) {
  return {
    kind: diagnostic.kind ?? null,
    command: diagnostic.command ? path.basename(String(diagnostic.command)) : null,
    name: diagnostic.name ?? "Error",
    message: diagnostic.message ?? "Compression failed",
    code: diagnostic.code ?? null,
    signal: diagnostic.signal ?? null,
    killed: Boolean(diagnostic.killed),
    timed_out: Boolean(diagnostic.timed_out),
    missing_command: Boolean(diagnostic.missing_command),
    stdout_tail: diagnostic.stdout_tail ?? "",
    stderr_tail: diagnostic.stderr_tail ?? "",
  };
}

function logCompressionDiagnostic(message, details = {}) {
  console.error(`[${new Date().toISOString()}] ${message}`, {
    compression: details,
  });
}

async function runCompressionCommand(kind, command, args, options, context = {}) {
  logCompressionDiagnostic("Media compression command started", {
    kind,
    command,
    args,
    ...context,
  });

  try {
    return await execFileAsync(command, args, options);
  } catch (error) {
    const diagnostic = {
      kind,
      command,
      args,
      ...context,
      ...commandDiagnostic(error),
    };
    logCompressionDiagnostic(diagnostic.missing_command ? "Media compression command missing" : "Media compression command failed", diagnostic);
    error.compressionDiagnostic = diagnostic;
    throw error;
  }
}

async function checkCompressionCommandAvailable(kind, command) {
  try {
    await execFileAsync(command, ["-version"], { timeout: 10 * 1000, maxBuffer: 1024 * 1024 });
    return null;
  } catch (error) {
    const diagnostic = {
      kind,
      command,
      ...commandDiagnostic(error),
    };
    logCompressionDiagnostic(diagnostic.missing_command ? "Media compression command missing at startup" : "Media compression command check failed at startup", diagnostic);
    return diagnostic;
  }
}

function isSupportedMediaFilename(filename) {
  return /\.(jpe?g|png|gif|webp|mp4|m4v|mov|webm|pdf)$/i.test(String(filename || ""));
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
  const match = /^(\d{4})[:\-](\d{2})[:\-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:([+-]\d{2}:?\d{2}|Z))?/.exec(text);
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

const preferredExiftoolDateKeys = [
  "DateTimeOriginal",
  "SubSecDateTimeOriginal",
  "DateTimeCreated",
  "CreateDate",
  "CreationDate",
  "ContentCreateDate",
  "MediaCreateDate",
  "TrackCreateDate",
  "EncodedDate",
  "TaggedDate",
  "ModifyDate",
  "FileModifyDate",
  "FileCreateDate",
  "FileInodeChangeDate",
];

function exiftoolDateCandidates(metadata = {}) {
  const candidates = [];
  const seenKeys = new Set();

  function addCandidate(key) {
    if (seenKeys.has(key)) return;
    seenKeys.add(key);

    const parsed = parseExiftoolDate(metadata[key]);
    if (parsed) {
      candidates.push({
        captureDate: parsed.dateOnly,
        takenAt: parsed.takenAt,
        source: `exiftool:${key}`,
        rawValue: parsed.raw,
        metadata,
      });
    }
  }

  preferredExiftoolDateKeys.forEach(addCandidate);

  Object.keys(metadata)
    .filter((key) => /(date|time|created|modified)/i.test(key))
    .forEach(addCandidate);

  return candidates;
}

function parsedTimingFromParts({ year, month, day, hour = "00", minute = "00", second = "00", raw, source }) {
  const date = new Date(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute),
    Number(second)
  );
  if (
    Number.isNaN(date.getTime())
    || date.getFullYear() !== Number(year)
    || date.getMonth() !== Number(month) - 1
    || date.getDate() !== Number(day)
    || date.getHours() !== Number(hour)
    || date.getMinutes() !== Number(minute)
    || date.getSeconds() !== Number(second)
  ) {
    return null;
  }

  return {
    captureDate: `${year}-${month}-${day}`,
    takenAt: date.toISOString(),
    source,
    rawValue: raw,
  };
}

function parseFilenameMediaDate(filename) {
  const text = safeOriginalName(filename);
  const basename = text.replace(/\.[^.]+$/, "");
  const patterns = [
    /(?:^|[^\d])(\d{4})[-_. ]?(\d{2})[-_. ]?(\d{2})[-_ .T]?(\d{2})[-_. ]?(\d{2})[-_. ]?(\d{2})(?:[^\d]|$)/,
    /(?:^|[^\d])(\d{4})[-_. ](\d{2})[-_. ](\d{2})(?:[^\d]|$)/,
    /(?:^|[^\d])(\d{2})[-_. ](\d{2})[-_. ](\d{4})[-_ .T]?(\d{1,2})?[-_. ]?(\d{2})?[-_. ]?(\d{2})?\s*(AM|PM)?(?:[^\d]|$)/i,
  ];

  for (const [index, pattern] of patterns.entries()) {
    const match = pattern.exec(basename);
    if (!match) continue;

    let year = match[1];
    let month = match[2];
    let day = match[3];
    let hour = match[4] || "00";
    const minute = match[5] || "00";
    const second = match[6] || "00";

    if (index === 2) {
      month = match[1];
      day = match[2];
      year = match[3];
      const ampm = String(match[7] || "").toUpperCase();
      let hourNumber = Number(hour);
      if (ampm === "PM" && hourNumber < 12) hourNumber += 12;
      if (ampm === "AM" && hourNumber === 12) hourNumber = 0;
      hour = String(hourNumber).padStart(2, "0");
    }

    const parsed = parsedTimingFromParts({
      year,
      month,
      day,
      hour,
      minute,
      second,
      raw: match[0],
      source: "filename",
    });
    if (parsed) return parsed;
  }

  return null;
}

function parseClientMediaTiming(metadata = {}) {
  const timestamp = cleanTimestamp(metadata.media_match_timestamp);
  if (!timestamp) return null;

  const parsed = new Date(timestamp);
  if (Number.isNaN(parsed.getTime())) return null;

  const captureDate = cleanDateOnly(metadata.media_match_date) || localDateOnly(parsed);
  return {
    captureDate,
    takenAt: parsed.toISOString(),
    source: metadata.media_match_datetime_source
      ? `client:${String(metadata.media_match_datetime_source).slice(0, 80)}`
      : "client:media_match_timestamp",
    rawValue: timestamp,
  };
}

async function readExiftoolMetadata(file, tags = []) {
  const args = [
    "-j",
    "-api",
    "QuickTimeUTC=1",
    ...tags.flatMap((tag) => [`-${tag}`]),
    file.path,
  ];
  const { stdout } = await execFileAsync(exiftoolPath, args, { timeout: 15000, maxBuffer: 32 * 1024 * 1024 });
  const [metadata] = JSON.parse(stdout || "[]");
  return metadata && typeof metadata === "object" ? metadata : {};
}

async function resolveMediaCreationTiming(file, clientMetadata = {}) {
  const filenameTiming = parseFilenameMediaDate(file.originalname || file.filename);
  const clientTiming = parseClientMediaTiming(clientMetadata);

  try {
    const metadata = await readExiftoolMetadata(file);
    const parsedExifDates = exiftoolDateCandidates(metadata);

    const nonCurrentExifDate = parsedExifDates.find((item) => item.captureDate !== localDateOnly());
    if (nonCurrentExifDate) return nonCurrentExifDate;

    if (clientTiming && clientTiming.captureDate !== localDateOnly()) {
      return { ...clientTiming, metadata };
    }

    if (filenameTiming && filenameTiming.captureDate !== localDateOnly()) {
      return { ...filenameTiming, metadata };
    }

    return parsedExifDates[0] ?? (clientTiming ? { ...clientTiming, metadata } : filenameTiming ? { ...filenameTiming, metadata } : { captureDate: null, takenAt: null, source: null, rawValue: null, metadata });
  } catch {
    return clientTiming
      ? { ...clientTiming, metadata: null }
      : filenameTiming
        ? { ...filenameTiming, metadata: null }
      : { captureDate: null, takenAt: null, source: null, rawValue: null, metadata: null };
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
  const compressionStatus = mediaCompressionStatuses.get(row.id) ?? null;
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
    compressed_at: row.compressed_at ?? null,
    compressed_from_media_upload_id: row.compressed_from_media_upload_id ?? null,
    is_public_approved: Boolean(row.is_public_approved),
    is_social_approved: Boolean(row.is_social_approved),
    view_url: `/api/shows/${row.show_id}/media/${row.id}/content`,
    download_url: `/api/shows/${row.show_id}/media/${row.id}/download`,
    compression_status: compressionStatus,
  };
}

function mediaArchiveFilename(showId) {
  return `show-${showId}-media.zip`;
}

const crcTable = Array.from({ length: 256 }, (_unused, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    value = (value & 1) ? (0xedb88320 ^ (value >>> 1)) : (value >>> 1);
  }
  return value >>> 0;
});

function crc32Buffer(buffer, previous = 0) {
  let crc = previous ^ -1;
  for (const byte of buffer) {
    crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 0xff];
  }
  return (crc ^ -1) >>> 0;
}

function dosDateTime(dateValue) {
  const date = dateValue ? new Date(dateValue) : new Date();
  const safeDate = Number.isNaN(date.getTime()) ? new Date() : date;
  const year = Math.max(1980, safeDate.getFullYear());
  return {
    time: (safeDate.getHours() << 11) | (safeDate.getMinutes() << 5) | Math.floor(safeDate.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((safeDate.getMonth() + 1) << 5) | safeDate.getDate(),
  };
}

function zipSafeFilename(value) {
  return safeOriginalName(value).replace(/[\\/]/g, "_");
}

function uniqueArchiveNames(rows) {
  const used = new Map();
  return rows.map((row) => {
    const baseName = zipSafeFilename(row.original_filename || row.filename || row.id);
    const parsed = path.parse(baseName);
    const key = baseName.toLowerCase();
    const nextCount = (used.get(key) ?? 0) + 1;
    used.set(key, nextCount);
    if (nextCount === 1) return baseName;
    return `${parsed.name} (${nextCount})${parsed.ext}`;
  });
}

function zipLocalFileHeader({ filename, crc32, size, modifiedAt }) {
  const name = Buffer.from(filename);
  const { time, date } = dosDateTime(modifiedAt);
  const buffer = Buffer.alloc(30 + name.length);
  buffer.writeUInt32LE(0x04034b50, 0);
  buffer.writeUInt16LE(20, 4);
  buffer.writeUInt16LE(0, 6);
  buffer.writeUInt16LE(0, 8);
  buffer.writeUInt16LE(time, 10);
  buffer.writeUInt16LE(date, 12);
  buffer.writeUInt32LE(crc32, 14);
  buffer.writeUInt32LE(size, 18);
  buffer.writeUInt32LE(size, 22);
  buffer.writeUInt16LE(name.length, 26);
  buffer.writeUInt16LE(0, 28);
  name.copy(buffer, 30);
  return buffer;
}

function zipCentralDirectoryHeader({ filename, crc32, size, modifiedAt, offset }) {
  const name = Buffer.from(filename);
  const { time, date } = dosDateTime(modifiedAt);
  const buffer = Buffer.alloc(46 + name.length);
  buffer.writeUInt32LE(0x02014b50, 0);
  buffer.writeUInt16LE(20, 4);
  buffer.writeUInt16LE(20, 6);
  buffer.writeUInt16LE(0, 8);
  buffer.writeUInt16LE(0, 10);
  buffer.writeUInt16LE(time, 12);
  buffer.writeUInt16LE(date, 14);
  buffer.writeUInt32LE(crc32, 16);
  buffer.writeUInt32LE(size, 20);
  buffer.writeUInt32LE(size, 24);
  buffer.writeUInt16LE(name.length, 28);
  buffer.writeUInt16LE(0, 30);
  buffer.writeUInt16LE(0, 32);
  buffer.writeUInt16LE(0, 34);
  buffer.writeUInt16LE(0, 36);
  buffer.writeUInt32LE(0, 38);
  buffer.writeUInt32LE(offset, 42);
  name.copy(buffer, 46);
  return buffer;
}

function zipEndOfCentralDirectory({ fileCount, centralDirectorySize, centralDirectoryOffset }) {
  const buffer = Buffer.alloc(22);
  buffer.writeUInt32LE(0x06054b50, 0);
  buffer.writeUInt16LE(0, 4);
  buffer.writeUInt16LE(0, 6);
  buffer.writeUInt16LE(fileCount, 8);
  buffer.writeUInt16LE(fileCount, 10);
  buffer.writeUInt32LE(centralDirectorySize, 12);
  buffer.writeUInt32LE(centralDirectoryOffset, 16);
  buffer.writeUInt16LE(0, 20);
  return buffer;
}

function isCompressibleImageMime(mimeType) {
  return ["image/jpeg", "image/png", "image/webp"].includes(String(mimeType || "").toLowerCase());
}

function isCompressibleVideoMime(mimeType) {
  return String(mimeType || "").toLowerCase().startsWith("video/");
}

function shouldCompressMedia(row) {
  return isCompressibleImageMime(row.mime_type) || isCompressibleVideoMime(row.mime_type);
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

function isPathInsideUploadRoot(filePath) {
  const relativePath = path.relative(path.resolve(uploadRoot), path.resolve(filePath));
  return relativePath && !relativePath.startsWith("..") && !path.isAbsolute(relativePath);
}

function mediaFilePath(row) {
  return path.resolve(row.storage_path || path.join(uploadRoot, row.filename));
}

async function removeFileIfPresent(filePath) {
  await fsp.unlink(filePath).catch((err) => {
    if (err?.code !== "ENOENT") throw err;
  });
}

async function selectMediaRowById(mediaId) {
  const result = await pool.query(
    `
      select
        id,
        venue_id,
        show_id,
        uploaded_by_user_id,
        filename,
        original_filename,
        storage_path,
        mime_type,
        byte_size,
        taken_at,
        uploaded_at,
        compressed_at,
        compressed_from_media_upload_id,
        is_public_approved
        , is_social_approved
      from media_uploads
      where id = $1
    `,
    [mediaId]
  );
  return result.rows[0] ?? null;
}

async function sourceMediaRowForCompression(row) {
  if (!row.compressed_from_media_upload_id) return row;
  return await selectMediaRowById(row.compressed_from_media_upload_id) ?? row;
}

async function selectCompressedVariant(originalMediaId) {
  const result = await pool.query(
    `
      select
        id,
        venue_id,
        show_id,
        uploaded_by_user_id,
        filename,
        original_filename,
        storage_path,
        mime_type,
        byte_size,
        taken_at,
        uploaded_at,
        compressed_at,
        compressed_from_media_upload_id,
        is_public_approved
        , is_social_approved
      from media_uploads
      where compressed_from_media_upload_id = $1
      limit 1
    `,
    [originalMediaId]
  );
  return result.rows[0] ?? null;
}

function compressedTempPath(filePath) {
  const parsed = path.parse(filePath);
  return path.join(parsed.dir, `${parsed.name}.compressed-${Date.now()}-${Math.round(Math.random() * 1e9)}${parsed.ext}`);
}

const imageCompressionProfiles = [
  { maxDimension: 2560, quality: 86 },
  { maxDimension: 2400, quality: 84 },
  { maxDimension: 2200, quality: 82 },
  { maxDimension: 1920, quality: 80 },
  { maxDimension: 1600, quality: 78 },
  { maxDimension: 1400, quality: 76 },
  { maxDimension: 1280, quality: 74 },
  { maxDimension: 1080, quality: 72 },
];

function isJpegImagePath(filePath) {
  return /\.(jpe?g)$/i.test(filePath);
}

function imageCompressionArgs(inputPath, outputPath, profile) {
  const args = [
    inputPath,
    "-auto-orient",
    "-strip",
    "-resize",
    `${profile.maxDimension}x${profile.maxDimension}>`,
    "-colorspace",
    "sRGB",
    "-sampling-factor",
    "4:2:0",
    "-quality",
    String(profile.quality),
  ];

  if (isJpegImagePath(outputPath)) {
    args.push(
      "-interlace",
      "Plane",
      "-define",
      `jpeg:extent=${Math.ceil(mediaImageMaxBytes / 1024)}KB`
    );
  }

  args.push(outputPath);
  return args;
}

async function compressImageFile(inputPath) {
  let best = null;

  for (const profile of imageCompressionProfiles) {
    const outputPath = compressedTempPath(inputPath);
    await runCompressionCommand(
      "image",
      mediaCompressionImageCommand,
      imageCompressionArgs(inputPath, outputPath, profile),
      {
        timeout: 5 * 60 * 1000,
        maxBuffer: 1024 * 1024 * 4,
      },
      { profile }
    );

    const stat = await fsp.stat(outputPath);
    if (stat.size <= mediaImageMaxBytes) {
      if (best) await removeFileIfPresent(best.path);
      return { path: outputPath, stat, profile };
    }

    if (!best || stat.size < best.stat.size) {
      if (best) await removeFileIfPresent(best.path);
      best = { path: outputPath, stat, profile };
    } else {
      await removeFileIfPresent(outputPath);
    }
  }

  return best;
}

async function videoMetadata(inputPath, context = {}) {
  try {
    const { stdout } = await runCompressionCommand(
      "video_probe",
      mediaCompressionProbeCommand,
      [
        "-v",
        "error",
        "-select_streams",
        "v:0",
        "-show_streams",
        "-of",
        "json",
        inputPath,
      ],
      { timeout: 60 * 1000, maxBuffer: 1024 * 1024 },
      context
    );
    const parsed = JSON.parse(stdout);
    return Array.isArray(parsed.streams) ? parsed.streams[0] ?? null : null;
  } catch (error) {
    logCompressionDiagnostic("Media compression probe unavailable; using SDR fallback", {
      ...context,
      diagnostic: error.compressionDiagnostic ?? commandDiagnostic(error),
    });
    return null;
  }
}

function isHdrVideoMetadata(metadata) {
  const transfer = String(metadata?.color_transfer || "").toLowerCase();
  const primaries = String(metadata?.color_primaries || "").toLowerCase();
  const colorSpace = String(metadata?.color_space || "").toLowerCase();
  const pixelFormat = String(metadata?.pix_fmt || "").toLowerCase();

  return transfer.includes("smpte2084")
    || transfer.includes("arib-std-b67")
    || transfer.includes("hlg")
    || primaries.includes("bt2020")
    || colorSpace.includes("bt2020")
    || pixelFormat.includes("p10")
    || pixelFormat.includes("p12");
}

function sdrVideoFilter() {
  return "scale=min(1920\\,iw):-2,format=yuv420p";
}

function hdrToSdrVideoFilter() {
  return [
    "zscale=t=linear:npl=100",
    "format=gbrpf32le",
    "zscale=p=bt709",
    "tonemap=hable:desat=0",
    "zscale=t=bt709:m=bt709:r=tv",
    "scale=min(1920\\,iw):-2",
    "format=yuv420p",
  ].join(",");
}

async function videoCompressionArgs(inputPath, outputPath, row) {
  const ext = path.extname(row.original_filename || row.filename || "").toLowerCase();
  const metadata = await videoMetadata(inputPath, {
    media_id: row.id,
    show_id: row.show_id,
    original_filename: row.original_filename || row.filename,
  });
  const videoFilter = isHdrVideoMetadata(metadata) ? hdrToSdrVideoFilter() : sdrVideoFilter();

  if (ext === ".webm" || String(row.mime_type || "").toLowerCase() === "video/webm") {
    return [
      "-y",
      "-i",
      inputPath,
      "-map",
      "0:v:0",
      "-map",
      "0:a?",
      "-vf",
      videoFilter,
      "-c:v",
      "libvpx-vp9",
      "-b:v",
      "0",
      "-crf",
      "30",
      "-c:a",
      "libopus",
      "-b:a",
      "160k",
      outputPath,
    ];
  }

  return [
    "-y",
    "-i",
    inputPath,
    "-map",
    "0:v:0",
    "-map",
    "0:a?",
    "-vf",
    videoFilter,
    "-c:v",
    "libx264",
    "-preset",
    "medium",
    "-crf",
    "20",
    "-c:a",
    "aac",
    "-b:a",
    "192k",
    "-movflags",
    "+faststart",
    outputPath,
  ];
}

async function replaceMediaFileWithCompressedVersion(row) {
  const sourceRow = await sourceMediaRowForCompression(row);

  if (!shouldCompressMedia(sourceRow)) {
    return {
      id: sourceRow.id,
      show_id: sourceRow.show_id,
      original_filename: sourceRow.original_filename || sourceRow.filename,
      mime_type: sourceRow.mime_type || "application/octet-stream",
      status: "skipped",
      reason: "unsupported_media_type",
      original_byte_size: sourceRow.byte_size == null ? null : Number(sourceRow.byte_size),
      compressed_byte_size: null,
      saved_bytes: 0,
    };
  }

  const filePath = mediaFilePath(sourceRow);
  if (!isPathInsideUploadRoot(filePath)) {
    return {
      id: sourceRow.id,
      show_id: sourceRow.show_id,
      original_filename: sourceRow.original_filename || sourceRow.filename,
      mime_type: sourceRow.mime_type || "application/octet-stream",
      status: "skipped",
      reason: "storage_path_outside_upload_root",
      original_byte_size: sourceRow.byte_size == null ? null : Number(sourceRow.byte_size),
      compressed_byte_size: null,
      saved_bytes: 0,
    };
  }

  const originalStat = await fsp.stat(filePath).catch((err) => {
    if (err?.code === "ENOENT") return null;
    throw err;
  });
  if (!originalStat?.isFile()) {
    return {
      id: sourceRow.id,
      show_id: sourceRow.show_id,
      original_filename: sourceRow.original_filename || sourceRow.filename,
      mime_type: sourceRow.mime_type || "application/octet-stream",
      status: "skipped",
      reason: "file_not_found",
      original_byte_size: sourceRow.byte_size == null ? null : Number(sourceRow.byte_size),
      compressed_byte_size: null,
      saved_bytes: 0,
    };
  }

  const isImage = isCompressibleImageMime(sourceRow.mime_type);
  let compressedPath = null;

  try {
    let compressedStat;
    if (isImage) {
      const compressed = await compressImageFile(filePath);
      if (!compressed) throw new Error("image_compression_failed");
      compressedPath = compressed.path;
      compressedStat = compressed.stat;
    } else {
      compressedPath = compressedTempPath(filePath);
      const args = await videoCompressionArgs(filePath, compressedPath, sourceRow);
      await runCompressionCommand(
        "video",
        mediaCompressionVideoCommand,
        args,
        { timeout: 20 * 60 * 1000, maxBuffer: 1024 * 1024 * 10 },
        {
          media_id: sourceRow.id,
          show_id: sourceRow.show_id,
          original_filename: sourceRow.original_filename || sourceRow.filename,
          original_byte_size: originalStat.size,
        }
      );
      compressedStat = await fsp.stat(compressedPath);
    }

    const savedBytes = originalStat.size - compressedStat.size;

    if (savedBytes < mediaCompressionMinSavingsBytes) {
      await removeFileIfPresent(compressedPath);
      return {
        id: sourceRow.id,
        show_id: sourceRow.show_id,
        original_filename: sourceRow.original_filename || sourceRow.filename,
        mime_type: sourceRow.mime_type || "application/octet-stream",
        status: "skipped",
        reason: "compressed_file_not_smaller",
        original_byte_size: originalStat.size,
        compressed_byte_size: compressedStat.size,
        diagnostics: [{
          message: "Compressed output was not smaller enough to keep.",
          min_savings_bytes: mediaCompressionMinSavingsBytes,
          actual_savings_bytes: savedBytes,
        }],
        saved_bytes: 0,
      };
    }

    let existingVariant = await selectCompressedVariant(sourceRow.id);
    const compressedDisplayName = compressedOriginalName(sourceRow.original_filename || sourceRow.filename);
    if (existingVariant && existingVariant.original_filename !== compressedDisplayName) {
      const renamedResult = await pool.query(
        `update media_uploads set original_filename = $2 where id = $1 returning *`,
        [existingVariant.id, compressedDisplayName]
      );
      existingVariant = renamedResult.rows[0] ?? existingVariant;
    }
    let resultRow;

    if (existingVariant) {
      const existingSize = Number(existingVariant.byte_size ?? 0);
      if (existingSize > 0 && existingSize <= compressedStat.size) {
        await removeFileIfPresent(compressedPath);
        compressedPath = null;
        return {
          id: sourceRow.id,
          show_id: sourceRow.show_id,
          original_filename: sourceRow.original_filename || sourceRow.filename,
          mime_type: sourceRow.mime_type || "application/octet-stream",
          status: "skipped",
          reason: "existing_compressed_variant_smaller",
          original_byte_size: originalStat.size,
          compressed_byte_size: existingSize,
          saved_bytes: Math.max(0, originalStat.size - existingSize),
          media: mediaShape(existingVariant),
        };
      }

      await removeMediaRowFile(existingVariant);
      await fsp.rename(compressedPath, mediaFilePath(existingVariant));
      compressedPath = null;
      const updateResult = await pool.query(
        `
          update media_uploads
          set byte_size = $1,
              compressed_at = now(),
              mime_type = $2,
              original_filename = $4
          where id = $3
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
            uploaded_at,
            compressed_at,
            compressed_from_media_upload_id,
            is_public_approved,
            is_social_approved
        `,
        [compressedStat.size, sourceRow.mime_type || "application/octet-stream", existingVariant.id, compressedDisplayName]
      );
      resultRow = updateResult.rows[0];
    } else {
      const ext = path.extname(sourceRow.filename || sourceRow.original_filename || "").slice(0, 24);
      const compressedFilename = `${Date.now()}-${Math.round(Math.random() * 1e9)}-compressed${ext}`;
      const compressedStoragePath = path.join(uploadRoot, compressedFilename);
      await fsp.rename(compressedPath, compressedStoragePath);
      compressedPath = null;
      const insertResult = await pool.query(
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
            taken_at,
            compressed_at,
            compressed_from_media_upload_id,
            is_public_approved,
            is_social_approved
          )
          values ($1, $2, $3, $4, $5, $6, $7, $8, $9, now(), $10, $11, $12)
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
            uploaded_at,
            compressed_at,
            compressed_from_media_upload_id,
            is_public_approved,
            is_social_approved
        `,
        [
          sourceRow.venue_id || null,
          sourceRow.show_id,
          sourceRow.uploaded_by_user_id || null,
          compressedFilename,
          compressedDisplayName,
          compressedStoragePath,
          sourceRow.mime_type || "application/octet-stream",
          compressedStat.size,
          sourceRow.taken_at || null,
          sourceRow.id,
          Boolean(sourceRow.is_public_approved),
          Boolean(sourceRow.is_social_approved),
        ]
      );
      resultRow = insertResult.rows[0];
    }

    await pool.query(
      `update media_uploads set compressed_at = now() where id = $1`,
      [sourceRow.id]
    );

    return {
      id: sourceRow.id,
      show_id: sourceRow.show_id,
      original_filename: sourceRow.original_filename || sourceRow.filename,
      mime_type: sourceRow.mime_type || "application/octet-stream",
      status: "compressed",
      reason: null,
      original_byte_size: originalStat.size,
      compressed_byte_size: compressedStat.size,
      saved_bytes: savedBytes,
      media: resultRow ? mediaShape(resultRow) : null,
    };
  } catch (err) {
    if (compressedPath) await removeFileIfPresent(compressedPath);
    const diagnostic = err?.compressionDiagnostic ?? commandDiagnostic(err);
    const publicDiagnostic = publicCompressionDiagnostic(diagnostic);
    const reason = publicDiagnostic.missing_command ? "compression_tool_missing" : "compression_failed";
    logCompressionDiagnostic("Media compression failed", {
      media_id: sourceRow.id,
      show_id: sourceRow.show_id,
      original_filename: sourceRow.original_filename || sourceRow.filename,
      mime_type: sourceRow.mime_type || "application/octet-stream",
      original_byte_size: originalStat.size,
      diagnostic,
    });
    return {
      id: sourceRow.id,
      show_id: sourceRow.show_id,
      original_filename: sourceRow.original_filename || sourceRow.filename,
      mime_type: sourceRow.mime_type || "application/octet-stream",
      status: "failed",
      reason,
      detail: publicDiagnostic.message,
      diagnostics: [publicDiagnostic],
      original_byte_size: originalStat.size,
      compressed_byte_size: null,
      saved_bytes: 0,
    };
  }
}

function compressionSummary(items) {
  return {
    total: items.length,
    compressed: items.filter((item) => item.status === "compressed").length,
    skipped: items.filter((item) => item.status === "skipped").length,
    failed: items.filter((item) => item.status === "failed").length,
    saved_bytes: items.reduce((sum, item) => sum + (Number(item.saved_bytes) || 0), 0),
  };
}

async function selectMediaRowsForCompression({ showId = null, mediaId = null, excludeCompressed = false } = {}) {
  const conditions = ["1 = 1"];
  const values = [];

  if (showId) {
    values.push(showId);
    conditions.push(`mu.show_id = $${values.length}`);
  }

  if (mediaId) {
    values.push(mediaId);
    conditions.push(`mu.id = $${values.length}`);
  }

  if (excludeCompressed) {
    conditions.push("mu.compressed_from_media_upload_id is null");
    conditions.push("mu.compressed_at is null");
    conditions.push(`not exists (
      select 1
      from media_uploads compressed
      where compressed.compressed_from_media_upload_id = mu.id
    )`);
  }

  const result = await pool.query(
    `
      select
        id,
        venue_id,
        show_id,
        uploaded_by_user_id,
        filename,
        original_filename,
        storage_path,
        mime_type,
        byte_size,
        taken_at,
        uploaded_at,
        compressed_at,
        compressed_from_media_upload_id,
        is_public_approved,
        is_social_approved
      from media_uploads mu
      where ${conditions.join(" and ")}
      order by uploaded_at asc, id asc
    `,
    values
  );

  return result.rows;
}

async function missingCompressionToolsForRows(rows) {
  const requiredTools = new Map();
  if (rows.some((row) => isCompressibleImageMime(row.mime_type))) {
    requiredTools.set("image", mediaCompressionImageCommand);
  }
  if (rows.some((row) => isCompressibleVideoMime(row.mime_type))) {
    requiredTools.set("video_probe", mediaCompressionProbeCommand);
    requiredTools.set("video", mediaCompressionVideoCommand);
  }

  const diagnostics = [];
  for (const [kind, command] of requiredTools.entries()) {
    const diagnostic = await checkCompressionCommandAvailable(kind, command);
    if (diagnostic?.missing_command) diagnostics.push(diagnostic);
  }
  return diagnostics;
}

async function respondIfCompressionToolsMissing(res, rows) {
  const diagnostics = await missingCompressionToolsForRows(rows);
  if (diagnostics.length === 0) return false;

  return res.status(503).json({
    error: "compression_tool_missing",
    message: "A required media compression command is not installed on the server.",
    missing_tools: diagnostics.map((diagnostic) => path.basename(String(diagnostic.command || ""))).filter(Boolean),
    diagnostics: diagnostics.map(publicCompressionDiagnostic),
  });
}

async function compressMediaRows(rows) {
  const results = [];
  for (const row of rows) {
    results.push(await replaceMediaFileWithCompressedVersion(row));
  }

  return {
    results,
    summary: compressionSummary(results),
    media: results.map((item) => item.media).filter(Boolean),
  };
}

function createCompressionJobId() {
  const random = Math.round(Math.random() * 1e9);
  return `compress-${Date.now()}-${random}`;
}

function compressionJobShape(job) {
  return {
    id: job.id,
    status: job.status,
    total: job.total,
    completed: job.completed,
    media_ids: job.media_ids,
    current_media: job.current_media ?? null,
    queue_position: job.status === "queued" ? compressionJobQueue.indexOf(job.id) + 1 : null,
    started_at: job.started_at,
    running_at: job.running_at,
    finished_at: job.finished_at,
    summary: job.result?.summary ?? {
      total: job.total,
      compressed: 0,
      skipped: 0,
      failed: 0,
      saved_bytes: 0,
    },
    results: job.result?.results ?? [],
    media: job.result?.media ?? [],
    error: job.error ?? null,
  };
}

function logCompressionResult(result) {
  const details = {
    media_id: result.id,
    show_id: result.show_id,
    original_filename: result.original_filename,
    mime_type: result.mime_type,
    status: result.status,
    reason: result.reason ?? null,
    original_byte_size: result.original_byte_size ?? null,
    compressed_byte_size: result.compressed_byte_size ?? null,
    saved_bytes: result.saved_bytes ?? 0,
    diagnostics: result.diagnostics ?? [],
  };

  if (result.status === "compressed") {
    console.info(`[${new Date().toISOString()}] Media compression completed`, { compression: details });
    return;
  }

  logCompressionDiagnostic("Media compression did not create a new display file", details);
}

async function runCompressionJob(job) {
  const rows = job.rows ?? [];
  const results = [];
  job.status = "running";
  job.running_at = new Date().toISOString();
  logCompressionDiagnostic("Media compression job started", {
    job_id: job.id,
    total: job.total,
    media_ids: job.media_ids,
  });
  rows.forEach((row) => mediaCompressionStatuses.set(compressionSourceMediaId(row), "started"));

  try {
    for (const row of rows) {
      job.current_media = {
        id: compressionSourceMediaId(row),
        show_id: row.show_id,
        original_filename: row.original_filename || row.filename,
        mime_type: row.mime_type || "application/octet-stream",
        byte_size: row.byte_size == null ? null : Number(row.byte_size),
        started_at: new Date().toISOString(),
      };
      logCompressionDiagnostic("Media compression file started", {
        job_id: job.id,
        ...job.current_media,
      });
      const result = await replaceMediaFileWithCompressedVersion(row);
      const status = result.status === "failed" ? "failed" : "finished";
      mediaCompressionStatuses.set(compressionSourceMediaId(row), status);
      if (result.media) result.media.compression_status = status;
      results.push(result);
      logCompressionResult(result);
      job.completed = results.length;
      job.result = {
        results,
        summary: compressionSummary(results),
        media: results.map((item) => item.media).filter(Boolean),
      };
    }

    job.current_media = null;
    const summary = compressionSummary(results);
    job.status = summary.failed > 0 ? "failed" : "completed";
    job.error = summary.failed > 0 ? "one_or_more_media_compressions_failed" : null;
    job.result = {
      results,
      summary,
      media: results.map((item) => item.media).filter(Boolean),
    };
  } catch (err) {
    job.current_media = null;
    job.status = "failed";
    job.error = process.env.NODE_ENV === "production" ? "compression_failed" : err?.message || "compression_failed";
    for (const row of rows) {
      const mediaId = compressionSourceMediaId(row);
      if (mediaCompressionStatuses.get(mediaId) === "started" || mediaCompressionStatuses.get(mediaId) === "queued") {
        mediaCompressionStatuses.set(mediaId, "failed");
      }
    }
    job.result = {
      results,
      summary: compressionSummary(results),
      media: results.map((item) => item.media).filter(Boolean),
    };
  } finally {
    job.finished_at = new Date().toISOString();
    logCompressionDiagnostic("Media compression job finished", {
      job_id: job.id,
      status: job.status,
      completed: job.completed,
      total: job.total,
      summary: job.result?.summary ?? null,
      error: job.error ?? null,
    });
    delete job.rows;
    activeCompressionJobs -= 1;
    pumpCompressionQueue();
  }
}

function pumpCompressionQueue() {
  while (activeCompressionJobs < mediaCompressionConcurrency && compressionJobQueue.length > 0) {
    const jobId = compressionJobQueue.shift();
    const job = compressionJobs.get(jobId);
    if (!job || job.status !== "queued") continue;

    activeCompressionJobs += 1;
    void runCompressionJob(job);
  }
}

function pruneCompressionJobs() {
  const maxAgeMs = 24 * 60 * 60 * 1000;
  const now = Date.now();
  for (const [jobId, job] of compressionJobs.entries()) {
    const finishedAt = job.finished_at ? new Date(job.finished_at).getTime() : null;
    if (finishedAt && now - finishedAt > maxAgeMs) {
      compressionJobs.delete(jobId);
    }
  }
}

function isActiveCompressionStatus(status) {
  return status === "queued" || status === "started";
}

function compressionSourceMediaId(row) {
  return row.compressed_from_media_upload_id || row.id;
}

function startCompressionJob(rows, { force = false } = {}) {
  pruneCompressionJobs();
  const compressibleRows = rows.filter((row) => (
    shouldCompressMedia(row)
    && !isActiveCompressionStatus(mediaCompressionStatuses.get(compressionSourceMediaId(row)))
    && (force || !mediaCompressionStatuses.has(compressionSourceMediaId(row)) || mediaCompressionStatuses.get(compressionSourceMediaId(row)) !== "finished")
  ));
  const mediaIds = compressibleRows.map(compressionSourceMediaId);
  mediaIds.forEach((mediaId) => mediaCompressionStatuses.set(mediaId, "queued"));

  const job = {
    id: createCompressionJobId(),
    status: "queued",
    total: compressibleRows.length,
    completed: 0,
    media_ids: mediaIds,
    started_at: new Date().toISOString(),
    running_at: null,
    finished_at: null,
    result: null,
    error: null,
    current_media: null,
    rows: compressibleRows,
  };
  compressionJobs.set(job.id, job);
  compressionJobQueue.push(job.id);
  logCompressionDiagnostic("Media compression job queued", {
    job_id: job.id,
    total: job.total,
    media_ids: job.media_ids,
    queue_length: compressionJobQueue.length,
  });
  pumpCompressionQueue();

  return job;
}

async function cleanupStaleChunkUploads(now = Date.now()) {
  const deletedChunks = [];
  const entries = await fsp.readdir(chunkRoot, { withFileTypes: true }).catch((err) => {
    if (err?.code === "ENOENT") return [];
    throw err;
  });

  for (const entry of entries) {
    const chunkPath = path.join(chunkRoot, entry.name);
    const stat = await fsp.stat(chunkPath).catch(() => null);
    if (!stat || now - stat.mtimeMs < mediaCleanupChunkMaxAgeMs) continue;

    await fsp.rm(chunkPath, { recursive: true, force: true });
    deletedChunks.push({
      name: entry.name,
      type: entry.isDirectory() ? "directory" : "file",
    });
  }

  return deletedChunks;
}

export async function cleanupMediaUploads() {
  if (mediaCleanupPromise) return mediaCleanupPromise;

  mediaCleanupPromise = (async () => {
    const mediaResult = await pool.query(
      `
        select id, filename, original_filename, storage_path
        from media_uploads
        order by uploaded_at asc
      `
    );

    const referencedPaths = new Set();
    const deletedDbEntries = [];

    for (const media of mediaResult.rows) {
      const filePath = mediaFilePath(media);
      if (isPathInsideUploadRoot(filePath)) {
        referencedPaths.add(filePath);
      }

      const stat = await fsp.stat(filePath).catch((err) => {
        if (err?.code === "ENOENT") return null;
        throw err;
      });

      if (stat?.isFile()) continue;

      const deleteResult = await pool.query(
        `
          delete from media_uploads
          where id = $1
          returning id, filename, original_filename
        `,
        [media.id]
      );
      const deleted = deleteResult.rows[0];
      if (deleted) {
        deletedDbEntries.push({
          id: deleted.id,
          filename: deleted.filename,
          original_filename: deleted.original_filename || deleted.filename,
        });
      }
    }

    const rootEntries = await fsp.readdir(uploadRoot, { withFileTypes: true }).catch((err) => {
      if (err?.code === "ENOENT") return [];
      throw err;
    });
    const deletedFiles = [];

    const now = Date.now();
    for (const entry of rootEntries) {
      if (!entry.isFile()) continue;

      const filePath = path.resolve(path.join(uploadRoot, entry.name));
      if (!isPathInsideUploadRoot(filePath) || referencedPaths.has(filePath)) continue;
      const stat = await fsp.stat(filePath).catch(() => null);
      if (!stat || now - stat.mtimeMs < mediaCleanupOrphanFileMinAgeMs) continue;

      await removeFileIfPresent(filePath);
      deletedFiles.push({ filename: entry.name });
    }

    const deletedChunkUploads = await cleanupStaleChunkUploads();

    return {
      deleted_files: deletedFiles,
      deleted_db_entries: deletedDbEntries,
      deleted_chunk_uploads: deletedChunkUploads,
      counts: {
        deleted_files: deletedFiles.length,
        deleted_db_entries: deletedDbEntries.length,
        deleted_chunk_uploads: deletedChunkUploads.length,
      },
    };
  })();

  try {
    return await mediaCleanupPromise;
  } finally {
    mediaCleanupPromise = null;
  }
}

function msUntilNextCleanupRun(from = new Date()) {
  const next = new Date(from);
  next.setHours(mediaCleanupHour, 0, 0, 0);
  if (next <= from) next.setDate(next.getDate() + 1);
  return next.getTime() - from.getTime();
}

export function startMediaUploadCleanupSchedule() {
  if (process.env.MEDIA_UPLOAD_CLEANUP_ENABLED === "false" || mediaCleanupTimer) {
    return mediaCleanupTimer;
  }

  const runCleanup = async () => {
    try {
      const result = await cleanupMediaUploads();
      console.log("Media upload cleanup completed", result.counts);
    } catch (error) {
      logProcessError("Media upload cleanup failed", error);
    } finally {
      mediaCleanupTimer = setTimeout(runCleanup, msUntilNextCleanupRun());
      mediaCleanupTimer.unref?.();
    }
  };

  mediaCleanupTimer = setTimeout(runCleanup, msUntilNextCleanupRun());
  mediaCleanupTimer.unref?.();
  return mediaCleanupTimer;
}

async function insertMediaRow({ file, show, uploadedByUserId, takenAt }) {
  const stat = await fsp.stat(file.path).catch((err) => {
    if (err?.code === "ENOENT") return null;
    throw err;
  });
  if (!stat?.isFile() || stat.size < 1) {
    const error = new Error("empty_media_file");
    error.code = "EMPTY_MEDIA_FILE";
    error.statusCode = 400;
    throw error;
  }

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
        uploaded_at,
        compressed_at,
        compressed_from_media_upload_id,
        is_public_approved,
        is_social_approved
    `,
    [
      show.venue_id || null,
      show.id,
      uploadedByUserId || null,
      file.filename,
      safeOriginalName(file.originalname),
      file.path,
      file.mimetype || "application/octet-stream",
      stat.size,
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
        and (
          (
            ssi.starts_at is not null
            and ssi.ends_at is not null
            and $1::date between ssi.starts_at::date and ssi.ends_at::date
          )
          or coalesce(ssi.starts_at, ssi.ends_at)::date = $1::date
        )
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
        and (
          (
            ssi.starts_at is not null
            and ssi.ends_at is not null
            and $1::date between ssi.starts_at::date and ssi.ends_at::date
          )
          or coalesce(ssi.starts_at, ssi.ends_at)::date = $1::date
        )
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
        uploaded_at,
        compressed_at,
        compressed_from_media_upload_id,
        is_public_approved,
        is_social_approved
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
      if (!originalFilename) continue;

      const result = await pool.query(
        `
          select id, show_id, original_filename, byte_size, taken_at, uploaded_at
          from media_uploads
          where original_filename = $1
          order by uploaded_at desc
          limit 5
        `,
        [originalFilename]
      );

      if (result.rows.length > 0) {
        duplicates.push({
          index,
          filename: originalFilename,
          byte_size: Number.isFinite(Number(file?.byte_size)) ? Number(file.byte_size) : null,
          existing_media: result.rows.map((media) => ({
            id: media.id,
            show_id: media.show_id,
            original_filename: media.original_filename,
            byte_size: media.byte_size == null ? null : Number(media.byte_size),
            taken_at: media.taken_at,
            uploaded_at: media.uploaded_at,
          })),
        });
      }
    }

    return res.json({ duplicates });
  } catch (err) {
    logRequestError(req, err, "Checking auto-match media duplicates failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function cleanupShowMedia(req, res) {
  try {
    return res.json(await cleanupMediaUploads());
  } catch (err) {
    logRequestError(req, err, "Cleaning up show media failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function auditDuplicateShowMedia(req, res) {
  try {
    const result = await pool.query(
      `
        select
          id,
          show_id,
          filename,
          original_filename,
          storage_path,
          byte_size,
          uploaded_at
        from media_uploads
        order by uploaded_at asc, id asc
      `
    );

    const groups = new Map();
    for (const row of result.rows) {
      const key = duplicateMediaKey(row.original_filename || row.filename, row.byte_size);
      if (!key) continue;
      const group = groups.get(key) ?? [];
      group.push(row);
      groups.set(key, group);
    }

    const duplicateGroups = [...groups.values()].filter((group) => group.length > 1);
    const deletedRows = [];
    const deletedFiles = [];
    const retainedRows = [];

    for (const group of duplicateGroups) {
      const [canonical, ...duplicates] = group;
      const keepFilePaths = new Set([mediaFilePath(canonical)]);
      retainedRows.push({
        id: canonical.id,
        show_id: canonical.show_id,
        original_filename: canonical.original_filename || canonical.filename,
        byte_size: canonical.byte_size == null ? null : Number(canonical.byte_size),
      });

      for (const duplicate of duplicates) {
        await pool.query(
          `
            update event_pages
            set media_upload_ids = array_remove(media_upload_ids, $1::uuid)
            where $1::uuid = any(media_upload_ids)
          `,
          [duplicate.id]
        );

        const deleteResult = await pool.query(
          `
            delete from media_uploads
            where id = $1
            returning id, show_id, filename, original_filename, storage_path, byte_size
          `,
          [duplicate.id]
        );
        const deleted = deleteResult.rows[0];
        if (!deleted) continue;

        deletedRows.push({
          id: deleted.id,
          show_id: deleted.show_id,
          original_filename: deleted.original_filename || deleted.filename,
          byte_size: deleted.byte_size == null ? null : Number(deleted.byte_size),
        });

        if (await removeMediaRowFile(deleted, keepFilePaths)) {
          deletedFiles.push({
            id: deleted.id,
            filename: deleted.filename,
            original_filename: deleted.original_filename || deleted.filename,
          });
        }
      }
    }

    return res.json({
      duplicate_groups: duplicateGroups.length,
      retained_rows: retainedRows,
      deleted_rows: deletedRows,
      deleted_files: deletedFiles,
      counts: {
        duplicate_groups: duplicateGroups.length,
        deleted_rows: deletedRows.length,
        deleted_files: deletedFiles.length,
      },
    });
  } catch (err) {
    logRequestError(req, err, "Auditing duplicate show media failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function compressAllShowMedia(req, res) {
  try {
    const rows = await selectMediaRowsForCompression({ excludeCompressed: true });
    if (await respondIfCompressionToolsMissing(res, rows)) return;

    const job = startCompressionJob(rows);
    return res.status(202).json({ compression_job: compressionJobShape(job) });
  } catch (err) {
    logRequestError(req, err, "Compressing all show media failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function getShowMediaCompressionJob(req, res) {
  const jobId = cleanUploadId(req.params.jobId);
  if (!jobId) return res.status(400).json({ error: "invalid_job_id" });

  const job = compressionJobs.get(jobId);
  if (!job) return res.status(404).json({ error: "not_found" });

  return res.json({ compression_job: compressionJobShape(job) });
}

export async function compressShowMedia(req, res) {
  const showId = String(req.params.id || "");
  if (!uuidPattern.test(showId)) return res.status(400).json({ error: "invalid_show_id" });

  try {
    const show = await selectShowShell(showId);
    if (!show) return res.status(404).json({ error: "not_found" });

    const rows = await selectMediaRowsForCompression({ showId, excludeCompressed: true });
    if (await respondIfCompressionToolsMissing(res, rows)) return;

    const job = startCompressionJob(rows, { force: true });
    return res.status(202).json({ compression_job: compressionJobShape(job) });
  } catch (err) {
    logRequestError(req, err, "Compressing show media failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function compressSingleShowMedia(req, res) {
  const showId = String(req.params.id || "");
  const mediaId = String(req.params.mediaId || "");
  if (!uuidPattern.test(showId) || !uuidPattern.test(mediaId)) {
    return res.status(400).json({ error: "invalid_media_id" });
  }

  try {
    const rows = await selectMediaRowsForCompression({ showId, mediaId });
    if (rows.length === 0) return res.status(404).json({ error: "not_found" });
    if (await respondIfCompressionToolsMissing(res, rows)) return;

    const job = startCompressionJob(rows);
    return res.status(202).json({ compression_job: compressionJobShape(job) });
  } catch (err) {
    logRequestError(req, err, "Compressing single show media failed");
    return res.status(500).json({ error: "server_error" });
  }
}

async function processAutoMatchedFile({ file, captureDate, takenAt, uploadedByUserId, clientMetadata = {} }) {
  const media = [];
  const unmatched = [];
  const manualReview = [];
  const mediaTiming = await resolveMediaCreationTiming(file, clientMetadata);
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

function duplicateMediaKey(filename, byteSize) {
  const normalizedFilename = safeOriginalName(filename).toLowerCase();
  const normalizedSize = Number(byteSize);
  return normalizedFilename && Number.isFinite(normalizedSize)
    ? `${normalizedFilename}::${normalizedSize}`
    : null;
}

async function findExistingDuplicateMedia(originalFilename, byteSize) {
  const key = duplicateMediaKey(originalFilename, byteSize);
  if (!key) return [];

  const result = await pool.query(
    `
      select id, show_id, filename, original_filename, storage_path, byte_size, uploaded_at
      from media_uploads
      where lower(coalesce(original_filename, filename)) = lower($1)
        and byte_size = $2
      order by uploaded_at asc, id asc
      limit 5
    `,
    [safeOriginalName(originalFilename), Number(byteSize)]
  );

  return result.rows;
}

async function moveAutoMatchFolderFileToUploadRoot(entryName) {
  const originalFilename = safeOriginalName(entryName);
  const ext = path.extname(originalFilename).slice(0, 24);
  const storedName = `${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`;
  const sourcePath = path.resolve(path.join(autoMatchFolder, entryName));
  const targetPath = path.resolve(path.join(uploadRoot, storedName));
  const resolvedAutoMatchFolder = path.resolve(autoMatchFolder);

  if (!sourcePath.startsWith(`${resolvedAutoMatchFolder}${path.sep}`)) {
    throw new Error("Invalid auto-match folder path");
  }

  await fsp.rename(sourcePath, targetPath).catch(async (err) => {
    if (err?.code !== "EXDEV") throw err;
    await fsp.copyFile(sourcePath, targetPath);
    await fsp.unlink(sourcePath);
  });
  const stat = await fsp.stat(targetPath);

  return {
    filename: storedName,
    originalname: originalFilename,
    path: targetPath,
    mimetype: mimeTypeFromFilename(originalFilename),
    size: stat.size,
  };
}

async function countAutoMatchFolderMediaFiles() {
  const entries = await fsp.readdir(autoMatchFolder, { withFileTypes: true }).catch((err) => {
    if (err?.code === "ENOENT") return [];
    throw err;
  });

  return entries.filter((entry) => entry.isFile() && isSupportedMediaFilename(entry.name)).length;
}

async function removeMediaRowFile(row, keepFilePaths = new Set()) {
  const filePath = mediaFilePath(row);
  if (!isPathInsideUploadRoot(filePath) || keepFilePaths.has(filePath)) return false;

  await removeFileIfPresent(filePath);
  return true;
}

async function sendMediaFile(req, res, filePath) {
  const resolvedPath = path.resolve(filePath);
  const stat = await fsp.stat(resolvedPath).catch((err) => {
    if (err?.code === "ENOENT") return null;
    throw err;
  });
  if (!stat?.isFile()) return res.status(404).json({ error: "not_found" });

  res.setHeader("Cache-Control", "no-cache");
  return res.sendFile(resolvedPath, (err) => {
    if (!err) return;

    if (err?.status === 416 || err?.statusCode === 416 || err?.name === "RangeNotSatisfiableError") {
      if (res.headersSent) return res.end();
      res.setHeader("Content-Range", `bytes */${stat.size}`);
      return res.status(416).end();
    }

    if (res.headersSent) return;
    logRequestError(req, err, "Serving media file failed");
    return res.status(err?.statusCode || err?.status || 500).json({ error: "server_error" });
  });
}

export async function downloadShowMediaArchive(req, res) {
  const showId = String(req.params.id || "");
  if (!uuidPattern.test(showId)) return res.status(400).json({ error: "invalid_show_id" });

  try {
    const show = await selectShowShell(showId);
    if (!show) return res.status(404).json({ error: "not_found" });

    const result = await pool.query(
      `
        select id, filename, original_filename, storage_path, byte_size, uploaded_at, taken_at
        from media_uploads
        where show_id = $1
        order by coalesce(taken_at, uploaded_at) asc, uploaded_at asc, id asc
      `,
      [showId]
    );

    const rowsWithFiles = [];
    for (const row of result.rows) {
      const filePath = mediaFilePath(row);
      if (!isPathInsideUploadRoot(filePath)) continue;
      const stat = await fsp.stat(filePath).catch((err) => {
        if (err?.code === "ENOENT") return null;
        throw err;
      });
      if (!stat?.isFile()) continue;
      rowsWithFiles.push({ ...row, filePath, stat });
    }

    if (rowsWithFiles.length === 0) return res.status(404).json({ error: "no_media_files_found" });

    const archiveNames = uniqueArchiveNames(rowsWithFiles);
    const entries = [];
    for (const [index, row] of rowsWithFiles.entries()) {
      let crc32 = 0;
      await new Promise((resolve, reject) => {
        const stream = fs.createReadStream(row.filePath);
        stream.on("data", (chunk) => {
          crc32 = crc32Buffer(chunk, crc32);
        });
        stream.on("error", reject);
        stream.on("end", resolve);
      });
      entries.push({
        filename: archiveNames[index],
        filePath: row.filePath,
        size: row.stat.size,
        crc32,
        modifiedAt: row.taken_at || row.uploaded_at,
      });
    }

    let projectedOffset = 0;
    for (const entry of entries) {
      const headerLength = 30 + Buffer.byteLength(entry.filename);
      if (entry.size > 0xffffffff || projectedOffset + headerLength + entry.size > 0xffffffff) {
        return res.status(413).json({ error: "media_archive_too_large" });
      }
      projectedOffset += headerLength + entry.size;
    }

    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", `attachment; filename="${mediaArchiveFilename(showId)}"`);
    res.setHeader("Cache-Control", "no-cache");

    const centralDirectory = [];
    let offset = 0;

    for (const entry of entries) {
      const header = zipLocalFileHeader(entry);
      res.write(header);
      await pipeline(fs.createReadStream(entry.filePath), res, { end: false });
      centralDirectory.push(zipCentralDirectoryHeader({ ...entry, offset }));
      offset += header.length + entry.size;
    }

    const centralDirectoryOffset = offset;
    let centralDirectorySize = 0;
    for (const header of centralDirectory) {
      res.write(header);
      centralDirectorySize += header.length;
    }

    res.end(zipEndOfCentralDirectory({
      fileCount: entries.length,
      centralDirectorySize,
      centralDirectoryOffset,
    }));
  } catch (err) {
    logRequestError(req, err, "Downloading show media archive failed");
    if (res.headersSent) return res.end();
    return res.status(500).json({ error: "server_error" });
  }
}

export async function removeUncompressedShowMedia(req, res) {
  const showId = String(req.params.id || "");
  if (!uuidPattern.test(showId)) return res.status(400).json({ error: "invalid_show_id" });

  if (String(req.body?.confirmation || "") !== "REMOVE UNCOMPRESSED") {
    return res.status(400).json({ error: "confirmation_required" });
  }

  try {
    const show = await selectShowShell(showId);
    if (!show) return res.status(404).json({ error: "not_found" });

    const result = await pool.query(
      `
        select
          original.id,
          original.filename,
          original.original_filename,
          original.storage_path,
          original.mime_type,
          original.byte_size,
          compressed.id as compressed_media_upload_id,
          compressed.filename as compressed_filename,
          compressed.original_filename as compressed_original_filename,
          compressed.storage_path as compressed_storage_path,
          compressed.mime_type as compressed_mime_type,
          compressed.byte_size as compressed_byte_size
        from media_uploads original
        join media_uploads compressed
          on compressed.compressed_from_media_upload_id = original.id
         and compressed.show_id = original.show_id
        where original.show_id = $1
          and original.compressed_from_media_upload_id is null
        order by original.uploaded_at asc, original.id asc
      `,
      [showId]
    );

    const removed = [];

    for (const row of result.rows) {
      const compressedPath = mediaFilePath({
        ...row,
        filename: row.compressed_filename,
        storage_path: row.compressed_storage_path,
      });
      const keepFilePaths = new Set([compressedPath]);

      await removeMediaRowFile(row, keepFilePaths);
      await pool.query(
        `
          update event_pages
          set media_upload_ids = array_replace(media_upload_ids, $1::uuid, $2::uuid)
          where show_id = $3
            and $1::uuid = any(media_upload_ids)
        `,
        [row.compressed_media_upload_id, row.id, showId]
      );
      await pool.query(
        `
          insert into event_page_social_post_media (social_post_id, media_upload_id, sort_order)
          select social_post_id, $2::uuid, sort_order
          from event_page_social_post_media
          where media_upload_id = $1::uuid
          on conflict (social_post_id, media_upload_id) do update
            set sort_order = excluded.sort_order
        `,
        [row.compressed_media_upload_id, row.id]
      );
      await pool.query(
        `
          update media_uploads
          set filename = $2,
              storage_path = $3,
              mime_type = $4,
              byte_size = $5,
              compressed_at = coalesce(compressed_at, now()),
              compressed_from_media_upload_id = null
          where id = $1 and show_id = $6
        `,
        [
          row.id,
          row.compressed_filename,
          row.compressed_storage_path,
          row.compressed_mime_type || row.mime_type || "application/octet-stream",
          row.compressed_byte_size ?? row.byte_size,
          showId,
        ]
      );
      await pool.query(
        `delete from media_uploads where id = $1 and show_id = $2`,
        [row.compressed_media_upload_id, showId]
      );
      mediaCompressionStatuses.set(row.id, "finished");
      removed.push({
        id: row.id,
        original_filename: row.original_filename || row.filename,
        replacement_media_upload_id: row.id,
        removed_compressed_variant_id: row.compressed_media_upload_id,
      });
    }

    return res.json({
      removed,
      media: await listMediaRows(showId),
    });
  } catch (err) {
    logRequestError(req, err, "Removing uncompressed show media failed");
    return res.status(500).json({ error: "server_error" });
  }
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

export async function updateShowMediaPublicApproval(req, res) {
  const showId = String(req.params.id || "");
  const mediaId = String(req.params.mediaId || "");
  const isPublicApproved = req.body?.is_public_approved;
  if (!uuidPattern.test(showId) || !uuidPattern.test(mediaId)) {
    return res.status(400).json({ error: "invalid_id" });
  }
  if (typeof isPublicApproved !== "boolean") {
    return res.status(400).json({ error: "invalid_is_public_approved" });
  }

  try {
    const result = await pool.query(`
      update media_uploads
      set is_public_approved = $3
      where show_id = $1
        and id = $2
      returning id
    `, [showId, mediaId, isPublicApproved]);
    if (result.rowCount === 0) return res.status(404).json({ error: "not_found" });

    return res.json({ media: await listMediaRows(showId) });
  } catch (err) {
    logRequestError(req, err, "Updating media public approval failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function updateShowMediaSocialApproval(req, res) {
  const showId = String(req.params.id || "");
  const mediaId = String(req.params.mediaId || "");
  const isSocialApproved = req.body?.is_social_approved;
  if (!uuidPattern.test(showId) || !uuidPattern.test(mediaId)) return res.status(400).json({ error: "invalid_id" });
  if (typeof isSocialApproved !== "boolean") return res.status(400).json({ error: "invalid_is_social_approved" });

  try {
    const result = await pool.query(`
      update media_uploads
      set is_social_approved = $3
      where show_id = $1 and id = $2
      returning id
    `, [showId, mediaId, isSocialApproved]);
    if (result.rowCount === 0) return res.status(404).json({ error: "not_found" });
    return res.json({ media: await listMediaRows(showId) });
  } catch (err) {
    logRequestError(req, err, "Updating media social approval failed");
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
    if (err?.code === "EMPTY_MEDIA_FILE") {
      return res.status(400).json({
        error: "empty_media_file",
        message: "One uploaded media file was empty and could not be attached to the show.",
      });
    }
    logRequestError(req, err, "Uploading show media failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function uploadShowMediaChunk(req, res) {
  const showId = String(req.params.id || "");
  const uploadId = cleanUploadId(req.body?.upload_id);
  const chunkIndex = cleanPositiveInteger(req.body?.chunk_index);
  const totalChunks = cleanPositiveInteger(req.body?.total_chunks, 10000);
  const originalFilename = safeOriginalName(req.body?.original_filename);
  const mimeType = String(req.body?.mime_type || req.file?.mimetype || "application/octet-stream").slice(0, 255);
  const takenAt = cleanTimestamp(req.body?.taken_at);

  if (!uuidPattern.test(showId)) {
    await fsp.unlink(req.file?.path || "").catch(() => {});
    return res.status(400).json({ error: "invalid_show_id" });
  }

  if (!req.file || !uploadId || chunkIndex == null || !totalChunks || chunkIndex >= totalChunks) {
    await fsp.unlink(req.file?.path || "").catch(() => {});
    return res.status(400).json({ error: "invalid_chunk_upload" });
  }

  const chunkDir = path.join(chunkRoot, uploadId);
  const chunkPath = path.join(chunkDir, `${chunkIndex}.part`);

  try {
    const show = await selectShowShell(showId);
    if (!show) {
      await fsp.unlink(req.file.path).catch(() => {});
      return res.status(404).json({ error: "not_found" });
    }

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
    const media = await insertMediaRow({
      file: {
        filename: assembledName,
        originalname: originalFilename,
        path: assembledPath,
        mimetype: mimeType,
        size: stat.size,
      },
      show,
      uploadedByUserId: req.session?.user?.id,
      takenAt,
    });

    if (media.mime_type.startsWith("image/")) {
      await ensureEventPageDraftForShow(showId);
    }

    return res.status(201).json({ complete: true, media: [media] });
  } catch (err) {
    await fsp.unlink(req.file?.path || "").catch(() => {});
    await fsp.rm(chunkDir, { recursive: true, force: true }).catch(() => {});
    if (err?.code === "EMPTY_MEDIA_FILE") {
      return res.status(400).json({
        error: "empty_media_file",
        message: "The uploaded media file was empty and could not be attached to the show.",
      });
    }
    logRequestError(req, err, "Chunked show media upload failed");
    return res.status(500).json({
      error: "show_media_chunk_failed",
      message: "Could not upload the media file.",
      detail: process.env.NODE_ENV === "production" ? undefined : err?.message,
    });
  }
}

export async function autoMatchShowMedia(req, res) {
  try {
    const fileMetadataValues = parseJsonArray(req.body?.file_metadata);
    const result = { media: [], unmatched: [], manual_review: [] };
    console.info(`[${new Date().toISOString()}] Auto-match media request received`, {
      fileCount: req.files?.length ?? 0,
      totalBytes: (req.files ?? []).reduce((sum, file) => sum + (Number(file.size) || 0), 0),
      userId: req.session?.user?.id ?? null,
    });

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

    console.info(`[${new Date().toISOString()}] Auto-match media request completed`, {
      fileCount: req.files?.length ?? 0,
      matchedCount: result.media.length,
      unmatchedCount: result.unmatched.length,
      manualReviewCount: result.manual_review.length,
    });

    return res.status(201).json(result);
  } catch (err) {
    await removeUploadedFiles(req.files);
    if (err?.code === "EMPTY_MEDIA_FILE") {
      return res.status(400).json({
        error: "empty_media_file",
        message: "One uploaded media file was empty and could not be auto-matched.",
      });
    }
    logRequestError(req, err, "Auto-matching show media failed");
    return res.status(500).json({
      error: "auto_match_failed",
      message: "Could not auto-match media.",
      detail: process.env.NODE_ENV === "production" ? undefined : err?.message,
    });
  }
}

export async function autoMatchShowMediaFolder(req, res) {
  const result = { media: [], unmatched: [], manual_review: [] };
  const deleted = [];
  const skipped = [];
  const batchSize = cleanPositiveInteger(req.body?.batch_size, 25) || autoMatchFolderBatchSize;
  let processedCount = 0;

  try {
    const entries = await fsp.readdir(autoMatchFolder, { withFileTypes: true }).catch((err) => {
      if (err?.code === "ENOENT") return [];
      throw err;
    });

    console.info(`[${new Date().toISOString()}] Auto-match media folder request received`, {
      folder: autoMatchFolder,
      entryCount: entries.length,
      userId: req.session?.user?.id ?? null,
    });

    for (const entry of entries) {
      const sourcePath = path.resolve(path.join(autoMatchFolder, entry.name));

      if (!entry.isFile()) {
        skipped.push({ filename: entry.name, reason: "not_a_file" });
        continue;
      }

      if (!isSupportedMediaFilename(entry.name)) {
        await removeFileIfPresent(sourcePath);
        deleted.push({ filename: entry.name, reason: "unsupported_file_type" });
        continue;
      }

      if (processedCount >= batchSize) continue;

      const sourceStat = await fsp.stat(sourcePath).catch(() => null);
      const existingDuplicates = sourceStat?.isFile()
        ? await findExistingDuplicateMedia(entry.name, sourceStat.size)
        : [];
      if (existingDuplicates.length > 0) {
        await removeFileIfPresent(sourcePath);
        deleted.push({
          filename: entry.name,
          reason: "duplicate_existing_media",
          existing_media: existingDuplicates.map((media) => ({
            id: media.id,
            show_id: media.show_id,
            uploaded_at: media.uploaded_at,
          })),
        });
        processedCount += 1;
        continue;
      }

      const file = await moveAutoMatchFolderFileToUploadRoot(entry.name);
      processedCount += 1;
      appendAutoMatchResult(result, await processAutoMatchedFile({
        file,
        uploadedByUserId: req.session?.user?.id,
        captureDate: null,
        takenAt: null,
        clientMetadata: {
          file_name: file.originalname,
          file_size_bytes: file.size,
          file_type: file.mimetype,
          file_created_at: null,
          file_creation_time_available: false,
          file_relative_path: null,
          auto_match_source: "server_folder",
          auto_match_folder: autoMatchFolder,
        },
      }));
    }

    for (const showId of new Set(result.media.filter((item) => item.mime_type.startsWith("image/")).map((item) => item.show_id))) {
      await ensureEventPageDraftForShow(showId);
    }

    const remainingCount = await countAutoMatchFolderMediaFiles();

    console.info(`[${new Date().toISOString()}] Auto-match media folder request completed`, {
      folder: autoMatchFolder,
      batchSize,
      processedCount,
      remainingCount,
      matchedCount: result.media.length,
      unmatchedCount: result.unmatched.length,
      manualReviewCount: result.manual_review.length,
      deletedCount: deleted.length,
      skippedCount: skipped.length,
    });

    return res.status(201).json({
      ...result,
      folder: autoMatchFolder,
      processed_count: processedCount,
      remaining_count: remainingCount,
      has_more: remainingCount > 0,
      deleted,
      skipped,
    });
  } catch (err) {
    logRequestError(req, err, "Auto-matching show media folder failed");
    return res.status(500).json({
      error: "auto_match_folder_failed",
      message: "Could not auto-match the media folder.",
      detail: process.env.NODE_ENV === "production" ? undefined : err?.message,
    });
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
    console.info(`[${new Date().toISOString()}] Chunked auto-match media file assembled`, {
      uploadId,
      originalFilename,
      totalChunks,
      byteSize: stat.size,
      userId: req.session?.user?.id ?? null,
    });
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

    console.info(`[${new Date().toISOString()}] Chunked auto-match media file completed`, {
      uploadId,
      originalFilename,
      matchedCount: result.media.length,
      unmatchedCount: result.unmatched.length,
      manualReviewCount: result.manual_review.length,
    });

    return res.status(201).json({ complete: true, ...result });
  } catch (err) {
    await fsp.unlink(req.file?.path || "").catch(() => {});
    await fsp.rm(chunkDir, { recursive: true, force: true }).catch(() => {});
    logRequestError(req, err, "Chunked auto-match media upload failed");
    return res.status(500).json({
      error: "auto_match_failed",
      message: "Could not auto-match media.",
      detail: process.env.NODE_ENV === "production" ? undefined : err?.message,
    });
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

    res.setHeader("Content-Type", mimeTypeFromFilename(pendingUploadId));
    res.setHeader("Content-Disposition", `inline; filename="${pendingUploadId.replace(/"/g, "")}"`);
    return await sendMediaFile(req, res, filePath);
  } catch (err) {
    logRequestError(req, err, "Serving manual review show media failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function discardManualReviewShowMedia(req, res) {
  const pendingUploadId = cleanPendingFilename(req.params.pendingUploadId);
  if (!pendingUploadId) return res.status(400).json({ error: "invalid_pending_upload" });

  try {
    const filePath = path.resolve(path.join(uploadRoot, pendingUploadId));
    const resolvedUploadRoot = path.resolve(uploadRoot);
    if (!filePath.startsWith(`${resolvedUploadRoot}${path.sep}`)) {
      return res.status(400).json({ error: "invalid_pending_upload" });
    }

    await fsp.unlink(filePath).catch((err) => {
      if (err?.code !== "ENOENT") throw err;
    });

    return res.json({ discarded: { pending_upload_id: pendingUploadId } });
  } catch (err) {
    logRequestError(req, err, "Discarding manual review show media failed");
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
    return await sendMediaFile(req, res, filePath);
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
    // Detach generated variants first so deletion remains independent even on
    // databases that still have the legacy ON DELETE CASCADE constraint.
    await pool.query(
      `update media_uploads set compressed_from_media_upload_id = null where compressed_from_media_upload_id = $1 and show_id = $2`,
      [mediaId, showId]
    );

    const result = await pool.query(
      `
        delete from media_uploads
        where id = $1 and show_id = $2
        returning id, filename, original_filename, storage_path, compressed_from_media_upload_id
      `,
      [mediaId, showId]
    );
    const media = result.rows[0] ?? null;
    if (!media) return res.status(404).json({ error: "not_found" });

    if (media.compressed_from_media_upload_id) {
      await pool.query(
        `update media_uploads set compressed_at = null where id = $1 and show_id = $2`,
        [media.compressed_from_media_upload_id, showId]
      );
    }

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
