import path from "path";
import fsp from "fs/promises";
import { fileURLToPath } from "url";
import { pool } from "../db/pool.js";
import { logRequestError } from "../utils/logging.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const defaultUploadRoot = process.env.NODE_ENV === "production"
  ? path.join(__dirname, "..", "..", "..", "ops", "uploads", "media")
  : path.join(__dirname, "..", "uploads", "media");
const uploadRoot = process.env.MEDIA_UPLOAD_DIR || defaultUploadRoot;
const localLlmBaseUrl = process.env.LOCAL_LLM_BASE_URL || "http://localhost:8080";
const localLlmModel = process.env.LOCAL_LLM_MODEL || "Qwen2.5-14B-Instruct-Q4_K_M";
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function cleanText(value, max = 500) {
  return String(value ?? "").trim().replace(/\s+/g, " ").slice(0, max);
}

function cleanLongText(value, max = 1800) {
  return String(value ?? "").trim().replace(/\s+\n/g, "\n").slice(0, max);
}

function cleanSlug(value) {
  return String(value ?? "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 96);
}

function cleanTextArray(value, maxItems = 12) {
  if (!Array.isArray(value)) return [];
  return value.map((item) => cleanText(item, 90)).filter(Boolean).slice(0, maxItems);
}

function cleanUuidArray(value, maxItems = 10) {
  if (!Array.isArray(value)) return [];
  return value.map((item) => String(item ?? "").trim()).filter((item) => uuidPattern.test(item)).slice(0, maxItems);
}

function extractJsonObject(content) {
  if (typeof content !== "string") return null;
  const trimmed = content.trim();
  if (!trimmed) return null;

  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start === -1 || end === -1 || end <= start) return null;
    try {
      return JSON.parse(trimmed.slice(start, end + 1));
    } catch {
      return null;
    }
  }
}

function sentenceCase(text) {
  const clean = cleanLongText(text, 1200);
  if (!clean) return "";
  return clean.charAt(0).toUpperCase() + clean.slice(1).replace(/\s+/g, " ");
}

function titleCase(text, max = 120) {
  const clean = cleanText(text, max);
  if (!clean) return "";

  const smallWords = new Set(["a", "an", "and", "at", "for", "in", "of", "on", "or", "the", "to", "with"]);
  return clean
    .split(" ")
    .map((word, index) => {
      const lower = word.toLowerCase();
      if (index > 0 && smallWords.has(lower)) return lower;
      return lower
        .split("-")
        .map((part) => part ? part.charAt(0).toUpperCase() + part.slice(1) : part)
        .join("-");
    })
    .join(" ");
}

function normalizeState(value) {
  const clean = cleanText(value, 20);
  if (!clean) return "";
  const stateMap = new Map([
    ["maryland", "MD"],
    ["md", "MD"],
    ["virginia", "VA"],
    ["va", "VA"],
    ["washington dc", "DC"],
    ["washington, dc", "DC"],
    ["district of columbia", "DC"],
    ["dc", "DC"],
    ["pennsylvania", "PA"],
    ["pa", "PA"],
    ["west virginia", "WV"],
    ["wv", "WV"],
  ]);
  return stateMap.get(clean.toLowerCase()) || clean.toUpperCase().slice(0, 2);
}

function normalizeCity(value) {
  const clean = cleanText(value, 90);
  if (!clean) return "";
  const withoutAddress = clean.split(",")[0] || clean;
  return titleCase(withoutAddress.replace(/\b(MD|VA|DC|PA|WV)\b\.?/gi, "").trim(), 90);
}

function normalizeVenue(value) {
  const clean = cleanText(value, 180);
  if (!clean) return "";
  const withoutAddress = clean.split(",")[0] || clean;
  return titleCase(withoutAddress.replace(/\b(MD|VA|DC|PA|WV)\b\.?/gi, "").trim(), 180);
}

function normalizeServices(value) {
  const services = cleanTextArray(value);
  return services
    .map((service) => titleCase(service, 90))
    .filter(Boolean)
    .filter((service, index, array) => array.findIndex((item) => item.toLowerCase() === service.toLowerCase()) === index);
}

function hasRentalEquipment(equipmentRows = []) {
  return equipmentRows.some((item) => item?.package_name || item?.equipment_name);
}

function inferLaborOnlyServices(text = "") {
  const lower = text.toLowerCase();
  const services = [];
  if (/\b(a1|foh|front.of.house|audio engineer)\b/.test(lower)) services.push("A1 Labor");
  if (/\b(a2|stage audio|patch|rf)\b/.test(lower)) services.push("A2 Labor");
  if (/\b(audio tech|sound tech|live sound|sound|audio)\b/.test(lower) && services.length === 0) services.push("Audio Labor");
  if (/\b(l1|lighting operator|lighting tech|lighting|lights)\b/.test(lower)) services.push("Lighting Labor");
  if (/\b(video|projection|led wall|screen)\b/.test(lower)) services.push("Video Labor");
  if (services.length === 0) services.push("Production Support");
  return services;
}

