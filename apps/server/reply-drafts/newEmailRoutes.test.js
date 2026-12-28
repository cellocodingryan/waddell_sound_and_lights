import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { once } from 'node:events';
import { replyDraftRouter } from './routes.js';
import { pool } from '../db/pool.js';

test('new email drafting is master-only, works with automatic replies disabled, and never sends or saves messages', async t => {
  const previous = process.env.MASTER_USER_ID;
  process.env.MASTER_USER_ID = 'master';
  t.after(() => { if (previous === undefined) delete process.env.MASTER_USER_ID; else process.env.MASTER_USER_ID = previous; });
  const query = t.mock.method(pool, 'query', async sql => {
    if (sql.includes('create table if not exists app_settings')) return { rows: [] };
    if (sql.includes("key = 'llm_models'")) return { rows: [{ value: { message_replies: 'email-test-model' } }] };
    assert.fail(`Drafting must not query message storage or reply automation: ${sql}`);
  });
  t.mock.method(pool, 'connect', () => assert.fail('Drafting must not send or record messages'));
  const realFetch = globalThis.fetch;
  let generations = 0;
  let failProvider = false;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (String(url).endsWith('/v1/chat/completions')) {
      generations += 1;
      if (failProvider) return new Response('{}', { status: 503 });
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ subject: 'An introduction', body: 'Hello from our team.', missing_information: [] }) } }] }));
    }
    return realFetch(url, options);
  });
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { if (req.get('x-test-user')) req.session = { user: { id: req.get('x-test-user') } }; next(); });
  app.use('/api/reply-drafts', replyDraftRouter);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const endpoint = `http://127.0.0.1:${server.address().port}/api/reply-drafts/compose`;
  const request = (user, payload = { prompt: 'Introduce the business.' }) => fetch(endpoint, { method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(user ? { 'x-test-user': user } : {}) }, body: JSON.stringify(payload) });
  assert.equal((await request(null)).status, 401);
  assert.equal((await request('member')).status, 403);
  assert.equal(generations, 0); assert.equal(query.mock.callCount(), 0);
  assert.equal((await request('master', { prompt: '' })).status, 400);
  const response = await request('master');
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).draft, { subject: 'An introduction', body: 'Hello from our team.', missing_information: [] });
  assert.equal(generations, 1);
  failProvider = true;
  const failure = await request('master');
  assert.equal(failure.status, 503);
  assert.match((await failure.json()).error, /Your existing text is preserved/);
});
