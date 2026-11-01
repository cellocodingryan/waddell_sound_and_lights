import test from "node:test";
import assert from "node:assert/strict";
import { pool } from "../db/pool.js";
import { selectLlmJob } from "../llm/llmJobs.js";
import { finalizeShowEventPage, getPublishedEventPage, listPublishedEventPages, updateShowEventPage } from "./eventPages.controller.js";

test("saved website and social media orders survive public reads and AI refinement", async (t) => {
  const showId = "11111111-1111-4111-8111-111111111111";
  const a = "22222222-2222-4222-8222-222222222222";
  const b = "33333333-3333-4333-8333-333333333333";
  const socialOnly = "44444444-4444-4444-8444-444444444444";
  const websiteOrder = [b, a];
  const socialOrder = [socialOnly, a, b];
  let page = { id: "55555555-5555-4555-8555-555555555555", show_id: showId };
  let posts = [];
  const response = () => ({
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  });
  t.mock.method(console, "info", () => {});
  t.mock.method(pool, "query", async (sql, values = []) => {
    if (sql.includes("from unnest")) {
      assert.match(sql, /with ordinality/);
      assert.match(sql, /order by requested.sort_order/);
      return { rows: values[1].map((id) => ({ id, compressed_id: id, mime_type: "image/jpeg", original_filename: `${id}.jpg` })) };
    }
    if (sql.includes("insert into event_pages")) {
      page = {
        ...page, slug: values[1], title: values[2], event_type: values[3], city: values[4],
        services_provided: values[7], equipment_used: values[8], summary: values[9], quote_cta: values[10],
        media_upload_ids: values[11], is_published: values[12],
      };
      return { rows: [page] };
    }
    if (sql.includes("from event_page_social_posts")) return { rows: posts };
    if (sql.includes("is_social_approved = true")) return { rows: [a, b, socialOnly].map((id) => ({ id })) };
    if (sql.includes("from shows s") && sql.includes("v.city")) return { rows: [{ id: showId, city: "Frederick", state: "MD" }] };
    if (sql.includes("from event_pages ep")) return { rows: [page] };
    if (sql.includes("select value from app_settings")) return { rows: [{ value: { event_pages: "test-model" } }] };
    return { rows: [] };
  });
  t.mock.method(pool, "connect", async () => ({
    query: async (sql, values) => {
      if (sql.includes("delete from event_page_social_posts")) posts = [];
      if (sql.includes("insert into event_page_social_posts")) {
        const post = { id: `post_${posts.length}`, platform: values[2], post_type: values[3], body: values[4], notes: values[5], photo_ids: [] };
        posts.push(post);
        return { rows: [{ id: post.id }] };
      }
      if (sql.includes("insert into event_page_social_post_media")) {
        const post = posts.find((item) => item.id === values[0]);
        post.photo_ids[values[2]] = values[1];
      }
      return { rows: [] };
    },
    release() {},
  }));
  const payload = {
    slug: "ordered-event", title: "Ordered event", event_type: "Concert", services_provided: ["A1"],
    equipment_used: "Audio production", summary: "Event highlights", quote_cta: "Request a quote",
    media_upload_ids: websiteOrder, is_published: true,
    social_posts: [{ platform: "Instagram", post_type: "Carousel", text: "Highlights", photo_ids: socialOrder }],
  };
  const saved = response();
  await updateShowEventPage({ params: { id: showId }, body: payload }, saved);
  assert.equal(saved.statusCode, 200);
  assert.deepEqual(saved.body.event_page.media_upload_ids, websiteOrder);
  assert.deepEqual(saved.body.event_page.social_posts[0].photo_ids, socialOrder);

  const publicPage = response();
  await getPublishedEventPage({ params: { slug: payload.slug } }, publicPage);
  assert.deepEqual(publicPage.body.event_page.media.map((item) => item.id), websiteOrder);
  const publicList = response();
  await listPublishedEventPages({}, publicList);
  assert.deepEqual(publicList.body.event_pages[0].media_upload_ids, websiteOrder);

  let requests = 0;
  t.mock.method(globalThis, "fetch", async () => new Response(JSON.stringify({ choices: [{ message: {
    content: JSON.stringify(++requests === 1 ? payload : { social_posts: [{ platform: "Instagram", text: "Polished highlights" }] }),
  } }] })));
  const refined = response();
  await finalizeShowEventPage({ params: { id: showId }, body: payload }, refined);
  assert.equal(refined.statusCode, 202);
  let job;
  for (let attempt = 0; attempt < 100; attempt++) {
    job = await selectLlmJob(refined.body.llm_job.id);
    if (job.status === "completed" || job.status === "failed") break;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal(job.status, "completed", job.error);
  assert.equal(requests, 2);
  assert.deepEqual(job.result.event_page.media_upload_ids, websiteOrder);
  for (const post of job.result.event_page.social_posts) assert.deepEqual(post.photo_ids, socialOrder);
});
