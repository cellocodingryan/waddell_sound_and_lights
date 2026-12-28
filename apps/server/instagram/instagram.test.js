import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pool } from "../db/pool.js";
import { createInstagramApi, createInstagramContainer, instagramConfig, validateInstagramPost, waitForInstagramContainer } from "./instagram.api.js";
import { connectInstagram, disconnectInstagram, getInstagramConnection, getInstagramStatus, handleInstagramCallback, selectInstagramAccount } from "./instagram.connection.js";
import { publishInstagramPost, runInstagramPublication, serveInstagramMedia, cancelScheduledPublication } from "./instagram.publishing.js";

const showId = "11111111-1111-4111-8111-111111111111";
const postId = "22222222-2222-4222-8222-222222222222";
const mediaId = "33333333-3333-4333-8333-333333333333";
const publicationId = "44444444-4444-4444-8444-444444444444";
const photo = { id: mediaId, mime_type: "image/jpeg", byte_size: 4000 };
const response = () => ({ statusCode: 200, headers: {}, status(code) { this.statusCode = code; return this; }, set(name, value) { if (typeof name === "object") Object.assign(this.headers, name); else this.headers[name] = value; return this; }, json(body) { this.body = body; return this; }, send(body) { this.body = body; return this; }, sendStatus(code) { this.statusCode = code; return this; }, redirect(location) { this.location = location; return this; }, type(value) { this.contentType = value; return this; }, sendFile(file) { this.file = file; return this; } });

function env(t, values = {}) {
  const config = { INSTAGRAM_APP_ID: "123", INSTAGRAM_APP_SECRET: "private-app-secret", INSTAGRAM_CONFIG_ID: "456", INSTAGRAM_REDIRECT_URI: "https://example.com/api/instagram/callback", INSTAGRAM_API_VERSION: "v27.0", INSTAGRAM_LOGIN_METHOD: "unified", INSTAGRAM_ACCOUNT_ID: "789", INSTAGRAM_ACCESS_TOKEN: "private-access-token", PUBLIC_SITE_URL: "https://example.com", ...values };
  for (const [key, value] of Object.entries(config)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => previous === undefined ? delete process.env[key] : process.env[key] = previous);
  }
}

test("publishing validates formats, size, count, and Reel selection before calling Meta", () => {
  const post = { platform: "Instagram", post_type: "Feed caption", body: "Caption" };
  assert.doesNotThrow(() => validateInstagramPost(post, [photo]));
  assert.throws(() => validateInstagramPost(post, []), /Select between/);
  assert.throws(() => validateInstagramPost(post, Array(11).fill(photo)), /Select between/);
  assert.throws(() => validateInstagramPost(post, [{ ...photo, mime_type: "image/png" }]), /JPEG/);
  assert.throws(() => validateInstagramPost(post, [{ ...photo, byte_size: 9 * 1024 * 1024 }]), /8 MB/);
  assert.throws(() => validateInstagramPost({ ...post, post_type: "Story" }, [photo]), /Choose Post/);
  assert.throws(() => validateInstagramPost({ ...post, body: "x".repeat(2201) }, [photo]), /2,200/);
  assert.throws(() => validateInstagramPost({ ...post, post_type: "Carousel" }, [photo]), /at least two/);
  assert.throws(() => validateInstagramPost({ ...post, post_type: "Reel" }, [photo]), /exactly one video/);
  assert.doesNotThrow(() => validateInstagramPost({ ...post, post_type: "Reel" }, [{ ...photo, mime_type: "video/mp4" }]));
});

test("single-photo, carousel, and Reel requests preserve captions and media order", async () => {
  const calls = [];
  const ready = [];
  let sequence = 100;
  const options = { post: { body: "Caption & #lights" }, media: [photo], mediaUrl: (id) => `https://example.com/${id}`, accountId: "789", api: async (endpoint, body) => { calls.push({ endpoint, body }); return { id: String(++sequence) }; }, waitUntilReady: async (id) => ready.push(id) };
  assert.equal(await createInstagramContainer(options), "101");
  assert.deepEqual(calls[0], { endpoint: "789/media", body: { image_url: `https://example.com/${mediaId}`, caption: "Caption & #lights" } });
  calls.length = 0;
  const video = { ...photo, id: "video", mime_type: "video/mp4" };
  await createInstagramContainer({ ...options, media: [photo, video] });
  assert.equal(calls[0].body.is_carousel_item, true);
  assert.equal(calls[1].body.media_type, "VIDEO");
  assert.equal(calls[1].body.video_url, "https://example.com/video");
  assert.equal(calls[2].body.children, "102,103");
  assert.deepEqual(ready, ["102", "103"]);
  calls.length = 0;
  await createInstagramContainer({ ...options, media: [video] });
  assert.deepEqual(calls[0].body, { video_url: "https://example.com/video", media_type: "REELS", share_to_feed: true, caption: "Caption & #lights" });
});

test("container processing waits before retrying and stops on errors or timeout", async () => {
  const sleeps = [];
  let calls = 0;
  await waitForInstagramContainer("123", async () => ({ status_code: ++calls === 3 ? "FINISHED" : "IN_PROGRESS" }), async (ms) => sleeps.push(ms));
  assert.equal(calls, 3);
  assert.deepEqual(sleeps, [60000, 60000]);
  await assert.rejects(waitForInstagramContainer("123", async () => ({ status_code: "ERROR" })), /could not process/);
  calls = 0;
  await assert.rejects(waitForInstagramContainer("123", async () => { calls++; return { status_code: "IN_PROGRESS" }; }, async () => {}), /too long/);
  assert.equal(calls, 6);
});