function clientDisplayName(client) {
  return cleanText(
    [client?.first_name, client?.last_name].filter(Boolean).join(" ")
      || client?.company_name
      || client?.email,
    160
  );
}

function compactObject(value) {
  return Object.fromEntries(
    Object.entries(value).filter(([, entry]) => {
      if (Array.isArray(entry)) return entry.length > 0;
      return entry !== null && entry !== undefined && entry !== "";
    })
  );
}

function publicClientLabel(value) {
  const clean = cleanText(value, 160);
  if (!clean || clean.includes("@") || /\d{3}[-.\s]?\d{3}/.test(clean)) return "";
  return clean;
}

function serviceActionPhrase(services = []) {
  const text = services.join(" ").toLowerCase();
  if (/\ba1\b|front.of.house/.test(text)) return "handled A1 audio labor";
  if (/\ba2\b|stage audio/.test(text)) return "handled A2 audio support";
  if (/audio|sound|live sound/.test(text)) return "handled audio support";
  if (/lighting|lights/.test(text)) return "handled lighting support";
  if (/video|projection|led/.test(text)) return "handled video support";
  return "";
}

function isLaborOnlyServiceSet(services = [], equipmentUsed = "") {
  const serviceText = services.join(" ").toLowerCase();
  return !cleanLongText(equipmentUsed, 900) && (
    /\blabor\b/.test(serviceText)
    || /\ba1\b|\ba2\b|audio tech|lighting tech|video tech|production support/.test(serviceText)
  );
}

function buildPageSummary({ services, eventType, venue, location, equipmentUsed, clientLabel }) {
  const serviceText = services.length ? services.join(" and ").toLowerCase() : "production support";
  const actionPhrase = serviceActionPhrase(services);
  const clientText = publicClientLabel(clientLabel);
  const placeText = venue
    ? ` at ${venue}${location ? ` in ${location}` : ""}`
    : location
      ? ` in ${location}`
      : "";
  const equipmentText = equipmentUsed ? " with the equipment details noted below" : "";
  if (actionPhrase) {
    if (clientText && isLaborOnlyServiceSet(services, equipmentUsed)) {
      return `I did this work for ${clientText}${placeText}, handling ${serviceText}.`;
    }
    return `I ${actionPhrase}${clientText ? ` for ${clientText}` : ` for this ${eventType.toLowerCase()}`}${placeText}${equipmentText}.`;
  }
  return `I helped support ${clientText || `this ${eventType.toLowerCase()}`} with their production${placeText}${equipmentText}.`;
}

function fallbackPolishEventPage(payload) {
  let services = normalizeServices(payload.services_provided);
  const city = normalizeCity(payload.city);
  const state = normalizeState(payload.state);
  const location = [city, state].filter(Boolean).join(", ");
  const eventType = titleCase(payload.event_type, 90) || "Event";
  const title = titleCase(payload.title, 180) || `${eventType}${city ? ` in ${city}` : ""}`;
  const venue = normalizeVenue(payload.venue_name);
  const equipmentSource = cleanLongText(payload.equipment_used, 900);
  if (services.length === 0) services = equipmentSource ? ["Event Production"] : ["Production Support"];


  const equipmentUsed = equipmentSource
    ? sentenceCase(equipmentSource)
    : "";
  const draftSummary = cleanLongText(payload.summary, 1200);
  const summary = draftSummary || buildPageSummary({
    services,
    eventType,
    venue,
    location,
    equipmentUsed,
    clientLabel: payload.client_label,
  });

  return {
    ...payload,
    title,
    event_type: eventType,
    city,
    state,
    venue_name: venue,
    services_provided: services,
    equipment_used: equipmentUsed,
    summary,
    quote_cta: cleanText(payload.quote_cta, 160) || `Request a quote for your ${eventType.toLowerCase()}`,
  };
}

function buildSeedPayloadFromContext(context) {
  const show = context.show;
  const city = show.city || normalizeCity(show.location_text?.split(",")?.[0] || "") || normalizeCity(context.parameters.location) || "Frederick";
  const clientLabel = publicClientLabel(
    context.clients?.find((client) => client.company_name)?.company_name
      || context.clients?.find((client) => client.display_name)?.display_name
      || context.parameters.contact_name
  );
  const contextText = [
    show.title,
    context.parameters.requested_service,
    context.parameters.requested_package,
    context.parameters.notes,
    ...(context.all_parameters || []).map((parameter) => `${parameter.label || parameter.key}: ${parameter.value}`),
    ...(context.schedule_items || []).map((item) => `${item.item_type || ""} ${item.notes || ""}`),
    ...(context.notes || []),
  ].filter(Boolean).join(" ");
  const eventType = inferEventType(contextText);
  const services = hasRentalEquipment(context.equipment)
    ? inferServices(context.equipment, contextText)
    : inferLaborOnlyServices(contextText);

  return fallbackPolishEventPage({
    title: show.title || `${eventType} in ${city}`,
    event_type: eventType,
    city,
    state: show.state || "MD",
    venue_name: show.venue_name || show.location_text || context.parameters.location || "",
    services_provided: services,
    equipment_used: describeEquipment(context.equipment),
    summary: "",
    client_label: clientLabel,
    quote_cta: `Request a quote for your ${eventType.toLowerCase()}`,
  });
}

