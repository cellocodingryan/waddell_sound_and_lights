import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

export type CompressionStatus = "queued" | "started" | "finished" | "failed";

export type CompressionMedia = {
  id: string;
  compression_status?: CompressionStatus | null;
};

export type CompressionJob = {
  id: string;
  status: "queued" | "running" | "completed" | "failed";
  total: number;
  completed: number;
  media_ids?: string[];
  queue_position?: number | null;
  summary?: {
    compressed?: number;
    skipped?: number;
    failed?: number;
    saved_bytes?: number;
  };
  media?: CompressionMedia[];
  error?: string | null;
};

type CompressionJobsContextType = {
  activeJobs: CompressionJob[];
  mediaStatuses: Record<string, CompressionStatus>;
  startTracking: (job: CompressionJob) => void;
  applyMediaStatuses: <T extends CompressionMedia>(media: T[]) => T[];
};

const CompressionJobsContext = createContext<CompressionJobsContextType | undefined>(undefined);
const storageKey = "wsl:media-compression-jobs:v1";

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

function storeJobs(jobs: CompressionJob[]) {
  localStorage.setItem(storageKey, JSON.stringify(jobs.filter((job) => job.status !== "completed" && job.status !== "failed")));
}

export function CompressionJobsProvider({ children }: { children: ReactNode }) {
  const [jobs, setJobs] = useState<CompressionJob[]>([]);
  const [mediaStatuses, setMediaStatuses] = useState<Record<string, CompressionStatus>>({});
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
      markMedia(mediaIds, job.status === "completed" ? "finished" : "failed");
    } catch {
      markMedia(initialJob.media_ids ?? [], "failed");
      updateJob({ ...initialJob, status: "failed", error: "Compression status unavailable." });
    } finally {
      pollingJobsRef.current.delete(initialJob.id);
    }
  }, [markMedia, updateJob]);

  const startTracking = useCallback((job: CompressionJob) => {
    if (!job.id || job.id === "completed") return;
    const nextJob = { ...job, status: job.status || "queued" } satisfies CompressionJob;
    markMedia(nextJob.media_ids ?? [], nextJob.status === "running" ? "started" : "queued");
    updateJob(nextJob);
    void pollJob(nextJob);
  }, [markMedia, pollJob, updateJob]);

  const applyMediaStatuses = useCallback(<T extends CompressionMedia>(media: T[]) => {
    return media.map((item) => {
      const status = mediaStatuses[item.id] ?? item.compression_status ?? null;
      return status === item.compression_status ? item : { ...item, compression_status: status };
    });
  }, [mediaStatuses]);

  useEffect(() => {
    const storedJobs = loadStoredJobs();
    if (storedJobs.length === 0) return;
    setJobs(storedJobs);
    storedJobs.forEach((job) => {
      void pollJob(job);
    });
  }, [pollJob]);

  const activeJobs = useMemo(() => jobs.filter((job) => job.status !== "completed" && job.status !== "failed"), [jobs]);
  const value = useMemo(() => ({
    activeJobs,
    mediaStatuses,
    startTracking,
    applyMediaStatuses,
  }), [activeJobs, applyMediaStatuses, mediaStatuses, startTracking]);

  return <CompressionJobsContext.Provider value={value}>{children}</CompressionJobsContext.Provider>;
}

export function useCompressionJobs() {
  const context = useContext(CompressionJobsContext);
  if (!context) throw new Error("useCompressionJobs must be used within CompressionJobsProvider");
  return context;
}
