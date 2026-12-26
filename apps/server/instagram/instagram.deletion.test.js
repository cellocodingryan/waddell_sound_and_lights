import test from "node:test";
import assert from "node:assert/strict";
import { pool } from "../db/pool.js";
import { deleteInstagramPublication, getInstagramDeletionConnection } from "./instagram.deletion.js";

const showId = "11111111-1111-4111-8111-111111111111";
const publicationId = "22222222-2222-4222-8222-222222222222";
const otherId = "33333333-3333-4333-8333-333333333333";
const response = () => ({ statusCode: 200, set() { return this; }, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } });
const request = () => ({ params: { id: showId, publicationId }, body: { media_id: "999", account_id: "999" } });

const deletionPermissions = [
  { permission: "instagram_basic", status: "granted" },
  { permission: "instagram_manage_contents", status: "granted" },
];

function mockMeta(t, handler, permissions = deletionPermissions) {
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (new URL(url).pathname.endsWith("/me/permissions")) {
      assert.equal(options.method, "GET");
      assert.equal(new URL(url).searchParams.has("fields"), false);
      return { ok: true, json: async () => ({ data: permissions }) };
    }
    return handler(url, options);
  });
}

function setup(t, overrides = {}) {
  const values = { INSTAGRAM_ACCOUNT_ID: "789", INSTAGRAM_ACCESS_TOKEN: "publishing-token", INSTAGRAM_DELETE_ACCESS_TOKEN: "deletion-token", INSTAGRAM_LOGIN_METHOD: "unified", INSTAGRAM_API_VERSION: "v27.0", ...overrides };
  for (const [key, value] of Object.entries(values)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => previous === undefined ? delete process.env[key] : process.env[key] = previous);
  }
  const row = { id: publicationId, show_id: showId, status: "published", instagram_media_id: "200", snapshot: { accountId: "789", version: "v27.0" }, deleted_at: null };
  const connection = { account_id: "789", access_token: "saved-oauth-token", login_method: values.INSTAGRAM_LOGIN_METHOD };
  const queries = [];
  const client = { async query(sql, args = []) {
    queries.push({ sql, args });
    if (sql.includes("pg_try_advisory_lock")) return { rows: [{ locked: true }] };
    if (sql.includes("pg_advisory_unlock")) return { rows: [] };
    if (sql.startsWith("select * from instagram_connection")) return { rows: [connection] };
    if (sql.startsWith("select * from instagram_publications")) return { rows: args[0] === row.id && args[1] === row.show_id ? [row] : [] };
    if (sql.includes("set deleted_at = now()")) {
      row.deleted_at = "2026-12-23T12:00:00Z";
      row.deletion_status = "deleted";
      return { rows: [{ deleted_at: row.deleted_at }] };
    }
    if (sql.includes("set deletion_status = $2")) { row.deletion_status = args[1]; row.deletion_error = args[2]; return { rows: [] }; }
    throw new Error(`Unexpected test query: ${sql}`);
  }, release() {} };
  t.mock.method(pool, "connect", async () => client);
  t.mock.method(pool, "query", (...args) => client.query(...args));
  return { row, queries, client, connection };
}

test("deletes only the saved media ID using OAuth, ignores legacy tokens, and makes repeated deletion harmless", async (t) => {
  const { row, queries } = setup(t, { INSTAGRAM_ACCOUNT_ID: "456" });
  const calls = [];
  mockMeta(t, async (url, options) => {
    calls.push({ url: new URL(url), options });
    return { ok: true, json: async () => options.method === "GET" ? { id: "200", owner: { id: "789" } } : { success: true, deleted_id: "200" } };
  });
  const res = response();
  await deleteInstagramPublication(request(), res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.deleted, true);
  assert.equal(row.deletion_status, "deleted");
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url.searchParams.get("fields"), "id,owner");
  assert.equal(calls[1].url.toString(), "https://graph.facebook.com/v27.0/200");
  assert.equal(calls[1].options.method, "DELETE");
  assert.equal(calls[1].options.headers.Authorization, "Bearer saved-oauth-token");
  assert.equal(calls[1].options.body, undefined);
  assert.equal(queries.some(({ sql }) => /delete from|update event_page|update media_upload/i.test(sql)), false);
  const repeated = response();
  await deleteInstagramPublication(request(), repeated);
  assert.equal(repeated.body.deleted, true);
  assert.equal(calls.length, 2);
});

test("does not send DELETE for another show's record, an unconfirmed post, or a different owner", async (t) => {
  const { row } = setup(t);
  mockMeta(t, async (_url, options) => {
    assert.equal(options.method, "GET");
    return { ok: true, json: async () => ({ id: "200", owner: { id: "different-account" } }) };
  });
  const differentShow = response();
  await deleteInstagramPublication({ params: { id: otherId, publicationId } }, differentShow);
  assert.equal(differentShow.statusCode, 404);
  assert.equal(fetch.mock.callCount(), 0);
  row.status = "processing";
  const processing = response();
  await deleteInstagramPublication(request(), processing);
  assert.equal(processing.statusCode, 409);
  assert.equal(fetch.mock.callCount(), 0);
  row.status = "published";
  const differentOwner = response();
  await deleteInstagramPublication(request(), differentOwner);
  assert.equal(differentOwner.statusCode, 409);
  assert.equal(fetch.mock.callCount(), 2);
  assert.equal(row.deleted_at, null);
});