async function draftEventPageFromContext(context) {
  const fallback = buildSeedPayloadFromContext(context);
  const template = {
    title: "",
    event_type: "",
    city: "",
    state: "",
    venue_name: "",
    services_provided: [],
    equipment_used: "",
    summary: "",
    quote_cta: "",
    client_label: "",
  };

  try {
    const llmRes = await fetch(`${localLlmBaseUrl.replace(/\/$/, "")}/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: localLlmModel,
        temperature: 0.15,
        max_tokens: 750,
        messages: [
          {
            role: "system",
            content: [
              "You create the first draft of a local SEO event page for Waddell Sound & Lights from structured show data.",
              "Return only JSON. Do not include markdown or explanation.",
              "Use only facts present in the show context. Do not invent equipment, guest counts, staffing, client names for public display, awards, or outcomes.",
              "Use context.all_parameters, including Notes and any custom show parameters, when determining event type, labor/service defaults, location, equipment details, and summary.",
              "The business is usually a one-person operation. Unless the context clearly says multiple people were involved, write summary and equipment copy in first person singular.",
              "Default summary voice should be 'I handled/provided X for [client or event context]...' when X can be inferred from labor, services, schedule notes, or title.",
              "When a safe public client/company label is available and the job is labor-only, prefer saying who the work was for, for example 'I did this work for [production company], handling A1 audio labor.'",
              "If X cannot be inferred, use wording like 'I helped support [client or event context] with their production.'",
              "Do not mention private client contact details, emails, phone numbers, internal notes, prices, payments, or labor rates.",
              "You may use a safe public-facing client or company label when it is available, especially another production company for labor-only work, but never expose email addresses or phone numbers.",
              "title should be a polished public page title, usually Event Type at Venue or Event Type in City.",
              "event_type should be concise, such as Wedding Ceremony, Corporate Meeting, Live Music, Graduation Party, Festival, or Private Event.",
              "city must be only the city name. state should be a two-letter abbreviation when known. venue_name should be venue/place name only.",
              "services_provided should be a clean array of services supported by the context.",
              "If context.has_rental_equipment is false, default services_provided to labor-only wording such as A1 Labor, Audio Labor, Lighting Labor, Video Labor, or Production Support. Do not imply equipment rental.",
              "If context.has_rental_equipment is true, services_provided may include sound, lighting, video, or event production based on the rented equipment/packages.",
              "equipment_used should summarize actual rented equipment/packages or concrete gear details from notes. If context.has_rental_equipment is false and no concrete gear details are provided, return an empty string.",
              "summary must summarize the other output fields shown on the page: event_type, venue/location, services_provided, and equipment_used when present. Do not introduce new facts in summary.",
              "quote_cta should be concise and action-oriented.",
              "Use this exact JSON shape:",
              JSON.stringify(template),
            ].join(" "),
          },
          {
            role: "user",
            content: [
              "Show context:",
              JSON.stringify(context),
              "Fallback draft:",
              JSON.stringify(fallback),
              "Output JSON only.",
            ].join("\n"),
          },
        ],
      }),
    });

    const llmData = await llmRes.json().catch(() => ({}));
    if (!llmRes.ok) return fallback;
    const parsed = extractJsonObject(llmData.choices?.[0]?.message?.content);
    if (!parsed) return fallback;
    return fallbackPolishEventPage({ ...parsed, client_label: fallback.client_label });
  } catch {
    return fallback;
  }
}

async function polishEventPageCopy(payload) {
  const template = {
    title: "",
    event_type: "",
    city: "",
    state: "",
    venue_name: "",
    services_provided: [],
    equipment_used: "",
    summary: "",
    quote_cta: "",
    client_label: "",
  };

  try {
    const llmRes = await fetch(`${localLlmBaseUrl.replace(/\/$/, "")}/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: localLlmModel,
        temperature: 0.2,
        max_tokens: 650,
        messages: [
          {
            role: "system",
            content: [
              "You polish local SEO event-page copy for Waddell Sound & Lights, an event production company.",
              "Return only JSON. Do not include markdown or explanation.",
              "Every public field in your JSON will be saved directly as the final approval draft. There is no hard-coded fallback copy in this finalize step.",
              "You must return complete final text for title, event_type, city, services_provided, summary, and quote_cta.",
              "The user's draft is the primary source of truth and should have heavy influence on the final result.",
              "The user may provide LLM-only instructions. Follow those instructions when they do not conflict with public safety, factuality, or the draft fields. Do not copy instruction text into the public page unless the user clearly intended that wording as content.",
              "Preserve the user's intended wording, emphasis, client references, service framing, and specific details whenever they are public-safe and coherent.",
              "Only lightly edit the draft for grammar, clarity, casing, field formatting, and removal of private/unsafe details.",
              "Do not replace a specific user-written summary with a generic generated summary.",
              "Keep factual details from the user's draft. Do not invent dates, clients, awards, guest counts, brands, or equipment not provided.",
              "The business is usually a one-person operation. Unless the draft clearly says multiple people were involved, write in first person singular.",
              "Prefer phrasing like 'I provided sound support' or 'I handled lighting setup'. Do not say 'our team', 'we', or 'we provided' unless the draft explicitly mentions a team.",
              "Default summary voice should be 'I handled/provided X for [client or event context]...' when X can be inferred from labor, services, schedule notes, or title.",
              "When a safe public client/company label is available and the job is labor-only, prefer saying who the work was for, for example 'I did this work for [production company], handling A1 audio labor.'",
              "If X cannot be inferred, use wording like 'I helped support [client or event context] with their production.'",
              "Clean and normalize every field, not only the summary.",
              "Move facts into the right fields when the draft puts them in the wrong place, but preserve the meaning of the user's draft.",
              "title should be a polished public page title, usually Event Type at Venue or Event Type in City. Keep it factual and natural.",
              "event_type should be a concise human category like Wedding Ceremony, Corporate Meeting, Live Music, Graduation Party, Festival, or Private Event.",
              "city must be only the city name. Do not include venue names, street addresses, ZIP codes, or state abbreviations in city.",
              "state should be a two-letter abbreviation when known, such as MD, VA, DC, PA, or WV.",
              "venue_name should be the venue/place name only. Do not include city, state, address, or ZIP in venue_name.",
              "services_provided should be a clean array of short title-case services such as Sound, Lighting, Video, Uplighting, Microphones, DJ Support, Live Sound, or Event Production.",
              "If equipment_used is empty and the draft does not clearly mention rentals or gear, default services_provided to labor-only wording such as A1 Labor, Audio Labor, Lighting Labor, Video Labor, or Production Support.",
              "equipment_used should be a brief visitor-facing description of the real equipment/services mentioned. Use first person when natural, such as 'I provided...'. If the draft does not provide equipment, gear, or concrete production details, return an empty string for equipment_used.",
              "summary should stay close to the user's draft summary when provided. It should remain consistent with event_type, venue/location, services_provided, and equipment_used, but user-entered details should dominate over generic wording.",
              "quote_cta should be concise and action-oriented.",
              "Make the copy professional, specific, concise, and visitor-facing.",
              "Use this exact JSON shape:",
              JSON.stringify(template),
            ].join(" "),
          },
          {
            role: "user",
            content: [
              "Draft event page fields:",
              JSON.stringify({
                title: cleanText(payload.title, 180),
                event_type: cleanText(payload.event_type, 90),
                city: cleanText(payload.city, 90),
                state: cleanText(payload.state, 20),
                venue_name: cleanText(payload.venue_name, 180),
                services_provided: cleanTextArray(payload.services_provided),
                equipment_used: cleanLongText(payload.equipment_used, 900),
                summary: cleanLongText(payload.summary),
                quote_cta: cleanText(payload.quote_cta, 160),
                client_label: publicClientLabel(payload.client_label),
              }),
              "LLM-only instructions:",
              cleanLongText(payload.llm_instructions, 1000) || "(none)",
              "Output JSON only.",
            ].join("\n"),
          },
        ],
      }),
    });

    const llmData = await llmRes.json().catch(() => ({}));
    if (!llmRes.ok) return null;

    const parsed = extractJsonObject(llmData.choices?.[0]?.message?.content);
    if (!parsed) return null;

    return {
      title: cleanText(parsed.title, 180),
      event_type: cleanText(parsed.event_type, 90),
      city: cleanText(parsed.city, 90),
      state: cleanText(parsed.state, 20),
      venue_name: cleanText(parsed.venue_name, 180),
      services_provided: cleanTextArray(parsed.services_provided),
      equipment_used: cleanLongText(parsed.equipment_used, 900),
      summary: cleanLongText(parsed.summary),
      quote_cta: cleanText(parsed.quote_cta, 160),
    };
  } catch {
    return null;
  }
}

