import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { once } from 'node:events';
import { pool } from '../db/pool.js';

test('document email and mailbox administration reject non-master users before side effects', async t => {
  const previousMaster = process.env.MASTER_USER_ID;
  const previousToken = process.env.MAILTRAP_TOKEN;
  process.env.MASTER_USER_ID = 'master';
  process.env.MAILTRAP_TOKEN ||= 'test-placeholder';
  t.after(() => {
    if (previousMaster === undefined) delete process.env.MASTER_USER_ID; else process.env.MASTER_USER_ID = previousMaster;
    if (previousToken === undefined) delete process.env.MAILTRAP_TOKEN; else process.env.MAILTRAP_TOKEN = previousToken;
  });
  t.mock.method(pool, 'query', () => assert.fail('Unauthorized requests must not access the database'));
  const { showsRouter } = await import('../shows/shows.routes.js');
  const { messagesRouter } = await import('./messages.routes.js');
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { if (req.get('x-test-user')) req.session = { user: { id: req.get('x-test-user') } }; next(); });
  app.use('/api/shows', showsRouter);
  app.use('/api/email', messagesRouter);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  for (const path of ['/api/shows/invalid-id/document/send', '/api/email/messages/reclassify']) {
    assert.equal((await fetch(base + path, { method: 'POST' })).status, 401);
    assert.equal((await fetch(base + path, { method: 'POST', headers: { 'x-test-user': 'member' } })).status, 403);
  }
  assert.equal((await fetch(base + '/api/shows/invalid-id/document/send', { method: 'POST', headers: { 'x-test-user': 'master' } })).status, 400);
});
