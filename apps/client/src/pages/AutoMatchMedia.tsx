import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, CheckCircle2, FileUp, FolderInput, Loader2, Maximize2, Trash2, Upload, X, XCircle } from "lucide-react";
import { useAuth } from "../AuthContext";
import { SavedToast } from "../components/SavedToast";

type UploadResult = {
  filename: string;
  capture_date: string | null;
  metadata?: Record<string, unknown>;
};

type ManualReviewCandidate = {
  show_id: string;
  show_title: string | null;
  venue_id: string | null;
  status: string | null;
  event_date: string | null;
  scheduled_starts_at: string | null;
  scheduled_ends_at: string | null;
  is_inside_work_window: boolean;
};

type ManualReviewResult = UploadResult & {
  taken_at: string | null;
  pending_upload_id?: string;
  mime_type?: string;
  byte_size?: number | null;
  preview_url?: string;
  show_id?: string;
  show_title?: string | null;
  reason: string;
  candidates?: ManualReviewCandidate[];
};

const maxFilesPerBatch = 25;
const configuredChunkMb = Number(import.meta.env.VITE_AUTO_MATCH_UPLOAD_CHUNK_MB);
const maxChunkMb = Number.isFinite(configuredChunkMb)
  ? Math.min(128, Math.max(1, configuredChunkMb))
  : 32;
const maxChunkBytes = maxChunkMb * 1024 * 1024;
const maxBytesPerBatch = maxChunkBytes;
const maxChunkUploadAttempts = 3;
const maxExifReadBytes = 2 * 1024 * 1024;
const maxResumeStorageBytes = 250 * 1024 * 1024;

type AutoMatchResponse = {
  media: unknown[];
  unmatched: UploadResult[];
  manualReview: ManualReviewResult[];
  processedCount?: number;
  deletedCount?: number;
  skippedCount?: number;
  remainingCount?: number;
  hasMore?: boolean;
  folder?: string;
};

type UploadPlanStatus = "pending" | "complete" | "duplicate";

type UploadFilePlan = {
  key: string;
  file: File;
  metadata: Record<string, unknown>;
  uploadId: string;
  uploadedChunks: number;
  status: UploadPlanStatus;
};

type ExistingDuplicateMedia = {
  id: string;
  show_id: string;
  original_filename: string;
  byte_size: number | null;
  taken_at: string | null;
  uploaded_at: string | null;
};

type DuplicateCheckResult = {
  index: number;
  filename: string;
  byte_size: number | null;
  existing_media: ExistingDuplicateMedia[];
};

type PossibleDuplicate = DuplicateCheckResult & UploadFilePlan & {
  key: string;
};

type ResultCategory = "matched" | "duplicates" | "unmatched" | "manualReview";

type ApiErrorData = {
  error?: string;
  message?: string;
  detail?: string;
  max_file_size_mb?: number;
};

type StoredUploadFileState = {
  key: string;
  uploadId: string;
  uploadedChunks: number;
  status: UploadPlanStatus;
  duplicate?: DuplicateCheckResult;
};

type ResumeSnapshot = {
  version: 1;
  savedAt: string;
  duplicatesChecked: boolean;
  uploadCompletedForSelection: boolean;
  matchedCount: number;
  unmatched: UploadResult[];
  manualReview: ManualReviewResult[];
  manualReviewSelections: Record<string, string>;
  fileStates: StoredUploadFileState[];
};

type StoredResumeFileRecord = {
  key: string;
  file: File;
  metadata: Record<string, unknown>;
};

const resumeStorageKey = "wsl:auto-match-media:resume:v1";
const resumeDbName = "wsl-auto-match-media";
const resumeFileStoreName = "files";

function uploadPlanKey(file: File, index: number) {
  return `${index}:${file.name}:${file.size}:${file.lastModified}:${file.type || "application/octet-stream"}`;
}

function planPartCount(plan: UploadFilePlan) {
  return uploadPartCountForFile(plan.file);
}

function completedPartCount(plan: UploadFilePlan) {
  if (plan.status === "complete" || plan.status === "duplicate") return planPartCount(plan);
  return Math.min(plan.uploadedChunks, planPartCount(plan));
}

function openResumeDb() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB is not available in this browser."));
      return;
    }

    const request = indexedDB.open(resumeDbName, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(resumeFileStoreName)) {
        db.createObjectStore(resumeFileStoreName, { keyPath: "key" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open upload resume storage."));
  });
}

async function withResumeFileStore<T>(mode: IDBTransactionMode, callback: (store: IDBObjectStore) => IDBRequest<T> | void) {
  const db = await openResumeDb();

  return new Promise<T>((resolve, reject) => {
    const transaction = db.transaction(resumeFileStoreName, mode);
    const store = transaction.objectStore(resumeFileStoreName);
    const request = callback(store);
    let result: T;

    if (request) {
      request.onsuccess = () => {
        result = request.result;
      };
      request.onerror = () => reject(request.error ?? new Error("Upload resume storage failed."));
    }

    transaction.oncomplete = () => {
      db.close();
      resolve(result);
    };
    transaction.onerror = () => {
      db.close();
      reject(transaction.error ?? new Error("Upload resume storage failed."));
    };
  });
}

async function clearResumeFiles() {
  await withResumeFileStore("readwrite", (store) => {
    store.clear();
  });
}

async function loadResumeFiles() {
  return await withResumeFileStore<StoredResumeFileRecord[]>("readonly", (store) => store.getAll());
}

async function replaceResumeFiles(plans: UploadFilePlan[]) {
  await withResumeFileStore("readwrite", (store) => {
    store.clear();
    plans.forEach((plan) => {
      store.put({
        key: plan.key,
        file: plan.file,
        metadata: plan.metadata,
      } satisfies StoredResumeFileRecord);
    });
  });
}

function loadResumeSnapshot() {
  try {
    const raw = localStorage.getItem(resumeStorageKey);
    if (!raw) return null;
    const snapshot = JSON.parse(raw) as ResumeSnapshot;
    return snapshot?.version === 1 && Array.isArray(snapshot.fileStates) ? snapshot : null;
  } catch {
    return null;
  }
}

function saveResumeSnapshot(snapshot: ResumeSnapshot) {
  localStorage.setItem(resumeStorageKey, JSON.stringify(snapshot));
}

function clearResumeSnapshot() {
  localStorage.removeItem(resumeStorageKey);
}

function pad2(value: number) {
  return String(value).padStart(2, "0");
}

function localDateFromDate(date: Date) {
  if (Number.isNaN(date.getTime())) return "";

  return [
    date.getFullYear(),
    pad2(date.getMonth() + 1),
    pad2(date.getDate()),
  ].join("-");
}

function parseExifDateTime(value: unknown) {
  const text = String(value || "").trim();
  const match = /^(\d{4})[:\-](\d{2})[:\-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:([+-]\d{2}:?\d{2}|Z))?/.exec(text);
  if (!match) return null;

  const [, year, month, day, hour, minute, second, timezone] = match;
  const offset = timezone && timezone !== "Z" ? `${timezone.slice(0, 3)}:${timezone.slice(-2)}` : timezone || "";
  const date = offset
    ? new Date(`${year}-${month}-${day}T${hour}:${minute}:${second}${offset}`)
    : new Date(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second));

  if (
    Number.isNaN(date.getTime())
    || (!offset && (
      date.getFullYear() !== Number(year)
      || date.getMonth() !== Number(month) - 1
      || date.getDate() !== Number(day)
    ))
  ) {
    return null;
  }

  return date;
}

const preferredExifDateFields = [
  "date_time_original",
  "subsec_date_time_original",
  "date_time_digitized",
  "create_date",
  "creation_date",
  "media_create_date",
  "track_create_date",
  "image_created_at",
  "image_modified_at",
  "modify_date",
];

function exifDateTimeFromMetadata(metadata: Record<string, unknown> | null) {
  if (!metadata) return null;

  for (const field of preferredExifDateFields) {
    const parsed = parseExifDateTime(metadata[field]);
    if (parsed) return { date: parsed, source: field };
  }

  for (const [field, value] of Object.entries(metadata)) {
    if (!/(date|time|created|modified)/i.test(field)) continue;
    const parsed = parseExifDateTime(value);
    if (parsed) return { date: parsed, source: field };
  }

  return null;
}

function parseFilenameDateTime(filename: string) {
  const basename = filename.replace(/\.[^.]+$/, "");
  const patterns = [
    /(?:^|[^\d])(\d{4})[-_. ]?(\d{2})[-_. ]?(\d{2})[-_ .T]?(\d{2})[-_. ]?(\d{2})[-_. ]?(\d{2})(?:[^\d]|$)/,
    /(?:^|[^\d])(\d{4})[-_. ](\d{2})[-_. ](\d{2})(?:[^\d]|$)/,
    /(?:^|[^\d])(\d{2})[-_. ](\d{2})[-_. ](\d{4})[-_ .T]?(\d{1,2})?[-_. ]?(\d{2})?[-_. ]?(\d{2})?\s*(AM|PM)?(?:[^\d]|$)/i,
  ];

  for (const [index, pattern] of patterns.entries()) {
    const match = pattern.exec(basename);
    if (!match) continue;

    let year = Number(match[1]);
    let month = Number(match[2]);
    let day = Number(match[3]);
    let hour = Number(match[4] || 0);
    const minute = Number(match[5] || 0);
    const second = Number(match[6] || 0);

    if (index === 2) {
      month = Number(match[1]);
      day = Number(match[2]);
      year = Number(match[3]);
      const ampm = String(match[7] || "").toUpperCase();
      if (ampm === "PM" && hour < 12) hour += 12;
      if (ampm === "AM" && hour === 12) hour = 0;
    }

    const date = new Date(year, month - 1, day, hour, minute, second);
    if (
      !Number.isNaN(date.getTime())
      && date.getFullYear() === year
      && date.getMonth() === month - 1
      && date.getDate() === day
    ) {
      return date;
    }
  }

  return null;
}

