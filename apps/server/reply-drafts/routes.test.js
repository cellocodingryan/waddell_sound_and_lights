import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { replyDraftRouter } from './routes.js';
import { pool } from '../db/pool.js';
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
