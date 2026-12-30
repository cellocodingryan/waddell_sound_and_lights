import { sendChatCompletion } from "../llm/chatCompletion.js";
import { buildConfiguredPromptMessages } from "../settings/promptSettings.js";
import path from "path";
import fsp from "fs/promises";
import { fileURLToPath } from "url";
import { pool } from "../db/pool.js";
import { createLlmJob, selectLatestLlmJob, selectLlmJob } from "../llm/llmJobs.js";
import { requestJsonCompletion } from "../llm/completion.js";
import { getLlmModelForWorkflow } from "../settings/llmSettings.js";
import { logRequestError } from "../utils/logging.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const defaultUploadRoot = process.env.NODE_ENV === "production"
  ? path.join(__dirname, "..", "..", "..", "ops", "uploads", "media")
  : path.join(__dirname, "..", "uploads", "media");
const uploadRoot = process.env.MEDIA_UPLOAD_DIR || defaultUploadRoot;
const localLlmBaseUrl = process.env.LOCAL_LLM_BASE_URL || "http://localhost:8080";
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function eventPagesLlmModel() {
  return getLlmModelForWorkflow("event_pages");
}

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

function pagePublicUrl(slug) {
  const baseUrl = (process.env.PUBLIC_SITE_URL || "https://waddellsoundandlights.com").replace(/\/$/, "");
  return `${baseUrl}/events/${cleanSlug(slug)}`;
}

function socialPostHashtags(page) {
  const services = cleanTextArray(page?.services_provided, 4)
    .map((service) => service.replace(/[^a-z0-9]/gi, ""))
    .filter(Boolean);
  const city = cleanText(page?.city, 90).replace(/[^a-z0-9]/gi, "");
  return [
    "WaddellSoundAndLights",
    "EventProduction",
    ...services,
    city && `${city}Events`,
    "LiveSound",
    "EventLighting",
  ].filter(Boolean).slice(0, 8);
}

function buildSocialPostsFromPayload(page) {
  const title = cleanText(page?.title, 180) || "Recent Event Production";
  const eventType = cleanText(page?.event_type, 90);
  const cityState = [cleanText(page?.city, 90), cleanText(page?.state, 20)].filter(Boolean).join(", ");
  const venueLocation = [cleanText(page?.venue_name, 180), cityState].filter(Boolean).join(" in ");
  const services = cleanTextArray(page?.services_provided);
  const serviceText = services.length ? services.join(", ") : "event production";
  const summary = cleanLongText(page?.summary, 900) || `I provided ${serviceText.toLowerCase()} for ${eventType || "this event"}${venueLocation ? ` at ${venueLocation}` : ""}.`;
  const quoteCta = cleanText(page?.quote_cta, 160) || "Request a quote for your event";
  const url = page?.slug ? pagePublicUrl(page.slug) : "";
  const photoIds = cleanUuidArray(page?.media_upload_ids);
  const hashtags = socialPostHashtags({ ...page, services_provided: services });
  const hashtagText = hashtags.map((tag) => `#${tag}`).join(" ");
  const locationLine = venueLocation || cityState;
  const titleLine = `${title}${locationLine ? ` | ${locationLine}` : ""}`;
  const shortSummary = summary.length > 320 ? `${summary.slice(0, 317).trim()}...` : summary;

  return [
    {
      platform: "Instagram",
      post_type: "Feed caption",
      text: [titleLine, "", shortSummary, "", quoteCta, url, "", hashtagText].filter((line) => line !== "").join("\n"),
      photo_ids: photoIds,
      notes: "Use the selected event page photos. Put the strongest wide photo first.",
    },
    {
      platform: "Facebook",
      post_type: "Page post",
      text: [titleLine, "", summary, "", `${quoteCta}: ${url}`].filter(Boolean).join("\n"),
      photo_ids: photoIds,
      notes: "Upload the selected photos as a carousel or album.",
    },
    {
      platform: "Nextdoor",
      post_type: "Local update",
      text: [
        `Recent local event support${cityState ? ` in ${cityState}` : ""}`,
        "",
        `${summary} If you are planning a wedding, corporate event, community event, or live show nearby, I can help with ${serviceText.toLowerCase()}.`,
        "",
        `${quoteCta}: ${url}`,
      ].filter(Boolean).join("\n"),
      photo_ids: photoIds,
      notes: "Keep this local and neighborly; use fewer photos if the post feels crowded.",
    },
    {
      platform: "LinkedIn",
      post_type: "Company update",
      text: [
        `Recent production work: ${title}`,
        "",
        summary,
        "",
        services.length ? `Services: ${serviceText}` : "",
        locationLine ? `Location: ${locationLine}` : "",
        "",
        url,
      ].filter(Boolean).join("\n"),
      photo_ids: photoIds,
      notes: "Best for corporate, venue, production-partner, and polished portfolio posts.",
    },
    {
      platform: "Google Business Profile",
      post_type: "Update",
      text: [
        `${title}${cityState ? ` in ${cityState}` : ""}`,
        "",
        shortSummary,
        "",
        quoteCta,
        url,
      ].filter(Boolean).join("\n"),
      photo_ids: photoIds,
      notes: "Use one clear hero photo plus a few supporting images.",
    },
    {
      platform: "Threads",
      post_type: "Short post",
      text: [`Recent event production work: ${title}.`, shortSummary, url, hashtagText].filter(Boolean).join("\n\n"),
      photo_ids: photoIds,
      notes: "Keep it quick and visual.",
    },
  ];
}

function cleanSocialPosts(value, page = {}) {
  const pagePhotoIds = cleanUuidArray(page?.media_upload_ids);
  const posts = Array.isArray(value) ? value : [];
  const cleaned = posts.map((post) => ({
    id: uuidPattern.test(String(post?.id ?? "")) ? String(post.id) : undefined,
    platform: cleanText(post?.platform, 80),
    post_type: cleanText(post?.post_type, 80),
    text: cleanLongText(post?.text, 2200),
    photo_ids: cleanUuidArray(post?.photo_ids).length ? cleanUuidArray(post.photo_ids) : pagePhotoIds,
    notes: cleanText(post?.notes, 240),
  })).filter((post) => post.platform).slice(0, 12);
  return cleaned;
}

