import { useMemo, useState } from "react";
import { Archive, ChevronDown, ChevronUp, Loader2, X } from "lucide-react";
import { useCompressionJobs, type CompressionJob } from "../CompressionJobsContext";

function formatFileSize(value: number | null | undefined) {
  if (!value || value < 1) return "0 B";
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  if (value < 1024 * 1024 * 1024) return `${(value / 1024 / 1024).toFixed(1)} MB`;
  return `${(value / 1024 / 1024 / 1024).toFixed(1)} GB`;
}

function jobLabel(job: CompressionJob) {
  if (job.status === "queued") return job.queue_position ? `Queued #${job.queue_position}` : "Queued";
  if (job.status === "running") return "Started";
  if (job.status === "completed") return "Completed";
  return "Failed";
}

function jobTone(job: CompressionJob) {
  if (job.status === "failed") return "border-red-300/30 bg-red-500/10 text-red-100";
  if (job.status === "completed") return "border-emerald-300/30 bg-emerald-400/10 text-emerald-100";
  if (job.status === "running") return "border-amber-300/30 bg-amber-400/10 text-amber-100";
  return "border-sky-300/30 bg-sky-400/10 text-sky-100";
}

function jobSummary(job: CompressionJob) {
  const summary = job.summary;
  if (!summary) return `${job.completed}/${job.total} files`;
  const saved = formatFileSize(summary.saved_bytes ?? 0);
  const parts = [
    `${job.completed}/${job.total} files`,
    `${summary.compressed ?? 0} compressed`,
    `${summary.skipped ?? 0} skipped`,
    `${summary.failed ?? 0} failed`,
  ];
  if ((summary.saved_bytes ?? 0) > 0) parts.push(`${saved} saved`);
  return parts.join(" · ");
}

function sortJobTime(job: CompressionJob) {
  const timestamp = job.finished_at || job.running_at || job.started_at;
  const parsed = timestamp ? new Date(timestamp).getTime() : 0;
  return Number.isFinite(parsed) ? parsed : 0;
}

export function CompressionQueue() {
  const { jobs, activeJobs, clearFinishedJobs } = useCompressionJobs();
  const [expanded, setExpanded] = useState(false);

  const sortedJobs = useMemo(() => (
    [...jobs].sort((a, b) => sortJobTime(b) - sortJobTime(a))
  ), [jobs]);

  if (jobs.length === 0) return null;

  const failedCount = jobs.filter((job) => job.status === "failed").length;
  const completedCount = jobs.filter((job) => job.status === "completed").length;
  const shownJobs = expanded ? sortedJobs : sortedJobs.slice(0, 3);

  return (
    <aside className="fixed bottom-4 right-4 z-50 w-[min(24rem,calc(100vw-2rem))] overflow-hidden rounded-xl border border-white/15 bg-black/85 text-white shadow-2xl backdrop-blur">
      <button
        type="button"
        onClick={() => setExpanded((current) => !current)}
        className="flex w-full items-center gap-3 px-4 py-3 text-left"
      >
        {activeJobs.length > 0 ? <Loader2 className="h-4 w-4 animate-spin text-amber-200" /> : <Archive className="h-4 w-4 text-white/65" />}
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium">Media compression queue</div>
          <div className="truncate text-xs text-white/55">
            {activeJobs.length} active · {completedCount} completed · {failedCount} failed
          </div>
        </div>
        {expanded ? <ChevronDown className="h-4 w-4 text-white/55" /> : <ChevronUp className="h-4 w-4 text-white/55" />}
      </button>

      {expanded && (
        <div className="border-t border-white/10 px-3 pb-3">
          <div className="max-h-72 overflow-y-auto py-2">
            {shownJobs.map((job) => (
              <div key={job.id} className="border-b border-white/10 py-2 last:border-b-0">
                <div className="flex items-center gap-2">
                  <span className={`inline-flex shrink-0 rounded-full border px-2 py-0.5 text-[11px] ${jobTone(job)}`}>
                    {jobLabel(job)}
                  </span>
                  <span className="min-w-0 truncate text-xs text-white/60">{job.id}</span>
                </div>
                <div className="mt-1 text-xs text-white/70">{jobSummary(job)}</div>
                {job.current_media && (
                  <div className="mt-1 truncate text-xs text-white/50" title={job.current_media.original_filename || undefined}>
                    Now: {job.current_media.original_filename || job.current_media.id}
                  </div>
                )}
                {job.error && <div className="mt-1 text-xs text-red-100/80">{job.error}</div>}
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={clearFinishedJobs}
            className="mt-2 inline-flex items-center gap-2 rounded-lg border border-white/15 bg-white/10 px-3 py-1.5 text-xs text-white/75 transition hover:border-white/35 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
            Clear finished
          </button>
        </div>
      )}
    </aside>
  );
}
