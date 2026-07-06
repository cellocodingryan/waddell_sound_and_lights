import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, CheckCircle2, FileUp, Loader2, Upload, XCircle } from "lucide-react";
import { useAuth } from "../AuthContext";
import { SavedToast } from "../components/SavedToast";

type UploadResult = {
  filename: string;
  capture_date: string | null;
};

type ManualReviewResult = UploadResult & {
  taken_at: string | null;
  show_id: string;
  show_title: string | null;
  reason: string;
};

const maxFilesPerBatch = 25;
const maxBytesPerBatch = 200 * 1024 * 1024;
const maxChunkBytes = 64 * 1024 * 1024;

type AutoMatchResponse = {
  matched: number;
  unmatched: UploadResult[];
  manualReview: ManualReviewResult[];
};

function pad2(value: number) {
  return String(value).padStart(2, "0");
}

function localDateFromFile(file: File) {
  const date = new Date(file.lastModified);
  if (Number.isNaN(date.getTime())) return "";

  return [
    date.getFullYear(),
    pad2(date.getMonth() + 1),
    pad2(date.getDate()),
  ].join("-");
}

function timestampFromFile(file: File) {
  const date = new Date(file.lastModified);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

function formatFileSize(value: number) {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  if (value < 1024 * 1024 * 1024) return `${(value / 1024 / 1024).toFixed(1)} MB`;
  return `${(value / 1024 / 1024 / 1024).toFixed(1)} GB`;
}

function chunkFiles(files: File[]) {
  const chunks: File[][] = [];

  for (const file of files) {
    const current = chunks[chunks.length - 1] ?? [];
    const currentSize = current.reduce((sum, item) => sum + item.size, 0);

    if (
      current.length > 0
      && (current.length >= maxFilesPerBatch || currentSize + file.size > maxBytesPerBatch)
    ) {
      chunks.push([file]);
    } else if (current.length > 0) {
      current.push(file);
    } else {
      chunks.push([file]);
    }
  }

  return chunks;
}

function emptyAutoMatchResponse(): AutoMatchResponse {
  return { matched: 0, unmatched: [], manualReview: [] };
}

function normalizeAutoMatchResponse(data: Record<string, unknown>): AutoMatchResponse {
  return {
    matched: Array.isArray(data.media) ? data.media.length : 0,
    unmatched: Array.isArray(data.unmatched) ? data.unmatched as UploadResult[] : [],
    manualReview: Array.isArray(data.manual_review) ? data.manual_review as ManualReviewResult[] : [],
  };
}

function uploadIdForFile() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
}

