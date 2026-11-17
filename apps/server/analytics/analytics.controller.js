import crypto from "crypto";
import { pool } from "../db/pool.js";

const MAX_EVENT_NAME_LENGTH = 80;
const MAX_PATH_LENGTH = 500;
const MAX_TITLE_LENGTH = 250;
const MAX_TEXT_LENGTH = 200;
const MAX_SELECTOR_LENGTH = 300;
const MAX_URL_LENGTH = 1000;
const BOT_USER_AGENT_PATTERN = /\b(bot|crawler|spider|scraper|crawl|slurp|mediapartners|facebookexternalhit|facebot|twitterbot|linkedinbot|embedly|quora link preview|showyoubot|outbrain|pinterest|developers\.google\.com\/\+\/web\/snippet|vkshare|w3c_validator|redditbot|applebot|whatsapp|telegrambot|discordbot|slackbot|skypeuripreview|preview|pingdom|uptimerobot|statuscake|headlesschrome|phantomjs|puppeteer|playwright|selenium|lighthouse|pagespeed|gtmetrix|curl|wget|python-requests|go-http-client|java\/|okhttp|axios|node-fetch|undici)\b/i;
const BROWSER_USER_AGENT_PATTERN = /\b(mozilla|chrome|crios|firefox|fxios|safari|edg|opr|opera|samsungbrowser|mobile)\b/i;
const HONEYPOT_PATH = "/__analytics/honeypot";
const UNKNOWN_PATH_GARBAGE_THRESHOLD = Number(process.env.ANALYTICS_UNKNOWN_PATH_THRESHOLD || 3);
const STATIC_FILE_PATTERN = /\.[a-z0-9]{2,8}$/i;
const VALID_PAGE_PATTERNS = [
  /^\/$/,
  /^\/pastwork\/?$/,
  /^\/events(?:\/[^/?#]+)?\/?$/,
  /^\/packages\/?$/,
  /^\/about\/?$/,
  /^\/request-quote\/?$/,
  /^\/ballpark-quote\/?$/,
  /^\/quote\/?$/,
  /^\/services\/[^/?#]+\/?$/,
  /^\/learn(?:\/[^/?#]+)?\/?$/,
  /^\/contact\/?$/,
  /^\/login\/?$/,
  /^\/register\/?$/,
  /^\/logout\/?$/,
  /^\/messages\/?$/,
  /^\/quotes\/?$/,
  /^\/upcoming-shows\/?$/,
  /^\/past-shows\/?$/,
  /^\/cancelled-shows\/?$/,
  /^\/deleted-shows\/?$/,
  /^\/shows(?:\/(?:import|media\/auto-match|new|[^/?#]+(?:\/document)?))?\/?$/,
  /^\/settings\/?$/,
  /^\/analytics\/?$/,
  /^\/api-docs(?:\.json)?\/?$/,
  /^\/__analytics\/honeypot\/?$/,
];

function truncate(value, maxLength) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLength);
}

function normalizeEventName(value) {
  const name = truncate(value, MAX_EVENT_NAME_LENGTH);
  if (!name) return null;
  return /^[a-z0-9_.:-]+$/i.test(name) ? name : null;
}

function normalizeIp(ip) {
  if (!ip) return "";
  if (ip.startsWith("::ffff:")) return ip.slice(7);
  return ip;
}

function getClientIp(req) {
  const forwardedFor = String(req.headers["x-forwarded-for"] || "");
  const firstForwardedIp = forwardedFor.split(",")[0]?.trim();
  return normalizeIp(firstForwardedIp || req.ip || req.socket.remoteAddress || "");
}

function hashIp(ip) {
  const salt = process.env.ANALYTICS_IP_SALT || process.env.SESSION_SECRET || "analytics";
  return crypto.createHash("sha256").update(`${salt}:${ip}`).digest("hex");
}

function hashFingerprint(fingerprint) {
  const salt = process.env.ANALYTICS_FINGERPRINT_SALT || process.env.SESSION_SECRET || "analytics";
  return crypto.createHash("sha256").update(`${salt}:${JSON.stringify(fingerprint)}`).digest("hex");
}

function sanitizeFingerprint(fingerprint) {
  if (!fingerprint || typeof fingerprint !== "object" || Array.isArray(fingerprint)) return null;

  const textKeys = [
    "user_agent",
    "app_name",
    "app_version",
    "vendor",
    "product",
    "language",
    "languages",
    "platform",
    "timezone",
    "screen",
    "available_screen",
    "viewport",
    "do_not_track",
    "plugins",
    "mime_types",
    "fonts",
    "canvas_hash",
    "webgl_vendor",
    "webgl_renderer",
  ];
  const numberKeys = [
    "timezone_offset",
    "color_depth",
    "pixel_depth",
    "device_pixel_ratio",
    "hardware_concurrency",
    "device_memory",
    "touch_points",
    "cookie_enabled",
    "webdriver",
  ];
  const clean = {};

  for (const key of textKeys) {
    if (typeof fingerprint[key] === "string") {
      clean[key] = fingerprint[key].trim().slice(0, 200);
    }
  }

  for (const key of numberKeys) {
    if (typeof fingerprint[key] === "number" && Number.isFinite(fingerprint[key])) {
      clean[key] = fingerprint[key];
    }
  }

  return Object.keys(clean).length > 0 ? clean : null;
}

function getUtmParams(query = {}) {
  const params = {};
  for (const key of ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"]) {
    if (typeof query[key] === "string" && query[key].trim()) {
      params[key] = query[key].trim().slice(0, 200);
    }
  }
  return params;
}

function sanitizeMetadata(metadata) {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return {};

  const clean = {};
  const allowedKeys = ["href", "form_id", "form_name", "element_id", "classes", "field_name", "field_names", "filled_fields", "status"];
  for (const key of allowedKeys) {
    if (typeof metadata[key] === "string") {
      clean[key] = metadata[key].trim().slice(0, MAX_URL_LENGTH);
    } else if (typeof metadata[key] === "number" && Number.isFinite(metadata[key])) {
      clean[key] = metadata[key];
    }
  }
  return clean;
}

function classifyBotRequest(req, { context = "analytics" } = {}) {
  const userAgent = String(req.headers["user-agent"] || "");
  const accept = String(req.headers.accept || "");
  const secFetchMode = String(req.headers["sec-fetch-mode"] || "");
  const secFetchDest = String(req.headers["sec-fetch-dest"] || "");
  const honeypotValue = req.body?.analytics_trap || req.body?.company_website || req.query?.analytics_trap;

  if (req.path === HONEYPOT_PATH || honeypotValue) {
    return { isBot: true, reason: "honeypot" };
  }

  if (!userAgent.trim()) return { isBot: true, reason: "missing_user_agent" };
  if (BOT_USER_AGENT_PATTERN.test(userAgent)) return { isBot: true, reason: "bot_user_agent" };

  const looksLikeBrowser = BROWSER_USER_AGENT_PATTERN.test(userAgent);
  if (!looksLikeBrowser) return { isBot: true, reason: "non_browser_user_agent" };

  if (context === "page") {
    if (accept && !accept.includes("text/html")) {
      return { isBot: true, reason: "unexpected_accept_header" };
    }

    if (secFetchMode && secFetchMode !== "navigate") {
      return { isBot: true, reason: "unexpected_fetch_mode" };
    }

    if (secFetchDest && secFetchDest !== "document") {
      return { isBot: true, reason: "unexpected_fetch_destination" };
    }

    return { isBot: false, reason: null };
  }

  if (accept && !accept.includes("*/*") && !accept.includes("application/json")) {
    return { isBot: true, reason: "unexpected_accept_header" };
  }

  if (secFetchMode && !["cors", "no-cors", "same-origin"].includes(secFetchMode)) {
    return { isBot: true, reason: "unexpected_fetch_mode" };
  }

  if (secFetchDest && secFetchDest !== "empty") {
    return { isBot: true, reason: "unexpected_fetch_destination" };
  }

  return { isBot: false, reason: null };
}

function isKnownPagePath(pathname) {
  if (!pathname || pathname.startsWith("/api/")) return true;
  if (STATIC_FILE_PATTERN.test(pathname)) return true;
  return VALID_PAGE_PATTERNS.some((pattern) => pattern.test(pathname));
}

async function isGarbageIpHash(ipHash) {
  if (!ipHash) return false;

  const result = await pool.query(
    `
      select is_garbage
      from analytics_garbage_ips
      where ip_hash = $1
      limit 1
    `,
    [ipHash]
  );

  return result.rows[0]?.is_garbage === true;
}

async function insertBotEvent(req, {
  eventName = "bot_request",
  path,
  reason,
  metadata = {},
} = {}) {
  const requestPath = truncate(path || req.body?.path || req.originalUrl || req.url, MAX_PATH_LENGTH) || "/";
  const userAgent = truncate(req.headers["user-agent"], 500);
  const referrer = truncate(req.body?.referrer || req.headers.referer, MAX_URL_LENGTH);
  const ip = getClientIp(req);

  await pool.query(
    `
      insert into analytics_bot_events (
        event_name,
        path,
        method,
        reason,
        ip_hash,
        user_agent,
        referrer,
        metadata
      )
      values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
    `,
    [
      eventName,
      requestPath,
      req.method,
      reason,
      hashIp(ip),
      userAgent,
      referrer,
      JSON.stringify(metadata),
    ]
  );
}

export function recordBotPageView(req, _res, next) {
  if (req.path.startsWith("/sign-contract/")) return next();
  const acceptsHtml = String(req.headers.accept || "").includes("text/html");
  const isPageGet = req.method === "GET" && !req.path.startsWith("/api/") && acceptsHtml;
  const classification = classifyBotRequest(req, { context: "page" });

  if (isPageGet) {
    const ipHash = hashIp(getClientIp(req));
    isGarbageIpHash(ipHash).then((isGarbageIp) => {
      if (!classification.isBot && !isGarbageIp) return;

      return insertBotEvent(req, {
        eventName: "bot_page_view",
        reason: isGarbageIp ? "garbage_ip" : classification.reason,
        metadata: { source: "server_page_request" },
      });
    }).catch((error) => {
      console.error("Failed to record bot page view", error);
    });
  }

  next();
}

export function recordUnknownPathProbe(req, _res, next) {
  if (req.path.startsWith("/sign-contract/")) return next();
  const acceptsHtml = String(req.headers.accept || "").includes("text/html");
  const isPageRequest = ["GET", "HEAD"].includes(req.method) && acceptsHtml;

  if (!isPageRequest || isKnownPagePath(req.path)) {
    return next();
  }

  const path = truncate(req.originalUrl || req.url || req.path, MAX_PATH_LENGTH) || req.path;
  const ipHash = hashIp(getClientIp(req));

  pool.query(
    `
      insert into analytics_garbage_ips (
        ip_hash,
        first_seen_at,
        last_seen_at,
        probe_count,
        is_garbage,
        reasons,
        sample_paths
      )
      values ($1, now(), now(), 1, $3, array['unknown_path_probe'], array[$2])
      on conflict (ip_hash) do update
      set
        last_seen_at = now(),
        probe_count = analytics_garbage_ips.probe_count + 1,
        is_garbage = analytics_garbage_ips.is_garbage
          or analytics_garbage_ips.probe_count + 1 >= $4,
        reasons = (
          select array_agg(distinct reason)
          from unnest(analytics_garbage_ips.reasons || array['unknown_path_probe']) as reason
        ),
        sample_paths = (
          select array_agg(distinct sample_path)
          from unnest((analytics_garbage_ips.sample_paths || array[$2])[1:20]) as sample_path
        )
      returning probe_count, is_garbage
    `,
    [
      ipHash,
      path,
      UNKNOWN_PATH_GARBAGE_THRESHOLD <= 1,
      UNKNOWN_PATH_GARBAGE_THRESHOLD,
    ]
  ).then((result) => {
    const row = result.rows[0];
    return insertBotEvent(req, {
      eventName: row?.is_garbage ? "garbage_ip_probe" : "unknown_path_probe",
      path,
      reason: row?.is_garbage ? "garbage_ip" : "unknown_path_probe",
      metadata: {
        probe_count: row?.probe_count ?? 1,
        threshold: UNKNOWN_PATH_GARBAGE_THRESHOLD,
      },
    });
  }).catch((error) => {
    console.error("Failed to record unknown path probe", error);
  });

  return next();
}

export async function recordHoneypotHit(req, res) {
  try {
    await insertBotEvent(req, {
      eventName: "bot_honeypot_hit",
      path: HONEYPOT_PATH,
      reason: "honeypot",
      metadata: { source: "honeypot_route" },
    });
  } catch (error) {
    console.error("Failed to record honeypot hit", error);
  }

  return res.status(204).send();
}

export async function recordBotSignal(req, {
  eventName = "bot_request",
  path,
  reason = "honeypot",
  metadata = {},
} = {}) {
  await insertBotEvent(req, { eventName, path, reason, metadata });
}

export async function recordAnalyticsEvent(req, res) {
  const classification = classifyBotRequest(req);
  const ipHash = hashIp(getClientIp(req));
  const isGarbageIp = await isGarbageIpHash(ipHash);

  if (classification.isBot || isGarbageIp) {
    try {
      await insertBotEvent(req, {
        eventName: "bot_analytics_event",
        reason: isGarbageIp ? "garbage_ip" : classification.reason,
        metadata: {
          source: "analytics_endpoint",
          event_name: truncate(req.body?.event_name, MAX_EVENT_NAME_LENGTH),
        },
      });
    } catch (error) {
      console.error("Failed to record bot analytics event", error);
    }

    return res.status(204).send();
  }

  const eventName = normalizeEventName(req.body?.event_name);
  const visitorId = truncate(req.body?.visitor_id, 100);
  const path = truncate(req.body?.path, MAX_PATH_LENGTH);

  if (!eventName || !visitorId || !path) {
    return res.status(400).json({ error: "invalid_analytics_event" });
  }

  const occurredAt = Number.isFinite(Date.parse(req.body?.occurred_at))
    ? new Date(req.body.occurred_at)
    : new Date();
  const ip = getClientIp(req);
  const userAgent = truncate(req.headers["user-agent"], 500);
  const referrer = truncate(req.body?.referrer || req.headers.referer, MAX_URL_LENGTH);
  const title = truncate(req.body?.title, MAX_TITLE_LENGTH);
  const elementText = truncate(req.body?.element_text, MAX_TEXT_LENGTH);
  const elementSelector = truncate(req.body?.element_selector, MAX_SELECTOR_LENGTH);
  const sessionId = truncate(req.body?.session_id, 100);
  const userId = req.session?.user?.id || null;
  const fingerprint = sanitizeFingerprint(req.body?.fingerprint);
  const fingerprintId = fingerprint ? hashFingerprint(fingerprint) : null;
  const metadata = {
    ...sanitizeMetadata(req.body?.metadata),
    ...getUtmParams(req.body?.query),
  };

  try {
    if (fingerprintId) {
      await pool.query(
        `
          insert into analytics_fingerprints (
            fingerprint_id,
            first_seen_at,
            last_seen_at,
            traits,
            visitor_count
          )
          values ($1, $2, $2, $3::jsonb, 1)
          on conflict (fingerprint_id) do update
          set
            last_seen_at = greatest(analytics_fingerprints.last_seen_at, excluded.last_seen_at),
            traits = excluded.traits,
            visitor_count = (
              select count(distinct visitor_id)::int
              from analytics_visitors
              where fingerprint_id = excluded.fingerprint_id
            )
        `,
        [fingerprintId, occurredAt, JSON.stringify(fingerprint)]
      );
    }

    await pool.query(
      `
        insert into analytics_visitors (
          visitor_id,
          user_id,
          fingerprint_id,
          first_seen_at,
          last_seen_at,
          ip_hash,
          user_agent,
          referrer,
          landing_path
        )
        values ($1, $2, $3, $4, $4, $5, $6, $7, $8)
        on conflict (visitor_id) do update
        set
          last_seen_at = greatest(analytics_visitors.last_seen_at, excluded.last_seen_at),
          user_id = coalesce(excluded.user_id, analytics_visitors.user_id),
          fingerprint_id = coalesce(excluded.fingerprint_id, analytics_visitors.fingerprint_id),
          ip_hash = excluded.ip_hash,
          user_agent = coalesce(excluded.user_agent, analytics_visitors.user_agent),
          referrer = coalesce(analytics_visitors.referrer, excluded.referrer),
          landing_path = coalesce(analytics_visitors.landing_path, excluded.landing_path)
      `,
      [visitorId, userId, fingerprintId, occurredAt, hashIp(ip), userAgent, referrer, path]
    );

    if (fingerprintId) {
      await pool.query(
        `
          update analytics_fingerprints
          set visitor_count = (
            select count(distinct visitor_id)::int
            from analytics_visitors
            where fingerprint_id = $1
          )
          where fingerprint_id = $1
        `,
        [fingerprintId]
      );
    }

    await pool.query(
      `
        insert into analytics_events (
          visitor_id,
          user_id,
          fingerprint_id,
          session_id,
          event_name,
          path,
          title,
          referrer,
          element_text,
          element_selector,
          metadata,
          occurred_at
        )
        values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12)
      `,
      [
        visitorId,
        userId,
        fingerprintId,
        sessionId,
        eventName,
        path,
        title,
        referrer,
        elementText,
        elementSelector,
        JSON.stringify(metadata),
        occurredAt,
      ]
    );

    return res.status(204).send();
  } catch (error) {
    console.error("Failed to record analytics event", error);
    return res.status(500).json({ error: "analytics_record_failed" });
  }
}

export async function getAnalyticsSummary(req, res) {
  const days = Math.min(Math.max(Number(req.query.days) || 30, 1), 180);

  try {
    const [
      overview,
      topPages,
      topReferrers,
      recentEvents,
      dailyVisitors,
      topActions,
      returnVisitors,
      quoteFunnel,
      visitorJourneys,
      botOverview,
      topBots,
      botReasons,
      fingerprintJourneys,
      garbageIps,
    ] = await Promise.all([
      pool.query(
        `
          select
            count(*) filter (where event_name = 'page_view')::int as page_views,
            count(distinct visitor_id)::int as visitors,
            count(distinct session_id)::int as sessions,
            count(*) filter (where event_name <> 'page_view')::int as actions,
            count(distinct visitor_id) filter (where user_id is not null)::int as known_visitors
          from analytics_events
          where occurred_at >= now() - ($1::int * interval '1 day')
        `,
        [days]
      ),
      pool.query(
        `
          select
            path,
            count(*)::int as views,
            count(distinct visitor_id)::int as visitors
          from analytics_events
          where event_name = 'page_view'
            and occurred_at >= now() - ($1::int * interval '1 day')
          group by path
          order by views desc, visitors desc
          limit 12
        `,
        [days]
      ),
      pool.query(
        `
          select
            referrer,
            count(*)::int as visits
          from analytics_events
          where event_name = 'page_view'
            and occurred_at >= now() - ($1::int * interval '1 day')
            and referrer is not null
            and referrer <> ''
          group by referrer
          order by visits desc
          limit 10
        `,
        [days]
      ),
      pool.query(
        `
          select
            e.id,
            e.visitor_id,
            e.session_id,
            e.event_name,
            e.path,
            e.title,
            e.element_text,
            e.element_selector,
            e.metadata,
            e.occurred_at,
            v.landing_path,
            v.referrer as first_referrer,
            v.user_agent,
            u.email as user_email,
            u.first_name as user_first_name,
            u.last_name as user_last_name
          from analytics_events e
          left join analytics_visitors v on v.visitor_id = e.visitor_id
          left join users u on u.id = coalesce(e.user_id, v.user_id)
          where e.occurred_at >= now() - ($1::int * interval '1 day')
          order by e.occurred_at desc
          limit 80
        `,
        [days]
      ),
      pool.query(
        `
          select
            date_trunc('day', occurred_at)::date as day,
            count(distinct visitor_id)::int as visitors,
            count(*) filter (where event_name = 'page_view')::int as page_views
          from analytics_events
          where occurred_at >= now() - ($1::int * interval '1 day')
          group by date_trunc('day', occurred_at)::date
          order by day asc
        `,
        [days]
      ),
      pool.query(
        `
          select
            event_name,
            count(*)::int as count
          from analytics_events
          where event_name <> 'page_view'
            and occurred_at >= now() - ($1::int * interval '1 day')
          group by event_name
          order by count desc
          limit 10
        `,
        [days]
      ),
      pool.query(
        `
          with visitor_sessions as (
            select
              visitor_id,
              count(distinct session_id)::int as visits
            from analytics_events
            where occurred_at >= now() - ($1::int * interval '1 day')
              and session_id is not null
            group by visitor_id
          )
          select
            count(*) filter (where visits > 1)::int as returning_visitors,
            coalesce(sum(visits) filter (where visits > 1), 0)::int as return_visits
          from visitor_sessions
        `,
        [days]
      ),
      pool.query(
        `
          select
            count(distinct visitor_id) filter (where event_name = 'quote_form_started')::int as started_visitors,
            count(distinct visitor_id) filter (where event_name = 'quote_form_submitted')::int as submitted_visitors,
            count(distinct visitor_id) filter (where event_name = 'quote_form_abandoned')::int as abandoned_visitors,
            count(*) filter (where event_name = 'quote_form_started')::int as starts,
            count(*) filter (where event_name = 'quote_form_submitted')::int as submissions,
            count(*) filter (where event_name = 'quote_form_abandoned')::int as abandons
          from analytics_events
          where occurred_at >= now() - ($1::int * interval '1 day')
            and event_name in (
              'quote_form_started',
              'quote_form_submitted',
              'quote_form_abandoned'
            )
        `,
        [days]
      ),
      pool.query(
        `
          with page_order as (
            select
              visitor_id,
              path,
              min(occurred_at) as first_seen_path
            from analytics_events
            where event_name = 'page_view'
              and occurred_at >= now() - ($1::int * interval '1 day')
            group by visitor_id, path
          ),
          visitor_stats as (
            select
              e.visitor_id,
              max(e.fingerprint_id) filter (where e.fingerprint_id is not null) as fingerprint_id,
              count(distinct e.session_id)::int as visits,
              count(*) filter (where e.event_name = 'page_view')::int as page_views,
              count(*) filter (where e.event_name <> 'page_view')::int as actions,
              min(e.occurred_at) as first_seen_at,
              max(e.occurred_at) as last_seen_at,
              bool_or(e.event_name = 'quote_form_started') as quote_started,
              bool_or(e.event_name = 'quote_form_submitted') as quote_submitted,
              bool_or(e.event_name = 'quote_form_abandoned') as quote_abandoned
            from analytics_events e
            where e.occurred_at >= now() - ($1::int * interval '1 day')
            group by e.visitor_id
          ),
          paths as (
            select
              visitor_id,
              array_agg(path order by first_seen_path) as paths
            from page_order
            group by visitor_id
          )
          select
            vs.visitor_id,
            coalesce(v.fingerprint_id, vs.fingerprint_id) as fingerprint_id,
            vs.visits,
            vs.page_views,
            vs.actions,
            vs.first_seen_at,
            vs.last_seen_at,
            vs.quote_started,
            vs.quote_submitted,
            vs.quote_abandoned,
            coalesce(paths.paths, '{}') as paths,
            u.email as user_email,
            u.first_name as user_first_name,
            u.last_name as user_last_name
          from visitor_stats vs
          left join paths on paths.visitor_id = vs.visitor_id
          left join analytics_visitors v on v.visitor_id = vs.visitor_id
          left join users u on u.id = v.user_id
          order by vs.last_seen_at desc
          limit 30
        `,
        [days]
      ),
      pool.query(
        `
          select
            count(*)::int as bot_events,
            count(distinct ip_hash)::int as bot_sources
          from analytics_bot_events
          where occurred_at >= now() - ($1::int * interval '1 day')
        `,
        [days]
      ),
      pool.query(
        `
          select
            coalesce(nullif(user_agent, ''), 'Unknown') as user_agent,
            count(*)::int as hits,
            max(occurred_at) as last_seen_at
          from analytics_bot_events
          where occurred_at >= now() - ($1::int * interval '1 day')
          group by coalesce(nullif(user_agent, ''), 'Unknown')
          order by hits desc, last_seen_at desc
          limit 12
        `,
        [days]
      ),
      pool.query(
        `
          select
            reason,
            count(*)::int as hits
          from analytics_bot_events
          where occurred_at >= now() - ($1::int * interval '1 day')
          group by reason
          order by hits desc
          limit 10
        `,
        [days]
      ),
      pool.query(
        `
          with page_order as (
            select
              fingerprint_id,
              path,
              min(occurred_at) as first_seen_path
            from analytics_events
            where event_name = 'page_view'
              and fingerprint_id is not null
              and occurred_at >= now() - ($1::int * interval '1 day')
            group by fingerprint_id, path
          ),
          fingerprint_stats as (
            select
              e.fingerprint_id,
              count(distinct e.visitor_id)::int as visitors,
              count(distinct e.session_id)::int as visits,
              count(*) filter (where e.event_name = 'page_view')::int as page_views,
              count(*) filter (where e.event_name <> 'page_view')::int as actions,
              min(e.occurred_at) as first_seen_at,
              max(e.occurred_at) as last_seen_at,
              bool_or(e.event_name = 'quote_form_started') as quote_started,
              bool_or(e.event_name = 'quote_form_submitted') as quote_submitted,
              bool_or(e.event_name = 'quote_form_abandoned') as quote_abandoned
            from analytics_events e
            where e.fingerprint_id is not null
              and e.occurred_at >= now() - ($1::int * interval '1 day')
            group by e.fingerprint_id
          ),
          paths as (
            select
              fingerprint_id,
              array_agg(path order by first_seen_path) as paths
            from page_order
            group by fingerprint_id
          ),
          known_users as (
            select
              e.fingerprint_id,
              array_agg(distinct u.email) filter (where u.email is not null) as user_emails
            from analytics_events e
            left join users u on u.id = e.user_id
            where e.fingerprint_id is not null
              and e.occurred_at >= now() - ($1::int * interval '1 day')
            group by e.fingerprint_id
          )
          select
            fs.fingerprint_id,
            fs.visitors,
            fs.visits,
            fs.page_views,
            fs.actions,
            fs.first_seen_at,
            fs.last_seen_at,
            fs.quote_started,
            fs.quote_submitted,
            fs.quote_abandoned,
            coalesce(paths.paths, '{}') as paths,
            coalesce(known_users.user_emails, '{}') as user_emails,
            af.traits
          from fingerprint_stats fs
          left join paths on paths.fingerprint_id = fs.fingerprint_id
          left join known_users on known_users.fingerprint_id = fs.fingerprint_id
          left join analytics_fingerprints af on af.fingerprint_id = fs.fingerprint_id
          order by fs.last_seen_at desc
          limit 50
        `,
        [days]
      ),
      pool.query(
        `
          select
            probe_count,
            is_garbage,
            reasons,
            sample_paths,
            first_seen_at,
            last_seen_at
          from analytics_garbage_ips
          where last_seen_at >= now() - ($1::int * interval '1 day')
          order by is_garbage desc, probe_count desc, last_seen_at desc
          limit 30
        `,
        [days]
      ),
    ]);

    const returnVisitorOverview = returnVisitors.rows[0] || { returning_visitors: 0, return_visits: 0 };
    const quoteFunnelOverview = quoteFunnel.rows[0] || {
      started_visitors: 0,
      submitted_visitors: 0,
      abandoned_visitors: 0,
      starts: 0,
      submissions: 0,
      abandons: 0,
    };

    return res.json({
      days,
      overview: {
        ...(overview.rows[0] || { page_views: 0, visitors: 0, sessions: 0, actions: 0, known_visitors: 0 }),
        ...returnVisitorOverview,
      },
      quote_funnel: quoteFunnelOverview,
      bot_overview: botOverview.rows[0] || { bot_events: 0, bot_sources: 0 },
      top_bots: topBots.rows,
      bot_reasons: botReasons.rows,
      top_pages: topPages.rows,
      top_referrers: topReferrers.rows,
      recent_events: recentEvents.rows,
      daily_visitors: dailyVisitors.rows,
      top_actions: topActions.rows,
      visitor_journeys: visitorJourneys.rows,
      fingerprint_journeys: fingerprintJourneys.rows,
      garbage_ips: garbageIps.rows,
    });
  } catch (error) {
    console.error("Failed to load analytics summary", error);
    return res.status(500).json({ error: "analytics_summary_failed" });
  }
}
