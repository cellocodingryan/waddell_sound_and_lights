import crypto from "node:crypto";
import { pool } from "../db/pool.js";
import { instagramConfig } from "./instagram.api.js";
import { logRequestError } from "../utils/logging.js";

const facebookPermissions = ["instagram_basic", "instagram_content_publish", "instagram_manage_contents", "pages_show_list", "pages_read_engagement"];
const diagnosticPermissions = [...facebookPermissions, "instagram_manage_messages", "pages_messaging", "ads_read", "ads_management", "business_management"];
const accountSelectionLifetime = 10 * 60_000;
const callbackFailureReasons = new Set(["missing_token", "invalid_long_lived_token", "invalid_token_metadata", "invalid_token_expiry", "invalid_pagination", "too_many_pages"]);

function instagramConnectionDiagnostics(req) {
  const diagnostics = req.session?.instagramDiagnostics;
  if (!diagnostics || !req.session.user?.id || diagnostics.userId !== req.session.user.id
    || !Number.isFinite(diagnostics.createdAt) || Date.now() - diagnostics.createdAt >= accountSelectionLifetime) return null;
  return {
    login_method: diagnostics.loginMethod,
    attempted_at: new Date(diagnostics.createdAt).toISOString(),
    outcome: diagnostics.outcome || "in_progress",
    permissions: diagnostics.permissions.map(({ permission, status }) => ({ permission, status })),
    pages: diagnostics.pages.map(({ id, name, instagram_account_id, business_account_id, settings_account_id, link_status, error_code }) => ({ id, name, instagram_account_id, business_account_id, settings_account_id, link_status, error_code })),
    steps: (diagnostics.steps || []).map(({ at, step, method, path, fields, result, http_status, duration_ms, record_count, error_code, error_subcode }) => ({ at, step, method, path, fields, result, http_status, duration_ms, record_count, error_code, error_subcode })),
    steps_omitted: diagnostics.stepsOmitted || 0,
    discovery_complete: diagnostics.discoveryComplete,
    error_code: diagnostics.errorCode || null,
    failure_reason: callbackFailureReasons.has(diagnostics.failureReason) ? diagnostics.failureReason : null,
  };
}

function pendingInstagramConnection(req) {
  const pending = req.session?.instagramPending;
  if (!pending || !req.session.user?.id || pending.userId !== req.session.user.id
    || !Number.isFinite(pending.createdAt) || Date.now() - pending.createdAt >= accountSelectionLifetime
    || (pending.expiresAt && new Date(pending.expiresAt).getTime() <= Date.now())) return null;
  return pending;
}

function saveSession(session) {
  return new Promise((resolve, reject) => session.save((error) => error ? reject(error) : resolve()));
}

async function saveInstagramConnection(account, connection) {
  await pool.query(`insert into instagram_connection (id, account_id, username, access_token, expires_at, business_id, config_id, login_method)
    values (1, $1, $2, $3, $4, $5, $6, $7)
    on conflict (id) do update set account_id = excluded.account_id, username = excluded.username,
      access_token = excluded.access_token, expires_at = excluded.expires_at, business_id = excluded.business_id,
      config_id = excluded.config_id, login_method = excluded.login_method, updated_at = now()`,
  [account.id, account.username || "", connection.accessToken, connection.expiresAt,
    connection.businessId, connection.configId, connection.loginMethod]);
}

export function instagramLoginConfig() {
  const appId = String(process.env.INSTAGRAM_APP_ID || "").trim();
  const appSecret = String(process.env.INSTAGRAM_APP_SECRET || "").trim();
  const configId = String(process.env.INSTAGRAM_CONFIG_ID || "").trim();
  const redirectUri = String(process.env.INSTAGRAM_REDIRECT_URI || "").trim();
  const loginMethod = instagramConfig().loginMethod;
  let validRedirect = false;
  try {
    const url = new URL(redirectUri);
    validRedirect = url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash;
  } catch { /* Show as unavailable until configured. */ }
  return { appId, appSecret, configId, redirectUri, loginMethod, configured: /^\d+$/.test(appId) && Boolean(appSecret) && /^\d+$/.test(configId) && validRedirect && ["unified", "facebook"].includes(loginMethod) };
}

