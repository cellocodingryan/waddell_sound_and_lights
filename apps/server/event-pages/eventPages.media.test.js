import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import express from "express";
import { pool } from "../db/pool.js";
import { requireAuth } from "../auth/requireAuth.js";
import { eventPagesRouter } from "./eventPages.routes.js";
import { unpublishShowEventPage } from "./eventPages.controller.js";

const showId = "11111111-1111-4111-8111-111111111111";
const originalId = "22222222-2222-4222-8222-222222222222";
const compressedId = "33333333-3333-4333-8333-333333333333";
const otherId = "44444444-4444-4444-8444-444444444444";

test("public media serves approved originals and variants, supports video ranges, and becomes inaccessible after unpublishing", async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "event-page-media-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const filePath = path.join(directory, "event-media");
  const bytes = Buffer.from("0123456789");
  await writeFile(filePath, bytes);
  let page = {
    id: "page_test", show_id: showId, slug: "test-event", title: "Saved headline",
    summary: "Saved production copy", media_upload_ids: [originalId],
    is_published: true, published_at: "2026-10-01T12:00:00Z",
  };
  let selectedMedia = [{ id: originalId, mime_type: "image/jpeg", original_filename: "event.jpg" }];
  let approved = true;
  let fileExists = true;
  t.mock.method(pool, "query", async (sql, values = []) => {
    if (sql.includes("update event_pages")) {
      assert.deepEqual(values, [showId]);
      // This operation changes publication status without rewriting draft content or media.
      assert.match(sql, /set is_published = false, published_at = null, updated_at = now\(\)/);
      assert.doesNotMatch(sql, /delete|insert|title\s*=|summary\s*=|media_upload_ids\s*=/i);
      if (values[0] !== page.show_id) return { rows: [] };
      page = { ...page, is_published: false, published_at: null };
      return { rows: [{ id: page.id, is_published: page.is_published, published_at: page.published_at }] };
    }
    if (sql.includes("from event_pages ep")) {
      assert.match(sql, /ep.is_published = true/);
      return { rows: page.is_published ? [page] : [] };
    }
    if (sql.includes("from unnest")) {
      assert.deepEqual(values, [showId, page.media_upload_ids, true]);
      assert.match(sql, /compressed.is_public_approved = true/);
      assert.match(sql, /coalesce\(compressed.is_public_approved, source.is_public_approved\) = true/);
      return { rows: approved ? selectedMedia : [] };
    }
    if (sql.includes("from media_uploads")) {
      assert.deepEqual(values, [selectedMedia[0].id, showId]);
      assert.match(sql, /is_public_approved = true/);
      // Approved originals have no compressed_from_media_upload_id and must still load.
      assert.doesNotMatch(sql, /compressed_from_media_upload_id is not null/);
      return { rows: [{ ...selectedMedia[0], storage_path: fileExists ? filePath : `${filePath}-missing` }] };
    }
    throw new Error(`Unexpected query: ${sql}`);
  });

  const app = express();
  app.use("/api/event-pages", eventPagesRouter);
  app.post("/api/shows/:id/event-page/unpublish", (req, _res, next) => {
    if (req.get("Authorization") === "test-user") req.session = { user: { id: "user_test" } };
    next();
  }, requireAuth, unpublishShowEventPage);
  const server = app.listen(0, "127.0.0.1");
  t.after(() => new Promise((resolve, reject) => server.close((err) => err ? reject(err) : resolve())));
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}`;
  const pageUrl = `${base}/api/event-pages/test-event`;
  const contentUrl = (id) => `${pageUrl}/media/${id}/content`;

  const originalPage = await (await fetch(pageUrl)).json();
  assert.equal(originalPage.event_page.media[0].view_url, `/api/event-pages/test-event/media/${originalId}/content`);
  const original = await fetch(contentUrl(originalId));
  assert.equal(original.status, 200);
  assert.match(original.headers.get("content-type"), /^image\/jpeg/);
  assert.deepEqual(Buffer.from(await original.arrayBuffer()), bytes);

  selectedMedia[0] = { ...selectedMedia[0], mime_type: "video/mp4" };
  const video = await fetch(contentUrl(originalId), { headers: { Range: "bytes=2-5" } });
  assert.equal(video.status, 206);
  assert.equal(video.headers.get("content-range"), "bytes 2-5/10");
  assert.match(video.headers.get("content-type"), /^video\/mp4/);
  assert.equal(await video.text(), "2345");

  selectedMedia[0] = { ...selectedMedia[0], id: compressedId };
  const compressedPage = await (await fetch(pageUrl)).json();
  assert.equal(compressedPage.event_page.media[0].id, compressedId);
  assert.equal((await fetch(contentUrl(compressedId))).status, 200);
  assert.equal((await fetch(contentUrl(originalId))).status, 404);
  assert.equal((await fetch(contentUrl(otherId))).status, 404);

  approved = false;
  assert.deepEqual((await (await fetch(pageUrl)).json()).event_page.media, []);
  assert.equal((await fetch(contentUrl(compressedId))).status, 404);
  approved = true;
  fileExists = false;
  assert.equal((await fetch(contentUrl(compressedId))).status, 404);
  fileExists = true;

  const unpublishUrl = `${base}/api/shows/${showId}/event-page/unpublish`;
  assert.equal((await fetch(unpublishUrl, { method: "POST" })).status, 401);
  const before = { ...page };
  const unpublished = await fetch(unpublishUrl, { method: "POST", headers: { Authorization: "test-user" } });
  assert.equal(unpublished.status, 200);
  assert.deepEqual(page, { ...before, is_published: false, published_at: null });
  assert.equal((await fetch(pageUrl)).status, 404);
  assert.equal((await fetch(contentUrl(compressedId))).status, 404);
  assert.deepEqual((await (await fetch(`${base}/api/event-pages`)).json()).event_pages, []);
});

test("unpublishing rejects invalid IDs and missing event pages", async (t) => {
  t.mock.method(pool, "query", async () => ({ rows: [] }));
  const response = () => ({
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  });
  const invalid = response();
  await unpublishShowEventPage({ params: { id: "invalid" } }, invalid);
  assert.equal(invalid.statusCode, 400);
  assert.equal(pool.query.mock.callCount(), 0);
  const missing = response();
  await unpublishShowEventPage({ params: { id: showId } }, missing);
  assert.equal(missing.statusCode, 404);
});