function mediaShape(row, slug) {
  return {
    id: row.id,
    original_filename: row.original_filename || row.filename,
    mime_type: row.mime_type || "application/octet-stream",
    taken_at: row.taken_at,
    uploaded_at: row.uploaded_at,
    view_url: `/api/event-pages/${slug}/media/${row.id}/content`,
  };
}

function eventPageShape(row, media = []) {
  return {
    id: row.id,
    show_id: row.show_id,
    slug: row.slug,
    title: row.title,
    event_type: row.event_type,
    city: row.city,
    state: row.state,
    venue_name: row.venue_name,
    services_provided: row.services_provided || [],
    equipment_used: row.equipment_used,
    summary: row.summary,
    quote_cta: row.quote_cta,
    media_upload_ids: row.media_upload_ids || [],
    is_published: Boolean(row.is_published),
    published_at: row.published_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
    media,
  };
}

function safeOriginalName(value) {
  const basename = path.basename(String(value || "event-photo")).replace(/[^\w.\- ()]/g, "_");
  return basename || "event-photo";
}

async function sendEventPageMediaFile(req, res, filePath) {
  const resolvedPath = path.resolve(filePath);
  const stat = await fsp.stat(resolvedPath).catch((err) => {
    if (err?.code === "ENOENT") return null;
    throw err;
  });
  if (!stat?.isFile()) return res.status(404).json({ error: "not_found" });

  res.setHeader("Cache-Control", "no-cache");
  return res.sendFile(resolvedPath, (err) => {
    if (!err) return;

    if (err?.status === 416 || err?.statusCode === 416 || err?.name === "RangeNotSatisfiableError") {
      if (res.headersSent) return res.end();
      res.setHeader("Content-Range", `bytes */${stat.size}`);
      return res.status(416).end();
    }

    if (res.headersSent) return;
    logRequestError(req, err, "Serving event page media file failed");
    return res.status(err?.statusCode || err?.status || 500).json({ error: "server_error" });
  });
}

