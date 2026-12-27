import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { replyDraftRouter } from './routes.js';
import { pool } from '../db/pool.js';
import { draftingEnabled, draftService, recoverEmailDrafts } from './runtime.js';
async function invoke(method, path, { user, body, query = {} } = {}) {
  const route = replyDraftRouter.stack.find(layer => layer.route?.path === path && layer.route.methods[method.toLowerCase()]);
  assert.ok(route, `${method} ${path} route exists`);
  const handler = route.route.stack.at(-1).handle;
  const req = { method: method.toUpperCase(), route: { path }, params: {}, query, body, session: user ? { user: { id: user } } : undefined };
  const res = { code: 200, headers: {}, set(name, value) { this.headers[name] = value; return this; }, status(code) { this.code = code; return this; }, json(value) { this.body = value; return this; } };
  await handler(req, res);
  return res;
}
const id = '22222222-2222-4222-8222-222222222222';
test('HTTP: draft data, audit and sending are administrator-only; tampered approval is rejected', async () => {
  const previousMaster = process.env.MASTER_USER_ID;
  process.env.MASTER_USER_ID = 'business-admin';
  const originalQuery = pool.query; const originalConnect = pool.connect;
  const row = { id, channel: 'email', conversation_key: 'thread', incoming_id: 'incoming', source_id: id, body: 'Reviewed text', recipient: 'client@example.com', revision: 1, status: 'pending' };
  let queries = 0;
  pool.query = async () => { queries += 1; return { rows: [row] }; };
  pool.connect = async () => ({ query: async sql => { queries += 1; return { rows: sql.includes('select * from reply_drafts') ? [row] : [] }; }, release() {} });
  try {
    for (const [user, expected] of [[null, 401], ['publicly-registered', 403]]) {
      for (const path of ['', `/${id}/events`, `/${id}/approve-and-send`]) {
        const res = { code: 200, status(code) { this.code = code; return this; }, json() {} };
        replyDraftRouter.stack[0].handle({ session: user ? { user: { id: user } } : undefined }, res, () => assert.fail('unauthorized request passed'));
        assert.equal(res.code, expected);
      }
    }
    assert.equal(queries, 0);
    const response = await invoke('post', '/:id/approve-and-send', { user: 'business-admin', body: { ...row, body: 'Changed after review', confirm: true } });
    assert.equal(response.code, 409); assert.match(response.body.error, /exact current reply/);
    const layer = replyDraftRouter.stack.find(item => item.route?.path === '/:id/approve-and-send');
    const handler = layer.route.stack.at(-1).handle;
    const missingId = { code: 200, status(code) { this.code = code; return this; }, json(value) { this.body = value; } };
    await handler({ params: { id: 'invalid' }, body: {}, session: { user: { id: 'business-admin' } } }, missingId);
    assert.equal(missingId.code, 400);
  } finally {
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
    if (sql.includes('to_regclass')) return { rows: [{ ready: true }] };
    if (sql.includes('insert into app_settings')) { saved = JSON.parse(values[0]); writes += 1; return { rows: [] }; }
    if (sql.includes("key='reply_drafting'")) return { rows: saved ? [{ value: saved }] : [] };
    if (sql.includes('select * from reply_drafts')) return { rows: [] };
    if (sql.includes('select count(*)')) return { rows: [{ count: '0' }] };
    throw new Error(`Unexpected query while drafting is disabled: ${sql}`);
  });
  for (const [user, status] of [[null, 401], ['publicly-registered', 403]]) {
    const response = { code: 200, status(code) { this.code = code; return this; }, json() {} };
    replyDraftRouter.stack[0].handle({ session: user ? { user: { id: user } } : undefined }, response, () => assert.fail('unauthorized request passed'));
    assert.equal(response.code, status);
  }
  assert.equal(writes, 0);
  assert.equal(await draftingEnabled(), true);
  for (const enabled of [false, true, false]) {
    const response = await invoke('put', '/settings', { user: 'business-admin', body: { enabled } });
    assert.equal(response.code, 200);
    assert.equal(response.body.enabled, enabled);
    const state = await invoke('get', '/', { user: 'business-admin' });
    assert.equal(state.body.enabled, enabled);
    assert.equal(await draftingEnabled(), enabled);
  }
  const invalid = await invoke('put', '/settings', { user: 'business-admin', body: { enabled: 'true' } });
  assert.equal(invalid.code, 400);
  assert.equal(writes, 3);
  assert.equal(await draftService.observe('email', 'incoming'), null);
  assert.equal(await draftService.observe('instagram', 'thread'), null);
  await recoverEmailDrafts();
});

 test('HTTP: missing schema returns a setup status before loading Instagram', async t => {
  let snapshots = 0;
  t.mock.method(pool, 'query', async sql => { assert.match(sql, /to_regclass/); return { rows: [{ ready: false }] }; });
  t.mock.method(draftService, 'snapshot', async () => { snapshots += 1; throw new Error('Must not contact Instagram'); });
  for (const path of ['/', '/conversation']) {
    const response = await invoke('get', path, { query: { channel: 'instagram', source_id: 'thread' } });
    assert.equal(response.code, 200);
    assert.equal(response.body.available, false);
    assert.equal(response.body.draft, null);
    assert.match(response.body.error, /apps\/server\/schema\.sql/);
  }
  assert.equal(snapshots, 0);
});

test('HTTP: unexpected database errors are not reported as an empty healthy inbox', async t => {
  t.mock.method(pool, 'query', async () => { throw new Error('connection lost'); });
  const response = await invoke('get', '/');
  assert.equal(response.code, 503);
});
