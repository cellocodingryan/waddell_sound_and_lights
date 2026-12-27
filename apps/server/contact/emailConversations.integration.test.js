import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { createDraftStore } from '../reply-drafts/store.js';
import { createDraftService } from '../reply-drafts/service.js';
import { createApprovalGateway } from '../reply-drafts/approval.js';
import { emailSnapshot } from '../reply-drafts/adapters.js';
import { createReplyMessageHandler } from './sendMessage.js';
import { mailboxMessages, buildEmailConversations } from './emailConversations.js';
import { pool } from '../db/pool.js';
const url = process.env.EMAIL_TEST_DATABASE_URL;
const response = () => ({ code: 200, headers: {}, set(key,value) { this.headers[key]=value; return this; }, status(code) { this.code=code; return this; }, json(body) { this.body=body; return this; }, send(body) { this.body=body; return this; } });
test('email webhook sync, UI history, draft invalidation, reply headers, originals and mailbox isolation', { skip: !url }, async t => {
  const schema = `email_threads_test_${randomUUID().replaceAll('-','')}`;
  const admin = new pg.Pool({ connectionString: url });
  await admin.query(`create schema ${schema}`);
  const db = new pg.Pool({ connectionString: url, options: `-c search_path=${schema}` });
  const ownerId = randomUUID();
  const previous = { MASTER_USER_ID: process.env.MASTER_USER_ID, INBOUND_EMAIL_SECRET: process.env.INBOUND_EMAIL_SECRET };
  process.env.MASTER_USER_ID=ownerId; process.env.INBOUND_EMAIL_SECRET='test-secret';
  t.mock.method(pool,'query',(...args)=>db.query(...args)); t.mock.method(pool,'connect',(...args)=>db.connect(...args));
  try {
    await db.query(await readFile(new URL('../schema.sql',import.meta.url),'utf8'));
    await db.query("insert into app_settings(key,value) values('reply_drafting','{\"enabled\":false}')");
    await db.query('insert into users(id,email) values($1,$2)',[ownerId,'office@example.test']);
    const { inboundEmail }=await import('./inboundEmail.js');
    const { originalEmail }=await import('./originalEmail.js');
    const ingest = async extra => {
      const res=response();
      await inboundEmail({ body: { secret:'test-secret', from_email:'client@example.test', to_email:'office@example.test', subject:'Event', body:'Can you provide sound and lighting for our event?', ...extra } },res);
      assert.equal(res.code,201,JSON.stringify(res.body)); return res.body.message.id;
    };
    // The additive installer is idempotent and preserves existing user records.
    const installerUrl = new URL(url); installerUrl.searchParams.set('options', `-c search_path=${schema}`);
    for (let run=0;run<2;run+=1) await promisify(execFile)(process.execPath,[fileURLToPath(new URL('../scripts/apply-email-thread-schema.mjs',import.meta.url))], { env: { ...process.env, DATABASE_URL: installerUrl.toString() } });
    assert.equal((await db.query('select email from users where id=$1',[ownerId])).rows[0].email,'office@example.test');
    // Follow-up is delivered first. Missing ancestor is explicit until the older sync arrives.
    const latestId=await ingest({ message_id:'<latest@example.test>', in_reply_to:'<sent@example.test>', references:['<root@example.test>','<sent@example.test>'],
      sent_at:'2026-12-03T12:00:00Z', body:'Correction: the event is now Friday. Do you have microphones?\n\nOn Tuesday, Staff wrote:\n> Could you share the date?',
      reply_to:'Coordinator <coordinator@example.test>', to_header:'office@example.test, venue@example.test', cc_header:'stage@example.test', raw_email:'From: client@example.test\r\nContent-Type: multipart/mixed\r\n\r\nOriginal MIME attachment bytes' });
    assert.equal((await emailSnapshot(latestId,db)).historyIncomplete,true);
    const [rootId,retryId]=await Promise.all([ingest({ message_id:'<root@example.test>', sent_at:'2026-12-01T12:00:00Z' }),ingest({ message_id:'<root@example.test>', sent_at:'2026-12-01T12:00:00Z' })]);
    assert.equal(rootId,retryId);
    await ingest({ direction:'sent', from_email:'office@example.test', to_email:'client@example.test', message_id:'<sent@example.test>', in_reply_to:'<root@example.test>',
      references:['<root@example.test>'], sent_at:'2026-12-02T12:00:00Z', body:'Could you share the date?' });
    const unrelatedId=await ingest({ message_id:'<unrelated@example.test>', subject:'Event', sent_at:'2026-12-04T12:00:00Z' });
    const history=await emailSnapshot(rootId,db);
    assert.deepEqual(history.messages.map(item=>item.direction),['received','sent','received']);
    assert.equal(history.incomingId,latestId); assert.equal(history.recipient,'coordinator@example.test'); assert.equal(history.historyIncomplete,false);
    assert.match(history.messages.at(-1).text,/Correction: the event is now Friday/); assert.doesNotMatch(history.messages.at(-1).text,/Could you share the date/);
    assert.deepEqual(history.references,['<root@example.test>','<sent@example.test>','<latest@example.test>']);
    const ui=buildEmailConversations(await mailboxMessages(ownerId,db),ownerId);
    assert.equal(ui.length,2); assert.equal(ui.find(item=>item.key===history.key).needs_reply,true);
    assert.equal(ui.find(item=>item.message_ids.includes(unrelatedId)).messages.length,1);
    const store=createDraftStore(db);
    let generatedSnapshot;
    const service=createDraftService({ store, adapters:{ email:{ snapshot:(id,client)=>emailSnapshot(id,client||db) } }, generate:async snapshot=> { generatedSnapshot=snapshot; return { body:'What venue should we plan around?', missing_information:[] }; } });
    const draft=await service.observe('email',rootId);
    assert.equal(draft.incoming_id,latestId); assert.equal(generatedSnapshot.messages.at(-1).id,latestId);
    // Syncing another reply invalidates the prior review immediately, even before a refresh.
    const externalId=await ingest({ direction:'sent', from_email:'office@example.test', to_email:'client@example.test', message_id:'<external@example.test>', in_reply_to:'<latest@example.test>',
      references:history.references, sent_at:'2026-12-05T12:00:00Z', body:'We received your correction and will check the microphones.' });
    assert.equal((await store.byId(draft.id)).status,'stale');
    assert.equal((await emailSnapshot(rootId,db)).incomingId,null);
    let sends=0;
    const approve=createApprovalGateway({ service, senders:{ email:{ prepare:async()=>async()=> { sends+=1; return { messageId:'should-not-send' }; } } } });
    await assert.rejects(approve({id:ownerId},{...draft,confirm:true}),/not pending/); assert.equal(sends,0);
    assert.equal(await service.observe('email',externalId).then(row=>row.status),'stale');
    // Duplicate imports of a sent item remain one actual message.
    const duplicate=await ingest({ direction:'sent', from_email:'office@example.test', to_email:'client@example.test', message_id:'<external@example.test>' });
    assert.equal(duplicate,externalId);
    const newestId=await ingest({ message_id:'<newest@example.test>',in_reply_to:'<external@example.test>',references:[...history.references,'<external@example.test>'],
      sent_at:'2026-12-06T12:00:00Z', body:'Can you include two wireless microphones?', reply_to:'coordinator@example.test' });
    const fresh=await service.observe('email',rootId);
    assert.equal(fresh.incoming_id,newestId); assert.equal(fresh.status,'pending'); assert.notEqual(fresh.revision,draft.revision);
    let options;
    const reply=createReplyMessageHandler({db,send:async value=> { options=value; return {success:true,message_ids:['manual-provider-id']}; }});
    const manual=response(); await reply({session:{user:{id:ownerId}},params:{id:rootId},body:{body:'We will check those microphones for you.'}},manual);
    assert.equal(manual.code,201); assert.equal(options.to,'coordinator@example.test'); assert.equal(options.inReplyTo,'<newest@example.test>');
    assert.ok(options.references.includes('<root@example.test>')); assert.ok(options.references.includes('<newest@example.test>'));
    assert.equal((await store.byId(fresh.id)).status,'stale');
    const afterManual=await emailSnapshot(rootId,db);
    assert.equal(afterManual.incomingId,null); assert.equal(afterManual.messages.at(-1).direction,'sent');
    // Download includes untouched MIME content and enforces the same mailbox ownership.
    const original=response(); await originalEmail({params:{id:latestId},session:{user:{id:ownerId}}},original);
    assert.equal(original.code,200); assert.match(original.body.toString('utf8'),/Original MIME attachment bytes/); assert.equal(original.headers['Content-Type'],'message/rfc822');
    const strangerId=(await db.query("insert into users(email) values('stranger@example.test') returning id")).rows[0].id;
    const denied=response(); await originalEmail({params:{id:latestId},session:{user:{id:strangerId}}},denied); assert.equal(denied.code,404);
    const forbidden=response(); await reply({session:{user:{id:strangerId}},params:{id:rootId},body:{body:'Must not send'}},forbidden); assert.equal(forbidden.code,404);
    assert.equal((await mailboxMessages(ownerId,db)).some(item=>Object.hasOwn(item,'email_raw')),false);
  } finally {
    for(const [key,value] of Object.entries(previous)) { if(value===undefined) delete process.env[key]; else process.env[key]=value; }
    await db.end(); await admin.query(`drop schema ${schema} cascade`); await admin.end(); await pool.end();
  }
});
