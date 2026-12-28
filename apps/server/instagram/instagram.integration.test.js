import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, mkdtemp, writeFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

// An explicit, isolated test database is required. Never use the application's DATABASE_URL.
test("real PostgreSQL preserves publications across draft saves, claims jobs once, and enforces temporary media access", { skip: !process.env.INSTAGRAM_TEST_DATABASE_URL }, async (t) => {
  const databaseUrl = new URL(process.env.INSTAGRAM_TEST_DATABASE_URL);
  assert.equal(databaseUrl.pathname, "/instagram_test", "Use an isolated database named instagram_test");
  process.env.DATABASE_URL = databaseUrl.toString();
  process.env.INSTAGRAM_ACCOUNT_ID = "789";
  process.env.INSTAGRAM_LOGIN_METHOD = "unified";
  process.env.PUBLIC_SITE_URL = "https://example.com";
  const { pool } = await import("../db/pool.js");
  const { publishInstagramPost, serveInstagramMedia, runInstagramPublication, cancelScheduledPublication } = await import("./instagram.publishing.js");
  const { deleteInstagramPublication } = await import("./instagram.deletion.js");
  const schemaName = `instagram_${randomUUID().replaceAll("-", "")}`;
  pool.on("connect", (client) => { void client.query(`set search_path to ${schemaName}`); });
  await pool.query(`create schema ${schemaName}`);
  const directory = await mkdtemp(path.join(os.tmpdir(), "instagram-db-"));
  t.after(async () => {
    await pool.query(`drop schema ${schemaName} cascade`);
    await pool.end();
    await rm(directory, { recursive: true, force: true });
  });
  const schema = await readFile(new URL("../schema.sql", import.meta.url), "utf8");
  await pool.query(schema);
  // Upgrade an installation with the original unconditional draft uniqueness.
  await pool.query("alter table instagram_publications add constraint instagram_publications_social_post_id_key unique (social_post_id)");
  await pool.query(schema); // The normal schema update is repeatable.
  const { getInstagramConnection } = await import("./instagram.connection.js");
  await pool.query(`insert into instagram_connection (id,account_id,username,access_token,expires_at,config_id,login_method)
    values (1,'789','company','saved-test-token',now()+interval '60 days','456','facebook')`);
  const connection = await getInstagramConnection();
  assert.equal(connection.loginMethod, "facebook");
  assert.equal(connection.accessToken, "saved-test-token");
  assert.ok(connection.expiresAt);
  const showId = randomUUID();
  const pageId = randomUUID();
  const postId = randomUUID();
  const mediaId = randomUUID();
  const otherMediaId = randomUUID();
  const file = path.join(directory, "photo.jpg");
  await writeFile(file, "test-photo");
  await pool.query("insert into shows (id) values ($1)", [showId]);
  await pool.query("insert into event_pages (id, show_id, slug, title, city) values ($1, $2, 'instagram-test', 'Instagram test', 'Test city')", [pageId, showId]);
  await pool.query("insert into event_page_social_posts (id, event_page_id, platform, post_type, body) values ($1, $2, 'Instagram', 'Feed caption', 'Saved caption')", [postId, pageId]);
  await pool.query("insert into media_uploads (id, show_id, filename, storage_path, mime_type, byte_size, is_social_approved) values ($1, $2, 'photo.jpg', $3, 'image/jpeg', 10, true), ($4, $2, 'photo.jpg', $3, 'image/jpeg', 10, true)", [mediaId, showId, file, otherMediaId]);
  await pool.query("insert into event_page_social_post_media values ($1, $2, 0)", [postId, mediaId]);
  const response = () => ({ statusCode: 200, status(code) { this.statusCode = code; return this; }, set() { return this; }, json(body) { this.body = body; return this; }, sendStatus(code) { this.statusCode = code; return this; }, type() { return this; }, sendFile(value) { this.file = value; return this; } });
  const request = { params: { id: showId, socialPostId: postId } };
  let publishes = 0;
  let releaseProcessing;
  const processingGate = new Promise((resolve) => { releaseProcessing = resolve; });
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(options.headers.Authorization, "Bearer saved-test-token");
    if (new URL(url).pathname.endsWith("/me/permissions")) return { ok: true, json: async () => ({ data: [
      { permission: "instagram_basic", status: "granted" }, { permission: "instagram_manage_contents", status: "granted" },
    ] }) };
    if (options.method === "DELETE") {
      const id = new URL(url).pathname.split("/").pop();
      assert.ok(["200", "201", "202"].includes(id));
      return { ok: true, json: async () => ({ success: true, deleted_id: id }) };
    }
    if (new URL(url).searchParams.get("fields") === "id,owner") return { ok: true, json: async () => ({ id: new URL(url).pathname.split("/").pop(), owner: { id: "789" } }) };
    if (String(url).endsWith("media_publish")) { publishes++; return { ok: true, json: async () => ({ id: String(199 + publishes) }) }; }
    if (options.method === "GET") { await processingGate; return { ok: true, json: async () => ({ status_code: "FINISHED" }) }; }
    return { ok: true, json: async () => ({ id: "100" }) };
  });
  const res = response();
  await publishInstagramPost(request, res);
  assert.equal(res.statusCode, 202);
  const publicationId = res.body.publication.id;
  let row;
  for (let attempts = 0; attempts < 100; attempts++) {
    row = (await pool.query("select * from instagram_publications where id = $1", [publicationId])).rows[0];
    if (row.status === "processing") break;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal(row.status, "processing");
  try {
    const repeated = response();
    await publishInstagramPost(request, repeated);
    assert.equal(repeated.body.publication.id, publicationId);
    for (const [id, token, expected] of [[mediaId, row.media_token, 200], [mediaId, "b".repeat(64), 404], [otherMediaId, row.media_token, 404]]) {
      const mediaRes = response();
      await serveInstagramMedia({ params: { publicationId, mediaId: id }, query: { token } }, mediaRes);
      assert.equal(mediaRes.statusCode, expected);
      if (expected === 200) assert.equal(mediaRes.file, file);
    }
    await pool.query("update media_uploads set is_social_approved = false where id = $1", [mediaId]);
    const revoked = response();
    await serveInstagramMedia({ params: { publicationId, mediaId }, query: { token: row.media_token } }, revoked);
    assert.equal(revoked.statusCode, 404);
    await pool.query("update media_uploads set is_social_approved = true where id = $1", [mediaId]);
    await pool.query("update instagram_publications set media_expires_at = now() - interval '1 second' where id = $1", [publicationId]);
    const expired = response();
    await serveInstagramMedia({ params: { publicationId, mediaId }, query: { token: row.media_token } }, expired);
    assert.equal(expired.statusCode, 404);
    await pool.query("update instagram_publications set media_expires_at = now() + interval '1 hour' where id = $1", [publicationId]);
    // A second server cannot claim this job while the first server holds its advisory lock.
    await runInstagramPublication(publicationId);
    assert.equal(publishes, 0);
  } finally { releaseProcessing(); }
  for (let attempts = 0; attempts < 100; attempts++) {
    row = (await pool.query("select * from instagram_publications where id = $1", [publicationId])).rows[0];
    if (row.status === "published") break;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal(row.status, "published");
  assert.equal(row.instagram_media_id, "200");
  assert.equal(publishes, 1);
  await pool.query("delete from event_page_social_posts where id = $1", [postId]);
  await pool.query("insert into event_page_social_posts (id, event_page_id, platform, post_type, body) values ($1, $2, 'Instagram', 'Feed caption', 'Later caption')", [postId, pageId]);
  const retry = response();
  await publishInstagramPost(request, retry);
  assert.equal(retry.body.publication.status, "published");
  assert.equal(publishes, 1);
  const deleted = response();
  await deleteInstagramPublication({ params: { id: showId, publicationId } }, deleted);
  assert.equal(deleted.body.deleted, true);
  const removed = (await pool.query("select * from instagram_publications where id = $1", [publicationId])).rows[0];
  assert.equal(removed.deletion_status, "deleted");
  assert.ok(removed.deleted_at);
  assert.equal(removed.instagram_media_id, "200");
  assert.equal((await pool.query("select body from event_page_social_posts where id = $1", [postId])).rows[0].body, "Later caption");
  assert.equal((await pool.query("select count(*)::int as count from media_uploads")).rows[0].count, 2);
  const afterRemoval = response();
  await pool.query("insert into event_page_social_post_media values ($1, $2, 0)", [postId, mediaId]);
  await publishInstagramPost(request, afterRemoval);
  const newId = afterRemoval.body.publication.id;
  assert.notEqual(newId, publicationId);
  assert.equal(afterRemoval.body.publication.deleted_at, null);
  // Concurrent publish clicks all refer to the same new job, keeping history intact.
  const repeated = await Promise.all(Array.from({ length: 4 }, async () => {
    const res = response();
    await publishInstagramPost(request, res);
    return res.body.publication.id;
  }));
  assert.deepEqual(repeated, Array(4).fill(newId));
  for (let attempts = 0; attempts < 100; attempts++) {
    row = (await pool.query("select * from instagram_publications where id=$1", [newId])).rows[0];
    if (row.status === "published") break;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.equal(row.status, "published");
  assert.equal(row.instagram_media_id, "201");
  assert.equal(row.snapshot.post.body, "Later caption");
  assert.equal(publishes, 2);
  const staleRemoval = response();
  await deleteInstagramPublication({ params: { id: showId, publicationId } }, staleRemoval);
  assert.equal(staleRemoval.body.deleted, true);
  assert.equal((await pool.query("select deleted_at from instagram_publications where id=$1", [newId])).rows[0].deleted_at, null);
  const removeNew = response();
  await deleteInstagramPublication({ params: { id: showId, publicationId: newId } }, removeNew);
  assert.equal(removeNew.body.deleted, true);
  const history = (await pool.query("select instagram_media_id,deletion_status from instagram_publications order by created_at")).rows;
  assert.deepEqual(history, [{ instagram_media_id: "200", deletion_status: "deleted" }, { instagram_media_id: "201", deletion_status: "deleted" }]);
  const scheduledAt = new Date(Date.now() + 7 * 86400000).toISOString();
  const scheduleRequest = { ...request, body: { scheduled_at: scheduledAt } };
  const scheduled = response(); await publishInstagramPost(scheduleRequest, scheduled);
  assert.equal(scheduled.statusCode, 202);
  const scheduledId = scheduled.body.publication.id;
  await runInstagramPublication(scheduledId);
  const queued = (await pool.query("select * from instagram_publications where id=$1", [scheduledId])).rows[0];
  assert.equal(queued.status, "queued");
  assert.equal(queued.scheduled_at.toISOString(), scheduledAt);
  assert.ok(queued.media_expires_at > queued.scheduled_at);
  assert.equal(publishes, 2);
  const cancel = response();
  await cancelScheduledPublication({ params: { id: showId, publicationId: scheduledId } }, cancel);
  assert.equal(cancel.body.publication.status, "cancelled");
  const rescheduled = response(); await publishInstagramPost(scheduleRequest, rescheduled);
  assert.equal(rescheduled.body.publication.id, scheduledId);
  await pool.query("update instagram_publications set scheduled_at=now()-interval '1 second', media_expires_at=now()-interval '1 second' where id=$1", [scheduledId]);
  await new Promise(resolve => setTimeout(resolve, 30));
  await runInstagramPublication(scheduledId);
  const completed = (await pool.query("select * from instagram_publications where id=$1", [scheduledId])).rows[0];
  assert.equal(completed.status, "published");
  assert.ok(completed.media_expires_at > new Date());
  assert.equal(publishes, 3);

});