export async function getInstagramConnection(db = pool) {
  const config = instagramConfig();
  const { rows } = await db.query("select * from instagram_connection where id = 1");
  const row = rows[0];
  if (!row || (row.expires_at && new Date(row.expires_at).getTime() <= Date.now())) return {
    ...config, configured: false, expiresAt: row?.expires_at || null, connectionIssue: row ? "Instagram access expired. Reconnect Instagram in Settings." : null,
  };
  const validConnection = Boolean(row.access_token) && /^\d+$/.test(row.account_id) && ["unified", "facebook"].includes(row.login_method || "unified");
  return {
    ...config, accessToken: row.access_token, accountId: row.account_id, username: row.username,
    loginMethod: row.login_method || "unified", expiresAt: row.expires_at || null,
    host: "graph.facebook.com", configured: validConnection && Boolean(config.publicOrigin) && /^v\d+\.\d+$/.test(config.version),
  };
}

export async function getInstagramStatus(req, res) {
  res.set("Cache-Control", "no-store");
  try {
    const config = await getInstagramConnection();
    const issues = [];
    if (!config.accessToken && config.connectionIssue) issues.push(config.connectionIssue);
    if (config.accessToken && !/^\d+$/.test(config.accountId)) issues.push("The saved Instagram account ID is invalid. Reconnect Instagram in Settings.");
    if (!config.publicOrigin) issues.push("Set PUBLIC_SITE_URL to the site's public HTTPS URL so Instagram can fetch the selected media.");
    if (!/^v\d+\.\d+$/.test(config.version)) issues.push("Set INSTAGRAM_API_VERSION to a supported version such as v27.0.");
    if (!["unified", "facebook"].includes(config.loginMethod)) issues.push("Set INSTAGRAM_LOGIN_METHOD to unified or facebook and reconnect Instagram in Settings.");
    const connected = Boolean(config.accessToken) && /^\d+$/.test(config.accountId) && ["unified", "facebook"].includes(config.loginMethod);
    const pending = pendingInstagramConnection(req);
    return res.json({ configured: instagramLoginConfig().configured, connected, publishing_ready: config.configured,
      account_id: connected ? config.accountId : null,
      username: config.username || null, expires_at: config.expiresAt || null, configuration_issues: issues,
      pending_accounts: pending ? pending.accounts.map(({ id, username }) => ({ id, username })) : [],
      connection_diagnostics: instagramConnectionDiagnostics(req) });
  } catch (error) {
    logRequestError(req, error, "Checking Instagram connection failed");
    return res.status(500).json({ error: "Could not check the Instagram connection. Apply the database schema and try again." });
  }
}

export function connectInstagram(req, res) {
  const config = instagramLoginConfig();
  if (!config.configured) return res.status(503).json({ error: "Configure the Instagram app ID, secret, configuration ID, and redirect URI on the server first." });
  const state = crypto.randomBytes(32).toString("hex");
  delete req.session.instagramPending;
  delete req.session.instagramDiagnostics;
  req.session.instagramOAuth = { state, createdAt: Date.now(), userId: req.session.user.id, loginMethod: config.loginMethod };
  const url = new URL("https://www.facebook.com/dialog/oauth");
  for (const [key, value] of Object.entries({ client_id: config.appId, config_id: config.configId, redirect_uri: config.redirectUri, response_type: "code", prompt: "login", state })) url.searchParams.set(key, value);
  url.searchParams.set("override_default_response_type", "true");
  if (config.loginMethod === "facebook") url.searchParams.set("auth_type", "rerequest");
  req.session.save((error) => error ? res.status(500).json({ error: "Could not start Instagram login." }) : res.redirect(url.toString()));
}