export default function AutoMatchMediaPage() {
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();
  const dragActiveRef = useRef(false);
  const uploadingRef = useRef(false);
  const [files, setFiles] = useState<File[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadedCount, setUploadedCount] = useState(0);
  const [matchedCount, setMatchedCount] = useState(0);
  const [unmatched, setUnmatched] = useState<UploadResult[]>([]);
  const [manualReview, setManualReview] = useState<ManualReviewResult[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && !user) navigate("/login", { replace: true });
  }, [authLoading, navigate, user]);

  useEffect(() => {
    uploadingRef.current = uploading;
  }, [uploading]);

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

  const totalSize = useMemo(() => files.reduce((sum, file) => sum + file.size, 0), [files]);
  const directBatches = useMemo(() => chunkFiles(files.filter((file) => file.size <= maxBytesPerBatch)), [files]);
  const chunkedFiles = useMemo(() => files.filter((file) => file.size > maxBytesPerBatch), [files]);
  const uploadRequestCount = useMemo(() => {
    return directBatches.length + chunkedFiles.reduce((sum, file) => sum + Math.ceil(file.size / maxChunkBytes), 0);
  }, [chunkedFiles, directBatches]);
  const progressPercent = files.length ? Math.round((uploadedCount / files.length) * 100) : 0;

  function selectFiles(nextFiles: File[]) {
    setFiles(nextFiles);
    setUploadedCount(0);
    setMatchedCount(0);
    setUnmatched([]);
    setManualReview([]);
    setError(null);
    setSavedMessage(null);
  }

  function handleDragEnter(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (uploading) return;

    if (!dragActiveRef.current) {
      dragActiveRef.current = true;
      setDragActive(true);
    }
  }

  function handleDragLeave(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (uploading) return;

    const nextTarget = event.relatedTarget;
    if (nextTarget instanceof Node && event.currentTarget.contains(nextTarget)) return;
  }

  function handleDragOver(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (!uploading) event.dataTransfer.dropEffect = "copy";
  }

  function handleDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    event.stopPropagation();
    dragActiveRef.current = false;
    setDragActive(false);
    if (uploading) return;

    const droppedFiles = Array.from(event.dataTransfer.files ?? []);
    if (droppedFiles.length > 0) selectFiles(droppedFiles);
  }

  async function uploadBatch(batch: File[]) {
    const body = new FormData();
    batch.forEach((file) => body.append("media", file));
    body.append("capture_dates", JSON.stringify(batch.map(localDateFromFile)));
    body.append("taken_at", JSON.stringify(batch.map(timestampFromFile)));

    const res = await fetch("/api/shows/media/auto-match", {
      method: "POST",
      credentials: "include",
      body,
    });
    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      if (data.error === "file_too_large") {
        const maxSize = typeof data.max_file_size_mb === "number" ? ` ${data.max_file_size_mb} MB` : "";
        throw new Error(`One of those files is larger than the upload limit${maxSize}.`);
      }

      throw new Error(data.error ? `Could not auto-match media: ${data.error}` : "Could not auto-match media.");
    }

    return normalizeAutoMatchResponse(data);
  }

  async function uploadChunkedFile(file: File) {
    const uploadId = uploadIdForFile();
    const totalChunks = Math.ceil(file.size / maxChunkBytes);
    const result = emptyAutoMatchResponse();

    for (let index = 0; index < totalChunks; index += 1) {
      const start = index * maxChunkBytes;
      const end = Math.min(file.size, start + maxChunkBytes);
      const body = new FormData();
      body.append("chunk", file.slice(start, end), file.name);
      body.append("upload_id", uploadId);
      body.append("chunk_index", String(index));
      body.append("total_chunks", String(totalChunks));
      body.append("original_filename", file.name);
      body.append("mime_type", file.type || "application/octet-stream");
      body.append("capture_date", localDateFromFile(file));
      body.append("taken_at", timestampFromFile(file));

      const res = await fetch("/api/shows/media/auto-match/chunk", {
        method: "POST",
        credentials: "include",
        body,
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        if (data.error === "file_too_large") {
          const maxSize = typeof data.max_file_size_mb === "number" ? ` ${data.max_file_size_mb} MB` : "";
          throw new Error(`One upload chunk was larger than the upload limit${maxSize}.`);
        }

        throw new Error(data.error ? `Could not auto-match media: ${data.error}` : "Could not auto-match media.");
      }

      if (data.complete) {
        return normalizeAutoMatchResponse(data);
      }
    }

    return result;
  }

  async function uploadFiles() {
    if (!files.length || uploading) return;

    setUploading(true);
    setUploadedCount(0);
    setMatchedCount(0);
    setUnmatched([]);
    setManualReview([]);
    setError(null);
    setSavedMessage(null);

    try {
      let nextMatchedCount = 0;
      const nextUnmatched: UploadResult[] = [];
      const nextManualReview: ManualReviewResult[] = [];

      for (const batch of directBatches) {
        const result = await uploadBatch(batch);
        nextMatchedCount += result.matched;
        nextUnmatched.push(...result.unmatched);
        nextManualReview.push(...result.manualReview);
        setMatchedCount(nextMatchedCount);
        setUnmatched([...nextUnmatched]);
        setManualReview([...nextManualReview]);
        setUploadedCount((current) => current + batch.length);
      }

      for (const file of chunkedFiles) {
        const result = await uploadChunkedFile(file);
        nextMatchedCount += result.matched;
        nextUnmatched.push(...result.unmatched);
        nextManualReview.push(...result.manualReview);
        setMatchedCount(nextMatchedCount);
        setUnmatched([...nextUnmatched]);
        setManualReview([...nextManualReview]);
        setUploadedCount((current) => current + 1);
      }

      setSavedMessage(`Auto-matched ${nextMatchedCount} file${nextMatchedCount === 1 ? "" : "s"}${nextUnmatched.length ? `; ${nextUnmatched.length} unmatched` : ""}${nextManualReview.length ? `; ${nextManualReview.length} need review` : ""}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to reach the server.");
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="min-h-screen bg-black px-3 pb-10 pt-20 text-white sm:px-4 md:px-6 md:pb-12 md:pt-28">
      <main className="mx-auto max-w-5xl">
        <SavedToast message={savedMessage} />

        <div className="mb-4">
          <Link to="/upcoming-shows" className="inline-flex items-center gap-2 text-sm text-white/60 transition hover:text-white">
            <ArrowLeft className="h-4 w-4" />
            Shows
          </Link>
        </div>

        <div className="mb-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-white/10">
              <FileUp className="h-5 w-5" />
            </div>
            <h1 className="mt-3 text-3xl font-semibold md:text-4xl">Auto-match media</h1>
            <p className="mt-2 max-w-2xl text-sm text-white/60">Upload large batches and match each file to scheduled events by capture date and time.</p>
          </div>

          <button
            type="button"
            onClick={uploadFiles}
            disabled={!files.length || uploading}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white px-4 text-sm font-medium text-black transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            Start upload
          </button>
        </div>

        {error && (
          <div className="mb-4 rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-100">
            {error}
          </div>
        )}

        <section className="rounded-xl border border-white/15 bg-white/[0.04] p-4 md:p-5">
          <label
            className={`flex min-h-44 cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-4 py-8 text-center transition ${dragActive ? "border-white bg-white/15" : "border-white/25 bg-black/25 hover:border-white/45"} ${uploading ? "cursor-not-allowed opacity-60" : ""}`}
            onDragEnter={handleDragEnter}
            onDragLeave={handleDragLeave}
            onDragOver={handleDragOver}
            onDrop={handleDrop}
          >
            <Upload className="h-8 w-8 text-white/60" />
            <span className="mt-3 text-base font-medium">{dragActive ? "Drop photos and videos here" : "Choose photos and videos"}</span>
            <span className="mt-1 text-sm text-white/50">Large videos are split into {formatFileSize(maxChunkBytes)} chunks before upload.</span>
            <input
              type="file"
              multiple
              className="sr-only"
              disabled={uploading}
              onChange={(event) => {
                selectFiles(Array.from(event.target.files ?? []));
                event.target.value = "";
              }}
            />
          </label>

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
              <div className="text-xs uppercase tracking-wide text-white/45">Requests</div>
              <div className="mt-1 text-xl font-semibold">{uploadRequestCount}</div>
            </div>
          </div>

          {files.length > 0 && (
            <div className="mt-5">
              <div className="flex items-center justify-between gap-3 text-sm text-white/65">
                <span>{uploadedCount} of {files.length} files uploaded</span>
                <span>{progressPercent}%</span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/10">
                <div className="h-full bg-white transition-all" style={{ width: `${progressPercent}%` }} />
              </div>
            </div>
          )}
        </section>

        {(matchedCount > 0 || unmatched.length > 0 || manualReview.length > 0) && (
          <section className="mt-5 grid gap-4 lg:grid-cols-3">
            <div className="rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-4 py-3">
              <div className="flex items-center gap-2 text-sm font-medium text-emerald-100">
                <CheckCircle2 className="h-4 w-4" />
                Matched
              </div>
              <div className="mt-2 text-2xl font-semibold">{matchedCount}</div>
            </div>

            <div className="rounded-xl border border-amber-300/25 bg-amber-500/10 px-4 py-3">
              <div className="flex items-center gap-2 text-sm font-medium text-amber-100">
                <XCircle className="h-4 w-4" />
                Unmatched
              </div>
              <div className="mt-2 text-2xl font-semibold">{unmatched.length}</div>
              {unmatched.length > 0 && (
                <div className="mt-3 max-h-56 overflow-auto rounded-lg border border-white/10 bg-black/25">
                  {unmatched.slice(0, 100).map((item, index) => (
                    <div key={`${item.filename}-${index}`} className="flex justify-between gap-3 border-b border-white/10 px-3 py-2 text-xs text-white/65 last:border-b-0">
                      <span className="truncate">{item.filename}</span>
                      <span className="shrink-0">{item.capture_date || "No date"}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-sky-300/25 bg-sky-500/10 px-4 py-3">
              <div className="flex items-center gap-2 text-sm font-medium text-sky-100">
                <XCircle className="h-4 w-4" />
                Manual review
              </div>
              <div className="mt-2 text-2xl font-semibold">{manualReview.length}</div>
              <p className="mt-1 text-xs text-sky-100/70">Same-day files outside scheduled and actual work windows were not imported.</p>
              {manualReview.length > 0 && (
                <div className="mt-3 max-h-56 overflow-auto rounded-lg border border-white/10 bg-black/25">
                  {manualReview.slice(0, 100).map((item, index) => (
                    <div key={`${item.filename}-${index}`} className="border-b border-white/10 px-3 py-2 text-xs text-white/65 last:border-b-0">
                      <div className="flex justify-between gap-3">
                        <span className="truncate">{item.filename}</span>
                        <span className="shrink-0">{item.capture_date || "No date"}</span>
                      </div>
                      <div className="mt-1 truncate text-white/45">{item.show_title || "Untitled show"}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
