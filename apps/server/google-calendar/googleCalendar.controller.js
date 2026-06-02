import crypto from "crypto";
import { pool } from "../db/pool.js";
import { logRequestError } from "../utils/logging.js";
import {
  exchangeToken,
  getStoredToken,
  storeToken,
} from "./googleCalendar.tokens.js";
import {
  ensureUserCalendar,
  listExistingGoogleCalendarEventIds,
  syncScheduleItemsToGoogleCalendar,
} from "./googleCalendar.sync.js";

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar";

const {
  CLIENT_ORIGIN = "http://localhost:3000",
  GOOGLE_CLIENT_ID,
  GOOGLE_CLIENT_SECRET,
  GOOGLE_REDIRECT_URI,
  GOOGLE_CALENDAR_SUMMARY = "Waddell Sound & Lights",
} = process.env;

function cleanText(value) {
  return value == null ? "" : String(value).trim();
}

function configured() {
  return Boolean(GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET && GOOGLE_REDIRECT_URI);
}

function safeReturnTo(value) {
  const text = cleanText(value);
  if (!text || !text.startsWith("/") || text.startsWith("//")) return "/settings";
  return text;
}

function withCalendarResult(returnTo, result) {
  const url = new URL(safeReturnTo(returnTo), CLIENT_ORIGIN);
  url.searchParams.set("calendar", result);
  return url.toString();
}

async function loadShowsForCalendar() {
  const result = await pool.query(
    `
      with params as (
        select
          spv.show_id,
          max(spv.value) filter (where spd.key = 'name') as contact_name,
          max(spv.value) filter (where spd.key = 'email') as contact_email,
          max(spv.value) filter (where spd.key = 'phone') as contact_phone,
          max(spv.value) filter (where spd.key = 'location') as requested_location,
          max(spv.value) filter (where spd.key = 'service') as requested_service,
          max(spv.value) filter (where spd.key = 'pkg') as requested_package,
          max(spv.value) filter (where spd.key = 'notes') as notes
        from show_parameter_values spv
        join show_parameter_definitions spd on spd.id = spv.parameter_id
        group by spv.show_id
      )
      select
        s.id,
        s.title,
        s.status,
        s.location_text,
        v.name as venue_name,
        params.contact_name,
        params.contact_email,
        params.contact_phone,
        params.requested_location,
        params.requested_service,
        params.requested_package,
        params.notes,
        coalesce(
          json_agg(
            json_build_object(
              'id', ssi.id,
              'item_type', ssi.item_type,
              'starts_at', ssi.starts_at,
              'ends_at', ssi.ends_at,
              'notes', ssi.notes,
              'google_calendar_id', ssi.google_calendar_id,
              'google_event_id', ssi.google_event_id
            )
            order by ssi.sort_order, ssi.starts_at nulls last, ssi.created_at
          ) filter (where ssi.id is not null and ssi.starts_at is not null and ssi.ends_at is not null),
          '[]'::json
        ) as schedule_items
      from shows s
      left join venues v on v.id = s.venue_id
      left join params on params.show_id = s.id
      left join show_schedule_items ssi on ssi.show_id = s.id
      group by s.id, v.name, params.contact_name, params.contact_email, params.contact_phone,
        params.requested_location, params.requested_service, params.requested_package, params.notes
      order by s.created_at
    `,
  );

  return result.rows;
}

