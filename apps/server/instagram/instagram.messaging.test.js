import test from "node:test";
import assert from "node:assert/strict";
import { createInstagramMessagingHandlers, getInstagramMessagingConnection } from "./instagram.messaging.js";

const connection = { host: "graph.facebook.com", version: "v27.0", accountId: "789", accessToken: "private-user-token", username: "waddell" };
const page = { id: "123", access_token: "private-page-token", tasks: ["MESSAGING"], instagram_business_account: { id: "789" } };
const participants = { data: [{ id: "789", username: "waddell" }, { id: "456", username: "customer" }] };
const conversation = { id: "t_abc=", participants };
const received = { id: "m_received", from: { id: "456" }, created_time: "2026-12-26T11:00:00Z", message: "Can you light our event?" };
const response = () => ({ statusCode: 200, headers: {}, set(key, value) { this.headers[key] = value; return this; }, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } });

function harness(replies, saved = connection) {
  const calls = [];
  const logs = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url: new URL(url), options });
    const result = replies.shift();
    assert.notEqual(result, undefined, "Unexpected API call");
    if (result instanceof Error) throw result;
    if (typeof result === "function") return result();
    return { ok: !result.error, status: result.error ? 400 : 200, json: async () => result };
  };
  return { calls, logs, fetchImpl, handlers: createInstagramMessagingHandlers({ getConnection: async () => saved, fetchImpl,
    logError: (_req, error) => logs.push(error.message),
  }) };
}

test("Page discovery matches the selected account across pages and rebuilds cursor URLs without leaking tokens", async () => {
  const { fetchImpl, calls } = harness([
    { data: [{ ...page, instagram_business_account: { id: "999" } }], paging: { next: "https://evil.example/?access_token=secret", cursors: { after: "page-two" } } },
    { data: [{ ...page, instagram_business_account: null, connected_instagram_account: { id: "789" } }] },
  ]);
  const result = await getInstagramMessagingConnection(connection, fetchImpl);
  assert.equal(result.accessToken, "private-page-token");
  assert.equal(result.pageId, "123");
  assert.equal(calls[1].url.searchParams.get("after"), "page-two");
  assert.ok(calls.every((call) => call.url.host === "graph.facebook.com" && !call.url.searchParams.has("access_token")));
});

test("missing, expired, unlinked, and non-messaging connections cannot read or send messages", async () => {
  for (const saved of [{ ...connection, accessToken: undefined, connectionIssue: "Instagram access expired." }, { ...connection, accountId: "invalid" }]) {
    const { handlers, calls } = harness([], saved);
    const res = response();
    await handlers.list({ query: {} }, res);
    assert.equal(res.statusCode, 503);
    assert.equal(calls.length, 0);
  }
  for (const data of [[], [{ ...page, tasks: ["ANALYZE"] }], [{ ...page, access_token: "" }]]) {
    const { handlers, calls } = harness([{ data }]);
    const res = response();
    await handlers.list({ query: {} }, res);
    assert.equal(res.statusCode, 503);
    assert.match(res.body.error, /reconnect Instagram in Settings/i);
    assert.equal(calls.length, 1);
    assert.equal(JSON.stringify(res.body).includes("private-"), false);
  }
});

test("conversation lists use a Page token, filter account ownership, and expose only safe fields and a cursor", async () => {
  const { handlers, calls } = harness([{ data: [page] }, { data: [
    { ...conversation, updated_time: received.created_time, access_token: "private-unexpected-token" },
    { id: "foreign", participants: { data: [{ id: "999" }, { id: "456" }] } },
  ], paging: { next: "https://evil.example/?access_token=secret", cursors: { after: "next-page" } } }]);
  const res = response();
  await handlers.list({ query: { after: "cursor & value" } }, res);
  assert.equal(res.headers["Cache-Control"], "no-store");
  assert.deepEqual(res.body.conversations, [{ id: "t_abc=", updated_at: received.created_time, participant: { id: "456", username: "customer" } }]);
  assert.equal(res.body.next_cursor, "next-page");
  assert.equal(calls[1].url.pathname, "/v27.0/123/conversations");
  assert.equal(calls[1].url.searchParams.get("platform"), "instagram");
  assert.equal(calls[1].url.searchParams.get("after"), "cursor & value");
  assert.equal(calls[1].options.headers.Authorization, "Bearer private-page-token");
  assert.equal(JSON.stringify(res.body).includes("private-"), false);
  assert.equal(JSON.stringify(res.body).includes("evil.example"), false);
});