test("API uses the OAuth token and keeps credentials and Meta errors out of returned errors", async (t) => {
  env(t);
  let requested;
  const api = createInstagramApi({ ...instagramConfig(), accessToken: "private-saved-token" }, async (url, options) => {
    requested = { url, options };
    return { ok: false, json: async () => ({ error: { code: 190, message: "private-access-token" } }) };
  });
  await assert.rejects(api("789/media", { caption: "Caption" }), (error) => /Reconnect Instagram in Settings/.test(error.message) && !error.message.includes("private-access-token"));
  assert.equal(requested.url.host, "graph.facebook.com");
  assert.equal(requested.url.searchParams.has("access_token"), false);
  assert.equal(requested.options.headers.Authorization, "Bearer private-saved-token");
  assert.equal(instagramConfig().accessToken, undefined);
  process.env.PUBLIC_SITE_URL = "http://localhost:3000";
  assert.equal(instagramConfig().configured, false);
});

test("Unified Login saves state and sends the exact registered redirect URI", (t) => {
  env(t);
  let saved = false;
  const req = { session: { user: { id: "user" }, save(done) { saved = true; done(); } } };
  const res = response();
  connectInstagram(req, res);
  const url = new URL(res.location);
  assert.equal(saved, true);
  assert.equal(url.host, "www.facebook.com");
  assert.equal(url.searchParams.get("redirect_uri"), process.env.INSTAGRAM_REDIRECT_URI);
  assert.equal(url.searchParams.get("config_id"), "456");
  assert.equal(url.searchParams.get("state"), req.session.instagramOAuth.state);
  assert.equal(url.searchParams.has("client_secret"), false);
});

test("Facebook User login requests a code from the selected configuration and can rerequest declined permissions", (t) => {
  env(t, { INSTAGRAM_LOGIN_METHOD: "facebook" });
  const req = { session: { user: { id: "user" }, save(done) { done(); } } };
  const res = response();
  connectInstagram(req, res);
  const url = new URL(res.location);
  assert.equal(url.searchParams.get("config_id"), "456");
  assert.equal(url.searchParams.get("response_type"), "code");
  assert.equal(url.searchParams.get("override_default_response_type"), "true");
  assert.equal(url.searchParams.get("auth_type"), "rerequest");
  assert.equal(url.searchParams.has("scope"), false);
  assert.equal(req.session.instagramOAuth.loginMethod, "facebook");
});

test("a saved OAuth connection stays connected when app credentials or the public media URL are missing", async (t) => {
  env(t, { INSTAGRAM_APP_ID: "", INSTAGRAM_APP_SECRET: "", INSTAGRAM_CONFIG_ID: "", PUBLIC_SITE_URL: "" });
  t.mock.method(pool, "query", async () => ({ rows: [{ account_id: "789", access_token: "private-saved-token", login_method: "facebook" }] }));
  const res = response();
  await getInstagramStatus({}, res);
  assert.equal(res.body.connected, true);
  assert.equal(res.body.configured, false);
  assert.equal(res.body.publishing_ready, false);
  assert.equal("manual_token" in res.body, false);
  assert.deepEqual(res.body.configuration_issues, ["Set PUBLIC_SITE_URL to the site's public HTTPS URL so Instagram can fetch the selected media."]);
  assert.equal(JSON.stringify(res.body).includes("private-access-token"), false);
  process.env.PUBLIC_SITE_URL = "https://example.com";
  const ready = response();
  await getInstagramStatus({}, ready);
  assert.equal(ready.body.publishing_ready, true);
  assert.deepEqual(ready.body.configuration_issues, []);
});

test("connection diagnostics identify an invalid saved account, a missing connection, and expired OAuth access", async (t) => {
  env(t);
  t.mock.method(pool, "query", async () => ({ rows: [{ account_id: "invalid", access_token: "private-saved-token" }] }));
  const missingId = response();
  await getInstagramStatus({}, missingId);
  assert.equal(missingId.body.connected, false);
  assert.equal(missingId.body.publishing_ready, false);
  assert.match(missingId.body.configuration_issues.join(" "), /Reconnect Instagram in Settings/);
  t.mock.method(pool, "query", async () => ({ rows: [] }));
  const missingToken = response();
  await getInstagramStatus({}, missingToken);
  assert.equal(missingToken.body.connected, false);
  assert.equal(missingToken.body.configured, true);
  assert.equal(missingToken.body.publishing_ready, false);
  assert.deepEqual(missingToken.body.configuration_issues, []);
  t.mock.method(pool, "query", async () => ({ rows: [{ account_id: "789", access_token: "expired-secret", expires_at: "2020-01-01T00:00:00Z" }] }));
  const expired = response();
  await getInstagramStatus({}, expired);
  assert.equal(expired.body.connected, false);
  assert.match(expired.body.configuration_issues.join(" "), /expired/);
  assert.equal(JSON.stringify(expired.body).includes("expired-secret"), false);
});

test("disconnecting removes OAuth access even while a legacy manual token is configured", async (t) => {
  env(t);
  let saved = { account_id: "789", access_token: "private-saved-token", login_method: "facebook" };
  t.mock.method(pool, "query", async (sql) => {
    if (sql === "delete from instagram_connection where id = 1") saved = null;
    else assert.equal(sql, "select * from instagram_connection where id = 1");
    return { rows: saved ? [saved] : [] };
  });
  assert.equal((await getInstagramConnection()).accessToken, "private-saved-token");
  const disconnected = response();
  await disconnectInstagram({}, disconnected);
  assert.equal(disconnected.body.disconnected, true);
  const status = response();
  await getInstagramStatus({}, status);
  assert.equal(status.body.connected, false);
  assert.equal(status.body.publishing_ready, false);
  assert.equal((await getInstagramConnection()).accessToken, undefined);
});