function inferEventType(title = "") {
  const lower = title.toLowerCase();
  if (lower.includes("wedding")) return "Wedding";
  if (lower.includes("corporate") || lower.includes("meeting")) return "Corporate Event";
  if (lower.includes("music") || lower.includes("concert") || lower.includes("band")) return "Live Music";
  if (lower.includes("graduation")) return "Graduation Party";
  if (lower.includes("festival")) return "Festival";
  return "Private Event";
}

function inferServices(equipmentRows = [], showTitle = "") {
  if (!hasRentalEquipment(equipmentRows)) return inferLaborOnlyServices(showTitle);

  const text = `${showTitle} ${equipmentRows.map((item) => `${item.package_name || ""} ${item.equipment_name || ""}`).join(" ")}`.toLowerCase();
  const services = [];
  if (/(sound|audio|speaker|sub|mic|microphone|pa\b|mixer|console)/.test(text)) services.push("Sound");
  if (/(light|lighting|uplight|moving head|wash|spot|stage light)/.test(text)) services.push("Lighting");
  if (/(video|projector|screen|led wall|display)/.test(text)) services.push("Video");
  if (services.length === 0) services.push("Event production");
  return services;
}

function describeEquipment(equipmentRows = []) {
  const names = equipmentRows
    .map((item) => item.package_name || item.equipment_name)
    .filter(Boolean)
    .slice(0, 8);

  if (names.length === 0) return "";
  return names.join(", ");
}

async function selectEventPageBySlug(slug, { publishedOnly = true } = {}) {
  const result = await pool.query(
    `
      select *
      from event_pages
      where slug = $1
        and ($2::boolean = false or is_published = true)
      limit 1
    `,
    [slug, publishedOnly]
  );
  return result.rows[0] ?? null;
}

async function selectEventPageMedia(page) {
  if (!page?.media_upload_ids?.length) return [];

  const result = await pool.query(
    `
      select id, filename, original_filename, mime_type, taken_at, uploaded_at
      from media_uploads
      where show_id = $1
        and id = any($2::uuid[])
        and coalesce(mime_type, '') like 'image/%'
      order by array_position($2::uuid[], id)
    `,
    [page.show_id, page.media_upload_ids]
  );
  return result.rows.map((row) => mediaShape(row, page.slug));
}

