import test from "node:test";
import assert from "node:assert/strict";
import { pool } from "../db/pool.js";
import { selectLlmJob } from "../llm/llmJobs.js";
// The controller imports the mail transport; these parsing tests never send email.
const previousToken = process.env.MAILTRAP_TOKEN;
process.env.MAILTRAP_TOKEN = "test-only-placeholder";
const { parseQuoteDescription: parseQuoteDescriptionHandler, parseShowUpdateDescription } = await import("./quotes.controller.js");
if (previousToken === undefined) delete process.env.MAILTRAP_TOKEN;
else process.env.MAILTRAP_TOKEN = previousToken;

// Parser regressions isolate the model while the saved-quote integration suite
// verifies real PostgreSQL transactions and cross-device persistence.
test.beforeEach(t => {
  const timestamp = new Date();
  const draftId = "11111111-1111-4111-8111-111111111111";
  t.mock.method(pool, "connect", async () => ({
    release() {},
    async query(sql) {
      if (sql.includes("insert into shows")) return { rows: [{ id: draftId }], rowCount: 1 };
      if (sql.includes("select quote_generation_prompt")) return { rows: [{ quote_generation_prompt: "Original request", created_at: timestamp, updated_at: timestamp, deleted_at: null }], rowCount: 1 };
      return { rows: [], rowCount: 1 };
    },
  }));
});
async function parseQuoteDescription(req,res) {
  req.session ||= { user: { id: "22222222-2222-4222-8222-222222222222" } };
  return parseQuoteDescriptionHandler(req,res);
}

function response() {
  return { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
}

test("quote parsing and show updates render the central prompts with their configured models", async (t) => {
  const promptLogs = [];
  t.mock.method(console, "info", (entry) => promptLogs.push(JSON.parse(entry)));
  t.mock.method(pool, "query", async (sql) => ({ rows: sql.includes("select value from app_settings") ? [{ value: { quote_creation: "quote-model", event_editing: "edit-model" } }] : [] }));
  const requests = [];
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    const request = JSON.parse(init.body);
    requests.push(request);
    assert.ok(request.messages[1].content.includes("Confirmed community concert"));
    assert.doesNotMatch(JSON.stringify(request.messages), /\{\{[^{}]*\}\}/);
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ title: "Community concert", status: "CONFIRMED", schedule_action: "none" }) } }] }));
  });
  const req = { body: { description: "Confirmed community concert", title: "Existing show", schedule_items: [] }, session: { user: { id: "user_test" } } };
  const quoted = response();
  await parseQuoteDescription(req, quoted);
  assert.equal(quoted.statusCode, 202);
  let job;
  for (let i = 0; i < 100; i++) {
    job = await selectLlmJob(quoted.body.llm_job.id);
    if (job.status === "completed" || job.status === "failed") break;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal(job.status, "completed", job.error);
  assert.equal(job.result.quote.title, "Community concert");
  const updated = response();
  await parseShowUpdateDescription(req, updated);
  assert.equal(updated.statusCode, 200);
  assert.equal(updated.body.update.title, "Community concert");
  assert.deepEqual(requests.map(({ model }) => model), ["quote-model", "edit-model"]);
  assert.deepEqual(promptLogs.map(({ workflow }) => workflow), ["quoteParse", "showUpdate"]);
  assert.deepEqual(promptLogs.map(({ messages }) => messages), requests.map(({ messages }) => messages));
  assert.match(requests[0].messages[0].content, /extract event show quote details/i);
  assert.match(requests[1].messages[0].content, /extract updates to an existing/i);
  assert.ok(requests[1].messages[1].content.includes('"title":"Existing show"'));
});

test("quote jobs return all scheduled activities with computed durations and end times", async (t) => {
  t.mock.method(console, "info", () => {});
  t.mock.method(pool, "query", async () => ({ rows: [] }));
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    const request = JSON.parse(init.body);
    assert.ok(request.max_tokens >= 2000);
    assert.match(request.messages[0].content, /duration_minutes/);
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
      title: "Gala",
      schedule_items: [
        { item_type: "load in", starts_at: "2027-09-14T14:00:00-04:00", duration_minutes: 90 },
        { item_type: "show", starts_at: "2027-09-14T18:00:00-04:00", ends_at: "2027-09-14T22:00:00-04:00" },
        { item_type: "load out", starts_at: "2027-09-14T22:00:00-04:00", duration_minutes: 60 },
      ],
    }) } }] }));
  });
  const res = response();
  await parseQuoteDescription({ body: { description: "Gala September 14, 2027. Load in at 2pm for 90 minutes, show 6-10pm, load out at 10pm for 1 hour." } }, res);
  let job;
  for (let i = 0; i < 100; i++) {
    job = await selectLlmJob(res.body.llm_job.id);
    if (["completed", "failed"].includes(job.status)) break;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal(job.status, "completed", job.error);
  assert.deepEqual(job.result.quote.schedule_items.map(({ duration_minutes }) => duration_minutes), [90, 240, 60]);
  assert.equal(job.result.quote.starts_at, "2027-09-14T18:00:00.000Z");
  assert.equal(job.result.quote.ends_at, "2027-09-14T19:30:00.000Z");
});

