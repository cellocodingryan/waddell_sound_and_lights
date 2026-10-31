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
