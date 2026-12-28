import test from 'node:test';
import assert from 'node:assert/strict';
import { buildEmailConversations, messageContent, messageIds, replyHeaders, replySubject, singleAddress } from './emailConversations.js';
import { replyContext } from '../reply-drafts/generator.js';
const owner = 'office';
function message(id, extra = {}) {
  return { id, from_user_id: 'client', to_user_id: owner, from_email: 'client@example.test', to_email: 'office@example.test',
    subject: 'Show', body: 'Can you provide sound for our event?', email_message_id: `<${id}@example.test>`,
    created_at: '2026-12-20T12:00:00Z', ...extra };
}
test('reply IDs group changed subjects and missing ancestors, while identical subjects stay separate', () => {
  const original = message('root');
  const sent = message('sent', { from_user_id: owner, email_in_reply_to: original.email_message_id, subject: 'A different subject', created_at: '2026-12-21T12:00:00Z' });
  const followup = message('followup', { email_references: ['<root@example.test>', '<sent@example.test>'], created_at: '2026-12-22T12:00:00Z' });
  const unrelated = message('other');
  const missing1 = message('orphan1', { email_in_reply_to: '<missing@example.test>' });
  const missing2 = message('orphan2', { email_references: ['<missing@example.test>'] });
  const threads = buildEmailConversations([followup, unrelated, sent, missing1, original, missing2], owner);
  assert.equal(threads.length, 3);
  const conversation = threads.find(thread => thread.message_ids.includes('root'));
  assert.deepEqual(conversation.messages.map(item => item.id), ['root', 'sent', 'followup']);
  assert.deepEqual(conversation.messages.map(item => item.direction), ['received', 'sent', 'received']);
  assert.equal(conversation.latest_incoming_id, 'followup'); assert.equal(conversation.needs_reply, true);
  const missing = threads.find(thread => thread.message_ids.includes('orphan1'));
  assert.equal(missing.messages.length, 2); assert.equal(missing.history_incomplete, true);
  assert.deepEqual(missing.missing_message_ids, ['<missing@example.test>']);
});
test('provider IDs are namespaced, stable identities deduplicate and equal content remains distinct', () => {
  const shared = { email_provider: 'provider-a', email_thread_id: 't1' };
  const threads = buildEmailConversations([message('one', shared), message('two', shared), message('duplicate', { ...shared, email_message_id: '<one@example.test>' }),
    message('three', { email_provider: 'provider-b', email_thread_id: 't1' })], owner);
  assert.equal(threads.length, 2);
  assert.equal(threads.find(thread => thread.message_ids.includes('one')).messages.length, 2);
});
test('provider dates order delayed imports; a later external sent reply answers the latest incoming', () => {
  const root = message('root', { email_sent_at: '2026-12-01T10:00:00Z', created_at: '2026-12-25T10:00:00Z' });
  const reply = message('reply', { from_user_id: owner, email_in_reply_to: root.email_message_id,
    email_sent_at: '2026-12-02T10:00:00Z', created_at: '2026-12-24T10:00:00Z' });
  const first = buildEmailConversations([reply, root], owner)[0];
  const second = buildEmailConversations([root, reply], owner)[0];
  assert.deepEqual(first, second);
  assert.deepEqual(first.messages.map(item => item.id), ['root', 'reply']);
  assert.equal(first.needs_reply, false); assert.equal(first.latest_incoming_id, 'root');
});
test('quote normalization preserves signatures, inline answers, forwarded content and the stored original', () => {
  const body = 'The venue changed.\n\nRegards,\nRenée\n\nOn Monday, Staff wrote:\n> Old question\n> More old text\nMy inline answer.\n> Another quote';
  const normalized = messageContent(body);
  assert.equal(normalized.has_quoted_history, true);
  assert.match(normalized.new_text, /Regards,\nRenée/); assert.match(normalized.new_text, /My inline answer/);
  assert.doesNotMatch(normalized.new_text, /Old question|Another quote|Staff wrote/);
  const forward = 'Please review:\n----- Forwarded message -----\nFrom: Venue\nKeep the stage clear.';
  assert.equal(messageContent(forward).new_text, forward);
  const html = messageContent('<p>New question</p><blockquote><p>Old question</p><blockquote>Nested</blockquote></blockquote><p>Signature</p>');
  assert.match(html.new_text, /New question/); assert.match(html.new_text, /Signature/); assert.doesNotMatch(html.new_text, /Old question|Nested/);
  assert.equal(body.includes('Old question'), true);
});
test('reply headers retain References and validate single recipients without header injection', () => {
  assert.deepEqual(replyHeaders({ email_message_id: '<latest@example.test>', email_references: ['<root@example.test>', '<prior@example.test>'] }),
    { inReplyTo: '<latest@example.test>', references: ['<root@example.test>', '<prior@example.test>', '<latest@example.test>'] });
  assert.deepEqual(messageIds('<one@example.test>\r\n <two@example.test> <one@example.test>'), ['<one@example.test>', '<two@example.test>']);
  assert.equal(singleAddress('Client <CLIENT@example.test>'), 'client@example.test');
  assert.equal(singleAddress('a@example.test,b@example.test'), null); assert.equal(singleAddress('a@example.test\r\nBcc: b@example.test'), null);
});
test('reply subjects retain the parent subject or recover the latest known conversation subject', () => {
  assert.equal(replySubject({ subject: '  Show contract  ' }), 'Re: Show contract');
  assert.equal(replySubject({ subject: '  RE: Show contract  ' }), 'RE: Show contract');
  const messages = [{ subject: 'Show' }, { subject: 'Re: Updated show contract' }, { subject: null }];
  assert.equal(replySubject({ subject: null }, messages), 'Re: Updated show contract');
  assert.equal(replySubject({ subject: '  ' }, messages), 'Re: Updated show contract');
  assert.equal(replySubject({ subject: 'New topic' }, messages), 'Re: New topic');
  assert.equal(replySubject({ subject: null }), 'Re: (No subject)');
});
test('model context labels the latest incoming correction and retains recent exchanges with explicit limits', () => {
  const messages = Array.from({ length: 20 }, (_, i) => ({ id: String(i), direction: i % 2 ? 'received' : 'sent', sender: 'sender@example.test', recipients: 'recipient@example.test', timestamp: `2026-12-${i + 1}`, text: `message ${i}` }));
  messages.at(-1).text = 'New correction: use Friday. ' + 'x'.repeat(9000) + 'Final question: do you have microphones?';
  const context = replyContext({ channel: 'email', messages, incomingId: '19', historyIncomplete: true }, 'Keep it short');
  assert.equal(context.latest_incoming_message_id, '19'); assert.equal(context.context_truncated, true); assert.equal(context.history_incomplete, true);
  assert.equal(context.conversation.length, 12);
  const latest = context.conversation.at(-1);
  assert.match(latest.text, /New correction: use Friday/); assert.match(latest.text, /do you have microphones/);
  assert.equal(latest.sender, 'sender@example.test'); assert.equal(latest.direction, 'received'); assert.equal(latest.timestamp, '2026-12-20');
});