test("a publishing token without the deletion grant cannot enable deletion", async (t) => {
  setup(t);
  mockMeta(t, async () => { throw new Error("must not read or delete media"); }, [
    { permission: "instagram_basic", status: "granted" }, { permission: "instagram_content_publish", status: "granted" },
  ]);
  const res = response();
  await deleteInstagramPublication(request(), res);
  assert.equal(res.statusCode, 503);
  assert.match(res.body.error, /Reconnect Instagram in Settings/);
  assert.equal(fetch.mock.callCount(), 1);
});

test("legacy tokens cannot enable deletion without an active saved OAuth connection", async (t) => {
  const { connection } = setup(t);
  t.mock.method(globalThis, "fetch", async () => { throw new Error("must not call Meta"); });
  t.mock.method(pool, "query", async () => ({ rows: [] }));
  assert.equal(await getInstagramDeletionConnection(), null);
  connection.expires_at = "2020-01-01T00:00:00Z";
  const res = response();
  await deleteInstagramPublication(request(), res);
  assert.equal(res.statusCode, 503);
  assert.match(res.body.error, /Reconnect Instagram in Settings/);
  assert.equal(fetch.mock.callCount(), 0);
});

test("Facebook Login uses its saved OAuth user token for deletion", async (t) => {
  setup(t, { INSTAGRAM_LOGIN_METHOD: "facebook" });
  mockMeta(t, async (_url, options) => {
    assert.equal(options.headers.Authorization, "Bearer saved-oauth-token");
    return { ok: true, json: async () => options.method === "GET" ? { id: "200", owner: { id: "789" } } : { success: true } };
  });
  const res = response();
  await deleteInstagramPublication(request(), res);
  assert.equal(res.body.deleted, true);
});

test("Unified Login reuses the existing token when deletion is granted and Meta accepts the operation", async (t) => {
  setup(t, { INSTAGRAM_LOGIN_METHOD: "unified" });
  mockMeta(t, async (_url, options) => {
    assert.equal(options.headers.Authorization, "Bearer saved-oauth-token");
    return { ok: true, json: async () => options.method === "GET" ? { id: "200", owner: { id: "789" } } : { success: true, deleted_id: "200" } };
  });
  const res = response();
  await deleteInstagramPublication(request(), res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.deleted, true);
  assert.equal(process.env.INSTAGRAM_LOGIN_METHOD, "unified");
});

test("a deletion rechecks permissions instead of trusting the cached UI readiness", async (t) => {
  setup(t);
  let granted = true;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(new URL(url).pathname, "/v27.0/me/permissions");
    assert.equal(options.method, "GET");
    return { ok: true, json: async () => ({ data: granted ? deletionPermissions : [deletionPermissions[0]] }) };
  });
  assert.ok(await getInstagramDeletionConnection(pool, { forceRefresh: true }));
  assert.ok(await getInstagramDeletionConnection());
  assert.equal(fetch.mock.callCount(), 1);
  granted = false;
  const res = response();
  await deleteInstagramPublication(request(), res);
  assert.equal(res.statusCode, 503);
  assert.equal(fetch.mock.callCount(), 2);
});

test("declined deletion permission and failed permission checks do not enable removal", async (t) => {
  setup(t);
  mockMeta(t, async () => { throw new Error("must not read or delete media"); }, [
    deletionPermissions[0], { permission: "instagram_manage_contents", status: "declined" },
  ]);
  const declined = response();
  await deleteInstagramPublication(request(), declined);
  assert.equal(declined.statusCode, 503);
  t.mock.method(globalThis, "fetch", async () => { throw new Error("network failure"); });
  const unavailable = response();
  await deleteInstagramPublication(request(), unavailable);
  assert.equal(unavailable.statusCode, 503);
  assert.equal(fetch.mock.callCount(), 1);
});

test("permission failures preserve the publication and expose no token", async (t) => {
  const { row } = setup(t);
  mockMeta(t, async (_url, options) => options.method === "GET"
    ? { ok: true, json: async () => ({ id: "200", owner: { id: "789" } }) }
    : { ok: false, status: 403, json: async () => ({ error: { code: 10, message: "saved-oauth-token" } }) });
  const res = response();
  await deleteInstagramPublication(request(), res);
  assert.equal(res.statusCode, 502);
  assert.equal(row.deleted_at, null);
  assert.equal(row.deletion_status, "failed");
  assert.equal(row.status, "published");
  assert.equal(JSON.stringify(res.body).includes("saved-oauth-token"), false);
});

test("lost deletion responses and mismatched acknowledgements never claim that a post was deleted", async (t) => {
  const { row } = setup(t);
  for (const reply of [null, { success: true, deleted_id: "999" }, { success: false }]) {
    mockMeta(t, async (_url, options) => {
      if (options.method === "GET") return { ok: true, json: async () => ({ id: "200", owner: { id: "789" } }) };
      if (reply === null) throw new Error("network failure");
      return { ok: true, json: async () => reply };
    });
    const res = response();
    await deleteInstagramPublication(request(), res);
    assert.equal(res.statusCode, 502);
    assert.equal(row.deletion_status, "unknown");
    assert.equal(row.deleted_at, null);
    assert.match(res.body.error, /may already be deleted/);
  }
});

test("the publication lock prevents concurrent deletion or publication", async (t) => {
  const { client } = setup(t);
  t.mock.method(client, "query", async () => ({ rows: [{ locked: false }] }));
  t.mock.method(globalThis, "fetch", async () => { throw new Error("must not contact Meta"); });
  const res = response();
  await deleteInstagramPublication(request(), res);
  assert.equal(res.statusCode, 409);
  assert.equal(fetch.mock.callCount(), 0);
});