async function selectShowSeed(showId) {
  const [showResult, mediaResult, equipmentResult, scheduleResult, clientResult, notesResult, parametersResult] = await Promise.all([
    pool.query(
      `
        select
          s.id,
          s.title,
          s.status,
          s.location_text,
          coalesce(v.name, s.location_text) as venue_name,
          v.address_line1,
          v.address_line2,
          v.city,
          v.state,
          v.postal_code,
          v.load_in_notes,
          v.parking_notes,
          v.power_notes
        from shows s
        left join venues v on v.id = s.venue_id
        where s.id = $1 and s.deleted_at is null
        limit 1
      `,
      [showId]
    ),
    pool.query(
      `
        select id
        from media_uploads
        where show_id = $1
          and coalesce(mime_type, '') like 'image/%'
        order by coalesce(taken_at, uploaded_at) desc, uploaded_at desc
        limit 10
      `,
      [showId]
    ),
    pool.query(
      `
        select
          sei.quantity,
          p.package_name,
          ii.name as equipment_name
        from show_equipment_items sei
        left join packages p on p.id = sei.package_id
        left join inventory_item ii on ii.id = sei.equipment_id
        where sei.show_id = $1
        order by sei.created_at
      `,
      [showId]
    ),
    pool.query(
      `
        select item_type, starts_at, ends_at, notes, sort_order
        from show_schedule_items
        where show_id = $1
        order by sort_order, starts_at nulls last, created_at
      `,
      [showId]
    ),
    pool.query(
      `
        select u.email, u.first_name, u.last_name, u.company_name, u.phone
        from show_clients sc
        join users u on u.id = sc.client_user_id
        where sc.show_id = $1
        order by sc.created_at
      `,
      [showId]
    ),
    pool.query(
      `
        select body
        from notes
        where show_id = $1
        order by created_at desc
        limit 12
      `,
      [showId]
    ),
    pool.query(
      `
        select
          spd.key,
          spd.label,
          spd.data_type,
          spv.value,
          coalesce(selected_option.label, spv.value) as display_value
        from show_parameter_values spv
        join show_parameter_definitions spd on spd.id = spv.parameter_id
        left join show_parameter_definitions selected_option
          on selected_option.parent_id = spd.id
          and selected_option.key = spv.value
        where spv.show_id = $1
          and spd.parent_id is null
        order by spd.sort_order, spd.label
      `,
      [showId]
    ),
  ]);

  const show = showResult.rows[0] ?? null;
  if (!show) return null;
  const parameterValues = Object.fromEntries(
    parametersResult.rows.map((row) => [row.key, cleanText(row.display_value || row.value, 900)])
  );
  const allParameters = parametersResult.rows
    .map((row) => compactObject({
      key: cleanText(row.key, 120),
      label: cleanText(row.label, 160),
      data_type: cleanText(row.data_type, 40),
      value: cleanLongText(row.display_value || row.value, 1200),
      raw_value: cleanText(row.value, 300),
    }))
    .filter((parameter) => parameter.value);
  const context = {
    show: compactObject({
      title: cleanText(show.title, 180),
      status: cleanText(show.status, 40),
      location_text: cleanText(show.location_text, 180),
      venue_name: cleanText(show.venue_name, 180),
      address_line1: cleanText(show.address_line1, 180),
      address_line2: cleanText(show.address_line2, 180),
      city: cleanText(show.city, 90),
      state: cleanText(show.state, 20),
      postal_code: cleanText(show.postal_code, 20),
      load_in_notes: cleanLongText(show.load_in_notes, 500),
      parking_notes: cleanLongText(show.parking_notes, 500),
      power_notes: cleanLongText(show.power_notes, 500),
    }),
    clients: clientResult.rows.map((client) => compactObject({
      display_name: clientDisplayName(client),
      company_name: cleanText(client.company_name, 160),
    })),
    schedule_items: scheduleResult.rows.map((item) => compactObject({
      item_type: cleanText(item.item_type, 40),
      starts_at: item.starts_at,
      ends_at: item.ends_at,
      notes: cleanLongText(item.notes, 500),
    })),
    has_rental_equipment: hasRentalEquipment(equipmentResult.rows),
    equipment: equipmentResult.rows.map((item) => compactObject({
      quantity: Number(item.quantity) || 1,
      package_name: cleanText(item.package_name, 160),
      equipment_name: cleanText(item.equipment_name, 160),
    })),
    notes: notesResult.rows.map((row) => cleanLongText(row.body, 700)).filter(Boolean),
    all_parameters: allParameters,
    parameters: compactObject({
      contact_name: cleanText(parameterValues.name, 160),
      location: cleanText(parameterValues.location, 180),
      requested_service: cleanText(parameterValues.service, 90),
      requested_package: cleanText(parameterValues.pkg, 90),
      audience: cleanText(parameterValues.audience, 90),
      notes: cleanLongText(parameterValues.notes, 900),
      event_date: cleanText(parameterValues.date, 40),
    }),
  };
  const defaults = await draftEventPageFromContext(context);

  return {
    show,
    context,
    defaults: {
      title: defaults.title,
      event_type: defaults.event_type,
      city: defaults.city,
      state: defaults.state,
      venue_name: defaults.venue_name || null,
      services_provided: defaults.services_provided,
      equipment_used: defaults.equipment_used,
      summary: defaults.summary,
      quote_cta: defaults.quote_cta,
      media_upload_ids: mediaResult.rows.map((row) => row.id),
    },
  };
}

async function selectShowExists(showId) {
  const result = await pool.query(
    `select id from shows where id = $1 and deleted_at is null limit 1`,
    [showId]
  );
  return Boolean(result.rows[0]);
}

async function selectPublicClientLabelForShow(showId) {
  const result = await pool.query(
    `
      select u.first_name, u.last_name, u.company_name, u.email
      from show_clients sc
      join users u on u.id = sc.client_user_id
      where sc.show_id = $1
      order by sc.created_at
    `,
    [showId]
  );
  const company = result.rows.find((client) => publicClientLabel(client.company_name))?.company_name;
  const displayName = result.rows.find((client) => publicClientLabel(clientDisplayName(client)));
  return publicClientLabel(company || clientDisplayName(displayName));
}