test("message details are chronological and project sender direction and safe attachments", async () => {
  const sent = { ...received, id: "m_sent", from: { id: "789" }, created_time: "2026-12-26T11:30:00Z", message: "Absolutely!", attachments: { data: [
    { id: "safe", image_data: { url: "https://cdn.example/photo.jpg" } },
    { id: "unsafe", file_url: "javascript:alert(1)" },
  ] } };
  const { handlers, calls } = harness([{ data: [page] }, { ...conversation, messages: { data: [sent, received] } }]);
  const res = response();
  await handlers.messages({ params: { conversationId: conversation.id } }, res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.messages.map((message) => message.direction), ["received", "sent"]);
  assert.deepEqual(res.body.messages[1].attachments, [{ id: "safe", url: "https://cdn.example/photo.jpg" }]);
  assert.match(calls[1].url.searchParams.get("fields"), /messages\.limit\(20\)/);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].url.searchParams.has("access_token"), false);
});

test("foreign-account threads cannot be read or replied to", async () => {
  for (const method of ["messages", "reply"]) {
    const { handlers, calls } = harness([{ data: [page] }, { ...conversation, participants: { data: [{ id: "999" }, { id: "456" }] } }]);
    const res = response();
    await handlers[method]({ params: { conversationId: conversation.id }, body: { text: "Hello" } }, res);
    assert.equal(res.statusCode, 404);
    assert.equal(calls.length, 2);
    assert.ok(calls.every((call) => call.options.method === "GET"));
  }
});

test("replies derive their recipient from the thread rather than client-supplied IDs", async () => {
  const { handlers, calls } = harness([{ data: [page] }, { ...conversation, messages: { data: [received] } }, { message_id: "m_new", recipient_id: "456" }]);
  const res = response();
  await handlers.reply({ params: { conversationId: conversation.id }, body: { text: "  Happy to help!  ", recipient_id: "999", access_token: "evil" } }, res);
  assert.deepEqual(res.body, { sent: true, message_id: "m_new" });
  assert.equal(calls[2].url.pathname, "/v27.0/123/messages");
  assert.equal(calls[2].url.host, "graph.facebook.com");
  assert.equal(calls[2].url.searchParams.has("access_token"), false);
  assert.equal(calls[2].options.method, "POST");
  assert.equal(calls[2].options.headers.Authorization, "Bearer private-page-token");
  assert.equal(calls[2].options.headers["Content-Type"], "application/json");
  assert.deepEqual(JSON.parse(calls[2].options.body), { recipient: { id: "456" }, message: { text: "Happy to help!" } });
});

