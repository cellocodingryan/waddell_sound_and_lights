import { pool } from '../db/pool.js';
import { newEmailInput, generateNewEmail } from './newEmail.js';
import { draftService } from './runtime.js';
import { draftView, fail } from './service.js';

export const jobUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const jobView = row => row ? { id: row.id, kind: row.kind, status: row.status, input: row.input, result: row.result, error: row.error, archived_at: row.archived_at, updated_at: row.updated_at } : null;
export function jobInput(body = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw fail(400, 'Choose an email AI task.');
  if (body.kind === 'compose') { const value = newEmailInput(body.input); return { kind: 'compose', input: { ...value, to_email: value.recipient }, key: 'compose' }; }
  const input = body.input;
  if (body.kind !== 'reply' || !input || !['draft', 'regenerate', 'revise'].includes(input.action)) throw fail(400, 'Choose an email AI task.');
  if (input.action === 'draft') {
    if (!['email', 'instagram'].includes(input.channel) || typeof input.source_id !== 'string' || !input.source_id || input.source_id.length > 1024) throw fail(400, 'Choose a conversation.');
    return { kind: 'reply', input, key: `reply:${input.channel}:${input.source_id}` };
  }
  if (!jobUuid.test(input.draft_id) || !Number.isInteger(input.revision) || input.revision < 1) throw fail(400, 'Choose the current draft revision.');
  if (input.action === 'revise' && (typeof input.instruction !== 'string' || !input.instruction.trim() || input.instruction.length > 2000)) throw fail(400, 'Describe how to revise the draft.');
  return { kind: 'reply', input, key: `reply:${input.draft_id}` };
}

// The worker has generation capabilities only. Sending remains in the approval routes.
export function createAiJobs({ db = pool, generate = generateNewEmail, service = draftService, owner = () => process.env.MASTER_USER_ID } = {}) {
  const running = new Set();
  async function enqueue(ownerId, body) {
    const task = jobInput(body);
    const result = await db.query(`with previous as (
      update email_ai_jobs set archived_at=now() where owner_id=$1 and $2='compose' and kind='compose' and status in ('completed','failed') and archived_at is null
    ) insert into email_ai_jobs(owner_id,kind,dedupe_key,input) values($1,$2,$3,$4::jsonb)
      on conflict(owner_id,dedupe_key) where status in ('queued','running') do update set dedupe_key=excluded.dedupe_key returning *`, [ownerId, task.kind, task.key, JSON.stringify(task.input)]);
    return result.rows[0];
  }
  async function run(id) {
    const client = await db.connect();
    let locked = false;
    let broken = false;
    try {
      locked = Boolean((await client.query('select pg_try_advisory_lock(hashtext($1)) as locked', [`email-ai-job:${id}`])).rows[0].locked);
      if (!locked) return;
      const job = (await client.query('select * from email_ai_jobs where id=$1', [id])).rows[0];
      if (!job || !['queued', 'running'].includes(job.status)) return;
      await client.query("update email_ai_jobs set status='running',error=null,updated_at=now() where id=$1", [id]);
      try {
        if (!owner() || job.owner_id !== owner()) throw fail(403, 'The business administrator changed. Start a new task.');
        let result;
        if (job.kind === 'compose') result = await generate(job.input);
        else {
          const input = job.input;
          const row = input.action === 'draft' ? null : await service.store.byId(input.draft_id);
          if (input.action !== 'draft' && !row) throw fail(404, 'Draft not found.');
          // If the server stopped after generation committed but before the job
          // result was recorded, reuse that revision instead of generating again.
          const resumed = job.status === 'running' && row?.revision === input.revision + 1;
          const draft = resumed && ['pending', 'failed'].includes(row.status) ? row
            : await service.observe(row?.channel || input.channel, row?.source_id || input.source_id, {
              manual: true, regenerate: input.action !== 'draft', actorId: job.owner_id,
              expectedRevision: resumed && row.status === 'generating' ? row.revision : input.revision,
              instruction: input.action === 'revise' ? input.instruction.trim() : '',
            });
          if (!draft) throw fail(409, 'This conversation does not need a reply.');
          result = draftView(draft);
        }
        await client.query("update email_ai_jobs set status='completed',result=$2::jsonb,error=null,updated_at=now() where id=$1", [id, JSON.stringify(result)]);
      } catch (error) {
        await client.query("update email_ai_jobs set status='failed',error=$2,updated_at=now() where id=$1", [id, error.status ? error.message : 'AI drafting is unavailable. Your previous text is preserved. Try again.']);
      }
    } finally {
      if (locked) try { await client.query('select pg_advisory_unlock(hashtext($1))', [`email-ai-job:${id}`]); } catch { broken = true; }
      client.release(broken);
    }
  }
  function launch(id) {
    if (running.has(id) || running.size >= 2) return;
    running.add(id);
    void run(id).catch(() => console.warn('Email AI job failed; check the saved task status and database schema.')).finally(() => running.delete(id));
  }
  async function recover() {
    try {
      const jobs = await db.query("select id from email_ai_jobs where status in ('queued','running') order by created_at limit 20");
      for (const row of jobs.rows) launch(row.id);
    } catch (error) { if (error.code !== '42P01') console.warn('Email AI job recovery is unavailable.'); }
  }
  return { enqueue, run, launch, recover };
}
export const aiJobs = createAiJobs();
export function startEmailAiJobs() {
  void aiJobs.recover();
  const timer = setInterval(() => void aiJobs.recover(), 5000); timer.unref();
  return () => clearInterval(timer);
}
