import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { applyReplyDraftSchema } from './schema.js';
import { createDraftStore } from './store.js';
import { createDraftService } from './service.js';
import { createApprovalGateway } from './approval.js';
const url = process.env.REPLY_DRAFT_TEST_DATABASE_URL;
test('PostgreSQL: inbound retry receipts, conversation history, process locks and exact approval', { skip: !url }, async () => {
  // All test objects live in a newly-created schema; no existing application tables are touched.
  const schema = `reply_drafts_test_${randomUUID().replaceAll('-', '')}`;
  const admin = new pg.Pool({ connectionString: url });
  await admin.query(`create schema ${schema}`);
  const db = new pg.Pool({ connectionString: url, options: `-c search_path=${schema}` });
  const ownerId = randomUUID();
  const oldMaster = process.env.MASTER_USER_ID;
  const oldSecret = process.env.INBOUND_EMAIL_SECRET;
  process.env.MASTER_USER_ID = ownerId; process.env.INBOUND_EMAIL_SECRET = 'test-webhook-secret';
  const { pool } = await import('../db/pool.js');
  const originalQuery = pool.query; const originalConnect = pool.connect;
  pool.query = db.query.bind(db); pool.connect = db.connect.bind(db);
  try {
    const schemaSql = await readFile(new URL('../schema.sql', import.meta.url), 'utf8');
    await db.query(schemaSql);
    await db.query(schemaSql); // The shared schema also upgrades existing databases.
    await db.query('drop table reply_draft_events, reply_drafts, inbound_email_events');
    await db.query("insert into users(email) values('schema-sentinel@example.test')");
    await applyReplyDraftSchema(db);
    await applyReplyDraftSchema(db);
    assert.equal((await db.query("select count(*) from users where email='schema-sentinel@example.test'")).rows[0].count, '1');
    assert.ok((await db.query("select to_regclass('reply_drafts') as drafts, to_regclass('reply_draft_events') as events, to_regclass('inbound_email_events') as receipts")).rows[0].receipts);
    const setDraftingEnabled = enabled => db.query(`insert into app_settings(key,value) values('reply_drafting',$1::jsonb)
      on conflict(key) do update set value=excluded.value`, [JSON.stringify({ enabled })]);
    await setDraftingEnabled(false);
    await db.query('insert into users(id,email) values($1,$2)', [ownerId, 'office@example.com']);
    const { inboundEmail } = await import('../contact/inboundEmail.js');
    const { emailSnapshot } = await import('./adapters.js');
    const response = () => ({ code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } });
    const request = { body: { secret: 'test-webhook-secret', from_email: 'client@example.com', to_email: 'office@example.com', subject: 'Show', body: 'Can you provide sound and lighting for our event? What information do you need?', message_id: '<incoming@example.com>' } };
    const first = response(); const second = response();
    await Promise.all([inboundEmail(request, first), inboundEmail(request, second)]);
    assert.equal(first.code, 201); assert.equal(second.code, 201); assert.equal(first.body.message.id, second.body.message.id);
    assert.equal((await db.query('select * from messages')).rows.length, 1);
    const runtime = await import('./runtime.js');
    const originalObserve = runtime.draftService.observe;
    const observed = [];
    runtime.draftService.observe = async (...args) => { observed.push(args); return null; };
    try {
      await setDraftingEnabled(true);
      const auto = response();
      await inboundEmail({ body: { ...request.body, subject: 'Another event', message_id: '<auto@example.com>' } }, auto);
      for (let attempt = 0; !observed.some(([, source]) => source === auto.body.message.id) && attempt < 50; attempt += 1) await new Promise(resolve => setImmediate(resolve));
      assert.ok(observed.some(([channel, source]) => channel === 'email' && source === auto.body.message.id), 'incoming email schedules drafting without a user request');
    } finally { await setDraftingEnabled(false); runtime.draftService.observe = originalObserve; }
    const sourceId = first.body.message.id;
    const history = await emailSnapshot(sourceId, db);
    assert.equal(history.messages.length, 1); assert.equal(history.recipient, 'client@example.com');
    const otherId = (await db.query('select id from users where email=$1', ['client@example.com'])).rows[0].id;
    await db.query('insert into messages(from_user_id,to_user_id,subject,body) values($1,$2,$3,$4)', [ownerId, otherId, 'RE: Show', 'Could you share the date?']);
    assert.equal((await emailSnapshot(sourceId, db)).messages.at(-1).direction, 'sent');
    const next = response(); await inboundEmail({ body: { ...request.body, subject: 'Re: Show', body: 'Next Saturday, thank you for checking.', message_id: '<incoming-2@example.com>' } }, next);
    assert.equal((await emailSnapshot(sourceId, db)).messages.length, 3);
    let generated = 0; let sent = 0;
    const store = createDraftStore(db);
    const createService = () => createDraftService({ store, adapters: { email: { snapshot: (id, client) => emailSnapshot(id, client || db) } },
      generate: async () => { generated += 1; return { body: 'What venue should we plan around?', missing_information: ['Availability needs review'] }; } });
    const service1 = createService(); const service2 = createService();
    await Promise.all(Array.from({ length: 15 }, (_, index) => (index % 2 ? service1 : service2).observe('email', sourceId)));
    assert.equal(generated, 1); assert.equal((await db.query('select * from reply_drafts')).rows.length, 1);
    const row = (await store.list())[0];
    const senders = { email: { prepare: async () => async () => { sent += 1; return { messageId: 'accepted-id' }; } } };
    const approvals = await Promise.allSettled([
      createApprovalGateway({ service: service1, senders })({ id: ownerId }, { ...row, confirm: true }),
      createApprovalGateway({ service: service2, senders })({ id: ownerId }, { ...row, confirm: true }),
    ]);
    assert.equal(approvals.filter(result => result.status === 'fulfilled').length, 1); assert.equal(sent, 1);
    assert.equal((await store.byId(row.id)).status, 'sent');
    const events = (await db.query('select action from reply_draft_events order by id')).rows.map(row => row.action);
    assert.deepEqual(events, ['generation_started','generated','approved','sent']);
  } finally {
    pool.query = originalQuery; pool.connect = originalConnect;
    for (const [key, value] of [['MASTER_USER_ID',oldMaster],['INBOUND_EMAIL_SECRET',oldSecret]]) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
    await db.end(); await admin.query(`drop schema ${schema} cascade`); await admin.end();
  }
});
