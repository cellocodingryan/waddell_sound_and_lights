import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pool } from "../db/pool.js";
import { listMarketingPlatforms, listMarketingShows, serveMarketingMedia } from "./marketing.controller.js";

const showId = "11111111-1111-4111-8111-111111111111";
const mediaId = "22222222-2222-4222-8222-222222222222";

function response() {
  return {
    statusCode: 200,
    headers: {},
    status(code) { this.statusCode = code; return this; },
    setHeader(name, value) { this.headers[name] = value; },
    json(body) { this.body = body; return this; },
    sendFile(file) { this.file = file; return this; },
  };
}

test("marketing feeds include only published pages and preserve platform filters and media", async (t) => {
  const posts = [
    { show_id: showId, show_title: "Published work", slug: "published-work", social_post_id: "post_published", platform: "Instagram", body: "Published caption", is_published: true, deleted_at: null },
    { show_id: "draft_show", social_post_id: "post_draft", platform: "TikTok", body: "Draft caption", is_published: false, deleted_at: null },
    { show_id: "deleted_show", social_post_id: "post_deleted", platform: "Facebook", body: "Deleted caption", is_published: true, deleted_at: "2026-11-01" },
  ];
  let mediaQueries = 0;
  t.mock.method(pool, "query", async (sql, values = []) => {
    if (sql.includes("from event_page_social_posts esp")) {
      assert.match(sql, /ep\.is_published = true/);
      assert.match(sql, /s\.deleted_at is null/);
      const eligible = posts.filter((post) => post.is_published && !post.deleted_at);
      if (sql.includes("select distinct")) return { rows: eligible };
      assert.match(sql, /lower\(esp\.platform\) = any\(\$1::text\[\]\)/);
      return { rows: eligible.filter((post) => !values[0].length || values[0].includes(post.platform.toLowerCase())) };
    }
    if (sql.includes("from media_uploads mu")) {
      mediaQueries++;
      assert.deepEqual(values, [[showId]]);
      assert.match(sql, /mu\.is_social_approved = true/);
      return { rows: [{ show_id: showId, media_id: mediaId, filename: "event.jpg", mime_type: "image/jpeg" }] };
    }
    throw new Error(`Unexpected query: ${sql}`);
  });
  const req = { query: {}, protocol: "https", get: () => "example.test" };
  const platforms = response();
  await listMarketingPlatforms(req, platforms);
  assert.deepEqual(platforms.body, { platforms: ["Instagram"] });
  const shows = response();
  await listMarketingShows(req, shows);
  assert.deepEqual(shows.body.shows.map((show) => show.id), [showId]);
  assert.equal(shows.body.shows[0].social_posts[0].text, "Published caption");
  assert.equal(shows.body.shows[0].social_posts[0].media[0].id, mediaId);

  const filtered = response();
  await listMarketingShows({ ...req, query: { platform: "tiktok" } }, filtered);
  assert.deepEqual(filtered.body, { platforms: ["tiktok"], shows: [] });

  posts[0].is_published = false;
  const unpublishedPlatforms = response();
  await listMarketingPlatforms(req, unpublishedPlatforms);
  assert.deepEqual(unpublishedPlatforms.body, { platforms: [] });
  const unpublishedShows = response();
  await listMarketingShows(req, unpublishedShows);
  assert.deepEqual(unpublishedShows.body.shows, []);
  assert.equal(mediaQueries, 1);
});

test("marketing media becomes unavailable when its page is unpublished or show is deleted", async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "marketing-media-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const filePath = path.join(directory, "event.jpg");
  await writeFile(filePath, "event media");
  let published = true;
  let deleted = false;
  t.mock.method(pool, "query", async (sql, values) => {
    assert.deepEqual(values, [showId, mediaId]);
    assert.match(sql, /mu\.is_social_approved = true/);
    assert.match(sql, /join shows s on s\.id = ep\.show_id/);
    assert.match(sql, /ep\.is_published = true/);
    assert.match(sql, /s\.deleted_at is null/);
    return { rows: published && !deleted ? [{ filename: "event.jpg", storage_path: filePath }] : [] };
  });
  const req = { params: { showId, mediaId } };
  const available = response();
  await serveMarketingMedia(req, available);
  assert.equal(available.file, filePath);

  published = false;
  const unpublished = response();
  await serveMarketingMedia(req, unpublished);
  assert.equal(unpublished.statusCode, 404);
  assert.deepEqual(unpublished.body, { error: "not_found" });

  published = true;
  deleted = true;
  const removed = response();
  await serveMarketingMedia(req, removed);
  assert.equal(removed.statusCode, 404);
});
