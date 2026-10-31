import test from "node:test";
import assert from "node:assert/strict";
import { pool } from "../db/pool.js";
import { selectLlmJob } from "../llm/llmJobs.js";
import { finalizeShowEventPage, getShowEventPage, getPublishedEventPage, listPublishedEventPages, updateShowEventPage } from "./eventPages.controller.js";

const showId = "11111111-1111-4111-8111-111111111111";
function response() {
  return { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
}

test("marketing saves private guidance, uses the event-pages model for both AI passes, and excludes guidance from public APIs", async (t) => {
  const promptLogs = [];
  t.mock.method(console, "info", (entry) => promptLogs.push(JSON.parse(entry)));
  let page = {
    id: "22222222-2222-4222-8222-222222222222", show_id: showId, slug: "test-event",
    title: "Audio production", city: "Frederick", state: "MD", services_provided: ["A1"],
    equipment_used: "Audio operation", summary: "Live audio support", quote_cta: "Request a quote",
    media_upload_ids: [], is_published: false, llm_instructions: "Use first person; keep client anonymous.",
  };
  t.mock.method(pool, "query", async (sql, values = []) => {
    if (sql.includes("insert into event_pages")) {
      page = { ...page, title: values[2], is_published: values[12], llm_instructions: values[13] ?? page.llm_instructions };
      return { rows: [page] };
    }
    if (sql.includes("select value from app_settings")) return { rows: [{ value: { event_pages: "selected-event-model", quote_creation: "other-model" } }] };
    if (sql.includes("from event_pages") && sql.includes("slug = $1") && sql.includes("show_id <>")) return { rows: [] };
    if (sql.includes("from event_pages")) return { rows: [page] };
    if (sql.includes("from shows s") && sql.includes("v.city") && !sql.includes("s.title")) return { rows: [{ id: showId, city: "Frederick", state: "MD" }] };
    return { rows: [] };
  });
  t.mock.method(pool, "connect", async () => ({ query: async () => ({ rows: [{ id: "post_test" }] }), release() {} }));
  let failureResponse = null;
  const requests = [];
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    if (failureResponse) return failureResponse();
    const request = JSON.parse(options.body);
    requests.push(request);
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(requests.length === 1 ? page : { social_posts: [{ platform: "Instagram", text: "Live audio highlights" }] }) } }] }));
  });
  const req = { params: { id: showId }, body: page };
  const res = response();
  await finalizeShowEventPage(req, res);
  assert.equal(res.statusCode, 202);
  assert.equal(page.llm_instructions, req.body.llm_instructions);
  let job;
  for (let attempt = 0; attempt < 100; attempt++) {
    job = await selectLlmJob(res.body.llm_job.id);
    if (job.status === "completed" || job.status === "failed") break;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal(job.status, "completed", job.error);
  assert.equal(requests.length, 2);
  assert.deepEqual(promptLogs.map(({ workflow }) => workflow), ["eventPageRefinement", "socialPostsDraft"]);
  assert.deepEqual(promptLogs.map(({ messages }) => messages), requests.map(({ messages }) => messages));
  for (const request of requests) {
    assert.equal(request.model, "selected-event-model");
    assert.ok(request.messages.some((message) => message.content.includes(page.llm_instructions)));
  }
  const admin = response();
  await getShowEventPage(req, admin);
  assert.equal(admin.body.event_page.llm_instructions, page.llm_instructions);
  const publicPage = response();
  await getPublishedEventPage({ params: { slug: page.slug } }, publicPage);
  assert.ok(!("llm_instructions" in publicPage.body.event_page));
  const publicList = response();
  await listPublishedEventPages({}, publicList);
  assert.ok(!("llm_instructions" in publicList.body.event_pages[0]));
  const saved = response();
  await updateShowEventPage({ params: { id: showId }, body: { ...page, llm_instructions: "" } }, saved);
  assert.equal(saved.body.event_page.llm_instructions, "");
  // Detailed errors must survive the background job boundary so returning users can read them.
  t.mock.method(console, "error", () => {});
  for (const [respond, expected] of [
    [() => new Response(JSON.stringify({ error: { message: "Selected model is not loaded" } }), { status: 503 }), /HTTP 503: Selected model is not loaded/],
    [() => new Response(JSON.stringify({ choices: [{ finish_reason: "length", message: { content: "" } }] })), /no generated text.*output token limit/],
  ]) {
    failureResponse = respond;
    const failed = response();
    await finalizeShowEventPage(req, failed);
    assert.equal(failed.statusCode, 202);
    for (let attempt = 0; attempt < 100; attempt++) {
      job = await selectLlmJob(failed.body.llm_job.id);
      if (job.status === "failed" || job.status === "completed") break;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.equal(job.status, "failed");
    assert.match(job.error, /Event page refinement \(model: selected-event-model\)/);
    assert.match(job.error, expected);
  }

});

test("saving and loading preserve removed social posts and cleared captions", async (t) => {
  const page = {
    id: "22222222-2222-4222-8222-222222222222", show_id: showId, slug: "test-event",
    title: "Audio production", city: "Frederick", services_provided: ["A1"], media_upload_ids: [],
  };
  let posts = [];
  t.mock.method(globalThis, "fetch", () => { throw new Error("Saving must not generate copy"); });
  t.mock.method(pool, "query", async (sql) => {
    if (sql.includes("from event_page_social_posts esp")) return { rows: posts };
    if (sql.includes("insert into event_pages") || sql.includes("select * from event_pages")) return { rows: [page] };
    if (sql.includes("from shows s")) return { rows: [{ id: showId, city: "Frederick" }] };
    return { rows: [] };
  });
  t.mock.method(pool, "connect", async () => ({
    query: async (sql, values) => {
      if (sql.includes("delete from event_page_social_posts")) posts = [];
      if (sql.includes("insert into event_page_social_posts")) {
        const post = { id: values[0] || "33333333-3333-4333-8333-333333333333", platform: values[2], post_type: values[3], body: values[4], notes: values[5], photo_ids: [] };
        posts.push(post);
        return { rows: [{ id: post.id }] };
      }
      return { rows: [] };
    },
    release() {},
  }));
  const instagram = { platform: "Instagram", text: "Instagram copy", post_type: "Feed caption" };
  const facebook = { platform: "Facebook", text: "Facebook copy", post_type: "Page post" };
  for (const expected of [[instagram, facebook], [facebook], [{ ...facebook, text: "" }], []]) {
    const saved = response();
    await updateShowEventPage({ params: { id: showId }, body: { ...page, social_posts: expected } }, saved);
    assert.equal(saved.statusCode, 200);
    const project = (items) => items.map(({ platform, text }) => ({ platform, text }));
    assert.deepEqual(project(saved.body.event_page.social_posts), project(expected));
    const loaded = response();
    await getShowEventPage({ params: { id: showId } }, loaded);
    assert.deepEqual(project(loaded.body.event_page.social_posts), project(expected));
  }
  // Editors that omit social_posts must leave the saved posts alone.
  posts = [{ ...facebook, body: facebook.text, photo_ids: [] }];
  const saved = response();
  await updateShowEventPage({ params: { id: showId }, body: page }, saved);
  assert.equal(saved.body.event_page.social_posts[0].text, facebook.text);
  assert.equal(globalThis.fetch.mock.callCount(), 0);
});