async function uniqueSlug(base, showId) {
  const fallback = "event";
  let candidate = cleanSlug(base) || fallback;
  let suffix = 2;

  while (true) {
    const result = await pool.query(
      `select show_id from event_pages where slug = $1 limit 1`,
      [candidate]
    );
    const owner = result.rows[0]?.show_id;
    if (!owner || owner === showId) return candidate;
    candidate = `${cleanSlug(base).slice(0, 86) || fallback}-${suffix}`;
    suffix += 1;
  }
}

export async function ensureEventPageDraftForShow(showId) {
  const existingResult = await pool.query(`select * from event_pages where show_id = $1 limit 1`, [showId]);
  if (existingResult.rows[0]) return existingResult.rows[0];

  const seed = await selectShowSeed(showId);
  if (!seed) return null;

  const slug = await uniqueSlug(`${seed.defaults.title} ${seed.defaults.city}`, showId);
  const result = await pool.query(
    `
      insert into event_pages (
        show_id, slug, title, event_type, city, state, venue_name,
        services_provided, equipment_used, summary, quote_cta, media_upload_ids
      )
      values ($1, $2, $3, $4, $5, $6, $7, $8::text[], $9, $10, $11, $12::uuid[])
      on conflict (show_id) do nothing
      returning *
    `,
    [
      showId,
      slug,
      seed.defaults.title,
      seed.defaults.event_type,
      seed.defaults.city,
      seed.defaults.state,
      seed.defaults.venue_name,
      seed.defaults.services_provided,
      seed.defaults.equipment_used,
      seed.defaults.summary,
      seed.defaults.quote_cta,
      seed.defaults.media_upload_ids,
    ]
  );
  return result.rows[0] ?? existingResult.rows[0] ?? null;
}