async function metaJson(url, options, diagnostics, step = "Meta API request") {
  const failure = new Error("Instagram authorization failed. Check the Meta app configuration and try connecting again.");
  const parsed = new URL(url);
  const startedAt = Date.now();
  // Project only request metadata. Query strings and headers contain OAuth credentials.
  const trace = {
    at: new Date(startedAt).toISOString(), step, method: options?.method || "GET", path: parsed.pathname,
    fields: parsed.searchParams.get("fields"), result: "pending", http_status: null, duration_ms: 0,
    record_count: null, error_code: null, error_subcode: null,
  };
  if (diagnostics) {
    if (diagnostics.steps.length >= 100) { diagnostics.steps.shift(); diagnostics.stepsOmitted += 1; }
    diagnostics.steps.push(trace);
  }
  try {
    const response = await fetch(url, { ...options, signal: AbortSignal.timeout(30_000) });
    trace.http_status = response.status || null;
    const data = await response.json();
    if (Array.isArray(data.data)) trace.record_count = data.data.length;
    if (!response.ok || data.error) {
      const code = Number(data.error?.code);
      if (Number.isInteger(code) && code > 0) { failure.metaCode = code; trace.error_code = code; }
      const subcode = Number(data.error?.error_subcode);
      if (Number.isInteger(subcode) && subcode > 0) trace.error_subcode = subcode;
      throw failure;
    }
    trace.result = "success";
    return data;
  } catch {
    trace.result = "failed";
    throw failure;
  } finally {
    trace.duration_ms = Date.now() - startedAt;
  }
}

async function facebookTokenExpiry(token, config, version, diagnostics) {
  const lifetime = Number(token.expires_in);
  if (Number.isFinite(lifetime) && lifetime > 0) {
    const expiresAt = new Date(Date.now() + lifetime * 1000);
    if (!Number.isFinite(expiresAt.getTime())) throw new Error("invalid_token_expiry");
    return expiresAt;
  }
  // Some successful exchanges omit expires_in. Ask Meta for the actual expiry
  // instead of assuming either a 60-day lifetime or a non-expiring token.
  const url = new URL(`https://graph.facebook.com/${version}/debug_token`);
  url.searchParams.set("input_token", token.access_token);
  const { data } = await metaJson(url, { headers: { Authorization: `Bearer ${config.appId}|${config.appSecret}` } }, diagnostics, "Verify exchanged token expiration");
  if (data?.is_valid !== true || data.app_id !== config.appId) throw new Error("invalid_token_metadata");
  const expiry = data.expires_at;
  if (!Number.isInteger(expiry) || expiry < 0) throw new Error("invalid_token_expiry");
  // Only an explicit zero from Meta confirms that there is no scheduled expiry.
  if (expiry === 0) return null;
  const expiresAt = new Date(expiry * 1000);
  if (!Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= Date.now()) throw new Error("invalid_token_expiry");
  return expiresAt;
}

async function sharedInstagramAccounts(version, headers, loginMethod, diagnostics) {
  const facebook = loginMethod === "facebook";
  const accounts = new Map();
  let pageCount = 0;
  let after;
  for (let page = 0; page < 20; page += 1) {
    const url = new URL(`https://graph.facebook.com/${version}/me/${facebook ? "accounts" : "assigned_instagram_accounts"}`);
    url.searchParams.set("fields", facebook ? "id,name,instagram_business_account{id,username},connected_instagram_account" : "id,username");
    url.searchParams.set("limit", "100");
    if (after) url.searchParams.set("after", after);
    const result = await metaJson(url, { headers }, diagnostics, facebook ? "List Facebook Pages" : "List shared Instagram accounts");
    for (const entry of result.data || []) {
      if (facebook) pageCount += 1;
      const pageDiagnostic = facebook ? {
        id: /^\d+$/.test(entry.id || "") ? entry.id : "",
        name: typeof entry.name === "string" ? entry.name.slice(0, 200) : "",
        business_account_id: /^\d+$/.test(entry.instagram_business_account?.id || "") ? entry.instagram_business_account.id : null,
        settings_account_id: /^\d+$/.test(entry.connected_instagram_account?.id || "") ? entry.connected_instagram_account.id : null,
        instagram_account_id: null, link_status: "not_returned", error_code: null,
      } : null;
      if (pageDiagnostic) diagnostics.pages.push(pageDiagnostic);
      let account = facebook ? entry.instagram_business_account : entry;
      if (facebook && !/^\d+$/.test(account?.id || "") && /^\d+$/.test(entry.connected_instagram_account?.id || "")) {
        // Page-settings links can be exposed separately from business-conversion links.
        // Confirm the candidate is readable through the Instagram API before offering it.
        const id = entry.connected_instagram_account.id;
        pageDiagnostic.instagram_account_id = id;
        pageDiagnostic.link_status = "unreadable";
        try {
          const profile = await metaJson(`https://graph.facebook.com/${version}/${id}?fields=id,username`, { headers }, diagnostics, "Verify linked Instagram profile");
          if (profile.id === id && typeof profile.username === "string" && profile.username) account = profile;
        } catch (error) {
          pageDiagnostic.error_code = error.metaCode || null;
          // Keep other accessible accounts; never save an unverified candidate.
        }
      }
      if (/^\d+$/.test(account?.id || "")) {
        accounts.set(account.id, { id: account.id, username: typeof account.username === "string" ? account.username : "" });
        if (pageDiagnostic) {
          pageDiagnostic.instagram_account_id = account.id;
          pageDiagnostic.link_status = "readable";
        }
      }
    }
    if (!result.paging?.next) return { accounts: [...accounts.values()], pageCount };
    // Rebuild the URL with Meta's cursor; paging URLs can include access tokens.
    const next = result.paging?.cursors?.after;
    if (!next || next === after) throw new Error("invalid_pagination");
    after = next;
  }
  throw new Error("too_many_pages");
}