test("OAuth callback rejects mismatched or expired state before making any requests", async (t) => {
  env(t);
  t.mock.method(globalThis, "fetch", () => { throw new Error("must not call Meta"); });
  for (const oauth of [{ state: "correct", createdAt: Date.now(), userId: "user" }, { state: "wrong", createdAt: Date.now() - 700000, userId: "user" }]) {
    const res = response();
    await handleInstagramCallback({ session: { user: { id: "user" }, instagramOAuth: oauth }, query: { state: "wrong", code: "code" } }, res);
    assert.equal(res.statusCode, 400);
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test("OAuth callback stores the selected account and token server-side and consumes the state", async (t) => {
  env(t);
  let stateConsumed = false;
  let stored;
  const replies = [{ access_token: "private-token", expires_in: 3600 }, { data: [{ id: "789", username: "waddell" }] }, { client_business_id: "business" }];
  t.mock.method(globalThis, "fetch", async (url) => {
    assert.equal(stateConsumed, true);
    assert.equal(new URL(url).host, "graph.facebook.com");
    return { ok: true, json: async () => replies.shift() };
  });
  t.mock.method(pool, "query", async (_sql, args) => { stored = args; return { rows: [] }; });
  const req = { session: { user: { id: "user" }, instagramOAuth: { state: "state", createdAt: Date.now(), userId: "user" }, save(done) { stateConsumed = !this.instagramOAuth; done(); } }, query: { state: "state", code: "code" } };
  const res = response();
  await handleInstagramCallback(req, res);
  assert.equal(res.location, "/settings?instagram=connected");
  assert.equal(stored[0], "789");
  assert.equal(stored[2], "private-token");
  assert.equal(stored[4], "business");
  assert.equal(stored[5], "456");
  assert.equal(JSON.stringify(res).includes("private-token"), false);
  const replay = response();
  await handleInstagramCallback(req, replay);
  assert.equal(replay.statusCode, 400);
});

const oauthPermissions = ["instagram_basic", "instagram_content_publish", "instagram_manage_contents", "pages_show_list", "pages_read_engagement"];
const facebookCallback = () => ({ session: { user: { id: "user" }, instagramOAuth: { state: "state", createdAt: Date.now(), userId: "user", loginMethod: "facebook" }, save(done) { done(); } }, query: { state: "state", code: "private-code" } });
const grantedPermissions = () => ({ data: oauthPermissions.map(permission => ({ permission, status: "granted" })) });

test("Facebook OAuth lists all shared accounts and saves only the account chosen in Settings", async (t) => {
  env(t, { INSTAGRAM_LOGIN_METHOD: "facebook" });
  const req = facebookCallback();
  let saved;
  const calls = [];
  const replies = [
    { access_token: "private-short-token" },
    { access_token: "private-long-token", expires_in: 5184000 },
    grantedPermissions(),
    { data: [{ instagram_business_account: { id: "111", username: "other" } }], paging: { next: "https://untrusted.invalid/?access_token=never-follow-this", cursors: { after: "page-two" } } },
    { data: [{ instagram_business_account: { id: "789", username: "company" } }] },
  ];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(req.session.instagramOAuth, undefined);
    assert.equal(new URL(url).host, "graph.facebook.com");
    calls.push({ url: new URL(url), options });
    return { ok: true, json: async () => replies.shift() };
  });
  t.mock.method(pool, "query", async (sql, args) => {
    if (sql.startsWith("select * from instagram_connection")) return { rows: [{ account_id: "999", username: "existing", access_token: "private-existing-token", login_method: "facebook" }] };
    assert.match(sql, /login_method = excluded.login_method/);
    saved = args;
    return { rows: [] };
  });
  const before = Date.now();
  const res = response();
  await handleInstagramCallback(req, res);
  assert.equal(res.location, "/settings?instagram=choose_account");
  assert.equal(saved, undefined);
  assert.equal(pool.query.mock.callCount(), 0);
  assert.equal(calls.length, 5);
  assert.equal(calls[0].url.searchParams.get("code"), "private-code");
  assert.equal(calls[1].url.searchParams.get("grant_type"), "fb_exchange_token");
  assert.equal(calls[1].url.searchParams.get("fb_exchange_token"), "private-short-token");
  assert.equal(calls[2].options.headers.Authorization, "Bearer private-long-token");
  assert.equal(calls[4].url.pathname, "/v27.0/me/accounts");
  assert.equal(calls[4].url.searchParams.get("after"), "page-two");
  assert.equal(calls[4].url.searchParams.has("access_token"), false);
  const status = response();
  await getInstagramStatus(req, status);
  assert.equal(status.body.connected, true);
  assert.equal(status.body.username, "existing");
  assert.deepEqual(status.body.pending_accounts, [{ id: "111", username: "other" }, { id: "789", username: "company" }]);
  assert.equal(JSON.stringify(status.body).includes("private-"), false);
  req.body = { account_id: "789", access_token: "untrusted-browser-token" };
  const selected = response();
  await selectInstagramAccount(req, selected);
  assert.deepEqual(selected.body, { connected: true, account_id: "789", username: "company" });
  assert.equal(saved[0], "789");
  assert.equal(saved[1], "company");
  assert.equal(saved[2], "private-long-token");
  assert.ok(new Date(saved[3]).getTime() >= before + 5184000 * 1000);
  assert.equal(saved[4], null);
  assert.equal(saved[5], "456");
  assert.equal(saved[6], "facebook");
  assert.equal(JSON.stringify(res).includes("private-"), false);
  assert.equal(req.session.instagramPending, undefined);
  const replay = response();
  await selectInstagramAccount(req, replay);
  assert.equal(replay.statusCode, 409);
  assert.equal(pool.query.mock.callCount(), 2);
});

test("OAuth with a missing or declined permission preserves the existing saved connection", async (t) => {
  env(t, { INSTAGRAM_LOGIN_METHOD: "facebook" });
  t.mock.method(pool, "query", async () => { throw new Error("must not replace the saved connection"); });
  for (const status of ["declined", "missing"]) {
    const permissions = grantedPermissions();
    permissions.data = permissions.data.filter(item => item.permission !== "instagram_manage_contents");
    if (status === "declined") permissions.data.push({ permission: "instagram_manage_contents", status: "declined" });
    const replies = [{ access_token: "short" }, { access_token: "long", expires_in: 5184000 }, permissions];
    t.mock.method(globalThis, "fetch", async () => ({ ok: true, json: async () => replies.shift() }));
    const res = response();
    await handleInstagramCallback(facebookCallback(), res);
    assert.equal(res.location, "/settings?instagram=permissions");
    assert.equal(fetch.mock.callCount(), 3);
  }
  assert.equal(pool.query.mock.callCount(), 0);
});

test("multiple shared accounts always go to the Settings picker even with a legacy account ID configured", async (t) => {
  env(t, { INSTAGRAM_LOGIN_METHOD: "facebook" });
  t.mock.method(pool, "query", async () => { throw new Error("must not save an unexpected account"); });
  for (const id of ["", "789"]) {
    process.env.INSTAGRAM_ACCOUNT_ID = id;
    const replies = [{ access_token: "short" }, { access_token: "long", expires_in: 5184000 }, grantedPermissions(),
      { data: [{ instagram_business_account: { id: "111" } }, { instagram_business_account: { id: "222" } }] }];
    t.mock.method(globalThis, "fetch", async () => ({ ok: true, json: async () => replies.shift() }));
    const req = facebookCallback();
    const res = response();
    await handleInstagramCallback(req, res);
    assert.equal(res.location, "/settings?instagram=choose_account");
    assert.deepEqual(req.session.instagramPending.accounts.map(account => account.id), ["111", "222"]);
  }
  assert.equal(pool.query.mock.callCount(), 0);
});

function accountSelectionRequest(overrides = {}) {
  return {
    session: {
      user: { id: "user" }, save(done) { done(); },
      instagramPending: {
        userId: "user", createdAt: Date.now(), expiresAt: new Date(Date.now() + 3600000).toISOString(),
        accounts: [{ id: "111", username: "other" }, { id: "789", username: "company" }],
        accessToken: "private-pending-token", loginMethod: "facebook", configId: "456", businessId: null,
        ...overrides,
      },
    },
    body: { account_id: "789" },
  };
}

test("account selection rejects accounts that Meta did not share", async (t) => {
  t.mock.method(pool, "query", async () => { throw new Error("must not replace the saved connection"); });
  const req = accountSelectionRequest();
  for (const accountId of ["999", "", 789, { id: "789" }]) {
    req.body.account_id = accountId;
    const res = response();
    await selectInstagramAccount(req, res);
    assert.equal(res.statusCode, 400);
    assert.equal(JSON.stringify(res.body).includes("private-"), false);
  }
  assert.equal(pool.query.mock.callCount(), 0);
  assert.ok(req.session.instagramPending);
});

test("pending accounts and credentials are unavailable to another user or after expiration", async (t) => {
  env(t);
  t.mock.method(pool, "query", async (sql) => {
    assert.equal(sql, "select * from instagram_connection where id = 1");
    return { rows: [] };
  });
  for (const overrides of [
    { userId: "another-user" },
    { createdAt: Date.now() - 10 * 60_000 },
    { expiresAt: "2020-01-01T00:00:00Z" },
  ]) {
    const req = accountSelectionRequest(overrides);
    const status = response();
    await getInstagramStatus(req, status);
    assert.deepEqual(status.body.pending_accounts, []);
    assert.equal(JSON.stringify(status.body).includes("private-"), false);
    const selected = response();
    await selectInstagramAccount(req, selected);
    assert.equal(selected.statusCode, 409);
  }
});

test("disconnecting clears pending selection and starting a new login clears a previous picker", async (t) => {
  env(t);
  t.mock.method(pool, "query", async (sql) => {
    assert.equal(sql, "delete from instagram_connection where id = 1");
    return { rows: [] };
  });
  const req = accountSelectionRequest();
  req.session.instagramOAuth = { state: "old-state" };
  const disconnected = response();
  await disconnectInstagram(req, disconnected);
  assert.equal(disconnected.body.disconnected, true);
  assert.equal(req.session.instagramPending, undefined);
  assert.equal(req.session.instagramOAuth, undefined);
  const replay = response();
  await selectInstagramAccount(req, replay);
  assert.equal(replay.statusCode, 409);
  const next = accountSelectionRequest();
  connectInstagram(next, response());
  assert.equal(next.session.instagramPending, undefined);
  assert.ok(next.session.instagramOAuth.state);
});

test("Unified Login follows account cursors and offers all unique shared accounts in Settings", async (t) => {
  env(t);
  const req = facebookCallback();
  req.session.instagramOAuth.loginMethod = "unified";
  const replies = [
    { access_token: "private-unified-token", expires_in: 3600 },
    { data: [{ id: "111", username: "other" }], paging: { next: "https://untrusted.invalid/?access_token=never-follow", cursors: { after: "next-account" } } },
    { data: [{ id: "111", username: "other" }, { id: "789", username: "company" }] },
    { client_business_id: "business" },
  ];
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    const parsed = new URL(url);
    assert.equal(parsed.host, "graph.facebook.com");
    calls.push(parsed);
    return { ok: true, json: async () => replies.shift() };
  });
  t.mock.method(pool, "query", async () => { throw new Error("must wait for account selection"); });
  const res = response();
  await handleInstagramCallback(req, res);
  assert.equal(res.location, "/settings?instagram=choose_account");
  assert.equal(calls[2].pathname, "/v27.0/me/assigned_instagram_accounts");
  assert.equal(calls[2].searchParams.get("after"), "next-account");
  assert.equal(calls[2].searchParams.has("access_token"), false);
  assert.deepEqual(req.session.instagramPending.accounts.map(account => account.id), ["111", "789"]);
  assert.equal(req.session.instagramPending.businessId, "business");
  assert.equal(pool.query.mock.callCount(), 0);
});

