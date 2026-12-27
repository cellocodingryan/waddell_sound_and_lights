import test from 'node:test';
import assert from 'node:assert/strict';
import { createDraftService } from './service.js';
import { createApprovalGateway } from './approval.js';
import { requireBusinessAdmin } from '../auth/requireBusinessAdmin.js';
import { normalizeSubject, emailConversationKey } from './identity.js';
function fixture(channel = 'email') {
  process.env.MASTER_USER_ID = 'reviewer';
  let row;
  let tail = Promise.resolve();
  let generationCount = 0;
  let sends = 0;
  let failure;
  let available = true;
  let onGenerate;
  const events = [];
  const snapshot = { channel, key: 'business:thread', incomingId: 'incoming-1', recipient: 'client@example.com',
    messages: [{ id: 'incoming-1', direction: 'received', text: 'Are you available?' }] };
  const tx = { get: async () => structuredClone(row), save: async value => { row = { id: 'draft-1', ...structuredClone(value) }; return structuredClone(row); },
    event: async (value, action, actor) => events.push({ action, actor, revision: value.revision }) };
  const store = { byId: async () => structuredClone(row), lock: async (ch, key, run) => {
    const previous = tail; let unlock; tail = new Promise(resolve => { unlock = resolve; }); await previous;
    try { return await run(tx); } finally { unlock(); }
  } };
  const service = createDraftService({ store, adapters: { [channel]: { snapshot: async () => structuredClone(snapshot) } },
    generate: async () => { generationCount += 1; if (onGenerate) await onGenerate(); if (!available) throw new Error('offline'); return { body: 'What date and venue do you have in mind?', missing_information: ['Date and venue'] }; } });
  const approve = createApprovalGateway({ service, senders: { [channel]: { prepare: async () => async () => { sends += 1; if (failure) throw failure; return { messageId: 'sent-1' }; } } } });
  return { service, snapshot, events, approve, current: () => structuredClone(row), approval: () => ({ ...structuredClone(row), confirm: true }),
    sends: () => sends, generations: () => generationCount, setFailure: value => { failure = value; }, offline: () => { available = false; },
    duringGeneration: fn => { onGenerate = fn; }, setStatus: status => { row.status = status; } };
}
for (const channel of ['email','instagram']) {
  test(`${channel}: automatic observation deduplicates concurrent refreshes and never sends`, async () => {
    const f = fixture(channel);
    await Promise.all(Array.from({ length: 10 }, () => f.service.observe(channel, 'source')));
    assert.equal(f.generations(), 1); assert.equal(f.sends(), 0); assert.equal(f.current().status, 'pending');
    assert.equal(f.current().incoming_id, 'incoming-1'); assert.equal(f.events[0].action, 'generation_started');
  });
  test(`${channel}: only exact authorized approval sends once, including concurrent retries`, async () => {
    const f = fixture(channel); await f.service.observe(channel, 'source');
    for (const field of ['body','recipient','channel','conversation_key','incoming_id','revision','confirm']) {
      const value = { ...f.approval(), [field]: 'tampered' };
      await assert.rejects(f.approve({ id: 'reviewer' }, value), /exact current/);
    }
    await assert.rejects(f.approve(null, f.approval()), /administrator/);
    await assert.rejects(f.approve({ id: 'registered-user' }, f.approval()), /administrator/);
    assert.equal(f.sends(), 0);
    const results = await Promise.allSettled([f.approve({ id: 'reviewer' }, f.approval()), f.approve({ id: 'reviewer' }, f.approval())]);
    assert.equal(results.filter(item => item.status === 'fulfilled').length, 1); assert.equal(f.sends(), 1);
    assert.equal(f.current().status, 'sent'); assert.ok(f.events.some(item => item.action === 'approved' && item.actor === 'reviewer'));
  });
  test(`${channel}: new incoming activity and edits invalidate prior approval`, async () => {
    const f = fixture(channel); await f.service.observe(channel, 'source'); const approval = f.approval();
    await f.service.edit(approval.id, approval.revision, 'Please share the venue.', 'reviewer');
    await assert.rejects(f.approve({ id: 'reviewer' }, approval), /exact current/);
    f.snapshot.messages.push({ id: 'incoming-2', direction: 'received', text: 'Tomorrow.' }); f.snapshot.incomingId = 'incoming-2';
    await assert.rejects(f.approve({ id: 'reviewer' }, f.approval()), /invalidated approval/);
    assert.equal(f.current().status, 'stale'); assert.equal(f.sends(), 0);
    await f.service.observe(channel, 'source'); assert.equal(f.current().incoming_id, 'incoming-2'); assert.equal(f.current().status, 'pending');
  });
}
test('dismissal persists through refresh; a new incoming message creates a fresh revision', async () => {
  const f = fixture(); await f.service.observe('email', 'source');
  await f.service.dismiss('draft-1', f.current().revision, 'reviewer'); await f.service.observe('email', 'source');
  assert.equal(f.generations(), 1); assert.equal(f.current().status, 'dismissed');
  f.snapshot.incomingId = 'new'; f.snapshot.messages.push({ id: 'new', direction: 'received', text: 'Hello again' });
  await f.service.observe('email', 'source'); assert.equal(f.generations(), 2); assert.equal(f.current().status, 'pending');
});
test('provider outage preserves the saved text and exposes failure', async () => {
  const f = fixture(); await f.service.observe('email', 'source'); await f.service.edit('draft-1', f.current().revision, 'Reviewer edit', 'reviewer');
  f.offline(); await f.service.observe('email', 'source', { regenerate: true, actorId: 'reviewer', expectedRevision: f.current().revision });
  assert.equal(f.current().body, 'Reviewer edit'); assert.equal(f.current().status, 'failed'); assert.match(f.current().error, /Manual|manual/); assert.equal(f.sends(), 0);
});
test('new message during generation cannot produce a current approvable draft', async () => {
  const f = fixture(); f.duringGeneration(() => { f.snapshot.messages.push({ id: 'new', direction: 'received', text: 'Changed plans' }); });
  await f.service.observe('email', 'source'); assert.equal(f.current().status, 'stale'); assert.equal(f.sends(), 0);
});
test('definite platform rejection retains draft and requires another explicit approval', async () => {
  const f = fixture('instagram'); await f.service.observe('instagram', 'source');
  f.setFailure(Object.assign(new Error('window closed'), { definitelyRejected: true }));
  await f.approve({ id: 'reviewer' }, f.approval()); assert.equal(f.current().status, 'pending'); assert.ok(f.current().body);
  await f.service.observe('instagram', 'source'); assert.equal(f.sends(), 1);
});
test('uncertain sends and interrupted sends block regeneration, edits, dismissal and retry', async () => {
  const f = fixture(); await f.service.observe('email', 'source');
  f.setFailure(new Error('connection reset')); await f.approve({ id: 'reviewer' }, f.approval());
  assert.equal(f.current().status, 'unknown'); assert.ok(f.current().body);
  await f.service.observe('email', 'source', { regenerate: true, expectedRevision: f.current().revision }); assert.equal(f.generations(), 1);
  await assert.rejects(f.approve({ id: 'reviewer' }, f.approval()), /not pending/);
  await assert.rejects(f.service.edit('draft-1', f.current().revision, 'Other text', 'reviewer'));
  await assert.rejects(f.service.dismiss('draft-1', f.current().revision, 'reviewer'));
  assert.equal(f.sends(), 1);
  const crashed = fixture(); await crashed.service.observe('email', 'source'); crashed.setStatus('sending');
  await crashed.service.observe('email', 'source'); assert.equal(crashed.current().status, 'unknown'); assert.equal(crashed.sends(), 0);
});
test('outgoing last message and disabled drafting do not trigger generation', async () => {
  const f = fixture(); f.snapshot.messages.push({ id: 'sent', direction: 'sent', text: 'Already answered' });
  await f.service.observe('email', 'source'); assert.equal(f.generations(), 0);
  const service = createDraftService({ enabled: async () => false, store: {}, adapters: {}, generate: () => assert.fail('disabled') });
  assert.equal(await service.observe('email', 'source'), null);
});
test('Instagram byte limits apply to edits and authorization does not trust registration', async () => {
  const f = fixture('instagram'); await f.service.observe('instagram', 'source');
  await assert.rejects(f.service.edit('draft-1', f.current().revision, '😀'.repeat(251), 'reviewer'), /1,000/);
  await f.service.edit('draft-1', f.current().revision, '😀'.repeat(250), 'reviewer');
  for (const [user, expected] of [[null, 401], [{ id: 'public-account' }, 403]]) {
    const res = { status(code) { this.code = code; return this; }, json() {} };
    requireBusinessAdmin({ session: { user } }, res, () => assert.fail('unauthorized')); assert.equal(res.code, expected);
  }
});
test('email conversation normalization matches case and reply prefixes', () => {
  assert.equal(normalizeSubject(' Re: RE: FW: Show '), 'show');
  assert.equal(emailConversationKey('owner', 'Client@example.com', 'Re: Show'), emailConversationKey('owner', 'client@example.com', 'show'));
});