export async function handleInstagramCallback(req, res) {
  res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
  const oauth = req.session?.instagramOAuth;
  const state = typeof req.query.state === "string" ? req.query.state : "";
  if (!oauth || !req.session.user || oauth.userId !== req.session.user.id || !state || state !== oauth.state || Date.now() - oauth.createdAt > 10 * 60_000) {
    return res.status(400).send("Instagram login expired or could not be verified. Return to Settings and connect again.");
  }
  delete req.session.instagramOAuth;
  delete req.session.instagramPending;
  delete req.session.instagramDiagnostics;
  // Persist the consumed state before exchanging the one-use code.
  try {
    await saveSession(req.session);
    if (req.query.error) return res.redirect("/settings?instagram=cancelled");
    const config = instagramLoginConfig();
    const apiConfig = instagramConfig();
    if (!config.configured || !/^v\d+\.\d+$/.test(apiConfig.version) || typeof req.query.code !== "string" || !req.query.code) throw new Error("invalid_callback");
    if ((oauth.loginMethod || "unified") !== config.loginMethod) throw new Error("login_configuration_changed");
    const diagnostics = {
      userId: req.session.user.id, createdAt: Date.now(), loginMethod: config.loginMethod,
      permissions: [], pages: [], steps: [], stepsOmitted: 0, discoveryComplete: false, outcome: "in_progress",
    };
    req.session.instagramDiagnostics = diagnostics;
    const tokenUrl = new URL(`https://graph.facebook.com/${apiConfig.version}/oauth/access_token`);
    // Meta's code exchange uses GET. These values are server-side only and never logged.
    for (const [key, value] of Object.entries({ client_id: config.appId, client_secret: config.appSecret, redirect_uri: config.redirectUri, code: req.query.code })) tokenUrl.searchParams.set(key, value);
    let token = await metaJson(tokenUrl, undefined, diagnostics, "Exchange OAuth authorization code");
    if (typeof token.access_token !== "string" || !token.access_token) throw new Error("missing_token");
    let expiresAt;
    if (config.loginMethod === "facebook") {
      const exchange = new URL(`https://graph.facebook.com/${apiConfig.version}/oauth/access_token`);
      for (const [key, value] of Object.entries({ grant_type: "fb_exchange_token", client_id: config.appId, client_secret: config.appSecret, fb_exchange_token: token.access_token })) exchange.searchParams.set(key, value);
      token = await metaJson(exchange, undefined, diagnostics, "Exchange long-lived access token");
      if (typeof token.access_token !== "string" || !token.access_token) throw new Error("invalid_long_lived_token");
      expiresAt = await facebookTokenExpiry(token, config, apiConfig.version, diagnostics);
    } else expiresAt = Number(token.expires_in) > 0 ? new Date(Date.now() + Number(token.expires_in) * 1000) : null;
    const headers = { Authorization: `Bearer ${token.access_token}` };
    let businessId = null;
    if (config.loginMethod === "facebook") {
      const permissions = await metaJson(`https://graph.facebook.com/${apiConfig.version}/me/permissions`, { headers }, diagnostics, "Read granted permissions");
      diagnostics.permissions = diagnosticPermissions.map((permission) => {
        const status = (permissions.data || []).find((item) => item.permission === permission)?.status;
        return { permission, status: ["granted", "declined", "expired"].includes(status) ? status : "not_granted" };
      });
      const granted = new Set((permissions.data || []).filter(item => item.status === "granted").map(item => item.permission));
      if (!facebookPermissions.every(permission => granted.has(permission))) {
        diagnostics.outcome = "permissions";
        await saveSession(req.session);
        return res.redirect("/settings?instagram=permissions");
      }
    }
    const { accounts, pageCount } = await sharedInstagramAccounts(apiConfig.version, headers, config.loginMethod, diagnostics);
    diagnostics.discoveryComplete = true;
    if (config.loginMethod === "unified") {
      const business = await metaJson(`https://graph.facebook.com/${apiConfig.version}/me?fields=client_business_id`, { headers }, diagnostics, "Read business assignment");
      businessId = business.client_business_id || null;
    }
    if (!accounts.length) {
      const reason = config.loginMethod === "facebook" ? pageCount ? "no_linked_account" : "no_pages" : "no_account";
      diagnostics.outcome = reason;
      await saveSession(req.session);
      return res.redirect(`/settings?instagram=${reason}`);
    }
    const connection = { accessToken: token.access_token, expiresAt, businessId, configId: config.configId, loginMethod: config.loginMethod };
    if (accounts.length > 1) {
      diagnostics.outcome = "choose_account";
      // Credentials stay in the server-side session until this user chooses an account.
      req.session.instagramPending = {
        ...connection, expiresAt: expiresAt?.toISOString() || null,
        accounts, userId: req.session.user.id, createdAt: Date.now(),
      };
      await saveSession(req.session);
      return res.redirect("/settings?instagram=choose_account");
    }
    await saveInstagramConnection(accounts[0], connection);
    diagnostics.outcome = "connected";
    await saveSession(req.session);
    return res.redirect("/settings?instagram=connected");
  } catch (error) {
    if (req.session.instagramDiagnostics) {
      req.session.instagramDiagnostics.outcome = "failed";
      req.session.instagramDiagnostics.errorCode = error.metaCode || null;
      if (callbackFailureReasons.has(error.message)) req.session.instagramDiagnostics.failureReason = error.message;
      try { await saveSession(req.session); } catch { /* Keep the redirect usable if session storage failed. */ }
    }
    return res.redirect("/settings?instagram=failed");
  }
}