test("Facebook OAuth distinguishes missing Page access from unreadable linked Instagram accounts", async (t) => {
  env(t, { INSTAGRAM_LOGIN_METHOD: "facebook", INSTAGRAM_ACCOUNT_ID: "" });
  t.mock.method(pool, "query", async () => { throw new Error("must not replace the saved connection"); });
  for (const [pages, reason] of [
    [[], "no_pages"],
    [[{ id: "111", name: "Page without a readable linked Instagram account" }], "no_linked_account"],
  ]) {
    const replies = [
      { access_token: "short" },
      { access_token: "long", expires_in: 5184000 },
      grantedPermissions(),
      { data: pages },
    ];
    t.mock.method(globalThis, "fetch", async () => ({ ok: true, json: async () => replies.shift() }));
    const res = response();
    await handleInstagramCallback(facebookCallback(), res);
    assert.equal(res.location, `/settings?instagram=${reason}`);
  }
  assert.equal(pool.query.mock.callCount(), 0);
});

test("Facebook OAuth discovers an account linked through Page settings and verifies its profile", async (t) => {
  env(t, { INSTAGRAM_LOGIN_METHOD: "facebook" });
  const replies = [
    { access_token: "short" },
    { access_token: "private-long-token", expires_in: 5184000 },
    grantedPermissions(),
    { data: [{ id: "111", instagram_business_account: null, connected_instagram_account: { id: "789" } }] },
    { id: "789", username: "company" },
  ];
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push({ url: new URL(url), options });
    return { ok: true, json: async () => replies.shift() };
  });
  let saved;
  t.mock.method(pool, "query", async (_sql, args) => { saved = args; return { rows: [] }; });
  const res = response();
  await handleInstagramCallback(facebookCallback(), res);
  assert.equal(res.location, "/settings?instagram=connected");
  assert.match(calls[3].url.searchParams.get("fields"), /connected_instagram_account/);
  assert.equal(calls[4].url.toString(), "https://graph.facebook.com/v27.0/789?fields=id,username");
  assert.equal(calls[4].options.headers.Authorization, "Bearer private-long-token");
  assert.equal(saved[0], "789");
  assert.equal(saved[1], "company");
  assert.equal(saved[2], "private-long-token");
  assert.equal(JSON.stringify(res).includes("private-"), false);
});

