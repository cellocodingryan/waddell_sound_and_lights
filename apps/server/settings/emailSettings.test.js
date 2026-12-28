import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { once } from 'node:events';
import { pool } from '../db/pool.js';
import { settingsRouter } from './settings.routes.js';
import { withEmailSignature } from './emailSettings.js';

test('plain-text signatures append once, preserve newlines and can be disabled', () => {
  const signature = 'Ryan Waddell\nWaddell Sound & Lights';
  const signed = 'Thanks for the details.\n\n-- \n' + signature;
  assert.equal(withEmailSignature('Thanks for the details.', signature), signed);
  assert.equal(withEmailSignature(signed, signature), signed);
  assert.equal(withEmailSignature('Message', ''), 'Message');
  assert.equal(withEmailSignature('Message', '   '), 'Message');
  assert.equal(withEmailSignature('Approved text\n', ''), 'Approved text\n');
  assert.equal(withEmailSignature('Approved text\n', 'Ryan'), 'Approved text\n\n\n-- \nRyan');
  assert.equal(withEmailSignature('Message', '<script>literal text</script>'), 'Message\n\n-- \n<script>literal text</script>');
});

test('signature settings require a session, isolate users, validate edits and retain saved values on errors', async t => {
  const previous = process.env.MASTER_USER_ID;
  process.env.MASTER_USER_ID = 'master';
  t.after(() => { if (previous === undefined) delete process.env.MASTER_USER_ID; else process.env.MASTER_USER_ID = previous; });
  const signatures = new Map([['master', 'Ryan'], ['member', 'Member signature']]);
  let failUpdate = false;
  t.mock.method(pool, 'query', async (sql, values) => {
    if (sql.includes('pg_advisory_')) return { rows: [] };
    if (sql.startsWith('select email_signature')) return { rows: [{ email_signature: signatures.get(values[0]) }] };
    if (sql.startsWith('update users set email_signature')) {
      if (failUpdate) throw new Error('storage unavailable');
      signatures.set(values[1], values[0]);
      return { rows: [{ email_signature: values[0] }] };
    }
    throw new Error('Unexpected query');
  });
  t.mock.method(pool, 'connect', async () => ({ query: (...args) => pool.query(...args), release() {} }));
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { if (req.get('x-test-user')) req.session = { user: { id: req.get('x-test-user') } }; next(); });
  app.use('/api/settings', settingsRouter);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const endpoint = `http://127.0.0.1:${server.address().port}/api/settings/email`;
  const request = (user, body) => fetch(endpoint, { method: body === undefined ? 'GET' : 'PUT',
    headers: { 'Content-Type': 'application/json', ...(user ? { 'x-test-user': user } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  assert.equal((await request(null)).status, 401);
  assert.equal((await request(null, { email_signature: 'No session' })).status, 401);
  assert.equal((await (await request('master')).json()).email_enabled, true);
  const member = await (await request('member')).json();
  assert.equal(member.email_signature, 'Member signature');
  assert.equal(member.email_enabled, false);
  assert.equal(member.sender, null);
  const saved = await (await request('member', { user_id: 'master', email_signature: '  New signature\r\nSecond line  ' })).json();
  assert.equal(saved.email_signature, 'New signature\nSecond line');
  assert.equal(signatures.get('master'), 'Ryan');
  assert.equal((await (await request('member')).json()).email_signature, saved.email_signature);
  for (const invalid of [null, 123, {}, 'x'.repeat(4001)]) assert.equal((await request('member', { email_signature: invalid })).status, 400);
  failUpdate = true;
  assert.equal((await request('member', { email_signature: 'Unsaved edit' })).status, 500);
  assert.equal(signatures.get('member'), saved.email_signature);
  failUpdate = false;
  assert.equal((await (await request('member', { email_signature: '' })).json()).email_signature, '');
});
