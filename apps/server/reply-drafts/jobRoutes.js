import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { pool } from '../db/pool.js';
import { requireBusinessAdmin } from '../auth/requireBusinessAdmin.js';
import { aiJobs, jobUuid, jobView } from './jobs.js';
import { newEmailInput } from './newEmail.js';
import { fail } from './service.js';

export const aiJobRouter = Router();
aiJobRouter.use(requireBusinessAdmin);
aiJobRouter.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
const route = handler => async (req, res) => {
  try {
    if (req.params.jobId && !jobUuid.test(req.params.jobId)) throw fail(400, 'Invalid AI task ID.');
    await handler(req, res);
  } catch (error) { res.status(error.status || 503).json({ error: error.status ? error.message : 'AI tasks are unavailable. Apply the database schema and try again. Your text is preserved.' }); }
};
aiJobRouter.post('/', rateLimit({ windowMs: 60_000, max: 20, standardHeaders: true, legacyHeaders: false, validate: { xForwardedForHeader: false } }), route(async (req, res) => {
  const job = await aiJobs.enqueue(req.session.user.id, req.body);
  // Enqueue commits before returning. Closing the browser does not cancel the job.
  res.status(202).json({ job: jobView(job) });
  aiJobs.launch(job.id);
}));
aiJobRouter.get('/latest', route(async (req, res) => {
  const kind = req.query.kind === 'reply' ? 'reply' : 'compose';
  const sourceId = typeof req.query.source_id === 'string' ? req.query.source_id : null;
  const { rows } = await pool.query(`select * from email_ai_jobs where owner_id=$1 and kind=$2 and archived_at is null
    and ($3::text is null or input->>'source_id'=$3 or result->>'source_id'=$3
      or input->>'draft_id' in (select id::text from reply_drafts where source_id=$3))
    order by created_at desc limit 1`, [req.session.user.id, kind, sourceId]);
  res.json({ job: jobView(rows[0]) });
}));
aiJobRouter.get('/:jobId', route(async (req, res) => {
  const { rows } = await pool.query('select * from email_ai_jobs where id=$1 and owner_id=$2', [req.params.jobId, req.session.user.id]);
  if (!rows[0]) throw fail(404, 'AI task not found.');
  res.json({ job: jobView(rows[0]) });
}));
aiJobRouter.patch('/:jobId', route(async (req, res) => {
  const input = newEmailInput(req.body);
  const { rows } = await pool.query(`update email_ai_jobs set input=$3::jsonb,
    result=jsonb_set(jsonb_set(result,'{subject}',to_jsonb($4::text)),'{body}',to_jsonb($5::text)),updated_at=now()
    where id=$1 and owner_id=$2 and kind='compose' and status='completed' and archived_at is null returning *`,
    [req.params.jobId, req.session.user.id, JSON.stringify({ ...input, to_email: input.recipient }), input.subject, input.body]);
  if (!rows[0]) throw fail(409, 'The saved draft changed or is no longer editable.');
  res.json({ job: jobView(rows[0]) });
}));
aiJobRouter.post('/:jobId/archive', route(async (req, res) => {
  const { rows } = await pool.query('update email_ai_jobs set archived_at=coalesce(archived_at,now()) where id=$1 and owner_id=$2 returning id', [req.params.jobId, req.session.user.id]);
  if (!rows[0]) throw fail(404, 'AI task not found.');
  res.json({ ok: true });
}));