test("failed discovery exposes only Page and permission diagnostics to the user who connected", async (t) => {
  env(t, { INSTAGRAM_LOGIN_METHOD: "facebook" });
  const permissions = grantedPermissions();
  permissions.data.push({ permission: "ads_read", status: "declined" });
  const replies = [
    { access_token: "private-short-token" },
    { access_token: "private-long-token", expires_in: 5184000 }, permissions,
    { data: [{ id: "111", name: "A different company Page", access_token: "private-page-token" }] },
  ];
  t.mock.method(globalThis, "fetch", async () => ({ ok: true, json: async () => replies.shift() }));
  t.mock.method(pool, "query", async (sql) => {
    assert.equal(sql, "select * from instagram_connection where id = 1");
    return { rows: [] };
  });
  const req = facebookCallback();
  const callback = response();
  await handleInstagramCallback(req, callback);
  assert.equal(callback.location, "/settings?instagram=no_linked_account");
  assert.equal(JSON.stringify(req.session.instagramDiagnostics).includes("private-"), false);
  // The status response also projects a fixed set of fields from the saved session.
  req.session.instagramDiagnostics.accessToken = "private-extra-token";
  req.session.instagramDiagnostics.pages[0].access_token = "private-extra-page-token";
  const status = response();
  await getInstagramStatus(req, status);
  const diagnostics = status.body.connection_diagnostics;
  assert.equal(diagnostics.login_method, "facebook");
  assert.equal(diagnostics.discovery_complete, true);
  assert.deepEqual(diagnostics.pages, [{ id: "111", name: "A different company Page", instagram_account_id: null, business_account_id: null, settings_account_id: null, link_status: "not_returned", error_code: null }]);
  assert.equal(diagnostics.permissions.find(item => item.permission === "instagram_basic").status, "granted");
  assert.equal(diagnostics.permissions.find(item => item.permission === "ads_read").status, "declined");
  assert.equal(diagnostics.outcome, "no_linked_account");
  assert.equal(diagnostics.steps.length, 4);
  assert.deepEqual(diagnostics.steps.map(item => item.step), ["Exchange OAuth authorization code", "Exchange long-lived access token", "Read granted permissions", "List Facebook Pages"]);
  assert.equal(diagnostics.steps[0].path, "/v27.0/oauth/access_token");
  assert.equal(diagnostics.steps[0].path.includes("?"), false);
  assert.equal(diagnostics.steps[3].record_count, 1);
  assert.equal(diagnostics.steps.every(item => item.result === "success" && item.duration_ms >= 0), true);
  assert.equal(JSON.stringify(status.body).includes("private-code"), false);
  assert.equal(JSON.stringify(status.body).includes("private-app-secret"), false);
  assert.equal(JSON.stringify(status.body).includes("private-"), false);
  req.session.user.id = "another-user";
  const otherUser = response();
  await getInstagramStatus(req, otherUser);
  assert.equal(otherUser.body.connection_diagnostics, null);
  req.session.user.id = "user";
  req.session.instagramDiagnostics.createdAt = Date.now() - 10 * 60_000;
  const expired = response();
  await getInstagramStatus(req, expired);
  assert.equal(expired.body.connection_diagnostics, null);
});