test("Instagram text limits count UTF-8 bytes for accented text and emoji", async () => {
  for (const text of ["a".repeat(1000), "é".repeat(500), "😀".repeat(250), "a".repeat(997) + "€"]) {
    const { handlers, calls } = harness([{ data: [page] }, conversation, { message_id: "m_new", recipient_id: "456" }]);
    const res = response();
    await handlers.reply({ params: { conversationId: conversation.id }, body: { text } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.sent, true);
    assert.equal(Buffer.byteLength(JSON.parse(calls[2].options.body).message.text, "utf8"), 1000);
  }
  for (const text of ["a".repeat(1001), "é".repeat(501), "😀".repeat(251), "a".repeat(998) + "€"]) {
    const { handlers, calls } = harness([]);
    const res = response();
    await handlers.reply({ params: { conversationId: conversation.id }, body: { text } }, res);
    assert.equal(res.statusCode, 400);
    assert.match(res.body.error, /1,000 UTF-8 bytes/);
    assert.equal(calls.length, 0);
  }
});

test("a verified conversation can send without relying on partial message history", async () => {
  const { handlers, calls } = harness([{ data: [page] }, conversation, { message_id: "m_new", recipient_id: "456" }]);
  const res = response();
  await handlers.reply({ params: { conversationId: conversation.id }, body: { text: "Hello" } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.sent, true);
  assert.equal(calls.length, 3);
  assert.equal(calls[1].url.searchParams.get("fields"), "id,participants");
  assert.equal(calls[2].options.method, "POST");
});

test("Meta's messaging-window rejection is reported as a failed send without retrying or leaking credentials", async () => {
  const { handlers, calls, logs } = harness([{ data: [page] }, conversation,
    { error: { code: 10, error_subcode: 2534022, message: "private-page-token" } }]);
  const res = response();
  await handlers.reply({ params: { conversationId: conversation.id }, body: { text: "Hello" } }, res);
  assert.equal(res.statusCode, 409);
  assert.match(res.body.error, /Instagram rejected this reply/);
  assert.match(res.body.error, /messaging window/);
  assert.match(res.body.error, /draft has been kept/);
  assert.match(res.body.error, /10\/2534022/);
  assert.equal(res.body.delivery_unknown, undefined);
  assert.equal(JSON.stringify(res.body).includes("private-"), false);
  assert.equal(calls.filter((call) => call.options.method === "POST").length, 1);
  assert.equal(logs.length, 1);
  assert.equal(JSON.stringify(logs).includes("private-"), false);
});

test("malformed IDs, cursors, and empty or long replies fail before any API call", async () => {
  const { handlers, calls } = harness([]);
  for (const id of ["..", "../me", "abc?access_token=evil", "abc/123", "a".repeat(513)]) {
    const res = response();
    await handlers.messages({ params: { conversationId: id } }, res);
    assert.equal(res.statusCode, 400);
  }
  for (const text of [" ", "x".repeat(1001), undefined, { text: "no" }]) {
    const res = response();
    await handlers.reply({ params: { conversationId: conversation.id }, body: { text } }, res);
    assert.equal(res.statusCode, 400);
  }
  for (const after of [[], {}, "", "a".repeat(2049)]) {
    const res = response();
    await handlers.list({ query: { after } }, res);
    assert.equal(res.statusCode, 400);
  }
  assert.equal(calls.length, 0);
});

test("Meta permission and token failures expose actionable errors without raw response content", async () => {
  for (const code of [190, 200]) {
    const { handlers } = harness([{ error: { code, message: "private-user-token private-app-secret" } }]);
    const res = response();
    await handlers.list({ query: {} }, res);
    assert.equal(res.statusCode, 502);
    assert.match(res.body.error, /reconnect Instagram in Settings/i);
    assert.equal(JSON.stringify(res.body).includes("private-"), false);
  }
});

test("interrupted or unconfirmed sends report unknown delivery and are never retried automatically", async () => {
  for (const result of [new Error("private-page-token"), {}, { message_id: "m_new", recipient_id: "999" }]) {
    const { handlers, calls } = harness([{ data: [page] }, { ...conversation, messages: { data: [received] } }, result]);
    const res = response();
    await handlers.reply({ params: { conversationId: conversation.id }, body: { text: "Hello" } }, res);
    assert.equal(res.statusCode, 502);
    assert.equal(res.body.delivery_unknown, true);
    assert.match(res.body.error, /may have been sent/);
    assert.equal(JSON.stringify(res.body).includes("private-"), false);
    assert.equal(calls.filter((call) => call.options.method === "POST").length, 1);
  }
});

test("unreadable Meta responses distinguish pre-send failures from uncertain delivery", async () => {
  const unreadable = () => ({ ok: false, status: 502, json: async () => { throw new Error("private-app-secret in HTML"); } });
  for (const beforeSend of [true, false]) {
    const replies = beforeSend ? [unreadable] : [{ data: [page] }, conversation, unreadable];
    const { handlers, logs, calls } = harness(replies);
    const res = response();
    await handlers.reply({ params: { conversationId: conversation.id }, body: { text: "private-message-text" } }, res);
    assert.equal(res.statusCode, 502);
    assert.equal(res.body.delivery_unknown, beforeSend ? undefined : true);
    assert.equal(logs.length, 1);
    assert.equal(JSON.stringify({ body: res.body, logs }).includes("private-"), false);
    assert.equal(calls.filter((call) => call.options.method === "POST").length, beforeSend ? 0 : 1);
  }
});