const exifTagNames: Record<number, string> = {
  0x010f: "camera_make",
  0x0110: "camera_model",
  0x0112: "orientation",
  0x0131: "software",
  0x0132: "image_modified_at",
  0x8298: "copyright",
  0x829a: "exposure_time",
  0x829d: "f_number",
  0x8827: "iso_speed",
  0x9000: "exif_version",
  0x9003: "date_time_original",
  0x9004: "date_time_digitized",
  0x9011: "offset_time_original",
  0x9012: "offset_time_digitized",
  0x920a: "focal_length",
  0xa002: "pixel_x_dimension",
  0xa003: "pixel_y_dimension",
};

const gpsTagNames: Record<number, string> = {
  0x0001: "gps_latitude_ref",
  0x0002: "gps_latitude",
  0x0003: "gps_longitude_ref",
  0x0004: "gps_longitude",
  0x0005: "gps_altitude_ref",
  0x0006: "gps_altitude",
  0x001d: "gps_date_stamp",
};

const exifFormatBytes: Record<number, number> = {
  1: 1,
  2: 1,
  3: 2,
  4: 4,
  5: 8,
  7: 1,
  9: 4,
  10: 8,
};

function rationalToNumber(numerator: number, denominator: number) {
  return denominator === 0 ? null : numerator / denominator;
}

function gpsCoordinateToDecimal(value: unknown, ref: unknown) {
  if (!Array.isArray(value) || value.length < 3) return null;
  const [degrees, minutes, seconds] = value.map(Number);
  if ([degrees, minutes, seconds].some((item) => Number.isNaN(item))) return null;
  const direction = String(ref || "").toUpperCase();
  const sign = direction === "S" || direction === "W" ? -1 : 1;
  return sign * (degrees + minutes / 60 + seconds / 3600);
}

function readExifValue(view: DataView, tiffStart: number, littleEndian: boolean, format: number, count: number, valueOffset: number) {
  const bytesPerValue = exifFormatBytes[format];
  if (!bytesPerValue) return null;

  const totalBytes = bytesPerValue * count;
  const inlineOffset = valueOffset;
  const offset = totalBytes <= 4 ? inlineOffset : tiffStart + view.getUint32(valueOffset, littleEndian);
  if (offset < 0 || offset + totalBytes > view.byteLength) return null;

  if (format === 2) {
    let text = "";
    for (let index = 0; index < count; index += 1) {
      const charCode = view.getUint8(offset + index);
      if (charCode === 0) break;
      text += String.fromCharCode(charCode);
    }
    return text;
  }

  const values: unknown[] = [];
  for (let index = 0; index < count; index += 1) {
    const cursor = offset + index * bytesPerValue;
    if (format === 1 || format === 7) values.push(view.getUint8(cursor));
    if (format === 3) values.push(view.getUint16(cursor, littleEndian));
    if (format === 4) values.push(view.getUint32(cursor, littleEndian));
    if (format === 5) values.push(rationalToNumber(view.getUint32(cursor, littleEndian), view.getUint32(cursor + 4, littleEndian)));
    if (format === 9) values.push(view.getInt32(cursor, littleEndian));
    if (format === 10) values.push(rationalToNumber(view.getInt32(cursor, littleEndian), view.getInt32(cursor + 4, littleEndian)));
  }

  return count === 1 ? values[0] : values;
}

function readExifIfd(view: DataView, tiffStart: number, ifdOffset: number, littleEndian: boolean, tagNames: Record<number, string>) {
  const entries: Record<string, unknown> = {};
  const absoluteOffset = tiffStart + ifdOffset;
  if (absoluteOffset < 0 || absoluteOffset + 2 > view.byteLength) return entries;

  const entryCount = view.getUint16(absoluteOffset, littleEndian);
  for (let index = 0; index < entryCount; index += 1) {
    const entryOffset = absoluteOffset + 2 + index * 12;
    if (entryOffset + 12 > view.byteLength) break;

    const tag = view.getUint16(entryOffset, littleEndian);
    const name = tagNames[tag];
    if (!name) continue;

    const format = view.getUint16(entryOffset + 2, littleEndian);
    const count = view.getUint32(entryOffset + 4, littleEndian);
    entries[name] = readExifValue(view, tiffStart, littleEndian, format, count, entryOffset + 8);
  }

  return entries;
}

function readExifPointer(view: DataView, tiffStart: number, ifdOffset: number, littleEndian: boolean, pointerTag: number) {
  const absoluteOffset = tiffStart + ifdOffset;
  if (absoluteOffset < 0 || absoluteOffset + 2 > view.byteLength) return null;

  const entryCount = view.getUint16(absoluteOffset, littleEndian);
  for (let index = 0; index < entryCount; index += 1) {
    const entryOffset = absoluteOffset + 2 + index * 12;
    if (entryOffset + 12 > view.byteLength) break;
    if (view.getUint16(entryOffset, littleEndian) === pointerTag) {
      return view.getUint32(entryOffset + 8, littleEndian);
    }
  }

  return null;
}

function parseExifFromArrayBuffer(buffer: ArrayBuffer) {
  const view = new DataView(buffer);
  if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return null;

  let offset = 2;
  while (offset + 4 <= view.byteLength) {
    if (view.getUint8(offset) !== 0xff) break;
    const marker = view.getUint8(offset + 1);
    const segmentLength = view.getUint16(offset + 2);
    const segmentStart = offset + 4;

    if (marker === 0xe1 && segmentStart + 6 <= view.byteLength) {
      const header = Array.from({ length: 6 }, (_, index) => view.getUint8(segmentStart + index));
      const isExif = header[0] === 0x45 && header[1] === 0x78 && header[2] === 0x69 && header[3] === 0x66 && header[4] === 0 && header[5] === 0;
      if (isExif) {
        const tiffStart = segmentStart + 6;
        const endian = view.getUint16(tiffStart);
        const littleEndian = endian === 0x4949;
        if (!littleEndian && endian !== 0x4d4d) return null;
        if (view.getUint16(tiffStart + 2, littleEndian) !== 42) return null;

        const firstIfdOffset = view.getUint32(tiffStart + 4, littleEndian);
        const metadata = readExifIfd(view, tiffStart, firstIfdOffset, littleEndian, exifTagNames);
        const exifIfdOffset = readExifPointer(view, tiffStart, firstIfdOffset, littleEndian, 0x8769);
        const gpsIfdOffset = readExifPointer(view, tiffStart, firstIfdOffset, littleEndian, 0x8825);
        if (exifIfdOffset) Object.assign(metadata, readExifIfd(view, tiffStart, exifIfdOffset, littleEndian, exifTagNames));
        if (gpsIfdOffset) {
          const gpsMetadata = readExifIfd(view, tiffStart, gpsIfdOffset, littleEndian, gpsTagNames);
          Object.assign(metadata, gpsMetadata);
          const latitude = gpsCoordinateToDecimal(gpsMetadata.gps_latitude, gpsMetadata.gps_latitude_ref);
          const longitude = gpsCoordinateToDecimal(gpsMetadata.gps_longitude, gpsMetadata.gps_longitude_ref);
          if (latitude != null) metadata.gps_latitude_decimal = latitude;
          if (longitude != null) metadata.gps_longitude_decimal = longitude;
        }

        return Object.keys(metadata).length ? metadata : null;
      }
    }

    offset += 2 + segmentLength;
  }

  return null;
}

async function exifMetadataFromFile(file: File) {
  const name = file.name.toLowerCase();
  const isJpeg = file.type === "image/jpeg" || file.type === "image/jpg" || name.endsWith(".jpg") || name.endsWith(".jpeg");
  if (!isJpeg) return null;

  try {
    return parseExifFromArrayBuffer(await file.slice(0, maxExifReadBytes).arrayBuffer());
  } catch {
    return null;
  }
}

async function metadataFromFile(file: File) {
  const relativePath = (file as File & { webkitRelativePath?: string }).webkitRelativePath || "";
  const exifMetadata = await exifMetadataFromFile(file);
  const exifDate = exifDateTimeFromMetadata(exifMetadata);
  const filenameDate = exifDate ? null : parseFilenameDateTime(file.name);
  const matchDateTime = exifDate?.date || filenameDate;
  const matchDate = matchDateTime ? localDateFromDate(matchDateTime) : "";
  const matchTimestamp = matchDateTime ? matchDateTime.toISOString() : "";

  return {
    file_name: file.name,
    file_size_bytes: file.size,
    file_type: file.type || "application/octet-stream",
    file_created_at: null,
    file_creation_time_available: false,
    file_relative_path: relativePath || null,
    exif_metadata: exifMetadata,
    exif_metadata_available: Boolean(exifMetadata),
    filename_datetime: filenameDate ? filenameDate.toISOString() : null,
    filename_datetime_available: Boolean(filenameDate),
    media_match_date: matchDate || null,
    media_match_timestamp: matchTimestamp || null,
    media_match_datetime_source: exifDate ? `exif_${exifDate.source}` : filenameDate ? "filename" : "manual_review_required_no_reliable_media_datetime",
  };
}

function matchTimestampFromMetadata(metadata: Record<string, unknown>) {
  return typeof metadata.media_match_timestamp === "string" ? metadata.media_match_timestamp : "";
}

function uploadPartCountForFile(file: File) {
  return file.size <= maxBytesPerBatch ? 1 : Math.ceil(file.size / maxChunkBytes);
}

