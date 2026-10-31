import test from "node:test";
import assert from "node:assert/strict";
import { requestJsonCompletion } from "./completion.js";

const options = { baseUrl: "http://ai-server:8080/", model: "event-model", stage: "Event page refinement", messages: [{ role: "user", content: "Private draft" }] };
const completion = (content, finish_reason = "stop", extra = {}) => new Response(JSON.stringify({ choices: [{ message: { content, ...extra }, finish_reason }] }));

const failures = [
  ["HTTP errors include status and server explanation", () => new Response(JSON.stringify({ error: { message: "Model event-model is not loaded" } }), { status: 503 }), /HTTP 503: Model event-model is not loaded/],
  ["plain text server errors", () => new Response("Server is out of GPU memory", { status: 500 }), /HTTP 500: Server is out of GPU memory/],
  ["validation error detail", () => new Response(JSON.stringify({ detail: [{ msg: "Context length exceeded" }] }), { status: 422 }), /HTTP 422: Context length exceeded/],
  ["HTML errors are not displayed", () => new Response("<html>private proxy details</html>", { status: 502 }), /HTTP 502\.$/],
  ["malformed HTTP envelope", () => new Response("not JSON"), /invalid JSON response \(HTTP 200\)/],
  ["missing generated text", () => new Response(JSON.stringify({ choices: [] })), /no generated text/],
  ["empty output with token limit", () => completion("", "length"), /no generated text.*output token limit/],
  ["truncated output", () => completion('{"title": "unfinished', "length"), /required JSON object.*output token limit/],
  ["invalid model JSON", () => completion("Here is your copy"), /required JSON object.*Event Pages setting/],
  ["array instead of required object", () => completion("[]"), /required JSON object/],
  ["filtered output", () => completion(null, "content_filter"), /model filtered the response/],
  ["model refusal", () => completion(null, "stop", { refusal: "Cannot process this request" }), /model refused the request: Cannot process this request/],
  ["error in a successful HTTP response", () => new Response(JSON.stringify({ error: "Model unavailable" })), /AI server reported an error: Model unavailable/],
  ["connection refused", () => { throw new TypeError("fetch failed", { cause: Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }) }); }, /Could not reach the AI server.*ECONNREFUSED/],
  ["timeout includes cause", () => { throw new TypeError("fetch failed", { cause: Object.assign(new Error("Headers Timeout"), { code: "UND_ERR_HEADERS_TIMEOUT" }) }); }, /request timed out.*UND_ERR_HEADERS_TIMEOUT/],
  ["response interrupted", () => ({ ok: true, text: async () => { throw new Error("terminated"); } }), /response was interrupted: terminated/],
];

for (const [name, respond, expected] of failures) {
  test(name, async (t) => {
    t.mock.method(console, "info", () => {});
    t.mock.method(globalThis, "fetch", respond);
    await assert.rejects(requestJsonCompletion(options), (err) => {
      assert.match(err.message, /Event page refinement \(model: event-model\)/);
      assert.match(err.message, expected);
      assert.ok(!err.message.includes("Private draft"));
      assert.ok(!err.message.includes("private proxy details"));
      return true;
    });
  });
}

test("valid JSON, including markdown-wrapped output, is accepted", async (t) => {
    t.mock.method(console, "info", () => {});
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url, "http://ai-server:8080/v1/chat/completions");
    assert.equal(JSON.parse(init.body).model, "event-model");
    return completion('```json\n{"title":"Audio production"}\n```');
  });
  assert.deepEqual(await requestJsonCompletion(options), { title: "Audio production" });
});

test("upstream error messages are bounded", async (t) => {
    t.mock.method(console, "info", () => {});
  t.mock.method(globalThis, "fetch", () => new Response(JSON.stringify({ error: "x".repeat(10000) }), { status: 500 }));
  await assert.rejects(requestJsonCompletion(options), (err) => err.message.length < 800);
});
