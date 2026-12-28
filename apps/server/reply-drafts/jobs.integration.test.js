import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { once } from 'node:events';

test('durable AI work returns before generation, survives disconnect/restart, isolates owners and never sends', { skip: !process.env.EMAIL_JOBS_TEST_DATABASE_URL }, async t => {
  const url = new URL(process.env.EMAIL_JOBS_TEST_DATABASE_URL); assert.equal(url.pathname, '/email_jobs_test');
  process.env.DATABASE_URL = url.toString();
  const ownerId = randomUUID(); const otherId = randomUUID();
  const previousMaster = process.env.MASTER_USER_ID; process.env.MASTER_USER_ID = ownerId;
  t.after(() => { if (previousMaster === undefined) delete process.env.MASTER_USER_ID; else process.env.MASTER_USER_ID = previousMaster; });
  const { pool } = await import('../db/pool.js');
  const schema = `email_jobs_${randomUUID().replaceAll('-', '')}`;
  pool.on('connect', client => { void client.query(`set search_path to ${schema}`); });
  await pool.query(`create schema ${schema}`);
  t.after(async () => { await pool.query(`drop schema ${schema} cascade`); await pool.end(); });
  const ddl = await readFile(new URL('../schema.sql', import.meta.url), 'utf8'); await pool.query(ddl); await pool.query(ddl);
  await pool.query('insert into users(id,email) values($1,$2),($3,$4)', [ownerId,'owner@example.test',otherId,'other@example.test']);
  const { createAiJobs, aiJobs } = await import('./jobs.js');
  const { aiJobRouter } = await import('./jobRoutes.js');
  t.mock.method(aiJobs, 'launch', () => {}); // Simulate a server stopping just after the committed 202 response.
  const app = express(); app.use(express.json());
  app.use((req, _res, next) => { if (req.get('x-test-user')) req.session = { user: { id: req.get('x-test-user') } }; next(); });
  app.use('/api/email-ai-jobs', aiJobRouter);
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}/api/email-ai-jobs`;
  const request = (path = '', options = {}, user = ownerId) => fetch(base + path, { ...options, headers: { 'x-test-user': user, ...options.headers } });
  const json = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const input = { prompt: 'Introduce the company.', to_email: 'client@example.test', subject: 'Keep subject', body: 'Keep text' };
  for (const path of ['', '/latest', `/${randomUUID()}`]) assert.equal((await request(path, {}, otherId)).status, 403);
  assert.equal((await fetch(base + '/latest')).status, 401);
  assert.equal((await request('', json('POST', { kind: 'compose', input: { prompt: '' } }))).status, 400);
  const queued = await request('', json('POST', { kind: 'compose', input })); assert.equal(queued.status, 202);
  const job = (await queued.json()).job; assert.equal(job.status, 'queued');
  const repeated = await request('', json('POST', { kind: 'compose', input })); assert.equal((await repeated.json()).job.id, job.id);
  assert.match(queued.headers.get('cache-control'), /no-store/);
  let finish; const gate = new Promise(resolve => { finish = resolve; });
  let generations = 0;
  const worker = createAiJobs({ owner: () => ownerId, generate: async () => { generations++; await gate; return { subject: 'Generated subject', body: 'Generated email', missing_information: [] }; } });
  const pending = worker.run(job.id);
  for (let i = 0; i < 100; i++) {
    const row = (await (await request(`/${job.id}`)).json()).job;
    if (row.status === 'running') break;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  const running = await request(`/${job.id}`); assert.equal((await running.json()).job.status, 'running');
  await worker.run(job.id); assert.equal(generations, 1); // A second worker cannot claim the running task.
  finish(); await pending;
  const completed = (await (await request('/latest')).json()).job;
  assert.equal(completed.status, 'completed'); assert.equal(completed.result.body, 'Generated email');
  await worker.run(job.id); assert.equal(generations, 1);
  const edits = { ...input, to_email: 'reviewed@example.test', subject: 'Reviewed subject', body: 'Reviewed text' };
  assert.equal((await request(`/${job.id}`, json('PATCH', edits))).status, 200);
  const saved = (await (await request('/latest')).json()).job;
  assert.equal(saved.input.to_email, edits.to_email); assert.equal(saved.result.body, edits.body);
  const otherJob = await aiJobs.enqueue(otherId, { kind: 'compose', input });
  assert.equal((await request(`/${otherJob.id}`)).status, 404);
  const next = await aiJobs.enqueue(ownerId, { kind: 'compose', input });
  await pool.query("update email_ai_jobs set status='running' where id=$1", [next.id]);
  const restarted = createAiJobs({ owner: () => ownerId, generate: async () => ({ subject: 'After restart', body: 'Recovered unsent draft', missing_information: [] }) });
  await restarted.run(next.id);
  assert.equal((await (await request('/latest')).json()).job.result.body, 'Recovered unsent draft');
  await request(`/${next.id}/archive`, { method: 'POST' });
  assert.equal((await (await request('/latest')).json()).job, null); // Previous completed compose jobs do not reappear.
  const failure = await aiJobs.enqueue(ownerId, { kind: 'compose', input });
  await createAiJobs({ owner: () => ownerId, generate: async () => { throw new Error('private provider details'); } }).run(failure.id);
  const failed = (await (await request(`/${failure.id}`)).json()).job;
  assert.equal(failed.status, 'failed'); assert.equal(failed.input.body, 'Keep text'); assert.doesNotMatch(failed.error, /private provider/);
  assert.equal((await pool.query('select count(*)::int as count from messages')).rows[0].count, 0);
  assert.equal((await pool.query('select count(*)::int as count from reply_drafts')).rows[0].count, 0);
  const { createDraftStore } = await import('./store.js');
  const { createDraftService } = await import('./service.js');
  const { draftService } = await import('./runtime.js');
  const { replyDraftRouter } = await import('./routes.js');
  app.use('/api/reply-drafts', replyDraftRouter);
  const sourceId = randomUUID();
  const snapshot = { channel: 'email', key: `email-thread:${sourceId}`, ownerId, recipient: 'client@example.test', incomingId: sourceId,
    messages: [{ id: sourceId, direction: 'received', text: 'Can you help with my event?' }] };
  t.mock.method(draftService, 'snapshot', async () => snapshot);
  t.mock.method(draftService, 'observe', async () => null);
  const store = createDraftStore();
  let finishReply; let replyGenerations = 0;
  const replyGate = new Promise(resolve => { finishReply = resolve; });
  const service = createDraftService({ store, adapters: { email: { snapshot: async () => snapshot } }, enabled: async () => false,
    generate: async () => { replyGenerations++; await replyGate; return { body: 'What date and venue are you planning?', missing_information: [] }; } });
  const replyWorker = createAiJobs({ owner: () => ownerId, service });
  const replyJob = await replyWorker.enqueue(ownerId, { kind: 'reply', input: { action: 'draft', channel: 'email', source_id: sourceId } });
  const generating = replyWorker.run(replyJob.id);
  for (let i = 0; i < 100; i++) {
    if ((await pool.query('select * from reply_drafts')).rows[0]?.status === 'generating') break;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  try {
    const status = await Promise.race([
      fetch(base.replace('/api/email-ai-jobs','') + `/api/reply-drafts/conversation?channel=email&source_id=${sourceId}`, { headers: { 'x-test-user': ownerId } }),
      new Promise((_, reject) => { const timer = setTimeout(() => reject(new Error('Status read waited for generation lock')), 1000); timer.unref(); }),
    ]);
    assert.equal(status.status, 200); assert.equal((await status.json()).draft.status, 'generating');
  } finally { finishReply(); await generating; }
  const pendingReply = (await store.list())[0]; assert.equal(pendingReply.status, 'pending');
  const reviseInput = { action: 'revise', draft_id: pendingReply.id, revision: pendingReply.revision, instruction: 'Shorten it', source_id: sourceId, channel: 'email' };
  const revise = await replyWorker.enqueue(ownerId, { kind: 'reply', input: reviseInput });
  await pool.query("update email_ai_jobs set status='running' where id=$1", [revise.id]);
  await pool.query("update reply_drafts set status='generating',revision=revision+1 where id=$1", [pendingReply.id]);
  await replyWorker.run(revise.id);
  assert.equal((await store.byId(pendingReply.id)).status, 'pending'); assert.equal(replyGenerations, 2);
  const current = await store.byId(pendingReply.id);
  const committed = await replyWorker.enqueue(ownerId, { kind: 'reply', input: { ...reviseInput, revision: current.revision } });
  await pool.query("update email_ai_jobs set status='running' where id=$1", [committed.id]);
  await pool.query("update reply_drafts set status='pending',revision=revision+1,body='Already completed before restart' where id=$1", [pendingReply.id]);
  await replyWorker.run(committed.id);
  const restored = (await (await request(`/${committed.id}`)).json()).job;
  assert.equal(restored.result.body, 'Already completed before restart'); assert.equal(replyGenerations, 2);

  const { createSendMessageHandler } = await import('../contact/sendMessage.js');
  let deliveries = 0;
  const send = createSendMessageHandler({ send: async () => { deliveries++; return { success: true, message_ids: ['confirmed-test-id'] }; }, record: async () => ({ id: randomUUID() }) });
  const response = () => ({ code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } });
  const sendRequest = { session: { user: { id: ownerId } }, body: { ai_job_id: failure.id, to_email: 'client@example.test', subject: 'Reviewed', body: 'My reviewed email' } };
  const sent = response(); await send(sendRequest, sent); assert.equal(sent.code, 201);
  assert.ok((await pool.query('select archived_at from email_ai_jobs where id=$1', [failure.id])).rows[0].archived_at);
  const duplicate = response(); await send(sendRequest, duplicate); assert.equal(duplicate.code, 409); assert.equal(deliveries, 1);

});