test('same-timestamp replies follow their parent and ambiguous forwarded history is retained', () => {
  const thread = buildEmailConversations([message('a-reply', { from_user_id: owner, email_in_reply_to: '<z-parent@example.test>' }), message('z-parent')],owner)[0];
  assert.deepEqual(thread.messages.map(item=>item.id),['z-parent','a-reply']); assert.equal(thread.needs_reply,false);
  const outlook = 'New answer\n-----Original Message-----\nFrom: Staff\nTo: Client\nSubject: Show\n\nOld question';
  assert.equal(messageContent(outlook,{precedingText:['Old question']}).new_text,'New answer');
  assert.match(messageContent(outlook).new_text,/Old question/);
  assert.match(messageContent(outlook+'\nAn inline answer.',{precedingText:['Old question']}).new_text,/inline answer/);
  assert.match(messageContent('Please review\n----- Forwarded message -----\n> Keep this instruction').new_text,/> Keep this instruction/);
});

test('model and UI normalized text decode existing MIME encodings without changing ordinary text', () => {
  assert.equal(messageContent('Caf=C3=A9 event=\r\n details').new_text,'Café event details');
  assert.equal(messageContent('Content-Type: text/plain; charset=iso-8859-1\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\nCaf=E9 event').new_text,'Café event');
  const source='Correction: Friday.\n> Old question';
  assert.equal(messageContent(Buffer.from(source).toString('base64')).new_text,'Correction: Friday.');
  assert.equal(messageContent('x=20 and y=30').new_text,'x=20 and y=30');
});

