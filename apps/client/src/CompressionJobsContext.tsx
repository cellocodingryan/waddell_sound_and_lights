import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

export type CompressionStatus = "queued" | "started" | "finished" | "failed";

export type CompressionMedia = {
  id: string;
  show_id?: string | null;
  venue_id?: string | null;
  uploaded_by_user_id?: string | null;
  filename?: string;
  original_filename?: string;
  mime_type?: string;
  byte_size?: number | null;
  taken_at?: string | null;
  uploaded_at?: string;
  compressed_at?: string | null;
  compressed_from_media_upload_id?: string | null;
  view_url?: string;
  download_url?: string;
  compression_status?: CompressionStatus | null;
  compression_error?: string | null;
};

export type CompressionResult = {
  id: string;
  show_id?: string | null;
  original_filename?: string;
  mime_type?: string;
  status: "compressed" | "skipped" | "failed";
  reason?: string | null;
  detail?: string | null;
  diagnostics?: Array<Record<string, unknown>>;
  original_byte_size?: number | null;
  compressed_byte_size?: number | null;
  saved_bytes?: number | null;
};

export type CompressionJob = {
  id: string;
  status: "queued" | "running" | "completed" | "failed";
  total: number;
  completed: number;
  media_ids?: string[];
  queue_position?: number | null;
  current_media?: {
    id: string;
    show_id?: string | null;
    original_filename?: string | null;
    mime_type?: string | null;
    byte_size?: number | null;
    started_at?: string | null;
  } | null;
  started_at?: string | null;
  running_at?: string | null;
  finished_at?: string | null;
  summary?: {
    compressed?: number;
    skipped?: number;
    failed?: number;
    saved_bytes?: number;
  };
  results?: CompressionResult[];
  media?: CompressionMedia[];
  error?: string | null;
};

type CompressionJobsContextType = {
  jobs: CompressionJob[];
  activeJobs: CompressionJob[];
  mediaStatuses: Record<string, CompressionStatus>;
  mediaUpdates: Record<string, CompressionMedia>;
  mediaResults: Record<string, CompressionResult>;
  startTracking: (job: CompressionJob) => void;
  clearFinishedJobs: () => void;
  applyMediaStatuses: <T extends CompressionMedia>(media: T[]) => T[];
};

const CompressionJobsContext = createContext<CompressionJobsContextType | undefined>(undefined);
const storageKey = "wsl:media-compression-jobs:v1";
const maxStoredJobs = 50;
const finishedJobRetentionMs = 48 * 60 * 60 * 1000;

function wait(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function loadStoredJobs() {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return [];
    const jobs = JSON.parse(raw);
    return Array.isArray(jobs) ? jobs.filter((job): job is CompressionJob => Boolean(job?.id)) : [];
  } catch {
    return [];
  }
}

function jobSortTime(job: CompressionJob) {
  const timestamp = job.finished_at || job.running_at || job.started_at;
  const parsed = timestamp ? new Date(timestamp).getTime() : 0;
  return Number.isFinite(parsed) ? parsed : 0;
}

function storeJobs(jobs: CompressionJob[]) {
  const now = Date.now();
  const storedJobs = jobs
    .filter((job) => {
      if (job.status !== "completed" && job.status !== "failed") return true;
      const finishedAt = job.finished_at ? new Date(job.finished_at).getTime() : jobSortTime(job);
      return Number.isFinite(finishedAt) && now - finishedAt <= finishedJobRetentionMs;
    })
    .sort((a, b) => jobSortTime(b) - jobSortTime(a))
    .slice(0, maxStoredJobs);
  localStorage.setItem(storageKey, JSON.stringify(storedJobs));
}

