import { pool } from "../db/pool.js";

const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";

const {
  GOOGLE_CLIENT_ID,
  GOOGLE_CLIENT_SECRET,
} = process.env;

export async function exchangeToken(params) {
  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = data.error_description || data.error || "google_token_error";
    const error = new Error(message);
    error.statusCode = response.status;
    error.googleError = data.error;
    throw error;
  }

  return data;
}

export async function getStoredToken(userId) {
  const result = await pool.query(
    `
      select
        access_token,
        refresh_token,
        expires_at,
        calendar_id,
        calendar_summary
      from user_google_calendar_tokens
      where user_id = $1
    `,
    [userId]
  );

  return result.rows[0] ?? null;
}

export async function storeToken(userId, token) {
  const expiresInSeconds = Number(token.expires_in ?? 3600);
  const expiresAt = new Date(Date.now() + Math.max(expiresInSeconds - 60, 60) * 1000);

  await pool.query(
    `
      insert into user_google_calendar_tokens
        (user_id, access_token, refresh_token, expires_at, updated_at)
      values
        ($1, $2, $3, $4, now())
      on conflict (user_id)
      do update set
        access_token = excluded.access_token,
        refresh_token = coalesce(excluded.refresh_token, user_google_calendar_tokens.refresh_token),
        expires_at = excluded.expires_at,
        updated_at = now()
    `,
    [userId, token.access_token, token.refresh_token ?? null, expiresAt]
  );
}

export async function deleteStoredToken(userId) {
  await pool.query(
    `delete from user_google_calendar_tokens where user_id = $1`,
    [userId]
  );
}

function reconnectRequiredError() {
  const error = new Error("google_calendar_reconnect_required");
  error.statusCode = 409;
  return error;
}

function shouldClearStoredToken(err) {
  const googleError = String(err?.googleError ?? "").toLowerCase();
  const message = String(err?.message ?? "").toLowerCase();

  return googleError === "invalid_grant"
    || message.includes("expired")
    || message.includes("revoked")
    || message.includes("invalid grant");
}

export async function getAccessToken(userId) {
  const token = await getStoredToken(userId);
  if (!token) {
    const error = new Error("google_calendar_not_connected");
    error.statusCode = 409;
    throw error;
  }

  if (new Date(token.expires_at).getTime() > Date.now() && token.access_token) {
    return token.access_token;
  }

  if (!token.refresh_token) {
    await deleteStoredToken(userId);
    throw reconnectRequiredError();
  }

  let refreshed;
  try {
    refreshed = await exchangeToken({
      client_id: GOOGLE_CLIENT_ID,
      client_secret: GOOGLE_CLIENT_SECRET,
      refresh_token: token.refresh_token,
      grant_type: "refresh_token",
    });
  } catch (err) {
    if (shouldClearStoredToken(err)) {
      await deleteStoredToken(userId);
      throw reconnectRequiredError();
    }

    throw err;
  }

  await storeToken(userId, refreshed);
  return refreshed.access_token;
}