function formatFileSize(value: number) {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  if (value < 1024 * 1024 * 1024) return `${(value / 1024 / 1024).toFixed(1)} MB`;
  return `${(value / 1024 / 1024 / 1024).toFixed(1)} GB`;
}

function chunkUploadPlans(plans: UploadFilePlan[]) {
  const chunks: UploadFilePlan[][] = [];

  for (const plan of plans) {
    const current = chunks[chunks.length - 1] ?? [];
    const currentSize = current.reduce((sum, item) => sum + item.file.size, 0);

    if (
      current.length > 0
      && (current.length >= maxFilesPerBatch || currentSize + plan.file.size > maxBytesPerBatch)
    ) {
      chunks.push([plan]);
    } else if (current.length > 0) {
      current.push(plan);
    } else {
      chunks.push([plan]);
    }
  }

  return chunks;
}

function emptyAutoMatchResponse(): AutoMatchResponse {
  return { media: [], unmatched: [], manualReview: [] };
}

function normalizeAutoMatchResponse(data: Record<string, unknown>): AutoMatchResponse {
  return {
    media: Array.isArray(data.media) ? data.media : [],
    unmatched: Array.isArray(data.unmatched) ? data.unmatched as UploadResult[] : [],
    manualReview: Array.isArray(data.manual_review) ? data.manual_review as ManualReviewResult[] : [],
    processedCount: Number.isFinite(Number(data.processed_count)) ? Number(data.processed_count) : undefined,
    deletedCount: Array.isArray(data.deleted) ? data.deleted.length : undefined,
    skippedCount: Array.isArray(data.skipped) ? data.skipped.length : undefined,
    remainingCount: Number.isFinite(Number(data.remaining_count)) ? Number(data.remaining_count) : undefined,
    hasMore: Boolean(data.has_more),
    folder: typeof data.folder === "string" ? data.folder : undefined,
  };
}

function formatDateTime(value: string | null | undefined) {
  if (!value) return "None";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString();
}

function formatMetadataLabel(key: string) {
  return key
    .replace(/_/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatMetadataValue(key: string, value: unknown) {
  if (value == null || value === "") return "None";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") {
    return key.toLowerCase().includes("byte") ? `${value} (${formatFileSize(value)})` : String(value);
  }
  if (typeof value === "string") {
    return key.endsWith("_at") ? formatDateTime(value) : value;
  }
  return JSON.stringify(value);
}

function unmatchedMetadataEntries(item: UploadResult) {
  const metadataEntries = Object.entries(item.metadata ?? {}).map(([key, value]) => [
    formatMetadataLabel(key),
    formatMetadataValue(key, value),
  ]);

  return metadataEntries.length > 0 ? metadataEntries : [
    ["Filename", item.filename],
    ["Match date", item.capture_date || "None"],
  ];
}

function manualReviewKey(item: ManualReviewResult, index: number) {
  return item.pending_upload_id || `${item.filename}-${index}`;
}

function formatCandidateLabel(candidate: ManualReviewCandidate) {
  const start = formatDateTime(candidate.scheduled_starts_at);
  const end = formatDateTime(candidate.scheduled_ends_at);
  const time = start === "None" && end === "None" ? "No scheduled time" : `${start} - ${end}`;
  return `${candidate.show_title || "Untitled show"} (${time})`;
}

function manualReviewMimeType(item: ManualReviewResult) {
  return String(item.mime_type || item.metadata?.upload_mime_type || "");
}

function isManualReviewImage(item: ManualReviewResult) {
  return manualReviewMimeType(item).startsWith("image/");
}

function isManualReviewVideo(item: ManualReviewResult) {
  return manualReviewMimeType(item).startsWith("video/");
}

function resultCategoryTitle(category: ResultCategory) {
  if (category === "matched") return "Matched";
  if (category === "duplicates") return "Possible duplicate";
  if (category === "unmatched") return "Unmatched";
  return "Requires action";
}

function uploadIdForFile() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
}

function wait(ms: number) {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

function apiErrorMessage(data: ApiErrorData, fallback: string) {
  if (data.message) return data.detail ? `${data.message} ${data.detail}` : data.message;

  if (data.error === "request_aborted") {
    return "The upload connection was interrupted before that chunk finished. This is common on mobile networks; the app will retry chunks automatically, but try again on a stronger connection if it keeps happening.";
  }

  if (data.error === "file_too_large") {
    const maxSize = typeof data.max_file_size_mb === "number" ? ` ${data.max_file_size_mb} MB` : "";
    return `One upload part is larger than the server limit${maxSize}. Try a smaller file or smaller upload chunks.`;
  }

  if (data.error === "too_many_files") {
    return "Too many files were sent in one request. Try selecting fewer files at once.";
  }

  if (data.error === "pending_upload_not_found") {
    return "That pending upload is no longer available. Upload the file again, then choose the show.";
  }

  if (data.error === "show_not_found") {
    return "The selected show could not be found. Refresh the page and choose a current show.";
  }

  if (data.error === "auto_match_failed") {
    return data.detail ? `Could not auto-match media: ${data.detail}` : "Could not auto-match media. Check the server logs for the failed upload.";
  }

  if (data.error === "auto_match_folder_failed") {
    return data.detail ? `Could not auto-match folder: ${data.detail}` : "Could not auto-match folder. Check the server logs for the folder path.";
  }

  return data.error ? `${fallback}: ${data.error}` : fallback;
}

async function readApiResponse(res: Response) {
  const text = await res.text().catch(() => "");

  if (!text) return {};

  try {
    return JSON.parse(text);
  } catch {
    return { message: text.slice(0, 500) };
  }
}

function apiStatusErrorMessage(res: Response, data: ApiErrorData, fallback: string) {
  const message = apiErrorMessage(data, fallback);
  return `${message} (HTTP ${res.status})`;
}

function fetchErrorMessage(err: unknown, fallback: string) {
  if (err instanceof TypeError) {
    return `${fallback}. The browser could not reach the API server. Make sure the server is running, then retry.`;
  }

  const message = err instanceof Error ? err.message : "";
  if (/failed to fetch|networkerror|load failed/i.test(message)) {
    return `${fallback}. The browser lost contact with the API server. Make sure the server is running, then retry.`;
  }

  return message || fallback;
}

async function checkDuplicateFiles(plans: UploadFilePlan[]) {
  const res = await fetch("/api/shows/media/auto-match/check-duplicates", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      files: plans.map(({ file, metadata }) => ({
        filename: file.name,
        byte_size: file.size,
        taken_at: matchTimestampFromMetadata(metadata),
      })),
    }),
  }).catch((err) => {
    throw new Error(fetchErrorMessage(err, "Could not check for duplicate media"));
  });
  const data = await readApiResponse(res);

  if (!res.ok) {
    throw new Error(apiStatusErrorMessage(res, data, "Could not check for duplicate media"));
  }

  return Array.isArray(data.duplicates)
    ? data.duplicates.filter((item: DuplicateCheckResult) => Number.isInteger(item.index)) as DuplicateCheckResult[]
    : [];
}

async function postAutoMatchChunk(body: FormData) {
  let lastError: unknown = null;

  for (let attempt = 1; attempt <= maxChunkUploadAttempts; attempt += 1) {
    try {
      const res = await fetch("/api/shows/media/auto-match/chunk", {
        method: "POST",
        credentials: "include",
        body,
      });
      const data = await readApiResponse(res);

      if (res.status === 499 && attempt < maxChunkUploadAttempts) {
        lastError = new Error(apiErrorMessage(data, "Chunk upload was interrupted"));
        await wait(750 * attempt);
        continue;
      }

      return { res, data };
    } catch (err) {
      lastError = err;
      if (attempt >= maxChunkUploadAttempts) break;
      await wait(750 * attempt);
    }
  }

  throw lastError instanceof Error
    ? new Error(fetchErrorMessage(lastError, "The upload connection was interrupted"))
    : new Error("The upload connection was interrupted. Try again on a stronger connection.");
}

