import test from 'node:test';
import assert from 'node:assert/strict';
import { createDraftSenders } from './senders.js';
const previousMaster = process.env.MASTER_USER_ID;
process.env.MASTER_USER_ID = 'owner';
test.after(() => { if (previousMaster === undefined) delete process.env.MASTER_USER_ID; else process.env.MASTER_USER_ID = previousMaster; });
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
  const send = await senders.email.prepare({ ownerId: 'owner', recipient: 'client@example.com' }, { id: 'draft', revision: 1, body: 'Text' });
  await assert.rejects(send(), /unconfirmed_delivery/);
});
test('email signatures are appended once and saved exactly as delivered', async () => {
  let delivered; let recorded;
  const senders = createDraftSenders({ loadEmail: async () => ({ sendEmail: async options => { delivered = options; return { success: true, message_ids: ['provider-id'] }; } }), recordEmail: async (...args) => { recorded = args; } });
  const snapshot = { ownerId: 'owner', recipient: 'client@example.com', emailSignature: 'Ryan Waddell\nWaddell Sound & Lights' };
  const send = await senders.email.prepare(snapshot, { id: 'draft', revision: 1, body: 'Thanks for the details.' });
  await send();
  assert.equal(delivered.text, 'Thanks for the details.\n\n-- \nRyan Waddell\nWaddell Sound & Lights');
  assert.equal(recorded[4], delivered.text);
  const alreadySigned = await senders.email.prepare(snapshot, { id: 'draft', revision: 2, body: delivered.text });
  await alreadySigned();
  assert.equal(recorded[4], 'Thanks for the details.\n\n-- \nRyan Waddell\nWaddell Sound & Lights');
});
test('non-master owners cannot prepare email or send after the configured master changes', async () => {
  const senders = createDraftSenders({ loadEmail: async () => ({ sendEmail: () => assert.fail('email must not be sent') }) });
  await assert.rejects(senders.email.prepare({ ownerId: 'other' }, {}), { status: 403 });
  const send = await senders.email.prepare({ ownerId: 'owner' }, { id: 'draft', revision: 1, body: 'Text' });
  process.env.MASTER_USER_ID = 'different-owner';
  try { await assert.rejects(send(), { status: 403 }); }
  finally { process.env.MASTER_USER_ID = 'owner'; }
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
