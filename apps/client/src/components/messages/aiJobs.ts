export type AiJob = {
  id: string; kind: 'compose' | 'reply'; status: 'queued' | 'running' | 'completed' | 'failed';
  input: { prompt?: string; to_email?: string; subject?: string; body?: string; [key: string]: unknown };
  result: Record<string, unknown> | null; error?: string | null; archived_at?: string | null;
};
export async function aiJobRequest(path: string, options: RequestInit = {}) {
  const response = await fetch(`/api/email-ai-jobs${path}`, { credentials: 'include', ...options });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'AI drafting is unavailable. Your text is preserved.');
  return data as { job?: AiJob | null };
}
export const jobJson = (method: string, body: unknown): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
export const jobActive = (job: AiJob) => ['queued', 'running'].includes(job.status);