function socialPostsPagePayload(page) {
  return {
    slug: page?.slug,
    title: page?.title,
    event_type: page?.event_type,
    city: page?.city,
    state: page?.state,
    venue_name: page?.venue_name,
    services_provided: page?.services_provided || [],
    equipment_used: page?.equipment_used,
    summary: page?.summary,
    quote_cta: page?.quote_cta,
    media_upload_ids: page?.media_upload_ids || [],
  };
}

function cleanSocialPostDrafts(value) {
  if (!Array.isArray(value)) return [];
  return value.map((post) => ({
    platform: cleanText(post?.platform, 80),
    post_type: cleanText(post?.post_type, 80),
    text: cleanLongText(post?.text || post?.body, 2200),
    notes: cleanText(post?.notes, 240),
  })).filter((post) => post.platform && post.text).slice(0, 12);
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

function cleanEquipmentProvidedText(value = "") {
  const text = cleanLongText(value, 900);
  if (!text) return "";

  const laborPattern = /\b(a1|a2|l1|l2|stage\s*hand|stagehand|labor|operator|tech|technician|support|setup|strike|load\s*in|load\s*out|foh|front.of.house)\b/i;
  const gearLines = text
    .split(/\n+/)
    .map((line) => cleanText(line, 240))
    .filter(Boolean)
    .filter((line) => !laborPattern.test(line));

  if (gearLines.length === 0) return "";
  return cleanLongText(gearLines.join("\n"), 900);
}

function inferLaborOnlyServices(text = "") {
  const lower = text.toLowerCase();
  const services = [];
  if (/\bstage\s*hand\b|\bstagehand\b|stage labor|deck hand|hands?\b/.test(lower)) services.push("Production Support");
  if (/\b(a1|foh|front.of.house|audio engineer)\b/.test(lower)) services.push("A1 Labor");
  if (/\b(a2|stage audio|patch|rf)\b/.test(lower)) services.push("A2 Labor");
  if (/\b(audio tech|sound tech|live sound|sound|audio)\b/.test(lower) && services.length === 0) services.push("Audio Labor");
  if (/\b(l1|lighting operator|lighting tech|lighting|lights)\b/.test(lower)) services.push("Lighting Labor");
  if (/\b(video|projection|led wall|screen)\b/.test(lower)) services.push("Video Labor");
  if (services.length === 0) services.push("Production Support");
  return services;
}

function recognizedLaborTitle(value = "") {
  const lower = cleanText(value, 120).toLowerCase();
  if (!lower) return true;
  return /\bstage\s*hand\b|\bstagehand\b|stage labor|deck hand|hands?\b|\b(a1|foh|front.of.house|audio engineer)\b|\b(a2|stage audio|patch|rf)\b|audio tech|sound tech|live sound|sound|audio|\b(l1|lighting operator|lighting tech|lighting|lights)\b|video|projection|led wall|screen|operator|setup|load|strike|prep|support|tech|technician/.test(lower);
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
  if (/\ba1\b|front.of.house/.test(text)) return "handled A1 audio labor, serving as the primary audio operator";
  if (/\ba2\b|stage audio/.test(text)) return "handled A2 audio support, assisting with stage audio needs";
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

const ROLE_INTERPRETATIONS = [
  {
    key: "A1",
    pattern: /\ba1\b|front.of.house|\bfoh\b/,
    note: "AI role interpretation: A1 means primary/front-of-house audio operator.",
  },
  {
    key: "A2",
    pattern: /\ba2\b|stage audio|patch|rf\b/,
    note: "AI role interpretation: A2 means stage audio support, usually helping with mics, patching, RF, stage lines, or monitor support.",
  },
  {
    key: "L1",
    pattern: /\bl1\b|lighting operator|lighting designer/,
    note: "AI role interpretation: L1 means lead lighting operator or lighting designer.",
  },
  {
    key: "L2",
    pattern: /\bl2\b|lighting assistant|lighting support/,
    note: "AI role interpretation: L2 means lighting support or assistant lighting labor.",
  },
];

function roleInterpretationNotesFromText(text = "") {
  const lower = cleanLongText(text, 5000).toLowerCase();
  if (!lower) return "";
  return ROLE_INTERPRETATIONS
    .filter((role) => role.pattern.test(lower))
    .map((role) => role.note)
    .join("\n");
}

function roleInterpretationNotesFromContext(context, extraText = "") {
  const text = [
    extraText,
    context.show?.title,
    context.parameters?.requested_service,
    context.parameters?.requested_package,
    context.parameters?.notes,
    ...(context.all_parameters || []).map((parameter) => `${parameter.label || parameter.key}: ${parameter.value}`),
    ...(context.schedule_items || []).map((item) => `${item.item_type || ""} ${item.labor_title || ""} ${item.notes || ""}`),
    ...(context.notes || []),
  ].filter(Boolean).join(" ");
  return roleInterpretationNotesFromText(text);
}

function mergeWritingNotes(...values) {
  const lines = values
    .flatMap((value) => cleanLongText(value, 1000).split(/\n+/))
    .map((line) => cleanText(line, 260))
    .filter(Boolean);
  const uniqueLines = lines.filter((line, index, array) => (
    array.findIndex((item) => item.toLowerCase() === line.toLowerCase()) === index
  ));
  return cleanLongText(uniqueLines.join("\n"), 1000);
}

function buildPageSummary({ services, eventType, venue, location, equipmentUsed, clientLabel }) {
  const serviceText = services.length ? services.join(" and ").toLowerCase() : "production support";
  const actionPhrase = serviceActionPhrase(services);
  const clientText = publicClientLabel(clientLabel);
  const eventText = eventType ? `this ${eventType.toLowerCase()}` : "this event";
  const placeText = venue
    ? ` at ${venue}${location ? ` in ${location}` : ""}`
    : location
      ? ` in ${location}`
      : "";
  const equipmentText = equipmentUsed ? " with the equipment provided noted below" : "";
  if (actionPhrase) {
    if (clientText && isLaborOnlyServiceSet(services, equipmentUsed)) {
      return `I did this work for ${clientText}${placeText}, handling ${serviceText}.`;
    }
    return `I ${actionPhrase}${clientText ? ` for ${clientText}` : ` for ${eventText}`}${placeText}${equipmentText}.`;
  }
  return `I helped support ${clientText || eventText} with their production${placeText}${equipmentText}.`;
}

function buildProductionDetails({ services, eventType, venue, location, equipmentUsed, summary, clientLabel }) {
  const equipmentText = cleanLongText(equipmentUsed, 900);
  if (equipmentText) {
    const isDetailedDescription = /[.!?]\s*$/.test(equipmentText) || equipmentText.length > 180;
    if (isDetailedDescription) return sentenceCase(equipmentText);

    const equipmentItems = equipmentText.split(",").map((item) => cleanText(item, 120)).filter(Boolean);
    const roleText = services.length ? ` for ${services.join(" and ").toLowerCase()}` : "";
    if (equipmentItems.length <= 2) return `I provided ${equipmentItems.join(" and ")}${roleText}, with setup and operation matched to the needs of the event.`;
    return `I provided ${equipmentItems.join(", ")}${roleText}, with setup and operation matched to the needs of the event.`;
  }

  const serviceText = services.length ? services.join(" and ").toLowerCase() : "production support";
  const actionPhrase = serviceActionPhrase(services);
  const clientText = publicClientLabel(clientLabel);
  const eventText = eventType ? `this ${eventType.toLowerCase()}` : "this event";
  const placeText = venue
    ? ` at ${venue}${location ? ` in ${location}` : ""}`
    : location
      ? ` in ${location}`
      : "";

  if (actionPhrase) {
    return `I ${actionPhrase}${clientText ? ` for ${clientText}` : ` for ${eventText}`}${placeText}, focusing on clear communication, organized onsite support, and a role that fit the actual production needs.`;
  }

  if (clientText) {
    return `I focused on dependable ${serviceText} for ${clientText}${placeText}, keeping the production support clear, organized, and matched to the needs of the event.`;
  }

  return `I focused on dependable ${serviceText} for ${eventText}${placeText}, keeping the production support clear, organized, and matched to the needs of the event.`;
}

function fallbackPolishEventPage(payload, options = {}) {
  let services = normalizeServices(payload.services_provided);
  const city = normalizeCity(payload.city);
  const state = normalizeState(payload.state);
  const location = [city, state].filter(Boolean).join(", ");
  const eventType = titleCase(payload.event_type, 90);
  const title = conciseEventPageTitle(payload.title, eventType, city);
  const venue = normalizeVenue(payload.venue_name);
  const equipmentSource = cleanLongText(payload.equipment_used, 900);
  if (services.length === 0) services = equipmentSource ? ["Event Production"] : ["Production Support"];

  const draftSummary = cleanLongText(payload.summary, 1200);
  const summary = draftSummary || buildPageSummary({
    services,
    eventType,
    venue,
    location,
    equipmentUsed: equipmentSource,
    clientLabel: payload.client_label,
  });
  const equipmentUsed = options.equipmentMode === "provided"
    ? cleanEquipmentProvidedText(equipmentSource)
    : buildProductionDetails({
      services,
      eventType,
      venue,
      location,
      equipmentUsed: equipmentSource,
      summary,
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
    quote_cta: cleanText(payload.quote_cta, 160) || `Request a quote for your ${eventType ? eventType.toLowerCase() : "event"}`,
  };
}

function conciseEventPageTitle(value, eventType = "", city = "") {
  const title = titleCase(value, 72);
  if (title) return title.split(/\s+/).slice(0, 8).join(" ");
  if (eventType) return city ? `${eventType} in ${city}` : eventType;
  return "Event Production";
}

function buildSeedPayloadFromContext(context) {
  const show = context.show;
  const city = show.city || "";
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
    ...(context.schedule_items || []).map((item) => `${item.item_type || ""} ${item.labor_title || ""} ${item.notes || ""}`),
    ...(context.notes || []),
  ].filter(Boolean).join(" ");
  const eventType = inferEventType(contextText);
  const services = hasRentalEquipment(context.equipment)
    ? inferServices(context.equipment, contextText)
    : inferLaborOnlyServices(contextText);

  return fallbackPolishEventPage({
    title: show.title || (eventType ? (city ? `${eventType} in ${city}` : eventType) : "Event Production"),
    event_type: eventType,
    city,
    state: show.state || "",
    venue_name: show.venue_name || "",
    services_provided: services,
    equipment_used: describeEquipment(context.equipment),
    summary: "",
    client_label: clientLabel,
    quote_cta: `Request a quote for your ${eventType ? eventType.toLowerCase() : "event"}`,
    ai_writing_notes: draftWritingNotesFromContext(context),
  }, { equipmentMode: "provided" });
}

async function draftEventPageFromContext(context) {
  const fallback = buildSeedPayloadFromContext(context);
  const equipmentProvided = describeEquipment(context.equipment);

  try {
    const llmRes = await sendChatCompletion({
      baseUrl: localLlmBaseUrl,
      workflow: "eventPageDraft",
      model: await eventPagesLlmModel(),
      temperature: 0.3,
      max_tokens: 850,
      messages: await buildConfiguredPromptMessages("eventPageDraft", {
        show_context: context,
      }),
    });

    const llmData = await llmRes.json().catch(() => ({}));
    if (!llmRes.ok) return fallback;
    const parsed = extractJsonObject(llmData.choices?.[0]?.message?.content);
    if (!parsed) return fallback;
    const polished = fallbackPolishEventPage({ ...parsed, client_label: fallback.client_label }, { equipmentMode: "provided" });
    const roleInterpretations = roleInterpretationNotesFromContext(context, [
      ...(polished.services_provided || []),
      polished.summary,
      polished.equipment_used,
    ].filter(Boolean).join(" "));
    return {
      ...polished,
      equipment_used: cleanEquipmentProvidedText(polished.equipment_used || equipmentProvided || fallback.equipment_used),
      ai_writing_notes: mergeWritingNotes(parsed.ai_writing_notes, roleInterpretations, fallback.ai_writing_notes),
    };
  } catch {
    return fallback;
  }
}

async function draftSocialPostsWithAi({ page }) {
  const fallbackPosts = buildSocialPostsFromPayload(page);
  const template = {
    social_posts: fallbackPosts.map((post) => ({
      platform: post.platform,
      post_type: post.post_type,
      text: "",
      notes: "",
    })),
  };

  try {
    const llmRes = await sendChatCompletion({
      baseUrl: localLlmBaseUrl,
      workflow: "socialPostsDraft",
      model: await eventPagesLlmModel(),
      temperature: 0.4,
      max_tokens: 1800,
      messages: await buildConfiguredPromptMessages("socialPostsDraft", {
        output_schema: template,
        event_page: {
          title: cleanText(page?.title, 180),
          event_type: cleanText(page?.event_type, 90),
          city: cleanText(page?.city, 90),
          state: cleanText(page?.state, 20),
          venue_name: cleanText(page?.venue_name, 180),
          services_provided: cleanTextArray(page?.services_provided),
          equipment_used: cleanLongText(page?.equipment_used, 900),
          summary: cleanLongText(page?.summary, 1200),
          quote_cta: cleanText(page?.quote_cta, 160),
          url: page?.slug ? pagePublicUrl(page.slug) : "",
        },
        ai_instructions: cleanLongText(page?.llm_instructions, 4000) || "(none)",
      }),
    });

    const llmData = await llmRes.json().catch(() => ({}));
    if (!llmRes.ok) return fallbackPosts;
    const parsed = extractJsonObject(llmData.choices?.[0]?.message?.content);
    const posts = cleanSocialPostDrafts(parsed?.social_posts);
    if (posts.length === 0) return fallbackPosts;
    const postsByPlatform = new Map(posts.map((post) => [post.platform.toLowerCase(), post]));
    return fallbackPosts.map((fallbackPost, index) => {
      const aiPost = postsByPlatform.get(fallbackPost.platform.toLowerCase()) || posts[index];
      return {
        ...fallbackPost,
        text: aiPost?.text || fallbackPost.text,
        notes: aiPost?.notes || fallbackPost.notes,
        photo_ids: cleanUuidArray(page?.media_upload_ids),
      };
    });
  } catch {
    return fallbackPosts;
  }
}

async function polishEventPageCopy(payload) {
  const model = await eventPagesLlmModel();
  const parsed = await requestJsonCompletion({
    baseUrl: localLlmBaseUrl,
    model,
    stage: "Event page refinement",
    workflow: "eventPageRefinement",
    temperature: 0.35,
    max_tokens: 850,
    messages: await buildConfiguredPromptMessages("eventPageRefinement", {
      draft_fields: {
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
      },
      ai_instructions: cleanLongText(payload.llm_instructions, 4000) || "(none)",
    }),
  });

  const polished = fallbackPolishEventPage({
    ...payload,
    ...parsed,
    client_label: payload.client_label,
  });

  return {
    title: cleanText(polished.title, 180),
    event_type: cleanText(polished.event_type, 90),
    city: cleanText(polished.city, 90),
    state: cleanText(polished.state, 20),
    venue_name: cleanText(polished.venue_name, 180),
    services_provided: cleanTextArray(polished.services_provided),
    equipment_used: cleanLongText(polished.equipment_used, 900),
    summary: cleanLongText(polished.summary),
    quote_cta: cleanText(polished.quote_cta, 160),
  };
}

async function reviseSocialPostCopy({ page, post, revisionInstructions }) {
  const model = await eventPagesLlmModel();
  const parsed = await requestJsonCompletion({
    baseUrl: localLlmBaseUrl,
    model,
    stage: "Social post revision",
    workflow: "socialPostRevision",
    temperature: 0.35,
    max_tokens: 650,
    messages: await buildConfiguredPromptMessages("socialPostRevision", {
      event_page: {
        title: cleanText(page?.title, 180),
        event_type: cleanText(page?.event_type, 90),
        city: cleanText(page?.city, 90),
        state: cleanText(page?.state, 20),
        venue_name: cleanText(page?.venue_name, 180),
        services_provided: cleanTextArray(page?.services_provided),
        equipment_used: cleanLongText(page?.equipment_used, 900),
        summary: cleanLongText(page?.summary, 1200),
        quote_cta: cleanText(page?.quote_cta, 160),
        url: page?.slug ? pagePublicUrl(page.slug) : "",
      },
      social_post: {
        platform: cleanText(post?.platform, 80),
        post_type: cleanText(post?.post_type, 80),
        text: cleanLongText(post?.text, 2200),
      },
      revision_instructions: cleanLongText(revisionInstructions, 800),
    }),
  });

  const text = cleanLongText(parsed.text, 2200);
  if (!text) throw new Error(`Social post revision (model: ${model}): The model response is missing the required post text. Please retry.`);
  return text;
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

function eventPageShape(row, media = [], socialPosts = null) {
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
    social_posts: socialPosts ?? [],
    ai_writing_notes: cleanLongText(row.ai_writing_notes, 1000),
    show_importance: row.show_importance || "setup_support",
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
  return "";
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
    .map((item) => {
      const name = item.package_name || item.equipment_name;
      if (!name) return "";
      const quantity = Number(item.quantity) || 1;
      return quantity > 1 ? `${quantity} x ${name}` : name;
    })
    .filter(Boolean)
    .slice(0, 8);

  if (names.length === 0) return "";
  return names.join(", ");
}

function draftWritingNotesFromContext(context) {
  const show = context.show || {};
  const services = [
    context.parameters?.requested_service,
    context.parameters?.requested_package,
    ...(context.all_parameters || [])
      .filter((parameter) => !/^notes$/i.test(parameter.key || ""))
      .map((parameter) => parameter.value),
  ].filter(Boolean).slice(0, 8).join("; ");
  const scheduleNotes = (context.schedule_items || [])
    .map((item) => [item.item_type, item.labor_title, item.notes].filter(Boolean).join(": "))
    .filter(Boolean)
    .slice(0, 4)
    .join("; ");
  const unknownLaborTitles = (context.schedule_items || [])
    .map((item) => cleanText(item.labor_title, 120))
    .filter((title) => title && !recognizedLaborTitle(title))
    .filter((title, index, array) => array.findIndex((item) => item.toLowerCase() === title.toLowerCase()) === index)
    .slice(0, 4)
    .join("; ");
  const notes = [
    context.parameters?.notes,
    ...(context.notes || []),
  ].filter(Boolean).slice(0, 4).join("; ");
  return cleanLongText([
    show.title ? `Draft based on show title: ${show.title}.` : "",
    show.venue_name ? `Attached venue: ${show.venue_name}${show.city ? ` in ${show.city}${show.state ? `, ${show.state}` : ""}` : ""}.` : "",
    services ? `Service clues: ${services}.` : "",
    scheduleNotes ? `Schedule/role clues: ${scheduleNotes}.` : "",
    roleInterpretationNotesFromContext(context),
    unknownLaborTitles ? `AI should make a best public-safe guess for these unfamiliar labor title(s), then I can edit it if needed: ${unknownLaborTitles}.` : "",
    notes ? `Notes to consider: ${notes}.` : "",
  ].filter(Boolean).join("\n"), 1000);
}

async function selectEventPageBySlug(slug, { publishedOnly = true } = {}) {
  const result = await pool.query(
    `
      select ep.*, s.show_importance
      from event_pages ep
      left join shows s on s.id = ep.show_id
      where ep.slug = $1
        and ($2::boolean = false or ep.is_published = true)
        and ($2::boolean = false or s.deleted_at is null)
      limit 1
    `,
    [slug, publishedOnly]
  );
  return result.rows[0] ?? null;
}

async function selectEventPageMedia(page, { publicOnly = true } = {}) {
  if (!page?.media_upload_ids?.length) return [];

  const result = await pool.query(
    `
      select
        coalesce(compressed.id, source.id) as id,
        coalesce(compressed.filename, source.filename) as filename,
        coalesce(compressed.original_filename, source.original_filename) as original_filename,
        coalesce(compressed.mime_type, source.mime_type) as mime_type,
        coalesce(compressed.taken_at, source.taken_at) as taken_at,
        coalesce(compressed.uploaded_at, source.uploaded_at) as uploaded_at
      from unnest($2::uuid[]) with ordinality as requested(id, sort_order)
      join media_uploads source
        on source.show_id = $1
        and source.id = requested.id
        and (coalesce(source.mime_type, '') like 'image/%' or coalesce(source.mime_type, '') like 'video/%')
      left join media_uploads compressed
        on compressed.show_id = $1
        and (coalesce(compressed.mime_type, '') like 'image/%' or coalesce(compressed.mime_type, '') like 'video/%')
        and compressed.compressed_from_media_upload_id = source.id
        and ($3::boolean = false or compressed.is_public_approved = true)
      where ($3::boolean = false or coalesce(compressed.is_public_approved, source.is_public_approved) = true)
      order by requested.sort_order
    `,
    [page.show_id, page.media_upload_ids, publicOnly]
  );
  const seen = new Set();
  return result.rows
    .filter((row) => {
      if (seen.has(row.id)) return false;
      seen.add(row.id);
      return true;
    })
    .map((row) => mediaShape(row, page.slug));
}

async function selectCompressedEventPageMediaIds(showId, mediaUploadIds) {
  const requestedIds = cleanUuidArray(mediaUploadIds);
  if (requestedIds.length === 0) return [];

  const result = await pool.query(
    `
      select
        requested.id as requested_id,
        coalesce(compressed.id, source.id) as compressed_id,
        requested.sort_order
      from unnest($2::uuid[]) with ordinality as requested(id, sort_order)
      join media_uploads source
        on source.show_id = $1
        and source.id = requested.id
        and (coalesce(source.mime_type, '') like 'image/%' or coalesce(source.mime_type, '') like 'video/%')
      left join media_uploads compressed
        on compressed.show_id = $1
        and (coalesce(compressed.mime_type, '') like 'image/%' or coalesce(compressed.mime_type, '') like 'video/%')
        and compressed.compressed_from_media_upload_id = source.id
      order by requested.sort_order
    `,
    [showId, requestedIds]
  );

  return Array.from(new Set(result.rows.map((row) => row.compressed_id))).slice(0, 10);
}

async function selectEventPageSocialPosts(page) {
  if (!page?.id) return [];

  const result = await pool.query(
    `
      select
        esp.id,
        esp.platform,
        esp.post_type,
        esp.body,
        esp.notes,
        esp.sort_order,
        coalesce(
          array_remove(array_agg(espm.media_upload_id order by espm.sort_order), null),
          '{}'::uuid[]
        ) as photo_ids
      from event_page_social_posts esp
      left join event_page_social_post_media espm on espm.social_post_id = esp.id
      where esp.event_page_id = $1
      group by esp.id
      order by esp.sort_order, esp.created_at
    `,
    [page.id]
  );

  const posts = result.rows.map((row) => ({
    id: row.id,
    platform: cleanText(row.platform, 80),
    post_type: cleanText(row.post_type, 80),
    text: cleanLongText(row.body, 2200),
    photo_ids: cleanUuidArray(row.photo_ids),
    notes: cleanText(row.notes, 240),
  })).filter((post) => post.platform);

  return posts;
}

async function eventPageShapeWithRelations(page) {
  const media = await selectEventPageMedia(page, { publicOnly: false });
  return {
    ...eventPageShape(
      { ...page, media_upload_ids: media.map((item) => item.id) },
      media,
      await selectEventPageSocialPosts({ ...page, media_upload_ids: media.map((item) => item.id) })
    ),
    llm_instructions: cleanLongText(page.llm_instructions, 4000),
  };
}

async function replaceEventPageSocialPosts(page, posts) {
  if (!page?.id) return;
  const cleanedPosts = cleanSocialPosts(posts, socialPostsPagePayload(page));
  const approvedSocialMediaResult = await pool.query(
    `select id from media_uploads where show_id = $1 and is_social_approved = true`,
    [page.show_id]
  );
  const approvedSocialMediaIds = new Set(approvedSocialMediaResult.rows.map((row) => row.id));
  const client = await pool.connect();

  try {
    await client.query("begin");
    await client.query(`delete from event_page_social_posts where event_page_id = $1`, [page.id]);

    for (const [postIndex, post] of cleanedPosts.entries()) {
      const postResult = await client.query(
        `
          insert into event_page_social_posts (id, event_page_id, platform, post_type, body, notes, sort_order)
          values (coalesce($1::uuid, gen_random_uuid()), $2, $3, $4, $5, $6, $7)
          returning id
        `,
        [
          post.id || null,
          page.id,
          post.platform,
          post.post_type || null,
          post.text,
          post.notes || null,
          postIndex,
        ]
      );
      const postId = postResult.rows[0]?.id;
      if (!postId) continue;

      const photoIds = cleanUuidArray(post.photo_ids).filter((mediaId) => approvedSocialMediaIds.has(mediaId));
      for (const [photoIndex, mediaId] of photoIds.entries()) {
        await client.query(
          `
            insert into event_page_social_post_media (social_post_id, media_upload_id, sort_order)
            values ($1, $2, $3)
            on conflict (social_post_id, media_upload_id) do update set sort_order = excluded.sort_order
          `,
          [postId, mediaId, photoIndex]
        );
      }
    }

    await client.query("commit");
  } catch (err) {
    await client.query("rollback");
    throw err;
  } finally {
    client.release();
  }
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
          v.name as venue_name,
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
          and (coalesce(mime_type, '') like 'image/%' or coalesce(mime_type, '') like 'video/%')
          and is_public_approved = true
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
        select
          ssi.item_type,
          ssi.starts_at,
          ssi.ends_at,
          ssi.notes,
          ssi.sort_order,
          lr.name as labor_title
        from show_schedule_items ssi
        left join labor_rates lr on lr.id = ssi.labor_rate_id
        where ssi.show_id = $1
        order by ssi.sort_order, ssi.starts_at nulls last, ssi.created_at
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
      labor_title: cleanText(item.labor_title, 120),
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
      ai_writing_notes: defaults.ai_writing_notes,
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

async function selectShowEventPageLocation(showId) {
  const result = await pool.query(
    `
      select
        s.id,
        v.name as venue_name,
        v.city,
        v.state
      from shows s
      left join venues v on v.id = s.venue_id
      where s.id = $1 and s.deleted_at is null
      limit 1
    `,
    [showId]
  );
  const row = result.rows[0] ?? null;
  if (!row) return null;

  return {
    city: cleanText(row.city, 90),
    state: cleanText(row.state, 20),
    venue_name: cleanText(row.venue_name, 180),
  };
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

export async function ensureEventPageDraftForShow(showId, options = {}) {
  const regenerate = Boolean(options.regenerate);
  const existingResult = await pool.query(`select * from event_pages where show_id = $1 limit 1`, [showId]);
  const existingPage = existingResult.rows[0] ?? null;
  if (existingPage && !regenerate) return existingPage;

  const seed = await selectShowSeed(showId);
  if (!seed) return null;

  const existingMediaIds = cleanUuidArray(existingPage?.media_upload_ids);
  const existingCompressedMediaIds = await selectCompressedEventPageMediaIds(showId, existingMediaIds);
  const mediaUploadIds = existingCompressedMediaIds.length ? existingCompressedMediaIds : seed.defaults.media_upload_ids;
  const slug = existingPage?.slug || await uniqueSlug(`${seed.defaults.title} ${seed.defaults.city}`, showId);
  const draftPagePayload = { ...seed.defaults, slug, media_upload_ids: mediaUploadIds };
  const result = await pool.query(
    `
      insert into event_pages (
        show_id, slug, title, event_type, city, state, venue_name,
        services_provided, equipment_used, summary, quote_cta, media_upload_ids
      )
      values ($1, $2, $3, $4, $5, $6, $7, $8::text[], $9, $10, $11, $12::uuid[])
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
        updated_at = now()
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
      mediaUploadIds,
    ]
  );
  const page = result.rows[0] ?? existingPage;
  if (page) {
    const socialPosts = await draftSocialPostsWithAi({
      page: socialPostsPagePayload(page),
    });
    await replaceEventPageSocialPosts(page, socialPosts);
  }
  if (page) page.ai_writing_notes = seed.defaults.ai_writing_notes || draftPagePayload.ai_writing_notes || "";
  return page;
}

export async function listPublishedEventPages(req, res) {
  try {
    const result = await pool.query(
      `
        select ep.*, s.show_importance
        from event_pages ep
        left join shows s on s.id = ep.show_id
        where ep.is_published = true
          and s.deleted_at is null
        order by
          case s.show_importance
            when 'a1' then 7
            when 'monitor_tech_a2' then 6
            when 'l1' then 5
            when 'l2' then 4
            when 'v1' then 3
            when 'a2' then 2
            when 'setup_support' then 1
            when 'full_waddell_production' then 5
            when 'featured_production' then 4
            when 'standard_support' then 3
            when 'support_role' then 2
            when 'unimportant_stagehand' then 1
            else 3
          end desc,
          ep.published_at desc nulls last,
          ep.updated_at desc
        limit 200
      `
    );
    const eventPages = await Promise.all(result.rows.map(async (row) => {
      const media = await selectEventPageMedia(row);
      return eventPageShape({ ...row, media_upload_ids: media.map((item) => item.id) }, [], []);
    }));
    return res.json({ event_pages: eventPages });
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
    const media = await selectEventPageMedia(page);
    return res.json({ event_page: eventPageShape({ ...page, media_upload_ids: media.map((item) => item.id) }, media, []) });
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
    const mediaItems = page ? await selectEventPageMedia(page) : [];
    if (!page || !mediaItems.some((media) => media.id === mediaId)) return res.status(404).json({ error: "not_found" });

    const result = await pool.query(
      `
        select id, show_id, filename, original_filename, storage_path, mime_type
        from media_uploads
        where id = $1
          and show_id = $2
          and (coalesce(mime_type, '') like 'image/%' or coalesce(mime_type, '') like 'video/%')
          and is_public_approved = true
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
    return res.json({ event_page: page ? await eventPageShapeWithRelations(page) : null });
  } catch (err) {
    logRequestError(req, err, "Fetching show event page failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function generateShowEventPage(req, res) {
  const showId = String(req.params.id || "");
  if (!uuidPattern.test(showId)) return res.status(400).json({ error: "invalid_show_id" });

  try {
    const job = await createLlmJob({
      jobType: "event_page_generate",
      showId,
      input: { regenerate: true },
      run: async () => {
        const page = await ensureEventPageDraftForShow(showId, { regenerate: true });
        if (!page) throw new Error("show_not_found");
        return { event_page: await eventPageShapeWithRelations(page) };
      },
    });
    return res.status(202).json({ llm_job: job });
  } catch (err) {
    logRequestError(req, err, "Queueing show event page generation job failed");
    return res.status(500).json({ error: "server_error" });
  }
}

async function saveShowEventPageFromPayload(showId, payload) {
  const title = cleanText(payload?.title, 180);
  const eventType = cleanText(payload?.event_type, 90);
  const location = await selectShowEventPageLocation(showId);

  if (!location) return { error: "show_not_found", status: 404 };

  const slugSource = cleanSlug(payload?.slug || `${title} ${location.city}`);

  if (!title || !slugSource) {
    return { error: "missing_required_event_page_fields", status: 400 };
  }

  const validMediaIds = await selectCompressedEventPageMediaIds(showId, payload?.media_upload_ids);
  if (validMediaIds.length > 0) {
    await pool.query(`
      update media_uploads
      set is_public_approved = true
      where show_id = $1
        and (
          id = any($2::uuid[])
          or compressed_from_media_upload_id = any($2::uuid[])
          or id in (
            select compressed_from_media_upload_id
            from media_uploads
            where id = any($2::uuid[])
              and compressed_from_media_upload_id is not null
          )
        )
    `, [showId, validMediaIds]);
  }
  const slug = await uniqueSlug(slugSource, showId);
  const isPublished = Boolean(payload?.is_published);
  const servicesProvided = cleanTextArray(payload?.services_provided);
  const summary = cleanLongText(payload?.summary) || null;
  const quoteCta = cleanText(payload?.quote_cta, 160) || "Request a quote for your event";
  const equipmentUsed = payload?.equipment_used_is_description
    ? buildProductionDetails({
      services: servicesProvided,
      eventType,
      venue: location.venue_name,
      location: [location.city, location.state].filter(Boolean).join(", "),
      equipmentUsed: cleanLongText(payload?.equipment_used, 900),
      summary,
    })
    : cleanEquipmentProvidedText(payload?.equipment_used);
  const pageForSocialPosts = {
    slug,
    title,
    event_type: eventType || null,
    city: location.city,
    state: location.state || null,
    venue_name: location.venue_name || null,
    services_provided: servicesProvided,
    equipment_used: equipmentUsed,
    summary,
    quote_cta: quoteCta,
    media_upload_ids: validMediaIds,
  };
  const socialPosts = Array.isArray(payload?.social_posts)
    ? cleanSocialPosts(payload.social_posts, pageForSocialPosts)
    : null;

  const result = await pool.query(
    `
      insert into event_pages (
        show_id, slug, title, event_type, city, state, venue_name,
        services_provided, equipment_used, summary, quote_cta, media_upload_ids,
        is_published, published_at, llm_instructions
      )
      values ($1, $2, $3, $4, $5, $6, $7, $8::text[], $9, $10, $11, $12::uuid[], $13, case when $13 then now() else null end, coalesce($14, ''))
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
        llm_instructions = case when $14::text is null then event_pages.llm_instructions else excluded.llm_instructions end,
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
      eventType || null,
      location.city,
      location.state || null,
      location.venue_name || null,
      servicesProvided,
      equipmentUsed,
      summary,
      quoteCta,
      validMediaIds,
      isPublished,
      payload?.llm_instructions == null ? null : cleanLongText(payload.llm_instructions, 4000),
    ]
  );
  const page = result.rows[0];
  if (socialPosts !== null) await replaceEventPageSocialPosts(page, socialPosts);
  return { eventPage: await eventPageShapeWithRelations(page) };
}

export async function finalizeShowEventPage(req, res) {
  const showId = String(req.params.id || "");
  if (!uuidPattern.test(showId)) return res.status(400).json({ error: "invalid_show_id" });

  try {
    const activeJob = await selectLatestLlmJob({ showId, jobType: "event_page_finalize" });
    if (activeJob && (activeJob.status === "queued" || activeJob.status === "running")) {
      return res.status(202).json({ llm_job: activeJob });
    }
    const input = {
      ...req.body,
      is_published: false,
    };
    const draft = await saveShowEventPageFromPayload(showId, input);
    if (draft.error) return res.status(draft.status || 400).json({ error: draft.error });
    input.llm_instructions = draft.eventPage.llm_instructions;
    const job = await createLlmJob({
      jobType: "event_page_finalize",
      showId,
      input,
      run: async () => {
        const clientLabel = await selectPublicClientLabelForShow(showId);
        const polishedPayload = await polishEventPageCopy({
          ...input,
          client_label: clientLabel,
          is_published: false,
        });
        const requiredFields = { title: "headline", services_provided: "services provided", equipment_used: "production details", summary: "summary", quote_cta: "quote button text" };
        const missingFields = Object.entries(requiredFields).filter(([key]) => key === "services_provided"
          ? polishedPayload[key].length === 0
          : !polishedPayload[key]).map(([, label]) => label);
        if (missingFields.length) {
          throw new Error(`The refined event page is missing required fields: ${missingFields.join(", ")}. Please retry.`);
        }
        const result = await saveShowEventPageFromPayload(showId, {
          ...input,
          ...polishedPayload,
          slug: input?.slug,
          media_upload_ids: input?.media_upload_ids,
          equipment_used_is_description: true,
          is_published: false,
        });
        if (result.error) throw new Error(result.error);
        const socialPosts = await draftSocialPostsWithAi({ page: result.eventPage });
        const savedPhotoOrders = new Map(result.eventPage.social_posts.map((post) => [post.platform, post.photo_ids]));
        await replaceEventPageSocialPosts(result.eventPage, socialPosts.map((post) => ({
          ...post,
          photo_ids: savedPhotoOrders.get(post.platform) ?? result.eventPage.social_posts[0]?.photo_ids ?? post.photo_ids,
        })));
        return { event_page: await eventPageShapeWithRelations(result.eventPage) };
      },
    });
    return res.status(202).json({ llm_job: job });
  } catch (err) {
    logRequestError(req, err, "Queueing show event page finalize job failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function getShowEventPageLlmJob(req, res) {
  const showId = String(req.params.id || "");
  const jobId = String(req.params.jobId || "");
  if (!uuidPattern.test(showId)) return res.status(400).json({ error: "invalid_show_id" });
  if (!uuidPattern.test(jobId)) return res.status(400).json({ error: "invalid_job_id" });

  try {
    const job = await selectLlmJob(jobId);
    if (!job || job.show_id !== showId) return res.status(404).json({ error: "not_found" });
    return res.json({ llm_job: job });
  } catch (err) {
    logRequestError(req, err, "Fetching event page LLM job failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function getLatestShowEventPageLlmJob(req, res) {
  const showId = String(req.params.id || "");
  if (!uuidPattern.test(showId)) return res.status(400).json({ error: "invalid_show_id" });

  const allowedTypes = new Set(["event_page_generate", "event_page_finalize", "event_page_social_post_revise"]);
  const jobType = cleanText(req.query?.type, 80);
  const targetId = cleanText(req.query?.target_id, 80);
  if (!allowedTypes.has(jobType)) return res.status(400).json({ error: "invalid_job_type" });
  if (targetId && !uuidPattern.test(targetId)) return res.status(400).json({ error: "invalid_target_id" });

  try {
    const job = await selectLatestLlmJob({
      showId,
      jobType,
      targetId: targetId || null,
    });
    return res.json({ llm_job: job });
  } catch (err) {
    logRequestError(req, err, "Fetching latest event page LLM job failed");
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

export async function unpublishShowEventPage(req, res) {
  const showId = String(req.params.id || "");
  if (!uuidPattern.test(showId)) return res.status(400).json({ error: "invalid_show_id" });

  try {
    const result = await pool.query(`
      update event_pages
      set is_published = false, published_at = null, updated_at = now()
      where show_id = $1
      returning id, is_published, published_at
    `, [showId]);
    if (!result.rows[0]) return res.status(404).json({ error: "not_found" });
    return res.json({ event_page: result.rows[0] });
  } catch (err) {
    logRequestError(req, err, "Unpublishing show event page failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function reviseShowEventPageSocialPost(req, res) {
  const showId = String(req.params.id || "");
  const socialPostId = String(req.params.socialPostId || "");
  if (!uuidPattern.test(showId)) return res.status(400).json({ error: "invalid_show_id" });
  if (!uuidPattern.test(socialPostId)) return res.status(400).json({ error: "invalid_social_post_id" });

  const revisionInstructions = cleanLongText(req.body?.revision_instructions, 800);
  if (!revisionInstructions) return res.status(400).json({ error: "missing_revision_instructions" });

  try {
    const result = await pool.query(
      `
        select
          ep.*,
          esp.id as social_post_id,
          esp.platform,
          esp.post_type,
          esp.body,
          esp.notes
        from event_pages ep
        join event_page_social_posts esp on esp.event_page_id = ep.id
        where ep.show_id = $1
          and esp.id = $2
        limit 1
      `,
      [showId, socialPostId]
    );
    const row = result.rows[0] ?? null;
    if (!row) return res.status(404).json({ error: "social_post_not_found" });

    const page = {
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
      is_published: row.is_published,
      published_at: row.published_at,
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
    const post = {
      platform: row.platform,
      post_type: row.post_type,
      text: row.body,
    };

    const job = await createLlmJob({
      jobType: "event_page_social_post_revise",
      showId,
      targetId: socialPostId,
      input: { revision_instructions: revisionInstructions },
      run: async () => {
        const revisedText = await reviseSocialPostCopy({
          page,
          post,
          revisionInstructions,
        });

        await pool.query(
          `
            update event_page_social_posts
            set body = $1,
                updated_at = now()
            where id = $2
          `,
          [revisedText, socialPostId]
        );

        return {
          event_page: await eventPageShapeWithRelations(page),
          social_post: {
            id: socialPostId,
            platform: row.platform,
            post_type: row.post_type,
            text: revisedText,
          },
        };
      },
    });
    return res.status(202).json({ llm_job: job });
  } catch (err) {
    logRequestError(req, err, "Queueing event page social post revision job failed");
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
