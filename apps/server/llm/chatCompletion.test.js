import test from "node:test";
import assert from "node:assert/strict";
import { sendChatCompletion } from "./chatCompletion.js";

const payload = {
  model: "event-model", temperature: 0.35, max_tokens: 850,
  messages: [
    { role: "system", content: "Return JSON.\n" + "Long prompt ".repeat(3000) },
    { role: "user", content: "Private instructions: emphasize audio operation.\n{{literal_text}}" },
  ],
};

test("logs the full outbound prompt and model as one JSON record before sending", async (t) => {
  const logs = [];
  t.mock.method(console, "info", (entry) => logs.push(entry));
  const response = new Response("{}");
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(logs.length, 1);
    const record = JSON.parse(logs[0]);
    assert.equal(record.event, "ai_prompt");
    assert.equal(record.workflow, "eventPageRefinement");
    assert.ok(Number.isFinite(Date.parse(record.timestamp)));
    assert.match(record.request_id, /^[0-9a-f-]{36}$/);
    const { event, workflow, timestamp, request_id, ...loggedPayload } = record;
    assert.deepEqual(loggedPayload, JSON.parse(options.body));
    assert.deepEqual(loggedPayload, payload);
    assert.equal(url, "http://ai-server:8080/v1/chat/completions");
    assert.equal(options.method, "POST");
    assert.ok(!("workflow" in JSON.parse(options.body)));
    assert.ok(!("baseUrl" in record));
    assert.ok(!("headers" in record));
    return response;
  });
  assert.equal(await sendChatCompletion({ baseUrl: "http://ai-server:8080/", workflow: "eventPageRefinement", ...payload }), response);
});

test("failed requests still leave a prompt log with a unique request ID", async (t) => {
  const logs = [];
  t.mock.method(console, "info", (entry) => logs.push(JSON.parse(entry)));
  const error = new Error("Connection refused");
  t.mock.method(globalThis, "fetch", async () => { throw error; });
  for (let i = 0; i < 2; i++) {
    await assert.rejects(sendChatCompletion({ baseUrl: "http://ai-server:8080", workflow: "quoteParse", ...payload }), (err) => err === error);
  }
  assert.equal(logs.length, 2);
  assert.notEqual(logs[0].request_id, logs[1].request_id);
  assert.deepEqual(logs[0].messages, payload.messages);
});