export async function selectInstagramAccount(req, res) {
  res.set("Cache-Control", "no-store");
  const pending = pendingInstagramConnection(req);
  if (!pending) return res.status(409).json({ error: "Instagram account selection expired or is unavailable. Connect Instagram again." });
  const accountId = typeof req.body?.account_id === "string" ? req.body.account_id : "";
  const account = pending.accounts.find((item) => item.id === accountId);
  if (!account) return res.status(400).json({ error: "Choose an Instagram account from the accounts shared during login." });
  try {
    await saveInstagramConnection(account, pending);
    delete req.session.instagramPending;
    if (req.session.instagramDiagnostics) req.session.instagramDiagnostics.outcome = "connected";
    await saveSession(req.session);
    return res.json({ connected: true, account_id: account.id, username: account.username || null });
  } catch (error) {
    logRequestError(req, error, "Saving Instagram account selection failed");
    return res.status(500).json({ error: "Could not save the Instagram account selection. Try again." });
  }
}

export async function disconnectInstagram(req, res) {
  try {
    await pool.query("delete from instagram_connection where id = 1");
    if (req.session) {
      delete req.session.instagramPending;
      delete req.session.instagramOAuth;
      delete req.session.instagramDiagnostics;
      await saveSession(req.session);
    }
    return res.json({ disconnected: true });
  } catch (error) {
    logRequestError(req, error, "Disconnecting Instagram failed");
    return res.status(500).json({ error: "Could not disconnect Instagram." });
  }
}
