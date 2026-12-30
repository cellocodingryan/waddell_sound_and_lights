import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { once } from 'node:events';

test('automatic social scheduling persists and coordinates real PostgreSQL workers', { skip: !process.env.INSTAGRAM_TEST_DATABASE_URL }, async t => {
  const url = new URL(process.env.INSTAGRAM_TEST_DATABASE_URL);
  assert.equal(url.pathname, '/instagram_test', 'Use an isolated database named instagram_test.');
  process.env.DATABASE_URL = url.toString();
  process.env.PUBLIC_SITE_URL = 'https://example.com';
  process.env.MASTER_USER_ID = randomUUID();
  const { pool } = await import('../db/pool.js');
  const { queueReadyShow, removeReadyShow, getShowAutoQueue, getAutoSchedule, saveAutoSchedule } = await import('./instagram.autoSchedule.js');
  const { runInstagramPublication } = await import('./instagram.publishing.js');
  const schemaName = `auto_schedule_${randomUUID().replaceAll('-', '')}`;
  pool.on('connect', client => { void client.query(`set search_path to ${schemaName}`); });
  await pool.query(`create schema ${schemaName}`);
  t.after(async () => { await pool.query(`drop schema ${schemaName} cascade`); await pool.end(); });
  const schema = await readFile(new URL('../schema.sql', import.meta.url), 'utf8');
  await pool.query(schema);
  await pool.query(`insert into instagram_connection (id,account_id,access_token,config_id,login_method) values (1,'789','saved-test-token','456','facebook')`);
  const response = () => ({ statusCode: 200, status(code) { this.statusCode = code; return this; }, set() { return this; }, json(body) { this.body = body; return this; } });
  const call = async (handler, params = {}, body) => {
    const res = response(); await handler({ params, body, session: { user: { id: process.env.MASTER_USER_ID } } }, res); return res;
  };
  const seed = async (name, postCount = 1) => {
    const showId = randomUUID(), pageId = randomUUID(), mediaId = randomUUID(), postIds = [];
    await pool.query("insert into shows (id,title,status) values ($1,$2,'CONFIRMED')", [showId, name]);
    await pool.query('insert into event_pages (id,show_id,slug,title,city) values ($1,$2,$3,$4,\'Test city\')', [pageId, showId, showId, name]);
    await pool.query("insert into media_uploads (id,show_id,filename,mime_type,byte_size,is_social_approved) values ($1,$2,'photo.jpg','image/jpeg',10,true)", [mediaId, showId]);
    for (let i = 0; i < postCount; i++) {
      const postId = randomUUID(); postIds.push(postId);
      await pool.query("insert into event_page_social_posts (id,event_page_id,platform,post_type,body,sort_order) values ($1,$2,'Instagram','Feed caption',$3,$4)", [postId, pageId, `${name} caption ${i}`, i]);
      await pool.query('insert into event_page_social_post_media values ($1,$2,0)', [postId, mediaId]);
    }
    return { showId, pageId, mediaId, postIds };
  };
  let publishes = 0;
  const requestFetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (String(url).endsWith('media_publish')) { publishes++; return { ok: true, json: async () => ({ id: String(200 + publishes) }) }; }
    return { ok: true, json: async () => options.method === 'GET' ? { status_code: 'FINISHED' } : { id: '100' } };
  });
  const a = await seed('Show A'), b = await seed('Show B');
  let first, second;

  await t.test('concurrent readiness requests reserve unique slots and retain frozen drafts through schema updates', async () => {
    const results = await Promise.all([
      call(queueReadyShow, { id: a.showId }), call(queueReadyShow, { id: a.showId }), call(queueReadyShow, { id: b.showId }),
    ]);
    for (const res of results) assert.equal(res.statusCode, 202, JSON.stringify(res.body));
    const rows = (await pool.query('select * from instagram_publications order by scheduled_at')).rows;
    assert.equal(rows.length, 2);
    [first, second] = rows;
    assert.ok(first.auto_scheduled);
    assert.ok(new Date(first.scheduled_at) > new Date());
    assert.ok(Math.abs((second.scheduled_at - first.scheduled_at) - 7 * 86400000 / 3) < 20);
    await pool.query('update event_page_social_posts set body = \'Later draft edit\'');
    const repeated = await call(queueReadyShow, { id: a.showId });
    assert.equal(repeated.body.publications[0].caption, 'Show A caption 0');
    await pool.query(schema);
    assert.equal((await pool.query('select count(*)::int as n from instagram_publications')).rows[0].n, 2);
    assert.equal((await pool.query('select last_slot_at from instagram_auto_schedule')).rows[0].last_slot_at.toISOString(), second.scheduled_at.toISOString());
    const status = await call(getShowAutoQueue, { id: a.showId });
    assert.equal(status.body.can_manage, true);
    assert.ok(!JSON.stringify(status.body).includes('saved-test-token'));
    assert.ok(!JSON.stringify(status.body).includes(first.media_token));
  });

  await t.test('paused jobs do not contact Meta and enabling/reconfiguring reflows only automatic slots', async () => {
    await pool.query("update instagram_publications set scheduled_at=now()-interval '2 days'");
    await runInstagramPublication(first.id);
    assert.equal(publishes, 0);
    assert.equal((await pool.query('select status from instagram_publications where id=$1', [first.id])).rows[0].status, 'queued');
    const manualId = randomUUID();
    await pool.query(`insert into instagram_publications (id,show_id,social_post_id,snapshot,media_token,media_expires_at,scheduled_at)
      values ($1,$2,$3,'{}','manual-token',now()+interval '24 hours',now()+interval '20 days')`, [manualId, a.showId, randomUUID()]);
    const manualBefore = (await pool.query('select scheduled_at from instagram_publications where id=$1', [manualId])).rows[0].scheduled_at;
    const enabled = await call(saveAutoSchedule, {}, { enabled: true, posts_per_week: 7 });
    assert.equal(enabled.statusCode, 200, JSON.stringify(enabled.body));
    await pool.query(schema);
    assert.equal((await pool.query('select enabled from instagram_auto_schedule')).rows[0].enabled, true);
    const rows = (await pool.query('select * from instagram_publications where auto_scheduled order by scheduled_at')).rows;
    assert.ok(rows[0].scheduled_at > new Date());
    assert.ok(Math.abs(rows[1].scheduled_at - rows[0].scheduled_at - 86400000) < 20);
    assert.equal((await pool.query('select scheduled_at from instagram_publications where id=$1', [manualId])).rows[0].scheduled_at.toISOString(), manualBefore.toISOString());
    const overview = await call(getAutoSchedule);
    assert.equal(overview.body.queue.length, 2);
  });

  await t.test('overdue workers publish one post and move other slots forward without a catch-up burst', async () => {
    await pool.query("update instagram_publications set scheduled_at=now()-interval '1 day' where auto_scheduled");
    const ids = (await pool.query('select id from instagram_publications where auto_scheduled order by scheduled_at,created_at,id')).rows.map(row => row.id);
    await Promise.all(ids.map(id => runInstagramPublication(id)));
    assert.equal(publishes, 1);
    const rows = (await pool.query('select * from instagram_publications where auto_scheduled order by scheduled_at')).rows;
    assert.equal(rows[0].status, 'published');
    assert.equal(rows[1].status, 'queued');
    assert.ok(rows[1].scheduled_at > new Date(Date.now() + 23 * 3600000));
    await Promise.all(ids.map(id => runInstagramPublication(id)));
    assert.equal(publishes, 1);
  });

  await t.test('invalid media rolls back every reservation for a show', async () => {
    const invalid = await seed('Invalid selection', 2);
    await pool.query('delete from event_page_social_post_media where social_post_id=$1', [invalid.postIds[1]]);
    const lastSlot = (await pool.query('select last_slot_at from instagram_auto_schedule')).rows[0].last_slot_at;
    const res = await call(queueReadyShow, { id: invalid.showId });
    assert.equal(res.statusCode, 400, JSON.stringify(res.body));
    assert.equal((await pool.query('select count(*)::int as n from instagram_publications where show_id=$1', [invalid.showId])).rows[0].n, 0);
    assert.equal((await pool.query('select last_slot_at from instagram_auto_schedule')).rows[0].last_slot_at.toISOString(), lastSlot.toISOString());
  });

  await t.test('removal respects the worker lock and requeueing refreshes a cancelled snapshot once', async () => {
    const ready = await seed('Ready show');
    const queued = await call(queueReadyShow, { id: ready.showId });
    const job = queued.body.publications[0];
    const blocker = await pool.connect();
    try {
      await blocker.query('select pg_advisory_lock(hashtext($1))', [`instagram:${job.id}`]);
      assert.equal((await call(removeReadyShow, { id: ready.showId })).statusCode, 409);
    } finally { await blocker.query('select pg_advisory_unlock(hashtext($1))', [`instagram:${job.id}`]); blocker.release(); }
    assert.equal((await call(removeReadyShow, { id: ready.showId })).statusCode, 200);
    await pool.query("update event_page_social_posts set body='Revised caption' where id=$1", [ready.postIds[0]]);
    const again = await call(queueReadyShow, { id: ready.showId });
    assert.equal(again.body.publications[0].id, job.id);
    assert.equal(again.body.publications[0].caption, 'Revised caption');
    await pool.query("update instagram_publications set status='unknown' where id=$1", [job.id]);
    await call(queueReadyShow, { id: ready.showId });
    assert.equal((await pool.query('select status from instagram_publications where id=$1', [job.id])).rows[0].status, 'unknown');
  });

  await t.test('deleted, cancelled and unapproved shows cannot publish after readiness', async () => {
    await pool.query("update instagram_publications set status='cancelled' where status='queued'");
    for (const change of ['deleted', 'cancelled', 'unapproved']) {
      const item = await seed(`Unavailable ${change}`);
      const queued = await call(queueReadyShow, { id: item.showId });
      const id = queued.body.publications[0].id;
      await pool.query("update instagram_publications set scheduled_at=now()-interval '1 second' where id=$1", [id]);
      if (change === 'deleted') await pool.query('update shows set deleted_at=now() where id=$1', [item.showId]);
      if (change === 'cancelled') await pool.query("update shows set status='CANCELLED' where id=$1", [item.showId]);
      if (change === 'unapproved') await pool.query('update media_uploads set is_social_approved=false where id=$1', [item.mediaId]);
      const before = publishes;
      await runInstagramPublication(id);
      assert.equal(publishes, before);
      assert.equal((await pool.query('select status from instagram_publications where id=$1', [id])).rows[0].status, 'failed');
    }
  });

  await t.test('real API routes require the business administrator for automatic publishing changes', async () => {
    process.env.MAILTRAP_TOKEN ||= 'test-only-placeholder';
    const { default: express } = await import('express');
    const { settingsRouter } = await import('../settings/settings.routes.js');
    const { showsRouter } = await import('../shows/shows.routes.js');
    const app = express(); app.use(express.json());
    app.use((req, _res, next) => {
      const id = req.headers['x-test-user'];
      req.session = id ? { user: { id } } : {};
      next();
    });
    app.use('/api/settings', settingsRouter); app.use('/api/shows', showsRouter);
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = `http://127.0.0.1:${server.address().port}`;
    try {
      for (const [method, path, body] of [
        ['PUT', '/api/settings/social-schedule', { enabled: false, posts_per_week: 1 }],
        ['POST', `/api/shows/${a.showId}/instagram-auto-queue`],
        ['DELETE', `/api/shows/${a.showId}/instagram-auto-queue`],
      ]) {
        for (const [user, status] of [[null, 401], [randomUUID(), 403]]) {
          const res = await requestFetch(origin + path, { method, headers: { 'Content-Type': 'application/json', ...(user ? { 'x-test-user': user } : {}) }, body: body ? JSON.stringify(body) : undefined });
          assert.equal(res.status, status);
        }
      }
      const other = await requestFetch(origin + '/api/settings/social-schedule', { headers: { 'x-test-user': randomUUID() } });
      assert.equal((await other.json()).can_manage, false);
      const admin = await requestFetch(origin + '/api/settings/social-schedule', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'x-test-user': process.env.MASTER_USER_ID }, body: JSON.stringify({ enabled: false, posts_per_week: 3 }) });
      assert.equal(admin.status, 200);
    } finally { await new Promise(resolve => server.close(resolve)); }
  });

  await t.test('cancelling a show during Meta processing blocks the final publish call', async t => {
    await call(saveAutoSchedule, {}, { enabled: true, posts_per_week: 3 });
    const item = await seed('Cancelled during processing');
    const queued = await call(queueReadyShow, { id: item.showId });
    const id = queued.body.publications[0].id;
    await pool.query("update instagram_publications set scheduled_at=now()-interval '1 second' where id=$1", [id]);
    const existingFetch = globalThis.fetch;
    t.mock.method(globalThis, 'fetch', async (url, options) => {
      if (options.method === 'GET') await pool.query("update shows set status='CANCELLED' where id=$1", [item.showId]);
      return existingFetch(url, options);
    });
    const before = publishes;
    await runInstagramPublication(id);
    assert.equal(publishes, before);
    assert.equal((await pool.query('select status from instagram_publications where id=$1', [id])).rows[0].status, 'failed');
  });
});