test("Page-settings candidates that are unreadable or return another ID never replace a saved connection", async (t) => {
  env(t, { INSTAGRAM_LOGIN_METHOD: "facebook" });
  t.mock.method(pool, "query", async () => { throw new Error("must not save an unverified account"); });
  for (const profile of [{ id: "999", username: "other" }, { id: "789" }, { error: { code: 10, message: "private-provider-error" } }]) {
    const replies = [
      { access_token: "short" }, { access_token: "private-long-token", expires_in: 5184000 }, grantedPermissions(),
      { data: [{ id: "111", connected_instagram_account: { id: "789" } }] }, profile,
    ];
    t.mock.method(globalThis, "fetch", async () => ({ ok: true, json: async () => replies.shift() }));
    const req = facebookCallback();
    const res = response();
    await handleInstagramCallback(req, res);
    assert.equal(res.location, "/settings?instagram=no_linked_account");
    assert.equal(req.session.instagramPending, undefined);
    assert.equal(req.session.instagramDiagnostics.pages[0].link_status, "unreadable");
    assert.equal(req.session.instagramDiagnostics.pages[0].instagram_account_id, "789");
    assert.equal(req.session.instagramDiagnostics.pages[0].error_code, profile.error?.code || null);
    assert.equal(JSON.stringify(res).includes("private-"), false);
  }
  assert.equal(pool.query.mock.callCount(), 0);
});

test("a failed long-lived exchange never saves the short-lived token", async (t) => {
  env(t, { INSTAGRAM_LOGIN_METHOD: "facebook" });
  let calls = 0;
  t.mock.method(pool, "query", async () => { throw new Error("must not save a failed exchange"); });
  t.mock.method(globalThis, "fetch", async () => ++calls === 1
    ? { ok: true, json: async () => ({ access_token: "private-short-token" }) }
    : { ok: false, status: 403, json: async () => ({ error: { code: 190, error_subcode: 463, message: "private-app-secret" } }) });
  const req = facebookCallback();
  const res = response();
  await handleInstagramCallback(req, res);
  assert.equal(res.location, "/settings?instagram=failed");
  assert.equal(pool.query.mock.callCount(), 0);
  assert.equal(JSON.stringify(res).includes("private-"), false);
  const trace = req.session.instagramDiagnostics.steps[1];
  assert.equal(trace.step, "Exchange long-lived access token");
  assert.equal(trace.http_status, 403);
  assert.equal(trace.error_code, 190);
  assert.equal(trace.error_subcode, 463);
  assert.equal(trace.result, "failed");
  assert.equal(JSON.stringify(req.session.instagramDiagnostics).includes("private-"), false);
});

test("Facebook OAuth verifies expiration when the successful exchange omits a positive lifetime", async (t) => {
  env(t, { INSTAGRAM_LOGIN_METHOD: "facebook" });
  const future = Math.floor(Date.now() / 1000) + 86400;
  for (const [lifetime, expiry] of [[undefined, future], [undefined, 0], [0, future], [null, 0], ["invalid", future]]) {
    const replies = [
      { access_token: "private-same-token", expires_in: 3600 },
      { access_token: "private-same-token", expires_in: lifetime },
      { data: { is_valid: true, app_id: "123", expires_at: expiry } },
      grantedPermissions(),
      { data: [{ id: "111", instagram_business_account: { id: "789", username: "company" } }] },
    ];
    const calls = [];
    t.mock.method(globalThis, "fetch", async (url, options) => {
      calls.push({ url: new URL(url), options });
      return { ok: true, status: 200, json: async () => replies.shift() };
    });
    let saved;
    t.mock.method(pool, "query", async (_sql, args) => { saved = args; return { rows: [] }; });
    const req = facebookCallback();
    const res = response();
    await handleInstagramCallback(req, res);
    assert.equal(res.location, "/settings?instagram=connected");
    assert.equal(saved[2], "private-same-token");
    assert.equal(saved[3]?.getTime() ?? null, expiry ? expiry * 1000 : null);
    assert.equal(calls.length, 5);
    assert.equal(calls[2].url.pathname, "/v27.0/debug_token");
    assert.equal(calls[2].url.searchParams.get("input_token"), "private-same-token");
    assert.equal(calls[2].options.headers.Authorization, "Bearer 123|private-app-secret");
    assert.equal(calls[3].options.headers.Authorization, "Bearer private-same-token");
    assert.equal(req.session.instagramDiagnostics.steps[2].step, "Verify exchanged token expiration");
    assert.equal(req.session.instagramDiagnostics.discoveryComplete, true);
    assert.equal(JSON.stringify(req.session.instagramDiagnostics).includes("private-"), false);
    const status = response();
    await getInstagramStatus(req, status);
    assert.equal(status.body.connection_diagnostics.failure_reason, null);
    assert.equal(JSON.stringify(status.body.connection_diagnostics).includes("private-"), false);
  }
});

