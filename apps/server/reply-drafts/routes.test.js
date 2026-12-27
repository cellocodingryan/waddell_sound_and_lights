import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { replyDraftRouter } from './routes.js';
import { pool } from '../db/pool.js';
import { draftingEnabled, draftService, recoverEmailDrafts } from './runtime.js';
const id = '22222222-2222-4222-8222-222222222222';
test('HTTP: draft data, audit and sending are administrator-only; tampered approval is rejected', async () => {
  const previousMaster = process.env.MASTER_USER_ID;
  process.env.MASTER_USER_ID = 'business-admin';
  const originalQuery = pool.query; const originalConnect = pool.connect;
  const row = { id, channel: 'email', conversation_key: 'thread', incoming_id: 'incoming', source_id: id, body: 'Reviewed text', recipient: 'client@example.com', revision: 1, status: 'pending' };
  let queries = 0;
  pool.query = async () => { queries += 1; return { rows: [row] }; };
  pool.connect = async () => ({ query: async sql => { queries += 1; return { rows: sql.includes('select * from reply_drafts') ? [row] : [] }; }, release() {} });
  const app = express(); app.use(express.json()); app.use((req, res, next) => { if (req.get('x-test-user')) req.session = { user: { id: req.get('x-test-user') } }; next(); });
  app.use('/api/reply-drafts', replyDraftRouter);
  const server = await new Promise(resolve => { const value = app.listen(0, '127.0.0.1', () => resolve(value)); });
  const base = `http://127.0.0.1:${server.address().port}/api/reply-drafts`;
  try {
    for (const [user, expected] of [[null, 401], ['publicly-registered', 403]]) {
      for (const path of ['', `/${id}/events`, `/${id}/approve-and-send`]) {
        const res = await fetch(`${base}${path}`, { method: path.endsWith('send') ? 'POST' : 'GET', headers: user ? { 'x-test-user': user } : {} });
        assert.equal(res.status, expected);
      }
    }
    assert.equal(queries, 0);
    const response = await fetch(`${base}/${id}/approve-and-send`, { method: 'POST', headers: { 'x-test-user': 'business-admin', 'Content-Type': 'application/json' }, body: JSON.stringify({ ...row, body: 'Changed after review', confirm: true }) });
    assert.equal(response.status, 409); assert.match((await response.json()).error, /exact current reply/);
    const missingId = await fetch(`${base}/invalid/approve-and-send`, { method: 'POST', headers: { 'x-test-user': 'business-admin', 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(missingId.status, 400);
  } finally {
    server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
    pool.query = originalQuery; pool.connect = originalConnect;
    if (previousMaster === undefined) delete process.env.MASTER_USER_ID; else process.env.MASTER_USER_ID = previousMaster;
  }
});

test('HTTP: administrators control drafting through the persisted setting for every channel', async (t) => {
  const previousMaster = process.env.MASTER_USER_ID;
  process.env.MASTER_USER_ID = 'business-admin';
  t.after(() => {
    if (previousMaster === undefined) delete process.env.MASTER_USER_ID; else process.env.MASTER_USER_ID = previousMaster;
  });
  let saved;
  let writes = 0;
  t.mock.method(pool, 'query', async (sql, values) => {
    if (sql.includes('insert into app_settings')) { saved = JSON.parse(values[0]); writes += 1; return { rows: [] }; }
    if (sql.includes("key='reply_drafting'")) return { rows: saved ? [{ value: saved }] : [] };
    if (sql.includes('select * from reply_drafts')) return { rows: [] };
    if (sql.includes('select count(*)')) return { rows: [{ count: '0' }] };
    throw new Error(`Unexpected query while drafting is disabled: ${sql}`);
  });
  const app = express(); app.use(express.json());
  app.use((req, res, next) => { if (req.get('x-test-user')) req.session = { user: { id: req.get('x-test-user') } }; next(); });
  app.use('/api/reply-drafts', replyDraftRouter);
  const server = await new Promise(resolve => { const value = app.listen(0, '127.0.0.1', () => resolve(value)); });
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  const base = `http://127.0.0.1:${server.address().port}/api/reply-drafts`;
  const headers = { 'x-test-user': 'business-admin', 'Content-Type': 'application/json' };
  for (const [user, status] of [[null, 401], ['publicly-registered', 403]]) {
    const response = await fetch(`${base}/settings`, { method: 'PUT', headers: { ...headers, 'x-test-user': user || '' }, body: '{"enabled":false}' });
    assert.equal(response.status, status);
  }
  assert.equal(writes, 0);
  assert.equal(await draftingEnabled(), true);
  for (const enabled of [false, true, false]) {
    const response = await fetch(`${base}/settings`, { method: 'PUT', headers, body: JSON.stringify({ enabled }) });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).enabled, enabled);
    const state = await (await fetch(base, { headers })).json();
    assert.equal(state.enabled, enabled);
    assert.equal(await draftingEnabled(), enabled);
  }
  const invalid = await fetch(`${base}/settings`, { method: 'PUT', headers, body: '{"enabled":"true"}' });
  assert.equal(invalid.status, 400);
  assert.equal(writes, 3);
  assert.equal(await draftService.observe('email', 'incoming'), null);
  assert.equal(await draftService.observe('instagram', 'thread'), null);
  await recoverEmailDrafts();
});
