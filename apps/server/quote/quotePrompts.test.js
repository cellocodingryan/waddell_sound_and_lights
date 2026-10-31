import test from "node:test";
import assert from "node:assert/strict";
import { pool } from "../db/pool.js";
import { selectLlmJob } from "../llm/llmJobs.js";
// The controller imports the mail transport; these parsing tests never send email.
const previousToken = process.env.MAILTRAP_TOKEN;
process.env.MAILTRAP_TOKEN = "test-only-placeholder";
const { parseQuoteDescription, parseShowUpdateDescription } = await import("./quotes.controller.js");
if (previousToken === undefined) delete process.env.MAILTRAP_TOKEN;
else process.env.MAILTRAP_TOKEN = previousToken;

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
