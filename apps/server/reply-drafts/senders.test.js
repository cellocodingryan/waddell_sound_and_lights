import test from 'node:test';
import assert from 'node:assert/strict';
import { createDraftSenders } from './senders.js';
test('email sends exactly the approved text to a single recipient and stores the confirmed provider ID', async () => {
  let options; let record;
  const senders = createDraftSenders({ loadEmail: async () => ({ sendEmail: async value => { options = value; return { success: true, message_ids: ['provider-1'] }; } }), recordEmail: async (...args) => { record = args; } });
  const snapshot = { recipient: 'client@example.com', ownerId: 'owner', subject: 'Re: Show', emailMessageId: '<incoming@example.com>' };
  const draft = { id: 'draft-id', revision: 3, body: 'Reviewed exact text\nWith a newline.' };
  const send = await senders.email.prepare(snapshot, draft);
  assert.equal(options, undefined);
  assert.equal((await send()).messageId, 'provider-1'); assert.equal(options.text, draft.body); assert.equal(options.to, snapshot.recipient);
  assert.equal(options.inReplyTo, snapshot.emailMessageId); assert.equal(record[4], draft.body); assert.match(options.messageId, /draft-draft-id-3@/);
});
test('email without confirmation cannot be reported as sent', async () => {
  const senders = createDraftSenders({ loadEmail: async () => ({ sendEmail: async () => ({}) }), recordEmail: () => assert.fail('not confirmed') });
  const send = await senders.email.prepare({ recipient: 'client@example.com' }, { id: 'draft', revision: 1, body: 'Text' });
  await assert.rejects(send(), /unconfirmed_delivery/);
});
test('Instagram rechecks current connection and propagates platform rejection/window restrictions', async () => {
  const connection = { accountId: '789', pageId: '123' };
  const snapshot = { accountId: '789', pageId: '123', recipient: '456' };
  let sends = 0;
  const senders = createDraftSenders({ getConnection: async () => connection, messagingConnection: async value => value,
    makeApi: () => async (path, body) => { sends += 1; assert.equal(body.recipient.id, snapshot.recipient); throw Object.assign(new Error('window closed'), { metaRejected: true, metaCode: 10 }); } });
  await assert.rejects(senders.instagram.prepare({ ...snapshot, accountId: 'different' }, { body: 'Reviewed text' }), /account changed/);
  assert.equal(sends, 0);
  const send = await senders.instagram.prepare(snapshot, { body: 'Reviewed text' });
  await assert.rejects(send(), error => error.definitelyRejected === true); assert.equal(sends, 1);
});