test("unverified or expired exchanged tokens stop before discovery and preserve the saved connection", async (t) => {
  env(t, { INSTAGRAM_LOGIN_METHOD: "facebook" });
  const valid = { is_valid: true, app_id: "123", expires_at: 0 };
  for (const [metadata, reason] of [
    [{ ...valid, is_valid: false }, "invalid_token_metadata"],
    [{ ...valid, app_id: "999" }, "invalid_token_metadata"],
    [null, "invalid_token_metadata"],
    [{ ...valid, expires_at: undefined }, "invalid_token_expiry"],
    [{ ...valid, expires_at: null }, "invalid_token_expiry"],
    [{ ...valid, expires_at: "0" }, "invalid_token_expiry"],
    [{ ...valid, expires_at: -1 }, "invalid_token_expiry"],
    [{ ...valid, expires_at: Math.floor(Date.now() / 1000) - 1 }, "invalid_token_expiry"],
    [{ ...valid, expires_at: 1e20 }, "invalid_token_expiry"],
  ]) {
    const replies = [{ access_token: "private-short-token" }, { access_token: "private-long-token" }, { data: metadata }];
    t.mock.method(globalThis, "fetch", async () => ({ ok: true, status: 200, json: async () => replies.shift() }));
    t.mock.method(pool, "query", async (sql) => {
      assert.equal(sql, "select * from instagram_connection where id = 1");
      return { rows: [] };
    });
    const req = facebookCallback();
    const res = response();
    await handleInstagramCallback(req, res);
    assert.equal(res.location, "/settings?instagram=failed");
    assert.equal(pool.query.mock.callCount(), 0);
    assert.equal(fetch.mock.callCount(), 3);
    assert.equal(req.session.instagramPending, undefined);
    assert.equal(req.session.instagramDiagnostics.discoveryComplete, false);
    const status = response();
    await getInstagramStatus(req, status);
    assert.equal(status.body.connection_diagnostics.failure_reason, reason);
    assert.equal(JSON.stringify(status.body).includes("private-"), false);
    req.session.instagramDiagnostics.failureReason = "private-provider-message";
    const sanitized = response();
    await getInstagramStatus(req, sanitized);
    assert.equal(sanitized.body.connection_diagnostics.failure_reason, null);
    assert.equal(JSON.stringify(sanitized.body).includes("private-"), false);
  }
});

test("a missing exchanged token and a failed token inspection never reach discovery", async (t) => {
  env(t, { INSTAGRAM_LOGIN_METHOD: "facebook" });
  for (const exchange of [{}, { access_token: "private-long-token" }]) {
    const replies = [
      { access_token: "private-short-token" }, exchange,
      { error: { code: 190, message: "private-provider-message" } },
    ];
    t.mock.method(globalThis, "fetch", async () => ({ ok: true, status: 200, json: async () => replies.shift() }));
    t.mock.method(pool, "query", async () => { throw new Error("must not replace the saved connection"); });
    const req = facebookCallback();
    const res = response();
    await handleInstagramCallback(req, res);
    assert.equal(res.location, "/settings?instagram=failed");
    assert.equal(pool.query.mock.callCount(), 0);
    if (exchange.access_token) {
      assert.equal(fetch.mock.callCount(), 3);
      assert.equal(req.session.instagramDiagnostics.errorCode, 190);
      assert.equal(req.session.instagramDiagnostics.steps[2].result, "failed");
    } else {
      assert.equal(fetch.mock.callCount(), 2);
      assert.equal(req.session.instagramDiagnostics.failureReason, "invalid_long_lived_token");
    }
    assert.equal(JSON.stringify(req.session.instagramDiagnostics).includes("private-"), false);
  }
});

test("changing login type during OAuth requires starting a new login", async (t) => {
  env(t, { INSTAGRAM_LOGIN_METHOD: "unified" });
  t.mock.method(globalThis, "fetch", async () => { throw new Error("must not call Meta"); });
  const res = response();
  await handleInstagramCallback(facebookCallback(), res);
  assert.equal(res.location, "/settings?instagram=failed");
  assert.equal(fetch.mock.callCount(), 0);
});

test("saved OAuth uses its stored login type and exposes expiration without credentials", async (t) => {
  env(t, { INSTAGRAM_LOGIN_METHOD: "unified" });
  const row = { account_id: "789", username: "company", access_token: "private-saved-token", login_method: "facebook", expires_at: new Date(Date.now() + 86400000) };
  t.mock.method(pool, "query", async () => ({ rows: [row] }));
  assert.equal((await getInstagramConnection()).loginMethod, "facebook");
  const res = response();
  await getInstagramStatus({}, res);
  assert.equal(res.body.connected, true);
  assert.equal("manual_token" in res.body, false);
  assert.equal(res.body.expires_at, row.expires_at);
  assert.equal(JSON.stringify(res.body).includes("private-saved-token"), false);
});

function worker(t, initialStatus = "queued") {
  const row = { id: publicationId, show_id: showId, social_post_id: postId, status: initialStatus, container_id: initialStatus === "publishing" ? "100" : null, media_token: "a".repeat(64), snapshot: { accountId: "789", loginMethod: "unified", version: "v27.0", publicOrigin: "https://example.com", post: { body: "Saved caption" }, media: [photo] } };
  const client = { release() {}, async query(sql, args = []) {
    if (sql.includes("pg_try_advisory_lock")) return { rows: [{ locked: true }] };
    if (sql.includes("pg_advisory_unlock")) return { rows: [] };
    if (sql.startsWith("select * from instagram_publications")) return { rows: [row] };
    if (sql.startsWith("select * from instagram_connection")) return { rows: [{ account_id: "789", access_token: "private-saved-token", login_method: "unified" }] };
    if (sql.includes("select mu.id")) return { rows: [photo] };
    if (sql.includes("set status = 'preparing'")) row.status = "preparing";
    else if (sql.includes("set status = 'processing'")) { row.status = "processing"; row.container_id = args[1]; }
    else if (sql.includes("set status = 'publishing'")) row.status = "publishing";
    else if (sql.includes("set status = 'published'")) { row.status = "published"; row.instagram_media_id = args[1]; }
    else if (sql.includes("set status = $2")) { row.status = args[1]; row.error = args[2]; }
    else throw new Error(`Unexpected test query: ${sql}`);
    return { rows: [] };
  } };
  t.mock.method(pool, "connect", async () => client);
  return row;
}