export default function AutoMatchMediaPage() {
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragActiveRef = useRef(false);
  const uploadingRef = useRef(false);
  const [plans, setPlans] = useState<UploadFilePlan[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const [preparingFiles, setPreparingFiles] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [folderMatching, setFolderMatching] = useState(false);
  const [duplicateAuditing, setDuplicateAuditing] = useState(false);
  const [resumeLoaded, setResumeLoaded] = useState(false);
  const [duplicatesChecked, setDuplicatesChecked] = useState(false);
  const [uploadCompletedForSelection, setUploadCompletedForSelection] = useState(false);
  const [matchedCount, setMatchedCount] = useState(0);
  const [unmatched, setUnmatched] = useState<UploadResult[]>([]);
  const [manualReview, setManualReview] = useState<ManualReviewResult[]>([]);
  const [possibleDuplicates, setPossibleDuplicates] = useState<PossibleDuplicate[]>([]);
  const [manualReviewSelections, setManualReviewSelections] = useState<Record<string, string>>({});
  const [manualReviewResolving, setManualReviewResolving] = useState(false);
  const [manualReviewUploading, setManualReviewUploading] = useState<Record<string, boolean>>({});
  const [manualReviewClearing, setManualReviewClearing] = useState(false);
  const [manualReviewDiscarding, setManualReviewDiscarding] = useState<Record<string, boolean>>({});
  const [duplicateUploading, setDuplicateUploading] = useState(false);
  const [expandedCategory, setExpandedCategory] = useState<ResultCategory | null>(null);
  const [clearingUploadArea, setClearingUploadArea] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && !user) navigate("/login", { replace: true });
  }, [authLoading, navigate, user]);

  useEffect(() => {
    uploadingRef.current = uploading;
  }, [uploading]);

  useEffect(() => {
    let cancelled = false;

    async function restoreResumeSession() {
      const snapshot = loadResumeSnapshot();
      if (!snapshot) {
        setResumeLoaded(true);
        return;
      }

      try {
        const storedFiles = await loadResumeFiles();
        if (cancelled) return;

        const filesByKey = new Map(storedFiles.map((record) => [record.key, record]));
        const restoredPlans = snapshot.fileStates
          .map((state) => {
            const record = filesByKey.get(state.key);
            if (!record) return null;

            return {
              key: state.key,
              file: record.file,
              metadata: record.metadata,
              uploadId: state.uploadId || uploadIdForFile(),
              uploadedChunks: Number.isFinite(state.uploadedChunks) ? state.uploadedChunks : 0,
              status: state.status || "pending",
            } satisfies UploadFilePlan;
          })
          .filter((plan): plan is UploadFilePlan => Boolean(plan));

        if (restoredPlans.length === 0) {
          clearResumeSnapshot();
          await clearResumeFiles().catch(() => {});
          setResumeLoaded(true);
          return;
        }

        const plansByKey = new Map(restoredPlans.map((plan) => [plan.key, plan]));
        const restoredDuplicates = snapshot.fileStates
          .filter((state) => state.status === "duplicate" && state.duplicate)
          .map((state) => {
            const plan = plansByKey.get(state.key);
            return plan && state.duplicate
              ? { ...state.duplicate, ...plan, key: state.key }
              : null;
          })
          .filter((item): item is PossibleDuplicate => Boolean(item));

        setPlans(restoredPlans);
        setDuplicatesChecked(Boolean(snapshot.duplicatesChecked));
        setUploadCompletedForSelection(Boolean(snapshot.uploadCompletedForSelection));
        setMatchedCount(Number.isFinite(snapshot.matchedCount) ? snapshot.matchedCount : 0);
        setUnmatched(Array.isArray(snapshot.unmatched) ? snapshot.unmatched : []);
        setManualReview(Array.isArray(snapshot.manualReview) ? snapshot.manualReview : []);
        setPossibleDuplicates(restoredDuplicates);
        setManualReviewSelections(snapshot.manualReviewSelections ?? {});
      } catch {
        setError("Could not restore the previous upload session. Choose the files again to start fresh.");
      } finally {
        if (!cancelled) setResumeLoaded(true);
      }
    }

    void restoreResumeSession();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!resumeLoaded) return;

    if (plans.length === 0) {
      clearResumeSnapshot();
      void clearResumeFiles().catch(() => {});
      return;
    }

    const duplicateByKey = new Map(possibleDuplicates.map((item) => [item.key, item]));
    saveResumeSnapshot({
      version: 1,
      savedAt: new Date().toISOString(),
      duplicatesChecked,
      uploadCompletedForSelection,
      matchedCount,
      unmatched,
      manualReview,
      manualReviewSelections,
      fileStates: plans.map((plan) => {
        const duplicate = duplicateByKey.get(plan.key);
        return {
          key: plan.key,
          uploadId: plan.uploadId,
          uploadedChunks: plan.uploadedChunks,
          status: plan.status,
          duplicate: duplicate
            ? {
              index: duplicate.index,
              filename: duplicate.filename,
              byte_size: duplicate.byte_size,
              existing_media: duplicate.existing_media,
            }
            : undefined,
        };
      }),
    });
  }, [duplicatesChecked, manualReview, manualReviewSelections, matchedCount, plans, possibleDuplicates, resumeLoaded, unmatched, uploadCompletedForSelection]);

  useEffect(() => {
    setManualReviewSelections((current) => {
      const next = { ...current };
      manualReview.forEach((item, index) => {
        const key = manualReviewKey(item, index);
        const fallbackShowId = item.candidates?.[0]?.show_id || item.show_id || "";
        if (fallbackShowId && !next[key]) next[key] = fallbackShowId;
      });
      return next;
    });
  }, [manualReview]);

  useEffect(() => {
    function hasDraggedFiles(event: globalThis.DragEvent) {
      return Array.from(event.dataTransfer?.types ?? []).includes("Files");
    }

    function activateDrag(event: globalThis.DragEvent) {
      if (!hasDraggedFiles(event)) return;
      event.preventDefault();
      if (uploadingRef.current) return;
      if (dragActiveRef.current) return;

      dragActiveRef.current = true;
      setDragActive(true);
    }

    function resetDrag(event: globalThis.DragEvent) {
      if (event.type === "drop") event.preventDefault();
      dragActiveRef.current = false;
      setDragActive(false);
    }

    function resetDragWhenLeavingWindow(event: globalThis.DragEvent) {
      if (event.clientX > 0 && event.clientY > 0) return;
      dragActiveRef.current = false;
      setDragActive(false);
    }

    document.addEventListener("dragenter", activateDrag, true);
    document.addEventListener("dragover", activateDrag, true);
    document.addEventListener("drop", resetDrag, true);
    document.addEventListener("dragend", resetDrag, true);
    document.addEventListener("dragleave", resetDragWhenLeavingWindow, true);

    return () => {
      document.removeEventListener("dragenter", activateDrag, true);
      document.removeEventListener("dragover", activateDrag, true);
      document.removeEventListener("drop", resetDrag, true);
      document.removeEventListener("dragend", resetDrag, true);
      document.removeEventListener("dragleave", resetDragWhenLeavingWindow, true);
    };
  }, []);

  const files = useMemo(() => plans.map((plan) => plan.file), [plans]);
  const totalSize = useMemo(() => plans.reduce((sum, plan) => sum + plan.file.size, 0), [plans]);
  const totalUploadParts = useMemo(() => {
    return plans.reduce((sum, plan) => sum + planPartCount(plan), 0);
  }, [plans]);
  const uploadedPartCount = useMemo(() => {
    return plans.reduce((sum, plan) => sum + completedPartCount(plan), 0);
  }, [plans]);
  const progressPercent = totalUploadParts ? Math.min(100, Math.round((uploadedPartCount / totalUploadParts) * 100)) : 0;
  const hasResumeProgress = uploadedPartCount > 0 || matchedCount > 0 || unmatched.length > 0 || manualReview.length > 0 || possibleDuplicates.length > 0;

  async function selectFiles(nextFiles: File[]) {
    if (preparingFiles || uploading || nextFiles.length === 0) return;

    setPreparingFiles(true);
    setError(null);
    setSavedMessage(null);

    try {
      const nextPlans: UploadFilePlan[] = [];

      for (const [index, file] of nextFiles.entries()) {
        nextPlans.push({
          key: uploadPlanKey(file, index),
          file,
          metadata: await metadataFromFile(file),
          uploadId: uploadIdForFile(),
          uploadedChunks: 0,
          status: "pending" as const,
        });

        if (index % 25 === 24) await wait(0);
      }

      setPlans(nextPlans);
      setDuplicatesChecked(false);
      setUploadCompletedForSelection(false);
      setMatchedCount(0);
      setUnmatched([]);
      setManualReview([]);
      setPossibleDuplicates([]);
      setManualReviewSelections({});
      setManualReviewDiscarding({});

      const totalSelectedBytes = nextPlans.reduce((sum, plan) => sum + plan.file.size, 0);
      if (totalSelectedBytes <= maxResumeStorageBytes) {
        await replaceResumeFiles(nextPlans).catch(() => {
          setError("Could not save these files for refresh recovery. Uploading can continue, but refresh resume may not work.");
        });
      } else {
        clearResumeSnapshot();
        await clearResumeFiles().catch(() => {});
        setSavedMessage("Files selected. Refresh recovery is off for this large selection, but upload can continue.");
      }
    } finally {
      setPreparingFiles(false);
    }
  }

  function handleDragEnter(event: DragEvent<HTMLButtonElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (uploading) return;

    if (!dragActiveRef.current) {
      dragActiveRef.current = true;
      setDragActive(true);
    }
  }

  function handleDragLeave(event: DragEvent<HTMLButtonElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (uploading) return;

    const nextTarget = event.relatedTarget;
    if (nextTarget instanceof Node && event.currentTarget.contains(nextTarget)) return;
  }

  function handleDragOver(event: DragEvent<HTMLButtonElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (!uploading) event.dataTransfer.dropEffect = "copy";
  }

  function handleDrop(event: DragEvent<HTMLButtonElement>) {
    event.preventDefault();
    event.stopPropagation();
    dragActiveRef.current = false;
    setDragActive(false);
    if (uploading) return;

    const droppedFiles = Array.from(event.dataTransfer.files ?? []);
    if (droppedFiles.length > 0) void selectFiles(droppedFiles);
  }

  function openFilePicker() {
    if (uploading || preparingFiles) return;
    fileInputRef.current?.click();
  }

  async function uploadBatch(batch: UploadFilePlan[]) {
    const body = new FormData();
    batch.forEach(({ file }) => body.append("media", file));
    body.append("file_metadata", JSON.stringify(batch.map(({ metadata }) => metadata)));

    const res = await fetch("/api/shows/media/auto-match", {
      method: "POST",
      credentials: "include",
      body,
    }).catch((err) => {
      throw new Error(fetchErrorMessage(err, "Could not auto-match media"));
    });
    const data = await readApiResponse(res);

    if (!res.ok) {
      throw new Error(apiStatusErrorMessage(res, data, "Could not auto-match media"));
    }

    return normalizeAutoMatchResponse(data);
  }

  async function uploadChunkedFile(plan: UploadFilePlan, onPartComplete: (uploadedChunks: number) => void) {
    const { file, metadata } = plan;
    const uploadId = plan.uploadId || uploadIdForFile();
    const totalChunks = Math.ceil(file.size / maxChunkBytes);
    const result = emptyAutoMatchResponse();

    for (let index = Math.min(plan.uploadedChunks, totalChunks); index < totalChunks; index += 1) {
      const start = index * maxChunkBytes;
      const end = Math.min(file.size, start + maxChunkBytes);
      const body = new FormData();
      body.append("chunk", file.slice(start, end), file.name);
      body.append("upload_id", uploadId);
      body.append("chunk_index", String(index));
      body.append("total_chunks", String(totalChunks));
      body.append("original_filename", file.name);
      body.append("mime_type", file.type || "application/octet-stream");
      body.append("file_metadata", JSON.stringify(metadata));

      const { res, data } = await postAutoMatchChunk(body);

      if (!res.ok) {
        throw new Error(apiErrorMessage(data, `Could not upload chunk ${index + 1} of ${totalChunks}`));
      }

      onPartComplete(index + 1);

      if (data.complete) {
        return normalizeAutoMatchResponse(data);
      }
    }

    return result;
  }

  async function uploadPreparedPlans(plans: UploadFilePlan[]) {
    const pendingPlans = plans.filter((plan) => plan.status === "pending");
    const directPlanBatches = chunkUploadPlans(pendingPlans.filter(({ file }) => file.size <= maxBytesPerBatch));
    const chunkedPlans = pendingPlans.filter(({ file }) => file.size > maxBytesPerBatch);
    let nextMatchedCount = 0;
    const nextUnmatched: UploadResult[] = [];
    const nextManualReview: ManualReviewResult[] = [];

    for (const batch of directPlanBatches) {
      const result = await uploadBatch(batch);
      const completedKeys = new Set(batch.map((plan) => plan.key));
      setPlans((current) => current.map((plan) => completedKeys.has(plan.key)
        ? { ...plan, status: "complete", uploadedChunks: planPartCount(plan) }
        : plan));
      nextMatchedCount += result.media.length;
      nextUnmatched.push(...result.unmatched);
      nextManualReview.push(...result.manualReview);
      setMatchedCount((current) => current + result.media.length);
      setUnmatched((current) => [...current, ...result.unmatched]);
      setManualReview((current) => [...current, ...result.manualReview]);
    }

    for (const plan of chunkedPlans) {
      setPlans((current) => current.map((item) => item.key === plan.key && item.uploadId !== plan.uploadId
        ? { ...item, uploadId: plan.uploadId }
        : item));
      const result = await uploadChunkedFile(plan, (uploadedChunks) => {
        setPlans((current) => current.map((item) => item.key === plan.key
          ? { ...item, uploadedChunks }
          : item));
      });
      setPlans((current) => current.map((item) => item.key === plan.key
        ? { ...item, status: "complete", uploadedChunks: planPartCount(item) }
        : item));
      nextMatchedCount += result.media.length;
      nextUnmatched.push(...result.unmatched);
      nextManualReview.push(...result.manualReview);
      setMatchedCount((current) => current + result.media.length);
      setUnmatched((current) => [...current, ...result.unmatched]);
      setManualReview((current) => [...current, ...result.manualReview]);
    }

    return {
      matchedCount: nextMatchedCount,
      unmatched: nextUnmatched,
      manualReview: nextManualReview,
    };
  }

  async function uploadFiles() {
    if (!plans.length || uploading || uploadCompletedForSelection) return;

    setUploading(true);
    setError(null);
    setSavedMessage(null);

    try {
      if (!hasResumeProgress) {
        setUploadCompletedForSelection(false);
        setMatchedCount(0);
        setUnmatched([]);
        setManualReview([]);
        setPossibleDuplicates([]);
        setManualReviewSelections({});
        setManualReviewDiscarding({});
        setPlans((current) => current.map((plan) => ({ ...plan, status: "pending", uploadedChunks: 0 })));
      }

      let uploadablePlans = plans.filter((plan) => plan.status === "pending");
      let duplicateCount = possibleDuplicates.length;

      if (!duplicatesChecked) {
        const duplicateResults = await checkDuplicateFiles(uploadablePlans);
        const duplicateIndexes = new Set(duplicateResults.map((item) => item.index));
        const duplicateItems = duplicateResults.map((item) => ({
          ...item,
          ...uploadablePlans[item.index],
          key: uploadablePlans[item.index]?.key || `${item.index}-${item.filename}`,
        })).filter((item) => item.file);
        const duplicateKeys = new Set(duplicateItems.map((item) => item.key));
        duplicateCount = duplicateItems.length;
        setPlans((current) => current.map((plan) => duplicateKeys.has(plan.key)
          ? { ...plan, status: "duplicate", uploadedChunks: planPartCount(plan) }
          : plan));
        setPossibleDuplicates(duplicateItems);
        setDuplicatesChecked(true);
        uploadablePlans = uploadablePlans.filter((_plan, index) => !duplicateIndexes.has(index));
      }

      const result = await uploadPreparedPlans(uploadablePlans);

      setUploadCompletedForSelection(true);
      setSavedMessage(`Auto-matched ${result.matchedCount} file${result.matchedCount === 1 ? "" : "s"}${duplicateCount ? `; ${duplicateCount} possible duplicate${duplicateCount === 1 ? "" : "s"}` : ""}${result.unmatched.length ? `; ${result.unmatched.length} unmatched` : ""}${result.manualReview.length ? `; ${result.manualReview.length} need review` : ""}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed because the browser lost contact with the server. Try again on a stronger connection.");
    } finally {
      setUploading(false);
    }
  }

  async function autoMatchFolder() {
    if (folderMatching) return;

    setFolderMatching(true);
    setError(null);
    setSavedMessage(null);

    try {
      const totals = {
        matched: 0,
        unmatched: 0,
        manualReview: 0,
        processed: 0,
        deleted: 0,
        skipped: 0,
        remaining: 0,
      };
      let hasMore = true;

      while (hasMore) {
        const res = await fetch("/api/shows/media/auto-match/folder", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ batch_size: 5 }),
        }).catch((err) => {
          throw new Error(fetchErrorMessage(err, "Could not auto-match folder"));
        });
        const data = await readApiResponse(res);

        if (!res.ok) {
          throw new Error(apiStatusErrorMessage(res, data, "Could not auto-match folder"));
        }

        const result = normalizeAutoMatchResponse(data);
        totals.matched += result.media.length;
        totals.unmatched += result.unmatched.length;
        totals.manualReview += result.manualReview.length;
        totals.processed += result.processedCount ?? (result.media.length + result.unmatched.length + result.manualReview.length);
        totals.deleted += result.deletedCount ?? 0;
        totals.skipped += result.skippedCount ?? 0;
        totals.remaining = result.remainingCount ?? 0;
        hasMore = Boolean(result.hasMore);

        setMatchedCount((current) => current + result.media.length);
        setUnmatched((current) => [...current, ...result.unmatched]);
        setManualReview((current) => [...current, ...result.manualReview]);
        setSavedMessage(`Auto-matching folder... ${totals.processed} processed${totals.remaining ? `, ${totals.remaining} remaining` : ""}.`);

        if (result.processedCount === 0 && result.deletedCount === 0) break;
      }

      setPossibleDuplicates([]);

      setSavedMessage(`Auto-matched folder: ${totals.matched} matched, ${totals.unmatched} unmatched, ${totals.manualReview} need review${totals.deleted ? `, ${totals.deleted} deleted` : ""}${totals.skipped ? `, ${totals.skipped} skipped` : ""}${totals.processed === 0 && totals.deleted === 0 ? ". Folder is empty." : "."}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to auto-match folder.");
    } finally {
      setFolderMatching(false);
    }
  }

  async function auditDuplicateMedia() {
    if (duplicateAuditing) return;

    setDuplicateAuditing(true);
    setError(null);
    setSavedMessage(null);

    try {
      const res = await fetch("/api/shows/media/audit-duplicates", {
        method: "POST",
        credentials: "include",
      }).catch((err) => {
        throw new Error(fetchErrorMessage(err, "Could not audit duplicate media"));
      });
      const data = await readApiResponse(res);

      if (!res.ok) {
        throw new Error(apiStatusErrorMessage(res, data, "Could not audit duplicate media"));
      }

      const counts = data.counts && typeof data.counts === "object" ? data.counts as Record<string, unknown> : {};
      const duplicateGroups = Number(counts.duplicate_groups ?? 0);
      const deletedRows = Number(counts.deleted_rows ?? 0);
      const deletedFiles = Number(counts.deleted_files ?? 0);
      setSavedMessage(`Duplicate audit complete: ${duplicateGroups} group${duplicateGroups === 1 ? "" : "s"}, ${deletedRows} DB row${deletedRows === 1 ? "" : "s"} removed, ${deletedFiles} file${deletedFiles === 1 ? "" : "s"} deleted.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to audit duplicate media.");
    } finally {
      setDuplicateAuditing(false);
    }
  }

  async function resolveManualReview() {
    if (manualReviewResolving) return;

    const reviewItems = manualReview
      .map((item, index) => ({ item, index, key: manualReviewKey(item, index) }))
      .filter(({ item }) => item.pending_upload_id);
    const items = reviewItems
      .map(({ item, key }) => ({
        pending_upload_id: item.pending_upload_id,
        show_id: manualReviewSelections[key],
        filename: item.filename,
        mime_type: item.mime_type,
        taken_at: item.taken_at,
      }))
      .filter((item) => item.pending_upload_id && item.show_id);

    if (items.length === 0) {
      setError("Choose a show for at least one manual review file.");
      return;
    }

    setManualReviewResolving(true);
    setError(null);

    try {
      const res = await fetch("/api/shows/media/manual-review/resolve", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items }),
      }).catch((err) => {
        throw new Error(fetchErrorMessage(err, "Could not import manual review media"));
      });
      const data = await readApiResponse(res);

      if (!res.ok) {
        throw new Error(apiStatusErrorMessage(res, data, "Could not import manual review media"));
      }

      const importedCount = Array.isArray(data.media) ? data.media.length : 0;
      const resolvedIds = new Set(items.map((item) => item.pending_upload_id));
      setMatchedCount((current) => current + importedCount);
      setManualReview((current) => current.filter((item) => !item.pending_upload_id || !resolvedIds.has(item.pending_upload_id)));
      setManualReviewSelections((current) => {
        const next = { ...current };
        reviewItems.forEach(({ item, key }) => {
          if (item.pending_upload_id && resolvedIds.has(item.pending_upload_id)) delete next[key];
        });
        return next;
      });
      setSavedMessage(`Imported ${importedCount} manual review file${importedCount === 1 ? "" : "s"}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to resolve manual review media.");
    } finally {
      setManualReviewResolving(false);
    }
  }

  async function uploadManualReviewItem(item: ManualReviewResult, index: number) {
    const key = manualReviewKey(item, index);
    if (manualReviewUploading[key] || manualReviewResolving || manualReviewClearing) return;

    if (!item.pending_upload_id) {
      setError("That review item is no longer available to import.");
      return;
    }

    const showId = manualReviewSelections[key];
    if (!showId) {
      setError("Choose a show before uploading this media.");
      return;
    }

    setManualReviewUploading((current) => ({ ...current, [key]: true }));
    setError(null);

    try {
      const res = await fetch("/api/shows/media/manual-review/resolve", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: [{
            pending_upload_id: item.pending_upload_id,
            show_id: showId,
            filename: item.filename,
            mime_type: item.mime_type,
            taken_at: item.taken_at,
          }],
        }),
      }).catch((err) => {
        throw new Error(fetchErrorMessage(err, "Could not import review media"));
      });
      const data = await readApiResponse(res);

      if (!res.ok) {
        throw new Error(apiStatusErrorMessage(res, data, "Could not import review media"));
      }

      const importedCount = Array.isArray(data.media) ? data.media.length : 1;
      setMatchedCount((current) => current + importedCount);
      setManualReview((current) => current.filter((candidate, candidateIndex) => manualReviewKey(candidate, candidateIndex) !== key));
      setManualReviewSelections((current) => {
        const next = { ...current };
        delete next[key];
        return next;
      });
      setSavedMessage(`Uploaded ${item.filename}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not import review media.");
    } finally {
      setManualReviewUploading((current) => {
        const next = { ...current };
        delete next[key];
        return next;
      });
    }
  }

  async function deletePendingManualReviewUpload(pendingUploadId: string) {
    const res = await fetch(`/api/shows/media/manual-review/${encodeURIComponent(pendingUploadId)}`, {
      method: "DELETE",
      credentials: "include",
    }).catch((err) => {
      throw new Error(fetchErrorMessage(err, "Could not remove pending media"));
    });
    const data = await readApiResponse(res);

    if (!res.ok) {
      throw new Error(apiStatusErrorMessage(res, data, "Could not remove pending media"));
    }
  }

  async function discardManualReviewItem(item: ManualReviewResult, index: number) {
    const key = manualReviewKey(item, index);
    if (manualReviewDiscarding[key]) return;

    setManualReviewDiscarding((current) => ({ ...current, [key]: true }));
    setError(null);

    try {
      if (item.pending_upload_id) {
        await deletePendingManualReviewUpload(item.pending_upload_id);
      }

      setManualReview((current) => current.filter((candidate, candidateIndex) => manualReviewKey(candidate, candidateIndex) !== key));
      setManualReviewSelections((current) => {
        const next = { ...current };
        delete next[key];
        return next;
      });
      setSavedMessage(`Removed ${item.filename} from upload review.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove pending media.");
    } finally {
      setManualReviewDiscarding((current) => {
        const next = { ...current };
        delete next[key];
        return next;
      });
    }
  }

  async function clearManualReview() {
    if (manualReviewClearing || manualReview.length === 0) return;

    setManualReviewClearing(true);
    setError(null);

    const reviewItems = manualReview.map((item, index) => ({
      item,
      key: manualReviewKey(item, index),
    }));
    setManualReviewDiscarding((current) => ({
      ...current,
      ...Object.fromEntries(reviewItems.map(({ key }) => [key, true])),
    }));

    const removedKeys = new Set<string>();
    const failures: string[] = [];

    try {
      for (const { item, key } of reviewItems) {
        try {
          if (item.pending_upload_id) {
            await deletePendingManualReviewUpload(item.pending_upload_id);
          }
          removedKeys.add(key);
        } catch {
          failures.push(item.filename);
        }
      }

      setManualReview((current) => current.filter((item, index) => !removedKeys.has(manualReviewKey(item, index))));
      setManualReviewSelections((current) => {
        const next = { ...current };
        removedKeys.forEach((key) => {
          delete next[key];
        });
        return next;
      });

      if (failures.length > 0) {
        setError(`Removed ${removedKeys.size} review item${removedKeys.size === 1 ? "" : "s"}, but ${failures.length} could not be removed.`);
      } else {
        setSavedMessage(`Cleared ${removedKeys.size} review item${removedKeys.size === 1 ? "" : "s"}.`);
      }
    } finally {
      setManualReviewClearing(false);
      setManualReviewDiscarding((current) => {
        const next = { ...current };
        reviewItems.forEach(({ key }) => {
          delete next[key];
        });
        return next;
      });
    }
  }

  function clearPossibleDuplicates() {
    const duplicateKeys = new Set(possibleDuplicates.map((item) => item.key));
    setPossibleDuplicates([]);
    setPlans((current) => current.filter((plan) => !duplicateKeys.has(plan.key)));
    setSavedMessage(`Cleared ${duplicateKeys.size} possible duplicate${duplicateKeys.size === 1 ? "" : "s"}.`);
  }

  function clearUnmatched() {
    const count = unmatched.length;
    setUnmatched([]);
    setSavedMessage(`Cleared ${count} unmatched item${count === 1 ? "" : "s"}.`);
  }

  async function clearUploadArea() {
    if (clearingUploadArea) return;

    setClearingUploadArea(true);
    setError(null);
    setSavedMessage(null);

    const reviewItems = manualReview.map((item, index) => ({
      item,
      key: manualReviewKey(item, index),
    }));

    if (reviewItems.length > 0) {
      setManualReviewDiscarding((current) => ({
        ...current,
        ...Object.fromEntries(reviewItems.map(({ key }) => [key, true])),
      }));
    }

    let failedReviewDeletes = 0;

    try {
      for (const { item } of reviewItems) {
        if (!item.pending_upload_id) continue;
        try {
          await deletePendingManualReviewUpload(item.pending_upload_id);
        } catch {
          failedReviewDeletes += 1;
        }
      }

      setPlans([]);
      setDuplicatesChecked(false);
      setUploadCompletedForSelection(false);
      setMatchedCount(0);
      setUnmatched([]);
      setManualReview([]);
      setPossibleDuplicates([]);
      setManualReviewSelections({});
      setManualReviewDiscarding({});
      setExpandedCategory(null);
      clearResumeSnapshot();
      await clearResumeFiles().catch(() => {});

      if (failedReviewDeletes > 0) {
        setError(`Upload area was reset, but ${failedReviewDeletes} pending review file${failedReviewDeletes === 1 ? "" : "s"} could not be deleted.`);
      } else {
        setSavedMessage("Upload area cleared.");
      }
    } finally {
      setClearingUploadArea(false);
    }
  }

  async function uploadPossibleDuplicate(item: PossibleDuplicate) {
    if (duplicateUploading) return;

    setDuplicateUploading(true);
    setError(null);

    try {
      const planToUpload = { ...item, status: "pending" as const, uploadedChunks: 0 };
      setPlans((current) => current.map((plan) => plan.key === item.key ? planToUpload : plan));
      const result = await uploadPreparedPlans([planToUpload]);
      setPossibleDuplicates((current) => current.filter((duplicate) => duplicate.key !== item.key));
      setSavedMessage(`Uploaded duplicate ${item.file.name}${result.manualReview.length ? "; needs review" : ""}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload duplicate media.");
    } finally {
      setDuplicateUploading(false);
    }
  }

  const hasResultContent = matchedCount > 0 || possibleDuplicates.length > 0 || unmatched.length > 0 || manualReview.length > 0;

  function resultCategoryCount(category: ResultCategory) {
    if (category === "matched") return matchedCount;
    if (category === "duplicates") return possibleDuplicates.length;
    if (category === "unmatched") return unmatched.length;
    return manualReview.length;
  }

  function renderPossibleDuplicatesList(limit?: number) {
    const items = typeof limit === "number" ? possibleDuplicates.slice(0, limit) : possibleDuplicates;
    return items.map((item) => (
      <div key={item.key} className="border-b border-white/10 px-3 py-2 text-xs text-white/65 last:border-b-0">
        <div className="font-medium text-white/85">{item.file.name}</div>
        <div className="mt-1 text-white/45">{formatFileSize(item.file.size)}</div>
        <div className="mt-2 space-y-1">
          {item.existing_media.slice(0, 3).map((media) => (
            <div key={media.id} className="rounded-md border border-white/10 bg-black/30 px-2 py-1">
              <div>Already uploaded {formatDateTime(media.uploaded_at)}</div>
              <div className="truncate text-white/40">Show {media.show_id}</div>
            </div>
          ))}
        </div>
        <button
          type="button"
          onClick={() => void uploadPossibleDuplicate(item)}
          disabled={duplicateUploading || clearingUploadArea}
          className="mt-3 inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-fuchsia-200/30 bg-fuchsia-300/15 px-3 text-xs font-medium text-fuchsia-50 transition hover:bg-fuchsia-300/20 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {duplicateUploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
          Upload anyway
        </button>
      </div>
    ));
  }

  function renderUnmatchedList(limit?: number) {
    const items = typeof limit === "number" ? unmatched.slice(0, limit) : unmatched;
    return items.map((item, index) => (
      <div key={`${item.filename}-${index}`} className="border-b border-white/10 px-3 py-2 text-xs text-white/65 last:border-b-0">
        <div className="flex justify-between gap-3">
          <span className="truncate">{item.filename}</span>
          <span className="shrink-0">{item.capture_date || "No date"}</span>
        </div>
        <dl className="mt-2 grid gap-x-4 gap-y-1 sm:grid-cols-2">
          {unmatchedMetadataEntries(item).map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-white/40">{label}</dt>
              <dd className="mt-0.5 break-words font-mono text-white/75">{value}</dd>
            </div>
          ))}
        </dl>
      </div>
    ));
  }

  function renderManualReviewList(limit?: number) {
    const items = typeof limit === "number" ? manualReview.slice(0, limit) : manualReview;
    return items.map((item, index) => {
      const key = manualReviewKey(item, index);
      const candidates = item.candidates ?? [];
      const isDiscarding = Boolean(manualReviewDiscarding[key]);
      const isUploading = Boolean(manualReviewUploading[key]);
      return (
        <div key={key} className="border-b border-white/10 px-3 py-2 text-xs text-white/65 last:border-b-0">
          <div className="flex justify-between gap-3">
            <span className="truncate">{item.filename}</span>
            <span className="shrink-0">{item.capture_date || "No date"}</span>
          </div>
          <div className="mt-1 text-white/45">{item.reason}</div>
          {item.preview_url && (
            <div className="mt-2 overflow-hidden rounded-lg border border-white/10 bg-black/35">
              {isManualReviewImage(item) ? (
                <img src={item.preview_url} alt={item.filename} className="max-h-80 w-full object-contain" loading="lazy" />
              ) : isManualReviewVideo(item) ? (
                <video src={item.preview_url} className="max-h-80 w-full bg-black" controls preload="metadata" />
              ) : (
                <a href={item.preview_url} target="_blank" rel="noreferrer" className="block px-3 py-2 text-sky-100 transition hover:text-white">
                  Open preview
                </a>
              )}
            </div>
          )}
          {candidates.length > 0 ? (
            <select
              value={manualReviewSelections[key] || ""}
              onChange={(event) => setManualReviewSelections((current) => ({ ...current, [key]: event.target.value }))}
              className="mt-2 w-full rounded-lg border border-white/10 bg-black/60 px-2 py-2 text-xs text-white outline-none transition focus:border-sky-200/60"
            >
              {candidates.map((candidate) => (
                <option key={candidate.show_id} value={candidate.show_id}>
                  {formatCandidateLabel(candidate)}
                </option>
              ))}
            </select>
          ) : (
            <div className="mt-2 rounded-lg border border-white/10 bg-black/30 px-2 py-2 text-white/50">No candidate shows returned.</div>
          )}
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => void uploadManualReviewItem(item, index)}
              disabled={isUploading || isDiscarding || manualReviewResolving || manualReviewClearing || clearingUploadArea || !item.pending_upload_id}
              className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-sky-200/30 bg-sky-300/15 px-3 text-xs font-medium text-sky-50 transition hover:bg-sky-300/20 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isUploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
              Upload now
            </button>
            <button
              type="button"
              onClick={() => void discardManualReviewItem(item, index)}
              disabled={isDiscarding || isUploading || manualReviewResolving || manualReviewClearing || clearingUploadArea}
              className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-red-300/25 bg-red-400/10 px-3 text-xs font-medium text-red-100 transition hover:bg-red-400/15 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isDiscarding ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
              Remove from upload
            </button>
          </div>
        </div>
      );
    });
  }

  function renderExpandedCategoryContent(category: ResultCategory) {
    if (category === "matched") {
      return (
        <div className="rounded-lg border border-white/10 bg-black/25 px-4 py-5 text-sm text-white/70">
          {matchedCount} file{matchedCount === 1 ? "" : "s"} matched and imported into show media.
        </div>
      );
    }

    if (category === "duplicates") return renderPossibleDuplicatesList();
    if (category === "unmatched") return renderUnmatchedList();
    return renderManualReviewList();
  }

  return (
    <div className="min-h-screen bg-black px-3 pb-10 pt-8 text-white sm:px-4 md:px-6 md:pb-12">
      <main className="mx-auto max-w-5xl">
        <SavedToast message={savedMessage} />

        <div className="mb-4">
          <Link to="/media-marketing" className="inline-flex items-center gap-2 text-sm text-white/60 transition hover:text-white">
            <ArrowLeft className="h-4 w-4" />
            Media & Marketing
          </Link>
        </div>

        <div className="mb-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-white/10">
              <FileUp className="h-5 w-5" />
            </div>
            <h1 className="mt-3 text-3xl font-semibold md:text-4xl">Auto-match media</h1>
            <p className="mt-2 max-w-2xl text-sm text-white/60">Upload large batches and match each file to scheduled events by file date and time.</p>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row md:justify-end">
            <button
              type="button"
              onClick={() => void auditDuplicateMedia()}
              disabled={duplicateAuditing || folderMatching || uploading || preparingFiles}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-4 text-sm font-medium text-white transition hover:border-white/35 hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {duplicateAuditing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
              {duplicateAuditing ? "Auditing..." : "Audit duplicates"}
            </button>

            <button
              type="button"
              onClick={autoMatchFolder}
              disabled={folderMatching || duplicateAuditing || uploading || preparingFiles}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-4 text-sm font-medium text-white transition hover:border-white/35 hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {folderMatching ? <Loader2 className="h-4 w-4 animate-spin" /> : <FolderInput className="h-4 w-4" />}
              {folderMatching ? "Matching folder..." : "Auto match folder"}
            </button>

            <button
              type="button"
              onClick={uploadFiles}
              disabled={!resumeLoaded || !plans.length || preparingFiles || uploading || folderMatching || duplicateAuditing || uploadCompletedForSelection}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white px-4 text-sm font-medium text-black transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
              {!resumeLoaded ? "Restoring..." : preparingFiles ? "Preparing..." : uploadCompletedForSelection ? "Upload complete" : hasResumeProgress ? "Resume upload" : "Start upload"}
            </button>
          </div>
        </div>

        {error && (
          <div className="mb-4 rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-100">
            {error}
          </div>
        )}

        <section className="rounded-xl border border-white/15 bg-white/[0.04] p-4 md:p-5">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="text-sm font-medium text-white/85">Upload area</div>
              <div className="mt-1 text-xs text-white/45">Reset selected files and all current result counts when you want a clean pass.</div>
            </div>
            <button
              type="button"
              onClick={() => void clearUploadArea()}
              disabled={clearingUploadArea || uploading || preparingFiles || folderMatching || manualReviewResolving || manualReviewClearing}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-red-300/25 bg-red-400/10 px-3 text-sm font-medium text-red-100 transition hover:bg-red-400/15 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {clearingUploadArea ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
              Clear upload area
            </button>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="sr-only"
            disabled={uploading || preparingFiles}
            onChange={(event) => {
              void selectFiles(Array.from(event.target.files ?? []));
              event.target.value = "";
            }}
          />
          <button
            type="button"
            className={`flex min-h-44 w-full cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-4 py-8 text-center transition ${dragActive ? "border-white bg-white/15" : "border-white/25 bg-black/25 hover:border-white/45"} ${uploading || preparingFiles ? "cursor-not-allowed opacity-60" : ""}`}
            disabled={uploading || preparingFiles}
            onClick={openFilePicker}
            onDragEnter={handleDragEnter}
            onDragLeave={handleDragLeave}
            onDragOver={handleDragOver}
            onDrop={handleDrop}
          >
            {preparingFiles ? <Loader2 className="h-8 w-8 animate-spin text-white/60" /> : <Upload className="h-8 w-8 text-white/60" />}
            <span className="mt-3 text-base font-medium">{preparingFiles ? "Preparing files..." : dragActive ? "Drop media files here" : "Choose media files"}</span>
            <span className="mt-1 text-sm text-white/50">Large files are split into {formatFileSize(maxChunkBytes)} chunks before upload.</span>
          </button>

          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-white/10 bg-black/25 px-4 py-3">
              <div className="text-xs uppercase tracking-wide text-white/45">Selected</div>
              <div className="mt-1 text-xl font-semibold">{files.length}</div>
            </div>
            <div className="rounded-xl border border-white/10 bg-black/25 px-4 py-3">
              <div className="text-xs uppercase tracking-wide text-white/45">Total size</div>
              <div className="mt-1 text-xl font-semibold">{formatFileSize(totalSize)}</div>
            </div>
            <div className="rounded-xl border border-white/10 bg-black/25 px-4 py-3">
              <div className="text-xs uppercase tracking-wide text-white/45">Upload parts</div>
              <div className="mt-1 text-xl font-semibold">{totalUploadParts}</div>
            </div>
          </div>

          {files.length > 0 && (
            <div className="mt-5">
              <div className="flex items-center justify-between gap-3 text-sm text-white/65">
                <span>{progressPercent}% complete</span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/10">
                <div className="h-full bg-white transition-all" style={{ width: `${progressPercent}%` }} />
              </div>
            </div>
          )}
        </section>

        {hasResultContent && (
          <section className="mt-5 grid gap-4 lg:grid-cols-4">
            <div className="rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-4 py-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-sm font-medium text-emerald-100">
                  <CheckCircle2 className="h-4 w-4" />
                  Matched
                </div>
                {matchedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setExpandedCategory("matched")}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-200/25 bg-black/20 text-emerald-50 transition hover:bg-black/30"
                    aria-label="Expand matched"
                  >
                    <Maximize2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <div className="mt-2 text-2xl font-semibold">{matchedCount}</div>
            </div>

            <div className="rounded-xl border border-fuchsia-300/25 bg-fuchsia-500/10 px-4 py-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-sm font-medium text-fuchsia-100">
                  <XCircle className="h-4 w-4" />
                  Possible duplicate
                </div>
                {possibleDuplicates.length > 0 && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setExpandedCategory("duplicates")}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-fuchsia-200/25 bg-black/20 text-fuchsia-50 transition hover:bg-black/30"
                      aria-label="Expand possible duplicates"
                    >
                      <Maximize2 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={clearPossibleDuplicates}
                      disabled={duplicateUploading}
                      className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-fuchsia-200/25 bg-black/20 px-2 text-xs font-medium text-fuchsia-50 transition hover:bg-black/30 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Clear all
                    </button>
                  </div>
                )}
              </div>
              <div className="mt-2 text-2xl font-semibold">{possibleDuplicates.length}</div>
              {possibleDuplicates.length > 0 && (
                <div className="mt-3 max-h-80 overflow-auto rounded-lg border border-white/10 bg-black/25">
                  {possibleDuplicates.map((item) => (
                    <div key={item.key} className="border-b border-white/10 px-3 py-2 text-xs text-white/65 last:border-b-0">
                      <div className="font-medium text-white/85">{item.file.name}</div>
                      <div className="mt-1 text-white/45">{formatFileSize(item.file.size)}</div>
                      <div className="mt-2 space-y-1">
                        {item.existing_media.slice(0, 3).map((media) => (
                          <div key={media.id} className="rounded-md border border-white/10 bg-black/30 px-2 py-1">
                            <div>Already uploaded {formatDateTime(media.uploaded_at)}</div>
                            <div className="truncate text-white/40">Show {media.show_id}</div>
                          </div>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => void uploadPossibleDuplicate(item)}
                        disabled={duplicateUploading}
                        className="mt-3 inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-fuchsia-200/30 bg-fuchsia-300/15 px-3 text-xs font-medium text-fuchsia-50 transition hover:bg-fuchsia-300/20 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {duplicateUploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                        Upload anyway
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-amber-300/25 bg-amber-500/10 px-4 py-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-sm font-medium text-amber-100">
                  <XCircle className="h-4 w-4" />
                  Unmatched
                </div>
                {unmatched.length > 0 && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setExpandedCategory("unmatched")}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-amber-200/25 bg-black/20 text-amber-50 transition hover:bg-black/30"
                      aria-label="Expand unmatched"
                    >
                      <Maximize2 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={clearUnmatched}
                      className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-amber-200/25 bg-black/20 px-2 text-xs font-medium text-amber-50 transition hover:bg-black/30"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Clear all
                    </button>
                  </div>
                )}
              </div>
              <div className="mt-2 text-2xl font-semibold">{unmatched.length}</div>
              {unmatched.length > 0 && (
                <div className="mt-3 max-h-56 overflow-auto rounded-lg border border-white/10 bg-black/25">
                  {unmatched.slice(0, 100).map((item, index) => (
                    <div key={`${item.filename}-${index}`} className="border-b border-white/10 px-3 py-2 text-xs text-white/65 last:border-b-0">
                      <div className="flex justify-between gap-3">
                        <span className="truncate">{item.filename}</span>
                        <span className="shrink-0">{item.capture_date || "No date"}</span>
                      </div>
                      <dl className="mt-2 grid gap-x-4 gap-y-1 sm:grid-cols-2">
                        {unmatchedMetadataEntries(item).map(([label, value]) => (
                          <div key={label} className="min-w-0">
                            <dt className="text-white/40">{label}</dt>
                            <dd className="mt-0.5 break-words font-mono text-white/75">{value}</dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-sky-300/25 bg-sky-500/10 px-4 py-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-sm font-medium text-sky-100">
                  <XCircle className="h-4 w-4" />
                  Requires action
                </div>
                {manualReview.length > 0 && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setExpandedCategory("manualReview")}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-sky-200/25 bg-black/20 text-sky-50 transition hover:bg-black/30"
                      aria-label="Expand requires action"
                    >
                      <Maximize2 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void clearManualReview()}
                      disabled={manualReviewClearing || manualReviewResolving}
                      className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-sky-200/25 bg-black/20 px-2 text-xs font-medium text-sky-50 transition hover:bg-black/30 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {manualReviewClearing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                      Clear all
                    </button>
                  </div>
                )}
              </div>
              <div className="mt-2 text-2xl font-semibold">{manualReview.length}</div>
              <p className="mt-1 text-xs text-sky-100/70">Choose the show for files with multiple possible matches or review-needed timing.</p>
              {manualReview.length > 0 && (
                <>
                  <div className="mt-3 max-h-80 overflow-auto rounded-lg border border-white/10 bg-black/25">
                    {manualReview.slice(0, 100).map((item, index) => {
                      const key = manualReviewKey(item, index);
                      const candidates = item.candidates ?? [];
                      const isDiscarding = Boolean(manualReviewDiscarding[key]);
                      const isUploading = Boolean(manualReviewUploading[key]);
                      return (
                        <div key={key} className="border-b border-white/10 px-3 py-2 text-xs text-white/65 last:border-b-0">
                          <div className="flex justify-between gap-3">
                            <span className="truncate">{item.filename}</span>
                            <span className="shrink-0">{item.capture_date || "No date"}</span>
                          </div>
                          <div className="mt-1 text-white/45">{item.reason}</div>
                          {item.preview_url && (
                            <div className="mt-2 overflow-hidden rounded-lg border border-white/10 bg-black/35">
                              {isManualReviewImage(item) ? (
                                <img src={item.preview_url} alt={item.filename} className="max-h-48 w-full object-contain" loading="lazy" />
                              ) : isManualReviewVideo(item) ? (
                                <video src={item.preview_url} className="max-h-48 w-full bg-black" controls preload="metadata" />
                              ) : (
                                <a href={item.preview_url} target="_blank" rel="noreferrer" className="block px-3 py-2 text-sky-100 transition hover:text-white">
                                  Open preview
                                </a>
                              )}
                            </div>
                          )}
                          {candidates.length > 0 ? (
                            <select
                              value={manualReviewSelections[key] || ""}
                              onChange={(event) => setManualReviewSelections((current) => ({ ...current, [key]: event.target.value }))}
                              className="mt-2 w-full rounded-lg border border-white/10 bg-black/60 px-2 py-2 text-xs text-white outline-none transition focus:border-sky-200/60"
                            >
                              {candidates.map((candidate) => (
                                <option key={candidate.show_id} value={candidate.show_id}>
                                  {formatCandidateLabel(candidate)}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <div className="mt-2 rounded-lg border border-white/10 bg-black/30 px-2 py-2 text-white/50">No candidate shows returned.</div>
                          )}
                          <div className="mt-2 grid gap-2 sm:grid-cols-2">
                            <button
                              type="button"
                              onClick={() => void uploadManualReviewItem(item, index)}
                              disabled={isUploading || isDiscarding || manualReviewResolving || manualReviewClearing || clearingUploadArea || !item.pending_upload_id}
                              className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-sky-200/30 bg-sky-300/15 px-3 text-xs font-medium text-sky-50 transition hover:bg-sky-300/20 disabled:cursor-not-allowed disabled:opacity-60"
                            >
                              {isUploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                              Upload now
                            </button>
                            <button
                              type="button"
                              onClick={() => void discardManualReviewItem(item, index)}
                              disabled={isDiscarding || isUploading || manualReviewResolving || manualReviewClearing || clearingUploadArea}
                              className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-red-300/25 bg-red-400/10 px-3 text-xs font-medium text-red-100 transition hover:bg-red-400/15 disabled:cursor-not-allowed disabled:opacity-60"
                            >
                              {isDiscarding ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                              Remove from upload
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={resolveManualReview}
                    disabled={manualReviewResolving || manualReviewClearing || manualReview.every((item) => !item.pending_upload_id)}
                    className="mt-3 inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-sky-200/30 bg-sky-300/15 px-3 text-sm font-medium text-sky-50 transition hover:bg-sky-300/20 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {manualReviewResolving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                    Import selected media
                  </button>
                </>
              )}
            </div>
          </section>
        )}

        {expandedCategory && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 px-3 py-6 backdrop-blur-sm sm:px-6">
            <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-white/15 bg-zinc-950 shadow-2xl">
              <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
                <div>
                  <div className="text-lg font-semibold text-white">{resultCategoryTitle(expandedCategory)}</div>
                  <div className="mt-0.5 text-xs text-white/45">{resultCategoryCount(expandedCategory)} item{resultCategoryCount(expandedCategory) === 1 ? "" : "s"}</div>
                </div>
                <button
                  type="button"
                  onClick={() => setExpandedCategory(null)}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 bg-white/10 text-white/80 transition hover:bg-white/15 hover:text-white"
                  aria-label="Close expanded category"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="min-h-0 flex-1 overflow-auto p-4">
                {resultCategoryCount(expandedCategory) > 0 ? (
                  <div className="overflow-hidden rounded-lg border border-white/10 bg-black/25">
                    {renderExpandedCategoryContent(expandedCategory)}
                  </div>
                ) : (
                  <div className="rounded-lg border border-white/10 bg-black/25 px-4 py-8 text-center text-sm text-white/55">
                    No items in this category.
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