export async function listPublishedEventPages(req, res) {
  try {
    const result = await pool.query(
      `
        select *
        from event_pages
        where is_published = true
        order by published_at desc nulls last, updated_at desc
        limit 200
      `
    );
    return res.json({ event_pages: result.rows.map((row) => eventPageShape(row)) });
  } catch (err) {
    logRequestError(req, err, "Listing event pages failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function getPublishedEventPage(req, res) {
  const slug = cleanSlug(req.params.slug);
  if (!slug) return res.status(400).json({ error: "invalid_slug" });

  try {
    const page = await selectEventPageBySlug(slug);
    if (!page) return res.status(404).json({ error: "not_found" });
    return res.json({ event_page: eventPageShape(page, await selectEventPageMedia(page)) });
  } catch (err) {
    logRequestError(req, err, "Fetching event page failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function serveEventPageMedia(req, res) {
  const slug = cleanSlug(req.params.slug);
  const mediaId = String(req.params.mediaId || "");
  if (!slug || !uuidPattern.test(mediaId)) return res.status(400).json({ error: "invalid_media_id" });

  try {
    const page = await selectEventPageBySlug(slug);
    if (!page || !page.media_upload_ids?.includes(mediaId)) return res.status(404).json({ error: "not_found" });

    const result = await pool.query(
      `
        select id, show_id, filename, original_filename, storage_path, mime_type
        from media_uploads
        where id = $1
          and show_id = $2
          and coalesce(mime_type, '') like 'image/%'
        limit 1
      `,
      [mediaId, page.show_id]
    );
    const media = result.rows[0] ?? null;
    if (!media) return res.status(404).json({ error: "not_found" });

    const filePath = media.storage_path || path.join(uploadRoot, media.filename);
    res.setHeader("Content-Type", media.mime_type || "application/octet-stream");
    res.setHeader("Content-Disposition", `inline; filename="${safeOriginalName(media.original_filename || media.filename).replace(/"/g, "")}"`);
    return await sendEventPageMediaFile(req, res, filePath);
  } catch (err) {
    logRequestError(req, err, "Serving event page media failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function getShowEventPage(req, res) {
  const showId = String(req.params.id || "");
  if (!uuidPattern.test(showId)) return res.status(400).json({ error: "invalid_show_id" });

  try {
    const result = await pool.query(`select * from event_pages where show_id = $1 limit 1`, [showId]);
    const page = result.rows[0] ?? null;
    return res.json({ event_page: page ? eventPageShape(page, await selectEventPageMedia(page)) : null });
  } catch (err) {
    logRequestError(req, err, "Fetching show event page failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function generateShowEventPage(req, res) {
  const showId = String(req.params.id || "");
  if (!uuidPattern.test(showId)) return res.status(400).json({ error: "invalid_show_id" });

  try {
    const page = await ensureEventPageDraftForShow(showId);
    if (!page) return res.status(404).json({ error: "show_not_found" });
    return res.status(201).json({ event_page: eventPageShape(page, await selectEventPageMedia(page)) });
  } catch (err) {
    logRequestError(req, err, "Generating show event page failed");
    return res.status(500).json({ error: "server_error" });
  }
}

async function saveShowEventPageFromPayload(showId, payload) {
  const title = cleanText(payload?.title, 180);
  const eventType = cleanText(payload?.event_type, 90);
  const city = cleanText(payload?.city, 90);
  const slugSource = cleanSlug(payload?.slug || `${title} ${city}`);
  const mediaUploadIds = cleanUuidArray(payload?.media_upload_ids);

  if (!title || !eventType || !city || !slugSource) {
    return { error: "missing_required_event_page_fields", status: 400 };
  }

  const showExists = await selectShowExists(showId);
  if (!showExists) return { error: "show_not_found", status: 404 };

  const validMediaResult = await pool.query(
    `
      select id
      from media_uploads
      where show_id = $1
        and id = any($2::uuid[])
        and coalesce(mime_type, '') like 'image/%'
    `,
    [showId, mediaUploadIds]
  );
  const validMediaIds = mediaUploadIds.filter((id) => validMediaResult.rows.some((row) => row.id === id));
  const slug = await uniqueSlug(slugSource, showId);
  const isPublished = Boolean(payload?.is_published);

  const result = await pool.query(
    `
      insert into event_pages (
        show_id, slug, title, event_type, city, state, venue_name,
        services_provided, equipment_used, summary, quote_cta, media_upload_ids,
        is_published, published_at
      )
      values ($1, $2, $3, $4, $5, $6, $7, $8::text[], $9, $10, $11, $12::uuid[], $13, case when $13 then now() else null end)
      on conflict (show_id) do update set
        slug = excluded.slug,
        title = excluded.title,
        event_type = excluded.event_type,
        city = excluded.city,
        state = excluded.state,
        venue_name = excluded.venue_name,
        services_provided = excluded.services_provided,
        equipment_used = excluded.equipment_used,
        summary = excluded.summary,
        quote_cta = excluded.quote_cta,
        media_upload_ids = excluded.media_upload_ids,
        is_published = excluded.is_published,
        published_at = case
          when excluded.is_published and event_pages.published_at is null then now()
          when excluded.is_published then event_pages.published_at
          else null
        end,
        updated_at = now()
      returning *
    `,
    [
      showId,
      slug,
      title,
      eventType,
      city,
      cleanText(payload?.state, 20) || null,
      cleanText(payload?.venue_name, 180) || null,
      cleanTextArray(payload?.services_provided),
      cleanLongText(payload?.equipment_used, 900) || null,
      cleanLongText(payload?.summary) || null,
      cleanText(payload?.quote_cta, 160) || "Request a quote for your event",
      validMediaIds,
      isPublished,
    ]
  );
  const page = result.rows[0];
  return { eventPage: eventPageShape(page, await selectEventPageMedia(page)) };
}

export async function finalizeShowEventPage(req, res) {
  const showId = String(req.params.id || "");
  if (!uuidPattern.test(showId)) return res.status(400).json({ error: "invalid_show_id" });

  try {
    const clientLabel = await selectPublicClientLabelForShow(showId);
    const polishedPayload = await polishEventPageCopy({
      ...req.body,
      client_label: clientLabel,
      is_published: false,
    });
    if (!polishedPayload) {
      return res.status(502).json({ error: "llm_finalize_failed" });
    }
    if (
      !polishedPayload.title
      || !polishedPayload.event_type
      || !polishedPayload.city
      || polishedPayload.services_provided.length === 0
      || !polishedPayload.summary
      || !polishedPayload.quote_cta
    ) {
      return res.status(502).json({ error: "llm_finalize_incomplete" });
    }
    const result = await saveShowEventPageFromPayload(showId, {
      ...req.body,
      ...polishedPayload,
      slug: req.body?.slug,
      media_upload_ids: req.body?.media_upload_ids,
      is_published: false,
    });
    if (result.error) return res.status(result.status || 400).json({ error: result.error });
    return res.json({ event_page: result.eventPage });
  } catch (err) {
    logRequestError(req, err, "Finalizing show event page failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function updateShowEventPage(req, res) {
  const showId = String(req.params.id || "");
  if (!uuidPattern.test(showId)) return res.status(400).json({ error: "invalid_show_id" });

  try {
    const result = await saveShowEventPageFromPayload(showId, req.body);
    if (result.error) return res.status(result.status || 400).json({ error: result.error });
    return res.json({ event_page: result.eventPage });
  } catch (err) {
    logRequestError(req, err, "Updating show event page failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function deleteShowEventPage(req, res) {
  const showId = String(req.params.id || "");
  if (!uuidPattern.test(showId)) return res.status(400).json({ error: "invalid_show_id" });

  try {
    const result = await pool.query(
      `delete from event_pages where show_id = $1 returning id, slug, title`,
      [showId]
    );

    return res.json({
      deleted: result.rows[0] ?? null,
    });
  } catch (err) {
    logRequestError(req, err, "Deleting show event page failed");
    return res.status(500).json({ error: "server_error" });
  }
}