export function CompressionJobsProvider({ children }: { children: ReactNode }) {
  const [jobs, setJobs] = useState<CompressionJob[]>([]);
  const [mediaStatuses, setMediaStatuses] = useState<Record<string, CompressionStatus>>({});
  const [mediaUpdates, setMediaUpdates] = useState<Record<string, CompressionMedia>>({});
  const [mediaResults, setMediaResults] = useState<Record<string, CompressionResult>>({});
  const pollingJobsRef = useRef(new Set<string>());

  const markMedia = useCallback((mediaIds: string[] = [], status: CompressionStatus) => {
    if (mediaIds.length === 0) return;
    setMediaStatuses((current) => {
      const next = { ...current };
      mediaIds.forEach((mediaId) => {
        next[mediaId] = status;
      });
      return next;
    });
  }, []);

  const updateJob = useCallback((job: CompressionJob) => {
    setJobs((current) => {
      const byId = new Map(current.map((item) => [item.id, item]));
      byId.set(job.id, { ...byId.get(job.id), ...job });
      const next = Array.from(byId.values());
      storeJobs(next);
      return next;
    });
  }, []);

  const clearFinishedJobs = useCallback(() => {
    setJobs((current) => {
      const next = current.filter((job) => job.status !== "completed" && job.status !== "failed");
      storeJobs(next);
      return next;
    });
  }, []);

  const rememberMediaUpdates = useCallback((media: CompressionMedia[] = [], status: CompressionStatus | null = null) => {
    if (media.length === 0) return;
    setMediaUpdates((current) => {
      const next = { ...current };
      media.forEach((item) => {
        if (!item?.id) return;
        next[item.id] = {
          ...next[item.id],
          ...item,
          compression_status: status ?? item.compression_status ?? next[item.id]?.compression_status ?? null,
        };
      });
      return next;
    });
  }, []);

  const rememberMediaResults = useCallback((results: CompressionResult[] = []) => {
    if (results.length === 0) return;
    setMediaResults((current) => {
      const next = { ...current };
      results.forEach((result) => {
        if (!result?.id) return;
        next[result.id] = result;
      });
      return next;
    });
    setMediaStatuses((current) => {
      const next = { ...current };
      results.forEach((result) => {
        if (!result?.id) return;
        next[result.id] = result.status === "failed" ? "failed" : "finished";
      });
      return next;
    });
  }, []);

  const pollJob = useCallback(async (initialJob: CompressionJob) => {
    if (!initialJob.id || pollingJobsRef.current.has(initialJob.id)) return;
    pollingJobsRef.current.add(initialJob.id);

    try {
      let job = initialJob;
      markMedia(job.media_ids ?? [], job.status === "running" ? "started" : "queued");

      while (job.status !== "completed" && job.status !== "failed") {
        await wait(2000);
        const res = await fetch(`/api/shows/media/compress/${job.id}`, { credentials: "include" });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.compression_job) throw new Error("compression_status_unavailable");

        job = data.compression_job as CompressionJob;
        updateJob(job);
        markMedia(job.media_ids ?? [], job.status === "running" ? "started" : "queued");
      }

      const mediaIds = job.media_ids ?? job.media?.map((media) => media.id) ?? [];
      const finalStatus = job.status === "completed" ? "finished" : "failed";
      markMedia(mediaIds, finalStatus);
      rememberMediaResults(job.results ?? []);
      rememberMediaUpdates(job.media ?? [], finalStatus);
    } catch {
      markMedia(initialJob.media_ids ?? [], "failed");
      updateJob({ ...initialJob, status: "failed", error: "Compression status unavailable." });
    } finally {
      pollingJobsRef.current.delete(initialJob.id);
    }
  }, [markMedia, rememberMediaResults, rememberMediaUpdates, updateJob]);

  const startTracking = useCallback((job: CompressionJob) => {
    if (!job.id || job.id === "completed") return;
    const nextJob = { ...job, status: job.status || "queued" } satisfies CompressionJob;
    markMedia(nextJob.media_ids ?? [], nextJob.status === "running" ? "started" : "queued");
    updateJob(nextJob);
    void pollJob(nextJob);
  }, [markMedia, pollJob, updateJob]);

  const applyMediaStatuses = useCallback(<T extends CompressionMedia>(media: T[]) => {
    return media.map((item) => {
      const status = mediaStatuses[item.id]
        ?? (item.compressed_from_media_upload_id ? mediaStatuses[item.compressed_from_media_upload_id] : null)
        ?? item.compression_status
        ?? null;
      const result = mediaResults[item.id]
        ?? (item.compressed_from_media_upload_id ? mediaResults[item.compressed_from_media_upload_id] : null)
        ?? null;
      const compressionError = result?.status === "failed"
        ? result.detail || result.reason || "Compression failed"
        : null;
      if (status === item.compression_status && compressionError === item.compression_error) return item;
      return { ...item, compression_status: status, compression_error: compressionError };
    });
  }, [mediaResults, mediaStatuses]);

  useEffect(() => {
    const storedJobs = loadStoredJobs();
    if (storedJobs.length === 0) return;
    setJobs(storedJobs);
    storedJobs.forEach((job) => {
      if (job.results?.length) rememberMediaResults(job.results);
      if (job.media?.length) rememberMediaUpdates(job.media, job.status === "completed" ? "finished" : job.status === "failed" ? "failed" : null);
      if (job.status !== "completed" && job.status !== "failed") void pollJob(job);
    });
  }, [pollJob, rememberMediaResults, rememberMediaUpdates]);

  const activeJobs = useMemo(() => jobs.filter((job) => job.status !== "completed" && job.status !== "failed"), [jobs]);
  const value = useMemo(() => ({
    jobs,
    activeJobs,
    mediaStatuses,
    mediaUpdates,
    mediaResults,
    startTracking,
    clearFinishedJobs,
    applyMediaStatuses,
  }), [activeJobs, applyMediaStatuses, clearFinishedJobs, jobs, mediaResults, mediaStatuses, mediaUpdates, startTracking]);

  return <CompressionJobsContext.Provider value={value}>{children}</CompressionJobsContext.Provider>;
}

export function useCompressionJobs() {
  const context = useContext(CompressionJobsContext);
  if (!context) throw new Error("useCompressionJobs must be used within CompressionJobsProvider");
  return context;
}
