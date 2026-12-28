import test from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../db/pool.js';
import { messagesInbox } from './getMessages.js';
import { draftService } from '../reply-drafts/runtime.js';

test('the inbox offers and schedules AI drafts only for eligible unanswered incoming email', async t => {
  const previous = process.env.MASTER_USER_ID;
  process.env.MASTER_USER_ID = 'office';
  t.after(() => { if (previous === undefined) delete process.env.MASTER_USER_ID; else process.env.MASTER_USER_ID = previous; });
  let rows = [];
  t.mock.method(pool, 'query', async sql => ({ rows: sql.includes('select m.id') ? rows : [] }));
  const observe = t.mock.method(draftService, 'observe', async () => null);
  const incoming = { id: 'incoming', from_user_id: 'client', to_user_id: 'office', from_email: 'client@example.test', to_email: 'office@example.test',
    subject: 'Event', body: 'Can you help?', email_message_id: '<incoming@example.test>', created_at: '2026-12-20T12:00:00Z' };
  const sent = { ...incoming, id: 'sent', from_user_id: 'office', to_user_id: 'client', from_email: 'office@example.test', to_email: 'client@example.test',
    email_message_id: '<sent@example.test>', email_in_reply_to: incoming.email_message_id, created_at: '2026-12-21T12:00:00Z' };
  for (const [messages, userId, expected] of [
    [[incoming], 'office', true],
    [[sent], 'office', false],
    [[incoming, sent], 'office', false],
    [[{ ...incoming, delivery_channel: 'platform' }], 'office', false],
    [[{ ...incoming, is_filtered: true }], 'office', false],
    [[{ ...incoming, email_reply_to: 'one@example.test, two@example.test' }], 'office', false],
    [[{ ...incoming, to_user_id: 'member' }], 'member', false],
  ]) {
    rows = messages;
    const callsBefore = observe.mock.callCount();
    const res = { set() { return this; }, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
    await messagesInbox({ session: { user: { id: userId } }, query: { includeFiltered: 'true' } }, res);
    assert.equal(res.body.conversations[0].can_draft_reply, expected);
    await new Promise(resolve => setImmediate(resolve));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(observe.mock.callCount() - callsBefore, expected ? 1 : 0);
  }
});
