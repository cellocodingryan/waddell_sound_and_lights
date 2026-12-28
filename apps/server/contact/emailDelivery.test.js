import test from 'node:test';
import assert from 'node:assert/strict';
import { createReplyMessageHandler } from './sendMessage.js';
import { buildEmailConversations } from './emailConversations.js';
import { emailSnapshot } from '../reply-drafts/adapters.js';
import { createDraftSenders } from '../reply-drafts/senders.js';

const previousToken = process.env.MAILTRAP_TOKEN;
process.env.MAILTRAP_TOKEN ||= 'test-only-placeholder';
const { sendEmail } = await import('../email/sendEmail.js');
const { mailTransport } = await import('../email/mailtrapClient.js');
if (previousToken === undefined) delete process.env.MAILTRAP_TOKEN;

const ownerId = '11111111-1111-4111-8111-111111111111';
const rootId = '22222222-2222-4222-8222-222222222222';
const latestId = '33333333-3333-4333-8333-333333333333';

for (const mode of ['manual', 'AI draft']) {
  test(`${mode} replies keep the subject and thread through the real Mailtrap transport`, async t => {
    const previousOwner = process.env.MASTER_USER_ID;
    process.env.MASTER_USER_ID = ownerId;
    t.after(() => {
      if (previousOwner === undefined) delete process.env.MASTER_USER_ID;
      else process.env.MASTER_USER_ID = previousOwner;
    });
    const rows = [
      { id: rootId, from_user_id: 'client', to_user_id: ownerId, from_email: 'client@example.test', to_email: 'office@example.test',
        subject: 'Show contract', body: 'Can you provide sound?', email_message_id: '<root@example.test>', created_at: '2026-12-20T12:00:00Z' },
      { id: latestId, from_user_id: 'client', to_user_id: ownerId, from_email: 'client@example.test', to_email: 'office@example.test',
        subject: '  ', body: 'Can you include microphones?', email_message_id: '<latest@example.test>',
        email_in_reply_to: '<root@example.test>', email_references: ['<root@example.test>'], created_at: '2026-12-21T12:00:00Z' },
    ];
    const signature = 'Ryan Waddell\nWaddell Sound & Lights';
    const query = async sql => ({ rows: sql.includes('select m.id') ? rows : sql.startsWith('select email_signature') ? [{ email_signature: signature }] : [] });
    const client = { query, release() {} };
    const db = { query, connect: async () => client };
    const payloads = [];
    t.mock.method(mailTransport.transporter.client.axios, 'post', async (_url, payload) => {
      payloads.push(payload);
      return { success: true, message_ids: ['provider-id'] };
    });
    const record = async (from, to, _name, subject, body, options) => {
      const saved = { id: 'saved-reply', from_user_id: from, to_user_id: 'client', from_email: 'office@example.test', to_email: to,
        subject, body, email_message_id: options.emailMessageId, email_in_reply_to: options.inReplyTo,
        email_references: options.references, created_at: '2026-12-22T12:00:00Z' };
      rows.push(saved);
      return saved;
    };
    const text = 'Yes, we can include two microphones.';
    if (mode === 'manual') {
      const handler = createReplyMessageHandler({ db, send: sendEmail, record });
      const res = { code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
      // Selecting an older message must still reply to the latest incoming email.
      await handler({ session: { user: { id: ownerId } }, params: { id: rootId }, body: { body: text } }, res);
      assert.equal(res.code, 201);
      assert.equal(res.body.ok, true);
    } else {
      const snapshot = await emailSnapshot(rootId, db);
      const senders = createDraftSenders({ loadEmail: async () => ({ sendEmail }), recordEmail: record });
      const send = await senders.email.prepare(snapshot, { id: 'reviewed-draft', revision: 1, body: text }, { db });
      assert.deepEqual(await send(), { messageId: 'provider-id' });
    }
    assert.equal(payloads.length, 1);
    const payload = payloads[0];
    assert.equal(payload.subject, 'Re: Show contract');
    assert.equal(payload.text, `${text}\n\n-- \n${signature}`);
    assert.equal(payload.to[0].email, 'client@example.test');
    assert.equal(payload.headers['In-Reply-To'], '<latest@example.test>');
    assert.equal(payload.headers.References, '<root@example.test> <latest@example.test>');
    assert.equal(payload.headers['Message-ID'], rows.at(-1).email_message_id);
    assert.equal(rows.at(-1).subject, payload.subject);
    const threads = buildEmailConversations(rows, ownerId);
    assert.equal(threads.length, 1);
    assert.equal(threads[0].messages.length, 3);
    assert.equal(threads[0].messages.at(-1).direction, 'sent');
    assert.equal(threads[0].needs_reply, false);
  });
}