for (const [label, content, finishReason, expected] of [
  ['reasoning and fenced JSON', '<think>Consider {venue} and {schedule}.</think>\n```json\n{"title":"Gala"}\n```', 'stop', null],
  ['truncated JSON', '{"title":"Gala', 'length', /output token limit/],
  ['token-limited complete object', '{"title":"Gala"}', 'length', /incomplete/],
  ['malformed output', 'Here is your quote', 'stop', /Creating quote setting/],
  ['unfinished reasoning', '<think>Maybe {"title":"Not final"}', 'stop', /required JSON object/],
  ['array output', '[{"title":"Gala"}]', 'stop', /required JSON object/],
  ['empty reasoning response', '', 'length', /no generated text.*output token limit/],
]) test(`quote generation handles ${label}`, async t => {
  t.mock.method(console, 'info', () => {});
  t.mock.method(console, 'error', () => {});
  t.mock.method(pool, 'query', async () => ({ rows: [] }));
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    const request = JSON.parse(init.body);
    assert.deepEqual(request.response_format, { type: 'json_object' });
    assert.ok(request.max_tokens >= 8192);
    return new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: finishReason }] }));
  });
  const res = response();
  await parseQuoteDescription({ body: { description: 'Private customer details' } }, res);
  let job;
  for (let i = 0; i < 100; i++) {
    job = await selectLlmJob(res.body.llm_job.id);
    if (['completed', 'failed'].includes(job.status)) break;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  if (expected) {
    assert.equal(job.status, 'failed');
    assert.match(job.error, /Quote generation/);
    assert.match(job.error, expected);
    assert.ok(!job.error.includes('Private customer details'));
    assert.equal(job.result, null);
  } else {
    assert.equal(job.status, 'completed', job.error);
    assert.equal(job.result.quote.title, 'Gala');
  }
});

test("quote jobs use database labor minimums and a ten-hour fallback for unstated ends", async (t) => {
  t.mock.method(console, "info", () => {});
  const rate = { id: "a1", name: "A1", possible_minimum_hours: [4, 8] };
  t.mock.method(pool, "query", async (sql) => ({ rows: sql.includes("from labor_rates") ? [rate] : [] }));
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    const request = JSON.parse(init.body);
    assert.ok(request.messages[1].content.includes(JSON.stringify([rate])));
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
      title: "Gala", schedule_items: [
        { item_type: "load in", starts_at: "2027-09-14T08:00:00-04:00", labor_rate_id: "a1" },
        { item_type: "show", starts_at: "2027-09-14T08:00:00-04:00" },
      ],
    }) } }] }));
  });
  const res = response();
  await parseQuoteDescription({ body: { description: "September 14, 2027 load in at 8am with A1, show starts at 8am." } }, res);
  let job;
  for (let i = 0; i < 100; i++) {
    job = await selectLlmJob(res.body.llm_job.id);
    if (["completed", "failed"].includes(job.status)) break;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal(job.status, "completed", job.error);
  assert.deepEqual(job.result.quote.schedule_items.map(({ duration_minutes }) => duration_minutes), [480, 600]);
  assert.equal(job.result.quote.schedule_items[0].labor_rate_id, "a1");
});

for (const [description, startsAt] of [
  ["Move the first event to next Friday", "2027-01-01T08:00:00-05:00"],
  ["Move it to tomorrow at noon", "2026-12-28T12:00:00-05:00"],
  ["Move it to March 12", "2027-03-12T08:00:00-05:00"],
  ["Start at 14:30 instead", "2026-12-28T14:30:00-05:00"],
]) test(`show update retains model-resolved natural-language dates: ${description}`, async (t) => {
  t.mock.method(console, "info", () => {});
  t.mock.method(pool, "query", async () => ({ rows: [] }));
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    const { messages } = JSON.parse(init.body);
    assert.match(messages[0].content, /next Friday/);
    assert.match(messages[0].content, /daylight saving/);
    assert.match(messages[1].content, /Existing note/);
    assert.match(messages[1].content, /venue_existing/);
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
      schedule_action: "update", target_schedule_index: 1, starts_at: startsAt,
    }) } }] }));
  });
  const res = response();
  await parseShowUpdateDescription({ body: {
    description, status: "CONFIRMED", venue_id: "venue_existing", show_notes: "Existing note",
    schedule_items: [{ starts_at: "2026-12-28T13:00:00Z", ends_at: "2026-12-28T23:00:00Z" }],
  } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.update.starts_at, new Date(startsAt).toISOString());
  assert.equal(Date.parse(res.body.update.ends_at) - Date.parse(res.body.update.starts_at), 10 * 3600000);
  assert.equal(res.body.update.status, "");
});

test("overview notes and locations survive show update normalization without adding an event", async (t) => {
  t.mock.method(console, "info", () => {});
  t.mock.method(pool, "query", async () => ({ rows: [] }));
  t.mock.method(globalThis, "fetch", async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
    schedule_action: "none", location_text: "at the Community Hall", notes: "Bring extra cable",
  }) } }] })));
  const res = response();
  await parseShowUpdateDescription({ body: { description: "Move the venue to Community Hall and note that we need extra cable" } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.update.location_text, "Community Hall");
  assert.equal(res.body.update.show_notes, "Bring extra cable");
  assert.equal(res.body.update.schedule_action, "none");
  assert.equal(res.body.update.starts_at, null);
});