test("publishing saves the result and repeated jobs never send a second publish request", async (t) => {
  env(t);
  const row = worker(t);
  let publishes = 0;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (String(url).includes("media_publish")) { publishes++; assert.equal(row.status, "publishing"); return { ok: true, json: async () => ({ id: "200" }) }; }
    if (options.method === "GET") return { ok: true, json: async () => ({ status_code: "FINISHED" }) };
    assert.equal(row.status, "preparing");
    assert.match(JSON.parse(options.body).image_url, /api\/instagram\/media\/.+\?token=/);
    return { ok: true, json: async () => ({ id: "100" }) };
  });
  await runInstagramPublication(publicationId);
  assert.equal(row.status, "published");
  assert.equal(row.instagram_media_id, "200");
  await runInstagramPublication(publicationId);
  assert.equal(publishes, 1);
});

test("a lost publish response blocks retries; interrupted publishing only reconciles", async (t) => {
  env(t);
  const row = worker(t);
  let publishes = 0;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (String(url).includes("media_publish")) { publishes++; throw new Error("network failure"); }
    return { ok: true, json: async () => options.method === "GET" ? { status_code: "FINISHED" } : { id: "100" } };
  });
  await runInstagramPublication(publicationId);
  assert.equal(row.status, "unknown");
  await runInstagramPublication(publicationId);
  assert.equal(publishes, 1);
  row.status = "publishing";
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    assert.equal(options.method, "GET");
    return { ok: true, json: async () => ({ status_code: "PUBLISHED" }) };
  });
  await runInstagramPublication(publicationId);
  assert.equal(row.status, "published");
  assert.equal(publishes, 1);
});

test("completed publication requests return their saved status without needing a new token", async (t) => {
  env(t, { INSTAGRAM_ACCESS_TOKEN: "" });
  t.mock.method(pool, "query", async () => ({ rows: [{ id: publicationId, show_id: showId, social_post_id: postId, status: "published", instagram_media_id: "200" }] }));
  t.mock.method(pool, "connect", async () => ({ query: async (sql) => ({ rows: sql.includes("pg_try_advisory_lock") ? [{ locked: false }] : [] }), release() {} }));
  const res = response();
  await publishInstagramPost({ params: { id: showId, socialPostId: postId } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.publication.status, "published");
  assert.equal(res.body.publication.media_id, "200");
});

test("temporary media URL rejects invalid tokens and serves the approved selected file", async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "instagram-media-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, "photo.jpg");
  await writeFile(file, "test-photo");
  const token = "a".repeat(64);
  let allowed = true;
  t.mock.method(pool, "query", async (sql, args) => {
    assert.match(sql, /is_social_approved = true/);
    assert.match(sql, /media_expires_at > now\(\)/);
    assert.match(sql, /jsonb_array_elements/);
    return { rows: allowed && args[2] === token ? [{ storage_path: file, mime_type: "image/jpeg" }] : [] };
  });
  for (const value of ["", "invalid", "b".repeat(64)]) {
    const res = response();
    await serveInstagramMedia({ params: { publicationId, mediaId }, query: { token: value } }, res);
    assert.equal(res.statusCode, 404);
  }
  const res = response();
  await serveInstagramMedia({ params: { publicationId, mediaId }, query: { token } }, res);
  assert.equal(res.file, file);
  assert.equal(res.contentType, "image/jpeg");
  allowed = false;
  const revoked = response();
  await serveInstagramMedia({ params: { publicationId, mediaId }, query: { token } }, revoked);
  assert.equal(revoked.statusCode, 404);
});


test("scheduled publications remain queued without contacting Meta until due, including a restarted worker", async (t) => {
  env(t);
  const row = worker(t);
  row.scheduled_at = new Date(Date.now() + 7 * 86400000).toISOString();
  t.mock.method(globalThis, "fetch", async () => { throw new Error("must not contact Meta early"); });
  await runInstagramPublication(publicationId);
  await runInstagramPublication(publicationId);
  assert.equal(row.status, "queued");
  assert.equal(fetch.mock.callCount(), 0);
  row.scheduled_at = new Date(Date.now() - 1000).toISOString();
  t.mock.method(globalThis, "fetch", async (url, options) => ({ ok: true, json: async () =>
    String(url).includes("media_publish") ? { id: "200" } : options.method === "GET" ? { status_code: "FINISHED" } : { id: "100" } }));
  await runInstagramPublication(publicationId);
  assert.equal(row.status, "published");
});

test("invalid or past scheduled times are rejected before queueing", async (t) => {
  t.mock.method(pool, "query", async () => { throw new Error("must not access DB"); });
  for (const value of ["invalid", "2020-01-01T12:00:00Z", "2099-01-01T12:00", 123, {}]) {
    const res = response();
    await publishInstagramPost({ params: { id: showId, socialPostId: postId }, body: { scheduled_at: value } }, res);
    assert.equal(res.statusCode, 400);
  }
  assert.equal(pool.query.mock.callCount(), 0);
});

test("cancellation uses the publication worker lock and only changes a queued scheduled post", async (t) => {
  let available = true;
  let queued = true;
  const queries = [];
  t.mock.method(pool, "connect", async () => ({ release() {}, async query(sql, args) {
    queries.push(sql);
    if (sql.includes("pg_try_advisory_lock")) return { rows: [{ locked: available }] };
    if (sql.includes("pg_advisory_unlock")) return { rows: [] };
    assert.match(sql, /status = 'queued' and scheduled_at is not null/);
    assert.deepEqual(args, [publicationId, showId]);
    return { rows: queued ? [{ id: publicationId, status: "cancelled" }] : [] };
  } }));
  const req = { params: { id: showId, publicationId } };
  const cancelled = response(); await cancelScheduledPublication(req, cancelled);
  assert.equal(cancelled.body.publication.status, "cancelled");
  queued = false;
  const started = response(); await cancelScheduledPublication(req, started); assert.equal(started.statusCode, 409);
  available = false;
  const locked = response(); await cancelScheduledPublication(req, locked); assert.equal(locked.statusCode, 409);
  assert.equal(queries.filter(sql => sql.startsWith("update")).length, 2);
});
