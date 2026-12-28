import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { pool } from '../db/pool.js';
import { requireBusinessAdmin } from '../auth/requireBusinessAdmin.js';
import { draftService, draftingEnabled, scheduleDraft } from './runtime.js';
import { draftSenders } from './senders.js';
import { createApprovalGateway } from './approval.js';
import { draftView, fail } from './service.js';
import { generateNewEmail } from './newEmail.js';
export const replyDraftRouter = Router();
replyDraftRouter.use(requireBusinessAdmin);
replyDraftRouter.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
replyDraftRouter.use(rateLimit({ windowMs: 60_000, max: 120, standardHeaders: true, legacyHeaders: false, validate: { xForwardedForHeader: false } }));
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const approve = createApprovalGateway({ service: draftService, senders: draftSenders });
const route = fn => async (req, res) => {
  try {
    if (req.params.id && !uuid.test(req.params.id)) throw fail(400, 'Invalid draft ID.');
    if (req.method === 'GET' && (req.route?.path === '/' || req.route?.path === '/conversation')) {
      const { rows } = await pool.query(`select to_regclass('reply_drafts') is not null
        and to_regclass('reply_draft_events') is not null and to_regclass('inbound_email_events') is not null as ready`);
      if (!rows[0]?.ready) return res.json({ available: false, enabled: false, drafts: [], pending_count: 0, draft: null,
        error: 'Reply drafting needs database setup. Apply apps/server/schema.sql. Manual replies remain available.' });
    }
    await fn(req, res);
  } catch (error) { res.status(error.status || 503).json({ error: error.status ? error.message : 'Reply drafting is unavailable. Manual replies are still available. Apply the database schema and check the model service.' }); }
};
replyDraftRouter.get('/', route(async (req, res) => {
  const rows = await draftService.store.list();
  res.json({ drafts: rows.map(draftView), pending_count: await draftService.store.pendingCount(),
    enabled: await draftingEnabled() });
}));
// Resolving an existing thread also schedules detection, just like the inbox's refresh.
replyDraftRouter.get('/conversation', route(async (req, res) => {
  const { channel, source_id: sourceId, conversation_key: conversationKey } = req.query;
  if (typeof channel !== 'string' || !['email','instagram'].includes(channel)) throw fail(400, 'Choose a conversation.');
  if (channel !== 'email' && typeof conversationKey === 'string' && conversationKey.length < 1024) {
    const row = (await pool.query('select * from reply_drafts where channel=$1 and conversation_key=$2', [channel, conversationKey])).rows[0];
    return res.json({ draft: draftView(row), conversation_key: conversationKey });
  }
  if (typeof sourceId !== 'string') throw fail(400, 'Choose a conversation.');
  const snapshot = await draftService.snapshot(channel, sourceId);
  const row = (await pool.query('select * from reply_drafts where channel=$1 and conversation_key=$2', [channel, snapshot.key])).rows[0];
  scheduleDraft(channel, sourceId);
  res.json({ draft: draftView(row), conversation_key: snapshot.key });
}));
replyDraftRouter.put('/settings', route(async (req, res) => {
  if (typeof req.body?.enabled !== 'boolean') throw fail(400, 'Choose whether drafting is enabled.');
  await pool.query(`insert into app_settings(key,value) values('reply_drafting',$1::jsonb)
    on conflict(key) do update set value=excluded.value,updated_at=now()`, [JSON.stringify({ enabled: req.body.enabled })]);
  res.json({ enabled: await draftingEnabled() });
}));
replyDraftRouter.post('/draft', route(async (req, res) => {
  const { channel, source_id: sourceId } = req.body || {};
  if (!['email','instagram'].includes(channel) || typeof sourceId !== 'string' || !sourceId || sourceId.length > 1024) throw fail(400, 'Choose a conversation.');
  const draft = await draftService.observe(channel, sourceId, { manual: true, regenerate: true, actorId: req.session.user.id });
  res.json({ draft: draftView(draft) });
}));
replyDraftRouter.post('/compose', route(async (req, res) => {
  try { res.json({ draft: await generateNewEmail(req.body) }); }
  catch (error) { if (error.status) throw error; throw fail(503, 'Email drafting is unavailable. Your existing text is preserved.'); }
}));
replyDraftRouter.patch('/:id', route(async (req, res) => { res.json({ draft: draftView(await draftService.edit(req.params.id, req.body?.revision, req.body?.body, req.session.user.id)) }); }));
replyDraftRouter.post('/:id/dismiss', route(async (req, res) => { res.json({ draft: draftView(await draftService.dismiss(req.params.id, req.body?.revision, req.session.user.id)) }); }));
replyDraftRouter.post('/:id/regenerate', route(async (req, res) => {
  const row = await draftService.store.byId(req.params.id);
  if (!row) throw fail(404, 'Draft not found.');
  const draft = await draftService.observe(row.channel, row.source_id, { regenerate: true, actorId: req.session.user.id, expectedRevision: req.body?.revision });
  if (!draft) throw fail(409, 'Enable reply drafting before regenerating.');
  res.json({ draft: draftView(draft) });
}));
replyDraftRouter.post('/:id/revise', route(async (req, res) => {
  const row = await draftService.store.byId(req.params.id);
  if (!row) throw fail(404, 'Draft not found.');
  if (typeof req.body?.instruction !== 'string' || !req.body.instruction.trim() || req.body.instruction.length > 2000) throw fail(400, 'Describe how to revise the draft.');
  const draft = await draftService.observe(row.channel, row.source_id, { manual: true, regenerate: true, instruction: req.body.instruction.trim(), actorId: req.session.user.id, expectedRevision: req.body.revision });
  res.json({ draft: draftView(draft) });
}));
replyDraftRouter.post('/:id/approve-and-send', route(async (req, res) => { res.json({ draft: draftView(await approve(req.session.user, { ...req.body, id: req.params.id })) }); }));
replyDraftRouter.get('/:id/events', route(async (req, res) => {
  const { rows } = await pool.query('select action,actor_id,revision,created_at from reply_draft_events where draft_id=$1 order by id', [req.params.id]);
  res.json({ events: rows });
}));