test('database Date objects preserve milliseconds when ordering near-simultaneous messages', () => {
  const root=message('z-root',{created_at:new Date('2026-12-20T12:00:00.001Z')});
  const followup=message('a-followup',{email_in_reply_to:root.email_message_id,created_at:new Date('2026-12-20T12:00:00.003Z')});
  const between=message('x-sent',{from_user_id:owner,email_in_reply_to:root.email_message_id,created_at:new Date('2026-12-20T12:00:00.002Z')});
  const thread=buildEmailConversations([followup,between,root],owner)[0];
  assert.deepEqual(thread.messages.map(item=>item.id),['z-root','x-sent','a-followup']);
  assert.equal(thread.needs_reply,true);
});

function legacySent(id, extra = {}) {
  return message(id, { from_user_id: owner, to_user_id: 'client', from_email: 'login@example.test',
    to_email: 'client@example.test', subject: 'test1', created_at: '2026-12-27T23:15:57Z', ...extra });
}
test('the reported test1 exchange recovers one thread with missing or replaced reply IDs', () => {
  const original = legacySent('original');
  for (const metadata of [{ email_message_id: null }, { email_in_reply_to: '<provider-replaced-id@example.test>', email_references: ['<provider-replaced-id@example.test>'] }]) {
    const reply = message('incoming', { subject: 'Re: test1', created_at: '2026-12-27T23:16:57Z', ...metadata });
    for (const rows of [[reply, original], [original, reply]]) {
      const threads = buildEmailConversations(rows, owner);
      assert.equal(threads.length, 1);
      assert.deepEqual(threads[0].messages.map(row => row.id), ['original', 'incoming']);
      assert.equal(threads[0].latest_incoming_id, 'incoming');
      assert.equal(threads[0].needs_reply, true);
      assert.equal(threads[0].history_incomplete, true);
    }
  }
});
test('legacy recovery handles an outgoing reply to an incoming original', () => {
  const original = message('original', { subject: 'test1' });
  const reply = legacySent('reply', { subject: ' Re: RE: TEST1 ' });
  const threads = buildEmailConversations([reply, original], owner);
  assert.equal(threads.length, 1);
  assert.equal(threads[0].needs_reply, false);
});
test('ambiguous subjects, other correspondents, blank subjects and provider conflicts stay separate', () => {
  const original = legacySent('original');
  const reply = message('reply', { subject: 'Re: test1', created_at: '2026-12-27T23:16:57Z' });
  assert.equal(buildEmailConversations([original, legacySent('another-original'), reply], owner).length, 3);
  assert.equal(buildEmailConversations([original, { ...reply, from_email: 'other@example.test' }], owner).length, 2);
  assert.equal(buildEmailConversations([original, { ...reply, subject: 'test1' }], owner).length, 2);
  for (const subject of ['', '(No subject)']) {
    assert.equal(buildEmailConversations([{ ...original, subject }, { ...reply, subject: `Re: ${subject}` }], owner).length, 2);
  }
  assert.equal(buildEmailConversations([
    { ...original, email_provider: 'mailbox', email_thread_id: 'first' },
    { ...reply, email_provider: 'mailbox', email_thread_id: 'second' },
  ], owner).length, 2);
  const firstProviderReply = { ...reply, id: 'first-provider-reply', email_message_id: '<provider-reply-1@example.test>',
    email_provider: 'mailbox', email_thread_id: 'first' };
  const secondProviderReply = { ...reply, id: 'second-provider-reply', email_message_id: '<provider-reply-2@example.test>',
    email_provider: 'mailbox', email_thread_id: 'second', created_at: '2026-12-27T23:17:57Z' };
  const forward = buildEmailConversations([original, firstProviderReply, secondProviderReply], owner);
  const reverse = buildEmailConversations([secondProviderReply, firstProviderReply, original], owner);
  assert.equal(forward.length, 2);
  assert.deepEqual(forward, reverse);
});