export async function getGoogleCalendarStatus(req, res) {
  if (!configured()) {
    return res.json({ configured: false, connected: false });
  }

  try {
    const token = await getStoredToken(req.session.user.id);
    const calendar = token ? await ensureUserCalendar(req.session.user.id) : null;

    return res.json({
      configured: true,
      connected: Boolean(token),
      calendar_id: calendar?.id ?? null,
      calendar_summary: calendar?.summary ?? GOOGLE_CALENDAR_SUMMARY,
    });
  } catch (err) {
    if (err.statusCode === 409 && err.message === "google_calendar_reconnect_required") {
      return res.json({
        configured: true,
        connected: false,
        calendar_id: null,
        calendar_summary: GOOGLE_CALENDAR_SUMMARY,
      });
    }

    logRequestError(req, err, "Fetching Google Calendar status failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export function connectGoogleCalendar(req, res) {
  if (!configured()) {
    return res.status(500).json({ error: "google_calendar_not_configured" });
  }

  const state = crypto.randomBytes(24).toString("hex");
  req.session.googleCalendarOAuth = {
    state,
    returnTo: safeReturnTo(req.query.return_to),
  };

  const url = new URL(GOOGLE_AUTH_URL);
  url.searchParams.set("client_id", GOOGLE_CLIENT_ID);
  url.searchParams.set("redirect_uri", GOOGLE_REDIRECT_URI);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", CALENDAR_SCOPE);
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("include_granted_scopes", "true");
  url.searchParams.set("prompt", "consent");
  url.searchParams.set("state", state);

  return res.redirect(url.toString());
}

export async function handleGoogleCalendarCallback(req, res) {
  const oauth = req.session.googleCalendarOAuth;
  const returnTo = oauth?.returnTo || "/settings";

  if (!configured()) {
    return res.redirect(withCalendarResult(returnTo, "not_configured"));
  }

  if (!req.session.user?.id || !oauth || req.query.state !== oauth.state) {
    return res.redirect(withCalendarResult(returnTo, "failed"));
  }

  try {
    const token = await exchangeToken({
      client_id: GOOGLE_CLIENT_ID,
      client_secret: GOOGLE_CLIENT_SECRET,
      code: cleanText(req.query.code),
      grant_type: "authorization_code",
      redirect_uri: GOOGLE_REDIRECT_URI,
    });

    await storeToken(req.session.user.id, token);
    await ensureUserCalendar(req.session.user.id);
    delete req.session.googleCalendarOAuth;

    return res.redirect(withCalendarResult(returnTo, "connected"));
  } catch (err) {
    logRequestError(req, err, "Google Calendar OAuth callback failed");
    return res.redirect(withCalendarResult(returnTo, "failed"));
  }
}

export async function disconnectGoogleCalendar(req, res) {
  const client = await pool.connect();

  try {
    await client.query("begin");
    await client.query(
      `delete from user_google_calendar_tokens where user_id = $1`,
      [req.session.user.id]
    );
    await client.query(
      `
        update show_schedule_items
        set
          google_calendar_id = null,
          google_event_id = null,
          google_event_html_link = null,
          google_synced_at = null,
          updated_at = now()
        where google_calendar_id is not null
          or google_event_id is not null
          or google_event_html_link is not null
          or google_synced_at is not null
      `
    );
    await client.query("commit");

    return res.json({ ok: true });
  } catch (err) {
    try {
      await client.query("rollback");
    } catch {}
    logRequestError(req, err, "Disconnecting Google Calendar failed");
    return res.status(500).json({ error: "server_error" });
  } finally {
    client.release();
  }
}

export async function syncShowsToGoogleCalendar(req, res) {
  if (!configured()) {
    return res.status(500).json({ error: "google_calendar_not_configured" });
  }

  try {
    const token = await getStoredToken(req.session.user.id);
    if (!token) {
      return res.status(409).json({ error: "google_calendar_not_connected" });
    }

    const syncCalendar = await ensureUserCalendar(req.session.user.id);
    const existingGoogleEventIds = await listExistingGoogleCalendarEventIds(
      req.session.user.id,
      syncCalendar.id
    );
    const shows = await loadShowsForCalendar();
    const synced = [];

    for (const show of shows) {
      const result = await syncScheduleItemsToGoogleCalendar(req.session.user.id, show, {
        calendar: syncCalendar,
        existingGoogleEventIds,
      });
      synced.push(
        ...result.created.map((item) => ({ ...item, show_id: show.id })),
        ...result.deduped.map((item) => ({ ...item, show_id: show.id })),
        ...result.recreated.map((item) => ({ ...item, show_id: show.id })),
        ...result.updated.map((item) => ({ ...item, show_id: show.id }))
      );
    }

    if (synced.length === 0) {
      return res.status(400).json({ error: "no_schedulable_events" });
    }

    return res.json({ ok: true, synced });
  } catch (err) {
    if (err.statusCode === 409) {
      return res.status(409).json({ error: err.message });
    }

    logRequestError(req, err, "Syncing shows to Google Calendar failed");
    return res.status(500).json({ error: "server_error" });
  }
}
