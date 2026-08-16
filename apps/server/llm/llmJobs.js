import crypto from "crypto";

const jobs = new Map();
const terminalStatuses = new Set(["completed", "failed"]);
const maxJobs = Number(process.env.LLM_JOB_MEMORY_LIMIT) || 200;
const terminalJobTtlMs = Number(process.env.LLM_JOB_TERMINAL_TTL_MS) || 6 * 60 * 60 * 1000;

function nowIso() {
  return new Date().toISOString();
}

function llmJobShape(job) {
  if (!job) return null;
  return {
    id: job.id,
    job_type: job.job_type,
    status: job.status,
    show_id: job.show_id,
    target_id: job.target_id,
    created_by: job.created_by,
    input: job.input || {},
    result: job.result || null,
    error: job.error || null,
    created_at: job.created_at,
    started_at: job.started_at,
    finished_at: job.finished_at,
  };
}

function cleanupJobs() {
  const cutoff = Date.now() - terminalJobTtlMs;
  for (const [id, job] of jobs.entries()) {
    if (!terminalStatuses.has(job.status)) continue;
    const finishedAt = job.finished_at ? new Date(job.finished_at).getTime() : 0;
    if (finishedAt && finishedAt < cutoff) jobs.delete(id);
  }

  if (jobs.size <= maxJobs) return;
  const removable = [...jobs.values()]
    .filter((job) => terminalStatuses.has(job.status))
    .sort((a, b) => new Date(a.finished_at || a.created_at).getTime() - new Date(b.finished_at || b.created_at).getTime());

  for (const job of removable) {
    if (jobs.size <= maxJobs) break;
    jobs.delete(job.id);
  }
}

export async function createLlmJob({ jobType, showId = null, targetId = null, input = {}, createdBy = null, run }) {
  cleanupJobs();

  const job = {
    id: crypto.randomUUID(),
    job_type: jobType,
    status: "queued",
    show_id: showId,
    target_id: targetId,
    created_by: createdBy,
    input: input || {},
    result: null,
    error: null,
    created_at: nowIso(),
    started_at: null,
    finished_at: null,
  };
  jobs.set(job.id, job);

  setImmediate(async () => {
    try {
      job.status = "running";
      job.started_at = nowIso();
      const result = await run(llmJobShape(job));
      job.status = "completed";
      job.result = result || {};
      job.finished_at = nowIso();
    } catch (err) {
      console.error(`LLM job ${job.id} failed`, err);
      job.status = "failed";
      job.error = err?.message || "LLM job failed.";
      job.finished_at = nowIso();
    } finally {
      cleanupJobs();
    }
  });

  return llmJobShape(job);
}

export async function selectLlmJob(jobId) {
  cleanupJobs();
  return llmJobShape(jobs.get(jobId));
}

export async function selectLatestLlmJob({ showId = null, jobType, targetId = null, createdBy = null }) {
  cleanupJobs();
  const matchingJobs = [...jobs.values()]
    .filter((job) => job.show_id === showId && job.job_type === jobType)
    .filter((job) => !targetId || job.target_id === targetId)
    .filter((job) => !createdBy || job.created_by === createdBy)
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

  return llmJobShape(matchingJobs[0]);
}

export function isLlmJobTerminal(job) {
  return terminalStatuses.has(job?.status);
}
