import { sendChatCompletion } from "../llm/chatCompletion.js";
import { buildConfiguredPromptMessages } from "../settings/promptSettings.js";
// src/api/quotes.controller.js
import { execFile } from "child_process";
import { readFileSync } from "fs";
import { access, mkdtemp, readFile, rm, writeFile } from "fs/promises";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";
import { promisify } from "util";
import { pool } from "../db/pool.js"; // adjust to your pool export
import { createLlmJob, selectLatestLlmJob, selectLlmJob } from "../llm/llmJobs.js";
import { getLlmModelForWorkflow } from "../settings/llmSettings.js";
import { logRequestError } from "../utils/logging.js";
import { createMessageFromEmail } from "../contact/createMessage.js";
import { assessGarbageSpam } from "../contact/spamFilter.js";
import { sendAdminNotification } from "../email/adminNotifications.js";
import { sendEmail } from "../email/sendEmail.js";
import { getEmailSignature, withEmailSignature } from '../settings/emailSettings.js';
import { syncScheduleItemsToGoogleCalendar } from "../google-calendar/googleCalendar.sync.js";
import { findInventoryStockConflicts, resolveShowInventory } from "../inventory/inventoryMath.js";
import { getDocumentDisplayLines } from "../shows/documentLines.js";
import { normalizeQuoteSchedule } from "./quoteSchedule.js";
import { showLaborRateMaps } from "../labor-rates/showLaborRates.js";
import { contractSigning, signatureDrawingDataUrl } from "../shows/contractSigning.js";
import {
  appliedBonusSelect,
  inheritScheduledBonuses,
  InvalidLaborBonusError,
  normalizeLaborBonuses,
  rateWithAppliedBonuses,
  saveAppliedBonuses,
} from "../labor-rates/appliedLaborBonuses.js";

const execFileAsync = promisify(execFile);
const isEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test((s || "").trim());
const MASTER_USER_ID = process.env.MASTER_USER_ID;
const DOCUMENT_SENDER_NAME = process.env.DOCUMENT_SENDER_NAME || process.env.MAIL_FROM_NAME || "Waddell Sound and Lights";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const signatureImagePath = path.resolve(__dirname, "../../client/dist/images/signature-trimmed.png");
const defaultMediaUploadRoot = process.env.NODE_ENV === "production"
  ? path.join(__dirname, "..", "..", "..", "ops", "uploads", "media")
  : path.join(__dirname, "..", "uploads", "media");
const mediaUploadRoot = process.env.MEDIA_UPLOAD_DIR || defaultMediaUploadRoot;
const allowedService = new Set(["sound", "lighting", "both"]);
const allowedPkg = new Set(["essentials", "lights-sound", "showcase", "custom"]);
const allowedShowStatus = new Set(["QUOTE", "CONFIRMED", "CANCELLED"]);
const allowedShowImportance = new Set([
  "setup_support",
  "a2",
  "v1",
  "l1",
  "l2",
  "a1",
  "monitor_tech_a2",
  "unimportant_stagehand",
  "support_role",
  "standard_support",
  "featured_production",
  "full_waddell_production",
]);
const allowedScheduleItemTypes = new Set(["load in", "load out", "show", "travel day", "prep"]);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const localLlmBaseUrl = process.env.LOCAL_LLM_BASE_URL || "http://localhost:8080";
const llmLogPreviewChars = 800;


async function quoteCreationLlmModel() {
  return getLlmModelForWorkflow("quote_creation");
}

async function eventEditingLlmModel() {
  return getLlmModelForWorkflow("event_editing");
}

export function cleanText(v) {
  if (v == null) return "";
  return String(v).trim();
}

function previewForLog(value, maxLength = llmLogPreviewChars) {
  const text = cleanText(value).replace(/\s+/g, " ");
  if (!text) return "";
  return text.length > maxLength ? `${text.slice(0, maxLength)}...` : text;
}

function requestContextForLog(req) {
  return {
    method: req.method,
    path: req.originalUrl,
    ip: req.ip,
    userId: req.session?.user?.id ?? null,
  };
}

function logLlmParseIssue(req, context, details = {}) {
  const { model = process.env.LOCAL_LLM_MODEL || "Qwen2.5-14B-Instruct-Q4_K_M", ...rest } = details;
  console.error(`[${new Date().toISOString()}] ${context}`, {
    request: requestContextForLog(req),
    llm: {
      baseUrl: localLlmBaseUrl,
      model,
      ...rest,
    },
  });
}

function parseLlmResponseBody(bodyText) {
  return extractJsonObject(bodyText) || {};
}

function normalizePossibleVenues(value) {
  return Array.isArray(value)
    ? value
        .map((venue) => ({
          id: cleanText(venue?.id),
          venue_id: cleanText(venue?.id),
          name: cleanText(venue?.name),
          address_line1: cleanText(venue?.address_line1) || null,
          city: cleanText(venue?.city) || null,
          state: cleanText(venue?.state) || null,
          postal_code: cleanText(venue?.postal_code) || null,
        }))
        .filter((venue) => uuidPattern.test(venue.id) && venue.name)
    : [];
}

function normalizeTimestamp(value) {
  const text = cleanText(value);
  if (!text) return null;

  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString();
}

function textHasExplicitLocalTime(sourceText, timestamp) {
  const source = cleanText(sourceText);
  if (!source || !timestamp) return false;

  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return false;

  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).formatToParts(date);
  const hour = Number(parts.find((part) => part.type === "hour")?.value);
  const minute = parts.find((part) => part.type === "minute")?.value;
  const dayPeriod = parts.find((part) => part.type === "dayPeriod")?.value?.toLowerCase();
  if (!hour || !minute || !dayPeriod) return false;

  const meridiemPattern = dayPeriod.startsWith("a") ? "a\\.?\\s*m\\.?" : "p\\.?\\s*m\\.?";
  const hourPattern = `0?${hour}`;
  const compactHourPattern = hour < 10 ? `0?${hour}` : String(hour);
  const hour24 = dayPeriod.startsWith("p") && hour !== 12
    ? hour + 12
    : dayPeriod.startsWith("a") && hour === 12
      ? 0
      : hour;
  const hour24Pattern = hour24 < 10 ? `0?${hour24}` : String(hour24);
  const candidates = [
    `\\b${hourPattern}:${minute}\\s*${meridiemPattern}\\b`,
    `\\b${compactHourPattern}${minute}\\s*${meridiemPattern}\\b`,
    `\\b${hourPattern}:${minute}\\b`,
    `\\b${hour24Pattern}:${minute}\\b`,
  ];

  if (minute === "00") {
    candidates.push(`\\b${hourPattern}\\s*${meridiemPattern}\\b`);
  }

  return candidates.some((pattern) => new RegExp(pattern, "i").test(source));
}

function localDatePartFromTimestamp(value) {
  const timestamp = normalizeTimestamp(value);
  if (!timestamp) return "";

  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "";

  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;
  return year && month && day ? `${year}-${month}-${day}` : "";
}

function currentLocalYear() {
  const year = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
  }).format(new Date());
  return Number(year) || new Date().getFullYear();
}

function extractExplicitDatePart(sourceText) {
  const text = cleanText(sourceText);
  if (!text) return "";

  const monthNames = {
    jan: 1,
    january: 1,
    feb: 2,
    february: 2,
    mar: 3,
    march: 3,
    apr: 4,
    april: 4,
    may: 5,
    jun: 6,
    june: 6,
    jul: 7,
    july: 7,
    aug: 8,
    august: 8,
    sep: 9,
    sept: 9,
    september: 9,
    oct: 10,
    october: 10,
    nov: 11,
    november: 11,
    dec: 12,
    december: 12,
  };
  const monthPattern = Object.keys(monthNames).join("|");
  const monthDay = text.match(new RegExp(`\\b(${monthPattern})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?\\b`, "i"));
  const numericDate = text.match(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/);

  let month = 0;
  let day = 0;
  let year = 0;

  if (monthDay) {
    month = monthNames[monthDay[1].toLowerCase().replace(".", "")];
    day = Number(monthDay[2]);
    year = Number(monthDay[3] || 0);
  } else if (numericDate) {
    month = Number(numericDate[1]);
    day = Number(numericDate[2]);
    year = Number(numericDate[3] || 0);
    if (year > 0 && year < 100) year += 2000;
  }

  if (!month || !day) return "";
  if (!year) {
    year = currentLocalYear();
    const today = new Date();
    const candidate = new Date(year, month - 1, day, 23, 59, 59);
    if (candidate < today) year += 1;
  }

  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return "";
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function extractExplicitTimeParts(sourceText) {
  const text = cleanText(sourceText);
  if (!text) return null;

  if (/\bnoon\b/i.test(text)) return "12:00";
  if (/\bmidnight\b/i.test(text)) return "00:00";

  const match = text.match(/\b(?:at\s+)?(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(a\.?\s*m\.?|p\.?\s*m\.?)\b/i);
  if (!match) return null;

  let hour = Number(match[1]);
  const minute = match[2] || "00";
  const meridiem = match[3].toLowerCase().startsWith("p") ? "pm" : "am";
  if (meridiem === "pm" && hour !== 12) hour += 12;
  if (meridiem === "am" && hour === 12) hour = 0;

  return `${String(hour).padStart(2, "0")}:${minute}`;
}

function timestampFromLocalDateAndTime(datePart, timePart) {
  if (!datePart || !timePart) return null;

  const date = new Date(`${datePart}T${timePart}:00`);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function normalizeScheduleItems(value) {
  if (value == null) return { items: null };
  if (!Array.isArray(value)) return { error: "invalid_schedule_items" };

  const items = [];

  for (const [index, rawItem] of value.entries()) {
    if (!rawItem || typeof rawItem !== "object" || Array.isArray(rawItem)) {
      return { error: "invalid_schedule_item" };
    }

    const id = cleanText(rawItem.id);
    const itemType = cleanText(rawItem.item_type) || "show";
    const startsAt = normalizeTimestamp(rawItem.starts_at);
    const endsAt = normalizeTimestamp(rawItem.ends_at);
    const laborRateId = cleanText(rawItem.labor_rate_id) || null;
    const laborBonuses = normalizeLaborBonuses(rawItem.labor_bonuses);
    const notes = cleanText(rawItem.notes) || null;

    if (id && !uuidPattern.test(id)) return { error: "invalid_schedule_item_id" };
    if (laborRateId && !uuidPattern.test(laborRateId)) return { error: "invalid_labor_rate_id" };
    if (laborBonuses === undefined) return { error: "invalid_labor_bonus_ids" };
    if (!allowedScheduleItemTypes.has(itemType)) return { error: "invalid_schedule_item_type" };
    if (startsAt === undefined || endsAt === undefined) return { error: "invalid_schedule_item_time" };
    if (startsAt && endsAt && new Date(endsAt) < new Date(startsAt)) {
      return { error: "invalid_schedule_item_range" };
    }

    items.push({
      id: id || null,
      itemType,
      startsAt,
      endsAt,
      laborRateId,
      laborBonuses,
      notes,
      sortOrder: index,
    });
  }

  return { items };
}

function extractJsonObject(text) {
  const cleaned = cleanText(text)
    .replace(/^```(?:json)?/i, "")
    .replace(/```$/i, "")
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {}

  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;

  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

function isDateOnlyText(value) {
  const text = cleanText(value)
    .toLowerCase()
    .replace(/\b(?:st|nd|rd|th)\b/g, "")
    .replace(/[,]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return false;

  const monthNames = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
  const monthDay = new RegExp(`^(?:on\\s+)?(?:${monthNames})\\s+\\d{1,2}(?:\\s+\\d{4})?$`, "i");
  const numericDate = /^(?:on\s+)?\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?$/i;
  const weekdayDate = new RegExp(`^(?:on\\s+)?(?:mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\\s+(?:${monthNames}\\s+)?\\d{1,2}$`, "i");

  return monthDay.test(text) || numericDate.test(text) || weekdayDate.test(text);
}

function normalizeParsedLocationText(value) {
  return cleanText(value)
    .replace(/^(?:at|in|inside|near|@)\s+(?:the\s+)?/i, "")
    .replace(/^the\s+/i, "")
    .trim();
}

function venueMatchTokens(value) {
  const stopWords = new Set(["a", "an", "and", "at", "by", "for", "in", "of", "on", "the", "venue"]);
  return normalizeParsedLocationText(value)
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter((token) => token && !stopWords.has(token));
}

function venueMatchPhrase(value) {
  return normalizeParsedLocationText(value)
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function venueNamePhraseCandidates(value) {
  const firstSegment = cleanText(value).split(",")[0] ?? "";
  const normalized = venueMatchPhrase(firstSegment);
  if (!normalized) return [];

  const candidates = new Set([normalized]);
  const atIndex = normalized.indexOf(" at ");
  if (atIndex > 0) candidates.add(normalized.slice(0, atIndex).trim());
  return Array.from(candidates).filter(Boolean);
}

function findSimilarParsedVenue(locationText, possibleVenues = []) {
  const locationTokens = venueMatchTokens(locationText);
  if (locationTokens.length === 0) return null;

  const locationNormalized = locationTokens.join(" ");
  const namePhraseCandidates = venueNamePhraseCandidates(locationText);
  let bestMatch = null;
  for (const venue of possibleVenues) {
    const venueTokens = venueMatchTokens(venue.name);
    if (venueTokens.length === 0) continue;

    const venueNormalized = venueTokens.join(" ");
    const venuePhrase = venueMatchPhrase(venue.name);
    if (
      venuePhrase
      && namePhraseCandidates.some((candidate) => (
        candidate === venuePhrase
        || candidate.startsWith(`${venuePhrase} at `)
        || candidate.startsWith(`${venuePhrase} in `)
      ))
    ) {
      return venue;
    }

    const venueTokenSet = new Set(venueTokens);
    const sharedCount = locationTokens.filter((token) => venueTokenSet.has(token)).length;
    const reverseCoverage = sharedCount / Math.max(locationTokens.length, 1);
    const coverage = sharedCount / Math.max(venueTokens.length, 1);
    const shortLocationAlias = locationTokens.length <= 2
      && locationTokens.every((token) => token.length >= 4 && venueTokenSet.has(token));
    const strongMultiTokenOverlap = sharedCount >= 2 && reverseCoverage >= 0.67 && coverage >= 0.5;
    const contains = locationNormalized.includes(venueNormalized) || venueNormalized.includes(locationNormalized);

    if (shortLocationAlias || strongMultiTokenOverlap || (contains && sharedCount >= 2)) {
      const score = (contains ? 1 : 0) + reverseCoverage + coverage;
      if (!bestMatch || score > bestMatch.score) {
        bestMatch = { venue, score };
      }
    }
  }

  return bestMatch?.venue || null;
}

function isPlausibleVenueMatch(locationText, venue) {
  if (!locationText || !venue?.name) return false;
  if (findSimilarParsedVenue(locationText, [venue])) return true;

  const locationTokens = venueMatchTokens(locationText);
  const venueTokens = venueMatchTokens(venue.name);
  if (locationTokens.length === 0 || venueTokens.length === 0) return false;

  const locationTokenSet = new Set(locationTokens);
  const sharedCount = venueTokens.filter((token) => locationTokenSet.has(token)).length;
  return sharedCount >= 1 && locationTokens.some((token) => token.length >= 4);
}

async function matchVenueWithLlm(locationText, possibleVenues = [], model = null) {
  const selectedModel = model || await quoteCreationLlmModel();
  const venueText = normalizeParsedLocationText(locationText);
  if (!venueText || !Array.isArray(possibleVenues) || possibleVenues.length === 0) return null;

  const llmRes = await sendChatCompletion({
    baseUrl: localLlmBaseUrl,
    workflow: "venueMatch",
    model: selectedModel,
    temperature: 0,
    max_tokens: 250,
    messages: await buildConfiguredPromptMessages("venueMatch", {
      venue_text: venueText,
      possible_venues: possibleVenues.map((venue) => ({
        venue_id: venue.id,
        venue_name: venue.name,
        address_line1: venue.address_line1,
        city: venue.city,
        state: venue.state,
        postal_code: venue.postal_code,
      })),
    }),
  });

  const llmData = await llmRes.json().catch(() => ({}));
  if (!llmRes.ok) return null;

  const parsed = extractJsonObject(llmData.choices?.[0]?.message?.content);
  const venueId = cleanText(parsed?.venue_id);
  const confidence = cleanText(parsed?.confidence).toLowerCase();
  if (!venueId || !["high", "medium"].includes(confidence)) return null;

  const venue = possibleVenues.find((candidate) => candidate.id === venueId);
  if (!venue || !isPlausibleVenueMatch(venueText, venue)) return null;

  return venue;
}

async function applyLlmVenueMatch(parsed, possibleVenues = [], model = null) {
  if (!parsed?.location_text || parsed.venue_id) return parsed;

  const matchedVenue = await matchVenueWithLlm(parsed.location_text, possibleVenues, model);
  if (!matchedVenue) return parsed;

  return {
    ...parsed,
    venue_id: matchedVenue.id,
    venue_name: matchedVenue.name,
    suggested_new_venue: null,
  };
}

function normalizeSuggestedNewVenue(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;

  const venue = {
    name: normalizeParsedLocationText(value.name),
    address_line1: cleanText(value.address_line1),
    address_line2: cleanText(value.address_line2),
    city: cleanText(value.city),
    state: cleanText(value.state).toUpperCase(),
    postal_code: cleanText(value.postal_code),
    contact_name: cleanText(value.contact_name),
    contact_email: cleanText(value.contact_email),
    contact_phone: cleanText(value.contact_phone),
  };

  if (!venue.name) return null;
  if (venue.contact_email && !isEmail(venue.contact_email)) venue.contact_email = "";

  return venue;
}

function inferKnownDmvVenueSuggestion(locationText) {
  const tokens = new Set(venueMatchTokens(locationText));

  if (tokens.has("white") && tokens.has("house")) {
    return {
      name: "The White House",
      address_line1: "1600 Pennsylvania Avenue NW",
      address_line2: "",
      city: "Washington",
      state: "DC",
      postal_code: "20500",
      contact_name: "",
      contact_email: "",
      contact_phone: "",
    };
  }

  if (tokens.has("capital") && tokens.has("one") && tokens.has("arena")) {
    return {
      name: "Capital One Arena",
      address_line1: "601 F Street NW",
      address_line2: "",
      city: "Washington",
      state: "DC",
      postal_code: "20004",
      contact_name: "",
      contact_email: "",
      contact_phone: "",
    };
  }

  return null;
}

function normalizeParsedQuotePayload(value, sourceText = "", possibleVenues = []) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;

  const status = cleanText(value.status).toUpperCase();
  const locationText = normalizeParsedLocationText(value.location_text);
  const venue = resolveParsedVenue({ ...value, location_text: locationText }, possibleVenues);
  const suggestedNewVenue = venue.venue_id
    ? null
    : normalizeSuggestedNewVenue(value.suggested_new_venue) || inferKnownDmvVenueSuggestion(locationText);
  const rawStartsAt = normalizeTimestamp(value.starts_at);
  const rawEndsAt = normalizeTimestamp(value.ends_at);
  const explicitDate = extractExplicitDatePart(sourceText);
  const explicitTime = extractExplicitTimeParts(sourceText);
  const inferredStartsAt = explicitDate
    ? timestampFromLocalDateAndTime(explicitDate, explicitTime || "08:00")
    : null;
  const startsAt = rawStartsAt && textHasExplicitLocalTime(sourceText, rawStartsAt)
    ? rawStartsAt
    : inferredStartsAt;
  const endsAt = rawEndsAt && textHasExplicitLocalTime(sourceText, rawEndsAt) ? rawEndsAt : null;

  return {
    title: cleanText(value.title),
    location_text: isDateOnlyText(locationText) ? "" : locationText,
    venue_id: venue.venue_id,
    venue_name: venue.venue_name,
    suggested_new_venue: suggestedNewVenue,
    status: allowedShowStatus.has(status) ? status : "",
    starts_at: rawStartsAt === undefined ? null : startsAt,
    ends_at: rawEndsAt === undefined ? null : endsAt,
    notes: cleanText(value.notes),
  };
}

function resolveParsedVenue(value, possibleVenues = []) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { venue_id: null, venue_name: "" };

  const venueId = cleanText(value.venue_id) || cleanText(value.id);
  const venueName = cleanText(value.venue_name) || cleanText(value.name);
  const locationText = normalizeParsedLocationText(value.location_text);
  const byId = venueId ? possibleVenues.find((venue) => venue.id === venueId) : null;
  if (byId && (!locationText || findSimilarParsedVenue(locationText, [byId]))) {
    return { venue_id: byId.id, venue_name: byId.name };
  }

  const normalizedName = venueName.toLowerCase();
  const namedVenue = normalizedName
    ? possibleVenues.find((venue) => venue.name.toLowerCase() === normalizedName)
    : null;
  const byName = namedVenue && (!locationText || findSimilarParsedVenue(locationText, [namedVenue]))
    ? namedVenue
    : null;
  const byLocation = !byName && locationText ? findSimilarParsedVenue(locationText, possibleVenues) : null;
  const matchedVenue = byName || byLocation;
  return matchedVenue
    ? { venue_id: matchedVenue.id, venue_name: matchedVenue.name }
    : { venue_id: null, venue_name: "" };
}

function normalizeParsedShowUpdatePayload(value, sourceText = "", scheduleItems = [], possibleVenues = []) {
  const parsed = normalizeParsedQuotePayload(value, sourceText, possibleVenues);
  if (!parsed || !value || typeof value !== "object" || Array.isArray(value)) return null;

  const scheduleAction = cleanText(value.schedule_action).toLowerCase();
  const itemType = cleanText(value.item_type).toLowerCase();
  const status = cleanText(value.status).toUpperCase();
  const venue = resolveParsedVenue(value, possibleVenues);
  const rawTargetIndex = Number(value.target_schedule_index);
  const targetScheduleIndex = Number.isInteger(rawTargetIndex)
    && rawTargetIndex >= 1
    && rawTargetIndex <= scheduleItems.length
    ? rawTargetIndex
    : null;
  const explicitTime = extractExplicitTimeParts(sourceText);
  const explicitDate = extractExplicitDatePart(sourceText);
  const dateSource = targetScheduleIndex
    ? scheduleItems[targetScheduleIndex - 1]
    : scheduleAction === "add"
      ? scheduleItems[0]
      : null;
  const inferredStartsAt = !parsed.starts_at && explicitTime && dateSource
    ? timestampFromLocalDateAndTime(
        localDatePartFromTimestamp(dateSource.starts_at || dateSource.ends_at),
        explicitTime
      )
    : !parsed.starts_at && explicitDate
      ? timestampFromLocalDateAndTime(explicitDate, "08:00")
    : null;

  return {
    ...parsed,
    starts_at: inferredStartsAt || parsed.starts_at,
    status: allowedShowStatus.has(status) ? status : "",
    schedule_action: ["add", "update", "none"].includes(scheduleAction) ? scheduleAction : "none",
    target_schedule_index: targetScheduleIndex,
    item_type: allowedScheduleItemTypes.has(itemType) ? itemType : "",
    venue_id: venue.venue_id,
    venue_name: venue.venue_name,
  };
}

function normalizeLaborEntries(value, currentUserId) {
  if (value == null) return { entries: null };
  if (!Array.isArray(value)) return { error: "invalid_labor_entries" };

  const entries = [];

  for (const rawEntry of value) {
    if (!rawEntry || typeof rawEntry !== "object" || Array.isArray(rawEntry)) {
      return { error: "invalid_labor_entry" };
    }

    const id = cleanText(rawEntry.id);
    const scheduleItemId = cleanText(rawEntry.schedule_item_id) || null;
    const rateId = cleanText(rawEntry.rate_id) || null;
    const personUserId = cleanText(rawEntry.person_user_id) || currentUserId || null;
    const laborBonuses = normalizeLaborBonuses(rawEntry.labor_bonuses);
    const clockInAt = normalizeTimestamp(rawEntry.clock_in_at);
    const clockOutAt = normalizeTimestamp(rawEntry.clock_out_at);

    if (id && !uuidPattern.test(id)) return { error: "invalid_labor_entry_id" };
    if (scheduleItemId && !uuidPattern.test(scheduleItemId)) return { error: "invalid_labor_schedule_item_id" };
    if (rateId && !uuidPattern.test(rateId)) return { error: "invalid_labor_rate_id" };
    if (personUserId && !uuidPattern.test(personUserId)) return { error: "invalid_labor_person_user_id" };
    if (laborBonuses === undefined) return { error: "invalid_labor_bonus_ids" };
    if (clockInAt === undefined || clockOutAt === undefined) return { error: "invalid_labor_entry_time" };
    if (clockInAt && clockOutAt && new Date(clockOutAt) < new Date(clockInAt)) {
      return { error: "invalid_labor_entry_range" };
    }

    entries.push({
      id: id || null,
      scheduleItemId,
      personUserId,
      rateId,
      laborBonuses,
      clockInAt,
      clockOutAt,
    });
  }

  return { entries };
}

function normalizeShowEquipmentItems(value) {
  if (value == null) return { items: null };
  if (!Array.isArray(value)) return { error: "invalid_show_equipment_items" };

  const items = [];

  for (const [index, rawItem] of value.entries()) {
    if (!rawItem || typeof rawItem !== "object" || Array.isArray(rawItem)) {
      return { error: "invalid_show_equipment_item" };
    }

    const packageId = cleanText(rawItem.package_id) || null;
    const equipmentId = cleanText(rawItem.equipment_id) || null;
    const quantity = Number(rawItem.quantity);
    const priceCents = rawItem.price_cents == null || rawItem.price_cents === ""
      ? null
      : normalizeMoneyCents(rawItem.price_cents);

    if (Boolean(packageId) === Boolean(equipmentId)) return { error: "invalid_show_equipment_target" };
    if (packageId && !uuidPattern.test(packageId)) return { error: "invalid_package_id" };
    if (equipmentId && !uuidPattern.test(equipmentId)) return { error: "invalid_inventory_item_id" };
    if (!Number.isSafeInteger(quantity) || quantity <= 0 || quantity > 2147483647) return { error: "invalid_quantity" };
    if (priceCents === undefined) return { error: "invalid_price" };

    items.push({
      packageId,
      equipmentId,
      quantity,
      priceCents,
      sortOrder: index,
    });
  }

  return { items };
}

function normalizeShowExpenses(value) {
  if (value == null) return { expenses: null };
  if (!Array.isArray(value)) return { error: "invalid_show_expenses" };

  const expenses = [];

  for (const [index, rawExpense] of value.entries()) {
    if (!rawExpense || typeof rawExpense !== "object" || Array.isArray(rawExpense)) {
      return { error: "invalid_show_expense" };
    }

    const name = cleanText(rawExpense.name);
    const amountCents = normalizeMoneyCents(rawExpense.amount_cents);
    const receiptMediaUploadId = cleanText(rawExpense.receipt_media_upload_id) || null;

    if (!name) return { error: "invalid_show_expense_name" };
    if (amountCents === undefined) return { error: "invalid_show_expense_amount" };
    if (receiptMediaUploadId && !uuidPattern.test(receiptMediaUploadId)) {
      return { error: "invalid_show_expense_receipt_media_upload_id" };
    }

    expenses.push({
      name,
      amountCents,
      isReimbursable: rawExpense.is_reimbursable === true,
      receiptMediaUploadId,
      sortOrder: index,
    });
  }

  return { expenses };
}

function numberFromDb(value) {
  if (value == null || value === "") return 0;
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function hoursBetween(startValue, endValue) {
  if (!startValue || !endValue) return 0;

  const start = new Date(startValue);
  const end = new Date(endValue);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) return 0;

  return (end.getTime() - start.getTime()) / 36e5;
}

function minimumBillableHours(rate) {
  const minimums = (rate.possible_minimum_hours ?? [])
    .map((value) => numberFromDb(value))
    .filter((value) => value > 0)
    .sort((a, b) => a - b);

  return minimums[0] ?? 0;
}

function billableMinimumHours(chargeableHours, rate, actualHours = chargeableHours) {
  const minimums = (rate.possible_minimum_hours ?? [])
    .map((value) => numberFromDb(value))
    .filter((value) => value > 0)
    .sort((a, b) => a - b);

  if (rate.flat_minimum_hours) {
    return minimums.find((minimum) => actualHours <= minimum) ?? minimums.at(-1) ?? actualHours;
  }

  return minimums.find((minimum) => chargeableHours <= minimum) ?? chargeableHours;
}

function billableHours(hours, rate, scheduledHours = 0) {
  if (rate.flat_minimum_hours) hours = Math.max(hours, scheduledHours);
  if (hours <= 0) return 0;

  let chargeableHours = hours;
  if (rate.charges_by_hour) {
    const wholeHours = Math.floor(hours);
    const partialMinutes = (hours - wholeHours) * 60;
    const thresholdMinutes = Number(rate.hourly_rounding_threshold_minutes ?? 1);
    chargeableHours = partialMinutes > 0 && partialMinutes + 1e-9 >= thresholdMinutes
      ? wholeHours + 1
      : wholeHours;
  }

  return billableMinimumHours(chargeableHours, rate, hours);
}

function dateValue(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function effectiveLaborRate(rate, startValue) {
  if (!rate) return rate;

  const start = dateValue(startValue);
  if (!start) return rate;
  const startKey = dateKey(start);

  const changes = Array.isArray(rate.effective_rate_changes)
    ? rate.effective_rate_changes
    : [];
  const effectiveChange = changes
    .filter((change) => change && typeof change === "object" && !Array.isArray(change))
    .filter((change) => /^\d{4}-\d{2}-\d{2}$/.test(String(change.effective_date ?? "")))
    .filter((change) => change.effective_date <= startKey)
    .sort((a, b) => String(b.effective_date).localeCompare(String(a.effective_date)))[0];

  if (!effectiveChange) return rate;

  return {
    ...rate,
    rate_cents: effectiveChange.rate_cents ?? rate.rate_cents,
    possible_minimum_hours: effectiveChange.possible_minimum_hours ?? rate.possible_minimum_hours,
    flat_minimum_hours: effectiveChange.flat_minimum_hours ?? rate.flat_minimum_hours,
    charges_by_hour: effectiveChange.charges_by_hour ?? rate.charges_by_hour,
    hourly_rounding_threshold_minutes: effectiveChange.hourly_rounding_threshold_minutes ?? rate.hourly_rounding_threshold_minutes,
  };
}

function dateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseTimeOfDayMinutes(value) {
  const match = String(value ?? "").trim().match(/^(\d{1,2}):([0-5]\d)\s*(AM|PM)?$/i);
  if (!match) return null;

  let hours = Number(match[1]);
  const minutes = Number(match[2]);
  const meridiem = match[3]?.toUpperCase();

  if (meridiem) {
    if (hours < 1 || hours > 12) return null;
    if (hours === 12) hours = 0;
    if (meridiem === "PM") hours += 12;
  } else if (hours < 0 || hours > 23) {
    return null;
  }

  return hours * 60 + minutes;
}

function formatTimeOfDay(minutes) {
  const normalized = ((minutes % 1440) + 1440) % 1440;
  const hours = Math.floor(normalized / 60);
  const remainingMinutes = normalized % 60;
  return `${String(hours).padStart(2, "0")}:${String(remainingMinutes).padStart(2, "0")}`;
}

function overtimeRangeMinutes(range) {
  let startMinutes = parseTimeOfDayMinutes(range.start);
  const endMinutes = parseTimeOfDayMinutes(range.end);
  if (startMinutes == null || endMinutes == null) return null;

  if (startMinutes === 12 * 60 && endMinutes < startMinutes && !/AM|PM/i.test(String(range.start ?? ""))) {
    startMinutes = 0;
  }

  return { startMinutes, endMinutes };
}

function overlapMs(start, end, windowStart, windowEnd) {
  const startMs = Math.max(start.getTime(), windowStart.getTime());
  const endMs = Math.min(end.getTime(), windowEnd.getTime());
  return Math.max(endMs - startMs, 0);
}

function overtimeWindowHours(startValue, endValue, ranges = []) {
  if (!startValue || !endValue || ranges.length === 0) return 0;

  const start = new Date(startValue);
  const end = new Date(endValue);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) return 0;

  let totalMs = 0;
  const cursor = new Date(start);
  cursor.setHours(0, 0, 0, 0);
  cursor.setDate(cursor.getDate() - 1);

  const lastDay = new Date(end);
  lastDay.setHours(0, 0, 0, 0);
  lastDay.setDate(lastDay.getDate() + 1);

  while (cursor <= lastDay) {
    for (const range of ranges) {
      const parsedRange = overtimeRangeMinutes(range);
      if (!parsedRange) continue;

      const { startMinutes, endMinutes } = parsedRange;
      const windowStart = new Date(cursor);
      windowStart.setMinutes(startMinutes);
      const windowEnd = new Date(cursor);
      windowEnd.setMinutes(endMinutes);

      if (endMinutes <= startMinutes) {
        windowEnd.setDate(windowEnd.getDate() + 1);
      }

      totalMs += overlapMs(start, end, windowStart, windowEnd);
    }

    cursor.setDate(cursor.getDate() + 1);
  }

  return totalMs / 36e5;
}

function overtimeWindowOverlaps(startValue, endValue, ranges = []) {
  if (!startValue || !endValue || ranges.length === 0) return [];

  const start = new Date(startValue);
  const end = new Date(endValue);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) return [];

  const overlaps = [];
  const cursor = new Date(start);
  cursor.setHours(0, 0, 0, 0);
  cursor.setDate(cursor.getDate() - 1);

  const lastDay = new Date(end);
  lastDay.setHours(0, 0, 0, 0);
  lastDay.setDate(lastDay.getDate() + 1);

  while (cursor <= lastDay) {
    for (const range of ranges) {
      const parsedRange = overtimeRangeMinutes(range);
      if (!parsedRange) continue;

      const { startMinutes, endMinutes } = parsedRange;
      const windowStart = new Date(cursor);
      windowStart.setMinutes(startMinutes);
      const windowEnd = new Date(cursor);
      windowEnd.setMinutes(endMinutes);

      if (endMinutes <= startMinutes) {
        windowEnd.setDate(windowEnd.getDate() + 1);
      }

      const overlapStart = new Date(Math.max(start.getTime(), windowStart.getTime()));
      const overlapEnd = new Date(Math.min(end.getTime(), windowEnd.getTime()));
      if (overlapEnd > overlapStart) {
        overlaps.push({ start: overlapStart, end: overlapEnd });
      }
    }

    cursor.setDate(cursor.getDate() + 1);
  }

  return overlaps.sort((a, b) => a.start.getTime() - b.start.getTime()).reduce((merged, overlap) => {
    const previous = merged[merged.length - 1];
    if (previous && overlap.start <= previous.end) {
      previous.end = new Date(Math.max(previous.end.getTime(), overlap.end.getTime()));
      return merged;
    }

    merged.push(overlap);
    return merged;
  }, []);
}

function formatTimeRangeDateTime(value) {
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(value);
}

function formatOvertimeWindowOverlap(overlap) {
  const sameDate = dateKey(overlap.start) === dateKey(overlap.end);
  const endLabel = sameDate
    ? new Intl.DateTimeFormat(undefined, {
        hour: "numeric",
        minute: "2-digit",
      }).format(overlap.end)
    : formatTimeRangeDateTime(overlap.end);

  return `${formatTimeRangeDateTime(overlap.start)}-${endLabel}`;
}

function isOvertimeDay(startValue, rate) {
  if (!startValue || (rate.overtime_days ?? []).length === 0) return false;

  const start = new Date(startValue);
  if (Number.isNaN(start.getTime())) return false;
  return (rate.overtime_days ?? []).includes(dateKey(start));
}

function workedTimePremiumHours(hours, rate) {
  const overtimeAfterHours = rate.overtime_after_hours == null
    ? minimumBillableHours(rate)
    : numberFromDb(rate.overtime_after_hours);
  const tiers = [
    { threshold: overtimeAfterHours, multiplier: 1.5 },
    { threshold: rate.double_time_after_hours, multiplier: 2 },
    { threshold: rate.two_point_five_time_after_hours, multiplier: 2.5 },
    { threshold: rate.triple_time_after_hours, multiplier: 3 },
  ].filter((tier) => tier.threshold != null && Number.isFinite(Number(tier.threshold)));
  const boundaries = [...new Set([
    0,
    hours,
    ...tiers.map((tier) => Math.min(Math.max(numberFromDb(tier.threshold), 0), hours)),
  ])].sort((a, b) => a - b);

  return boundaries.slice(0, -1).reduce((total, segmentStart, index) => {
    const segmentEnd = boundaries[index + 1];
    const multiplier = tiers.reduce((highest, tier) => (
      segmentStart >= numberFromDb(tier.threshold) ? Math.max(highest, tier.multiplier) : highest
    ), 1);

    return total + ((segmentEnd - segmentStart) * (multiplier - 1));
  }, 0);
}

function workedTimeSegments(hours, rate) {
  if (hours <= 0) return [];

  const overtimeAfterHours = rate.overtime_after_hours == null
    ? minimumBillableHours(rate)
    : numberFromDb(rate.overtime_after_hours);
  const tiers = [
    { threshold: overtimeAfterHours, multiplier: 1.5 },
    { threshold: rate.double_time_after_hours, multiplier: 2 },
    { threshold: rate.two_point_five_time_after_hours, multiplier: 2.5 },
    { threshold: rate.triple_time_after_hours, multiplier: 3 },
  ].filter((tier) => tier.threshold != null && Number.isFinite(Number(tier.threshold)));
  const boundaries = [...new Set([
    0,
    hours,
    ...tiers.map((tier) => Math.min(Math.max(numberFromDb(tier.threshold), 0), hours)),
  ])].sort((a, b) => a - b);

  return boundaries.slice(0, -1).map((segmentStart, index) => {
    const segmentEnd = boundaries[index + 1];
    const multiplier = tiers.reduce((highest, tier) => (
      segmentStart >= numberFromDb(tier.threshold) ? Math.max(highest, tier.multiplier) : highest
    ), 1);

    return {
      hours: segmentEnd - segmentStart,
      multiplier,
    };
  }).filter((segment) => segment.hours > 0);
}

function workedTimeSegmentsBetween(startHours, endHours, rate) {
  if (endHours <= startHours) return [];

  return workedTimeSegments(endHours, rate).flatMap((segment, index, segments) => {
    const segmentStart = segments.slice(0, index).reduce((total, item) => total + item.hours, 0);
    const segmentEnd = segmentStart + segment.hours;
    const overlapStart = Math.max(segmentStart, startHours);
    const overlapEnd = Math.min(segmentEnd, endHours);

    return overlapEnd > overlapStart
      ? [{ hours: overlapEnd - overlapStart, multiplier: segment.multiplier }]
      : [];
  });
}

function laborLineCostCents({ start, end, rate, chainStart = start, previousChainActualHours = 0, previousChainScheduledHours = 0, chainScheduledHours = 0 }) {
  if (!rate) return 0;

  rate = effectiveLaborRate(rate, chainStart || start);
  const actualHours = hoursBetween(start, end);
  const previousBillableHours = billableHours(previousChainActualHours, rate, previousChainScheduledHours);
  const chainBillableHours = billableHours(previousChainActualHours + actualHours, rate, chainScheduledHours);
  const hours = Math.max(chainBillableHours - previousBillableHours, 0);
  const workedTimePremium = Math.max(
    workedTimePremiumHours(chainBillableHours, rate) - workedTimePremiumHours(previousBillableHours, rate),
    0
  );
  const timeOfDayPremium = Math.min(overtimeWindowHours(start, end, rate.overtime_time_ranges ?? []), hours) * 0.5;
  const overtimeDatePremium = isOvertimeDay(chainStart, rate) ? hours * 0.5 : 0;
  const selectedBonusTotalCents = (rate.bonuses ?? [])
    .reduce((total, bonus) => total + Number(bonus.amount_cents ?? 0), 0);

  return Math.round(
    (hours + workedTimePremium + timeOfDayPremium + overtimeDatePremium)
      * Number(rate.rate_cents ?? 0)
  ) + selectedBonusTotalCents;
}

function roundedHours(hours) {
  return Math.round(hours * 100) / 100;
}

function laborBreakdownLines({ start, end, rate, description, chainStart = start, previousChainActualHours = 0, previousChainScheduledHours = 0, chainScheduledHours = 0 }) {
  if (!rate) return [];

  rate = effectiveLaborRate(rate, chainStart || start);
  const rateCents = Number(rate.rate_cents ?? 0);
  const actualHours = hoursBetween(start, end);
  const previousBillableHours = billableHours(previousChainActualHours, rate, previousChainScheduledHours);
  const chainBillableHours = billableHours(previousChainActualHours + actualHours, rate, chainScheduledHours);
  const hours = Math.max(chainBillableHours - previousBillableHours, 0);
  const expectedTotalCents = laborLineCostCents({ start, end, rate, chainStart, previousChainActualHours, previousChainScheduledHours, chainScheduledHours });
  const lines = workedTimeSegmentsBetween(previousBillableHours, chainBillableHours, rate).map((segment) => ({
    kind: "labor",
    quantity: roundedHours(segment.hours),
    description: segment.multiplier === 1
      ? description
      : `${description} - OT ${segment.multiplier}x time`,
    unit_price_cents: Math.round(rateCents * segment.multiplier),
    total_cents: Math.round(segment.hours * rateCents * segment.multiplier),
  }));

  const timeOfDayHours = Math.min(overtimeWindowHours(start, end, rate.overtime_time_ranges ?? []), hours);
  if (timeOfDayHours > 0) {
    const overlapLabel = overtimeWindowOverlaps(start, end, rate.overtime_time_ranges ?? [])
      .map(formatOvertimeWindowOverlap)
      .join(", ");

    lines.push({
      kind: "labor",
      quantity: roundedHours(timeOfDayHours),
      description: `${description} - OT window premium${overlapLabel ? ` (${overlapLabel})` : ""}`,
      unit_price_cents: Math.round(rateCents * 0.5),
      total_cents: Math.round(timeOfDayHours * rateCents * 0.5),
    });
  }

  if (isOvertimeDay(chainStart, rate) && hours > 0) {
    lines.push({
      kind: "labor",
      quantity: roundedHours(hours),
      description: `${description} - OT date premium`,
      unit_price_cents: Math.round(rateCents * 0.5),
      total_cents: Math.round(hours * rateCents * 0.5),
    });
  }

  for (const bonus of (rate.bonuses ?? [])) {
    lines.push({
      kind: "labor_bonus",
      quantity: 1,
      description: `${description} - ${bonus.name}`,
      unit_price_cents: Number(bonus.amount_cents ?? 0),
      total_cents: Number(bonus.amount_cents ?? 0),
    });
  }

  const currentTotalCents = lines.reduce((total, line) => total + line.total_cents, 0);
  const roundingDeltaCents = expectedTotalCents - currentTotalCents;
  if (roundingDeltaCents !== 0 && lines.length > 0) {
    const lastLaborLine = [...lines].reverse().find((line) => line.kind === "labor") ?? lines[lines.length - 1];
    lastLaborLine.total_cents += roundingDeltaCents;
  }

  return lines;
}

function payableActualStart(entry, rate, scheduleById) {
  if (rate?.pays_before_scheduled_time) return entry.clock_in_at;

  const scheduledStart = scheduleById.get(entry.schedule_item_id)?.starts_at;
  if (!entry.clock_in_at || !scheduledStart) return entry.clock_in_at;

  return new Date(entry.clock_in_at) < new Date(scheduledStart)
    ? scheduledStart
    : entry.clock_in_at;
}

function sameLocalDay(firstValue, secondValue) {
  if (!firstValue || !secondValue) return false;

  const first = new Date(firstValue);
  const second = new Date(secondValue);
  if (Number.isNaN(first.getTime()) || Number.isNaN(second.getTime())) return false;

  return dateKey(first) === dateKey(second);
}

function isBackToBack(firstEndValue, secondStartValue) {
  if (!firstEndValue || !secondStartValue) return false;

  const firstEnd = new Date(firstEndValue);
  const secondStart = new Date(secondStartValue);
  if (Number.isNaN(firstEnd.getTime()) || Number.isNaN(secondStart.getTime())) return false;

  return Math.abs(firstEnd.getTime() - secondStart.getTime()) < 1000;
}

function chainedLaborBreakdownLines(items) {
  const lines = [];
  let chainRateId = "";
  let chainStart = "";
  let chainEnd = "";
  let previousChainActualHours = 0;
  let chainScheduledHours = 0;
  let scheduledIds = new Set();

  for (const item of items) {
    const continuesChain = Boolean(
      chainRateId
      && item.rateId
      && item.rateId === chainRateId
      && sameLocalDay(chainStart, item.start)
      && isBackToBack(chainEnd, item.start)
    );

    if (!continuesChain) {
      chainRateId = item.rateId;
      chainStart = item.start;
      previousChainActualHours = 0;
      chainScheduledHours = 0;
      scheduledIds = new Set();
    }
    const previousChainScheduledHours = chainScheduledHours;
    if (item.scheduleItemId && !scheduledIds.has(item.scheduleItemId)) {
      chainScheduledHours += item.scheduledHours ?? 0;
      scheduledIds.add(item.scheduleItemId);
    }

    lines.push(...laborBreakdownLines({
      start: item.start,
      end: item.end,
      rate: item.rate,
      description: item.description,
      chainStart,
      previousChainActualHours,
      previousChainScheduledHours,
      chainScheduledHours,
    }));

    previousChainActualHours += hoursBetween(item.start, item.end);
    chainEnd = item.end;
  }

  return lines;
}

function chainedLaborCostCents(items) {
  let total = 0;
  let chainRateId = "";
  let chainStart = "";
  let chainEnd = "";
  let previousChainActualHours = 0;
  let chainScheduledHours = 0;
  let scheduledIds = new Set();

  for (const item of items) {
    const continuesChain = Boolean(
      chainRateId
      && item.rateId
      && item.rateId === chainRateId
      && sameLocalDay(chainStart, item.start)
      && isBackToBack(chainEnd, item.start)
    );

    if (!continuesChain) {
      chainRateId = item.rateId;
      chainStart = item.start;
      previousChainActualHours = 0;
      chainScheduledHours = 0;
      scheduledIds = new Set();
    }
    const previousChainScheduledHours = chainScheduledHours;
    if (item.scheduleItemId && !scheduledIds.has(item.scheduleItemId)) {
      chainScheduledHours += item.scheduledHours ?? 0;
      scheduledIds.add(item.scheduleItemId);
    }

    total += laborLineCostCents({
      start: item.start,
      end: item.end,
      rate: item.rate,
      chainStart,
      previousChainActualHours,
      previousChainScheduledHours,
      chainScheduledHours,
    });

    previousChainActualHours += hoursBetween(item.start, item.end);
    chainEnd = item.end;
  }

  return total;
}

function formatClientDisplayName(client) {
  const name = [client?.first_name, client?.last_name].filter(Boolean).join(" ").trim();
  return name || client?.company_name || client?.email || "";
}

function formatClientPersonName(client) {
  return [client?.first_name, client?.last_name].filter(Boolean).join(" ").trim();
}

function parameterMap(parameters = []) {
  return Object.fromEntries(parameters.map((parameter) => [parameter.key, parameter.value ?? ""]));
}

function addDays(date, days) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function dateOnly(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
}

function signatureImageDataUrl() {
  try {
    const image = readFileSync(signatureImagePath);
    return `data:image/png;base64,${image.toString("base64")}`;
  } catch {
    console.log("the file is not there");
    return "";
  }
}

function mediaFilePath(row) {
  return path.resolve(row.storage_path || path.join(mediaUploadRoot, row.filename || ""));
}

function isPathInsideMediaUploadRoot(filePath) {
  const relative = path.relative(path.resolve(mediaUploadRoot), path.resolve(filePath));
  return relative && !relative.startsWith("..") && !path.isAbsolute(relative);
}

function receiptImageDataUrl(expense) {
  if (!expense?.receipt_media_upload_id || !expense?.receipt_mime_type?.startsWith("image/")) return "";

  try {
    const filePath = mediaFilePath(expense);
    if (!isPathInsideMediaUploadRoot(filePath)) return "";
    const image = readFileSync(filePath);
    return `data:${expense.receipt_mime_type};base64,${image.toString("base64")}`;
  } catch {
    return "";
  }
}

export function buildShowDocument(show, documentType, displayOptions = documentDisplayOptionsFromSource()) {
  const params = parameterMap(show.parameters);
  const today = new Date();
  const client = show.show_clients?.[0] ?? null;
  const clientName = formatClientDisplayName(client) || params.name || "Client";
  const clientRecipients = (show.show_clients ?? [])
    .map((showClient) => ({
      id: showClient.id,
      name: formatClientDisplayName(showClient) || showClient.email || "Client",
      company_name: showClient.company_name || "",
      email: showClient.email || "",
    }))
    .filter((recipient) => recipient.id || recipient.email);
  const recipients = clientRecipients;
  const additionalClientNames = documentType === "invoice"
    ? (show.show_clients ?? []).slice(1).map(formatClientDisplayName).filter(Boolean)
    : [];
  const eventDate = show.event_date ? dateOnly(show.event_date) : params.date || null;
  const job = show.title || params.service || params.pkg || "Event production";
  const venueParts = [
    show.venue_name,
    show.location_text,
    params.location,
  ].filter(Boolean);
  const venueLabel = venueParts[0] ?? "Venue TBD";
  const rateById = new Map((show.labor_rates ?? []).map((rate) => [rate.id, rate]));
  const scheduleById = new Map((show.schedule_items ?? []).map((item) => [item.id, item]));
  const equipmentLines = (show.show_equipment_items ?? []).map((item) => {
    const description = item.package_name || item.equipment_name || "Equipment";
    const quantity = Number(item.quantity ?? 0);
    const defaultPrice = item.package_id
      ? Number(item.package_default_rental_price_cents ?? 0)
      : Number(item.equipment_default_rental_price_cents ?? 0);
    const unitPriceCents = item.price_cents == null ? defaultPrice : Number(item.price_cents);
    const packageItems = item.package_id
      ? ((show.packages ?? []).find((pkg) => pkg.id === item.package_id)?.items ?? []).map((part) => {
          const equipment = (show.inventory_items ?? []).find((entry) => entry.id === part.inventory_item_id);
          const partQuantity = Number(part.quantity) * quantity;
          const partPrice = Number(part.default_rental_price_cents ?? equipment?.default_rental_price_cents ?? 0);
          return { name: part.name || equipment?.name || "Equipment", quantity: partQuantity, unit_price_cents: partPrice, total_cents: partPrice * partQuantity };
        })
      : [];

    return {
      kind: "equipment",
      quantity,
      description,
      unit_price_cents: unitPriceCents,
      total_cents: unitPriceCents * quantity,
      ...(packageItems.length ? { package_items: packageItems } : {}),
    };
  });

  const completeActualEntries = (show.labor_entries ?? []).filter((entry) => entry.clock_in_at && entry.clock_out_at);
  const useActualLabor = documentType === "invoice" && completeActualEntries.length > 0;
  const scheduledLaborItems = (show.schedule_items ?? []).filter((item) => item.labor_rate_id).map((item) => {
    const rate = rateWithAppliedBonuses(rateById.get(item.labor_rate_id), item);
    const description = `${item.item_type || "Scheduled"} labor${rate?.name ? ` - ${rate.name}` : ""}`;

    return {
      start: item.starts_at,
      end: item.ends_at,
      rateId: item.labor_rate_id,
      rate,
      description,
    };
  });
  const scheduledLaborLines = chainedLaborBreakdownLines(scheduledLaborItems);

  const laborLines = useActualLabor
    ? chainedLaborBreakdownLines(completeActualEntries.map((entry) => {
        const rate = rateWithAppliedBonuses(rateById.get(entry.rate_id), entry);
        const scheduleItem = scheduleById.get(entry.schedule_item_id);
        const billedStart = payableActualStart(entry, rate, scheduleById);
        const description = `${scheduleItem?.item_type || "Actual"} labor${rate?.name ? ` - ${rate.name}` : ""}`;

        return {
          start: billedStart,
          end: entry.clock_out_at,
          rateId: entry.rate_id,
          scheduleItemId: entry.schedule_item_id,
          scheduledHours: hoursBetween(scheduleItem?.starts_at, scheduleItem?.ends_at),
          rate,
          description,
        };
      }))
    : scheduledLaborLines;

  const lines = [...laborLines, ...equipmentLines].filter((line) => line.quantity > 0 || line.total_cents > 0);
  const reimbursableExpenses = documentType === "invoice"
    ? (show.show_expenses ?? [])
        .filter((expense) => expense.is_reimbursable)
        .map((expense) => ({
          id: expense.id,
          name: expense.name || "Expense",
          amount_cents: Number(expense.amount_cents ?? 0),
          receipt_media_upload_id: expense.receipt_media_upload_id || null,
          receipt_filename: expense.receipt_original_filename || expense.receipt_filename || "",
          receipt_mime_type: expense.receipt_mime_type || "",
          receipt_image_data_url: receiptImageDataUrl(expense),
        }))
        .filter((expense) => expense.amount_cents > 0)
    : [];
  const calculatedSubtotalCents = lines.reduce((total, line) => total + line.total_cents, 0);
  const fixedPriceCents = show.subtotal_override_cents == null ? null : Number(show.subtotal_override_cents);
  const fixedPriceSavingsCents = fixedPriceCents == null
    ? 0
    : Math.max(calculatedSubtotalCents - fixedPriceCents, 0);
  const fixedPriceDiscountPercent = calculatedSubtotalCents > 0
    ? Math.round((fixedPriceSavingsCents / calculatedSubtotalCents) * 10000) / 100
    : 0;
  const subtotalCents = fixedPriceCents ?? calculatedSubtotalCents;
  const discountPercent = numberFromDb(show.discount_percent);
  const discountCents = Math.round(subtotalCents * (discountPercent / 100));
  const serviceTotalCents = Math.max(subtotalCents - discountCents, 0);
  const reimbursableExpenseTotalCents = reimbursableExpenses.reduce((total, expense) => total + expense.amount_cents, 0);
  const totalCents = serviceTotalCents + reimbursableExpenseTotalCents;
  const scheduledLabor = (show.schedule_items ?? []).map((item) => ({
    type: item.item_type || "show",
    starts_at: item.starts_at,
    ends_at: item.ends_at,
    notes: item.notes || "",
  }));
  const actualLabor = documentType === "invoice"
    ? completeActualEntries.map((entry) => {
        const scheduleItem = scheduleById.get(entry.schedule_item_id);
        const rate = rateById.get(entry.rate_id);

        return {
          id: entry.id,
          type: scheduleItem?.item_type || "Actual",
          rate_name: rate?.name || "",
          clock_in_at: entry.clock_in_at,
          clock_out_at: entry.clock_out_at,
        };
      })
    : [];

  const titleByType = {
    quote: "QUOTE",
    invoice: "INVOICE",
    contract: "EVENT SERVICES CONTRACT",
  };
  const prefixByType = {
    quote: "QTE",
    invoice: "INV",
    contract: "CTR",
  };
  const termsByType = {
    quote: "Quote is valid for 14 days and subject to final schedule, venue, and production requirements.",
    invoice: "Payment due within 30 days unless otherwise agreed.",
    contract: [
      "Waddell Sound and Lights will provide the labor, equipment, and production services listed in this agreement for the event, schedule, and venue shown above. Client is responsible for providing safe and timely access to the venue, adequate power, load-in/load-out access, and any venue permissions required for the work.",
      "Client agrees to the listed services and total price. Changes to schedule, location, equipment, labor, event scope, or show requirements may affect pricing and must be approved by both parties before the change is considered part of this agreement.",
      "Client is responsible for loss, theft, or damage to Waddell Sound and Lights equipment caused by the client, guests, venue, other vendors, weather exposure, unsafe conditions, or conditions outside normal use while the equipment is on site.",
      "Cancellation more than 24 hours before showtime may be subject to any non-refundable costs already incurred, including booked labor, rentals, travel, or purchased materials. Payment in full is required if the event is cancelled within 24 hours of showtime.",
      "Outdoor events require suitable protection from weather and unsafe conditions. Waddell Sound and Lights may pause, modify, or stop services if weather, power, staging, crowd conditions, or venue conditions create a safety risk.",
    ].join("\n\n"),
  };
  const paymentMethods = documentType === "invoice"
    ? [
        "Zelle: 847-682-2165",
        "Check: 10803 Lake Ct W, New Market, MD 21774",
      ]
    : [];

  return {
    type: documentType,
    title: titleByType[documentType],
    number: `${prefixByType[documentType]}-${String(show.id).slice(0, 8).toUpperCase()}`,
    issue_date: dateOnly(today),
    due_date: documentType === "invoice" ? dateOnly(addDays(today, 30)) : null,
    expiration_date: documentType === "quote" ? dateOnly(addDays(today, 14)) : null,
    company: {
      name: "Waddell Sound and Lights",
      tagline: "Live Event Production",
      signature_image_data_url: signatureImageDataUrl(),
    },
    display_options: displayOptions,
    client: {
      name: clientName,
      person_name: formatClientPersonName(client),
      company_name: client?.company_name || "",
      email: client?.email || params.email || "",
      phone: client?.phone || params.phone || "",
      additional_names: additionalClientNames,
    },
    recipients,
    show: {
      id: show.id,
      title: show.title,
      job,
      event_date: eventDate,
      venue: venueLabel,
      notes: params.notes || "",
    },
    lines,
    reimbursable_expenses: reimbursableExpenses,
    scheduled_labor: scheduledLabor,
    actual_labor: actualLabor,
    document_sends: (show.document_sends ?? [])
      .filter((send) => send.document_type === documentType)
      .map((send) => ({
        id: send.id,
        document_type: send.document_type,
        document_number: send.document_number,
        recipient_user_id: send.recipient_user_id,
        bcc_user_id: send.bcc_user_id,
        sent_at: send.sent_at,
      })),
    totals: {
      calculated_subtotal_cents: calculatedSubtotalCents,
      fixed_price_cents: fixedPriceCents,
      fixed_price_savings_cents: fixedPriceSavingsCents,
      fixed_price_discount_percent: fixedPriceDiscountPercent,
      subtotal_cents: subtotalCents,
      discount_percent: discountPercent,
      discount_cents: discountCents,
      service_total_cents: serviceTotalCents,
      reimbursable_expense_total_cents: reimbursableExpenseTotalCents,
      total_cents: totalCents,
    },
    terms: termsByType[documentType],
    payment_methods: paymentMethods,
  };
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatDocumentCurrency(cents) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(Number(cents ?? 0) / 100);
}

function formatDocumentDate(value) {
  if (!value) return "";
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return "";

  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

function formatDocumentDateTime(value) {
  if (!value) return "TBD";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "TBD";

  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function formatDocumentQuantity(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return "";
  return Number.isInteger(number) ? String(number) : number.toFixed(2).replace(/\.?0+$/, "");
}

function formatDocumentPercent(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "0";
  return Number.isInteger(number) ? String(number) : number.toFixed(2).replace(/\.?0+$/, "");
}

function formatScheduledType(value) {
  return String(value || "")
    .split(" ")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function documentTypeLabel(documentType) {
  return {
    quote: "quote",
    invoice: "invoice",
    contract: "event services contract",
  }[documentType] ?? "document";
}

function documentDisplayOptionsFromSource(source = {}) {
  return {
    show_line_costs: source.show_line_costs !== false && source.show_line_costs !== "false",
    package_pricing: source.package_pricing === "items" ? "items" : "package",
  };
}

function firstNameForGreeting(value) {
  const text = cleanText(value);
  if (!text) return "";

  const withoutEmailSuffix = text.replace(/\s*\([^)]*@[^)]*\)\s*$/, "").trim();
  return withoutEmailSuffix.split(/\s+/)[0] || "";
}

function documentEmailContent(document, recipient = null, signingUrl = null, signature = '') {
  const label = documentTypeLabel(document.type);
  const subject = `${formatScheduledType(label)} ${document.number} from Waddell Sound and Lights`;
  const greetingName = firstNameForGreeting(recipient?.name || document.client.person_name || document.client.name) || "there";
  const eventPhrase = document.show.event_date
    ? `for your event on ${formatDocumentDate(document.show.event_date)}`
    : "for your event";
  const bodyText = document.type === "invoice"
    ? `I attached the ${label} ${eventPhrase}. When you have a chance, please review it and send payment using one of the payment methods listed on the invoice.`
    : `I attached the ${label} ${eventPhrase}. Take a look when you have a chance, and feel free to send over any questions or changes you want me to make.`;
  const closingText = document.type === "invoice"
    ? "Thanks again,"
    : "Thanks, and looking forward to it,";
  const text = [
    `Hi ${greetingName},`,
    "",
    bodyText,
    signingUrl ? `Sign online: ${signingUrl}\nYou can type or draw your signature online, or sign and return the attached PDF. The online link expires in 30 days.` : "",
    "",
    closingText,
    ...(signature ? [] : [DOCUMENT_SENDER_NAME, "Waddell Sound and Lights"]),
  ].filter(Boolean).join("\n");
  const html = `
    <div style="font-family: Arial, Helvetica, sans-serif; font-size: 14px; line-height: 1.5; color: #222;">
      <p style="margin: 0 0 16px;">Hi ${escapeHtml(greetingName)},</p>
      <p style="margin: 0 0 16px;">
        ${escapeHtml(bodyText)}
      </p>
      ${signingUrl ? `<p style="margin: 0 0 16px;"><a href="${escapeHtml(signingUrl)}">Sign contract online</a><br>You can type or draw your signature online, or sign and return the attached PDF. The online link expires in 30 days.</p>` : ""}
      <p style="margin: 0 0 16px;">${escapeHtml(closingText)}</p>
      ${signature ? `<p style="white-space:pre-wrap">${escapeHtml(signature)}</p>` : `<p style="margin: 0 0 16px;">${escapeHtml(DOCUMENT_SENDER_NAME)}</p><p style="margin: 0;">Waddell Sound and Lights</p>`}
    </div>
  `;

  return { subject, text: withEmailSignature(text, signature), html };
}

function safeDocumentFilename(document) {
  return `${document.number}-${documentTypeLabel(document.type)}.pdf`
    .replace(/[^a-z0-9._-]+/gi, "-")
    .replace(/-+/g, "-");
}

async function masterBccRecipient() {
  if (!MASTER_USER_ID || !uuidPattern.test(MASTER_USER_ID)) return null;

  const result = await pool.query(
    `select id, email from users where id = $1`,
    [MASTER_USER_ID]
  );
  const user = result.rows[0] ?? null;
  if (!user?.email || !isEmail(user.email)) return null;

  return user;
}

export function documentHtml(document) {
  const isInvoice = document.type === "invoice";
  const showLineCosts = document.display_options?.show_line_costs !== false;
  const accent = isInvoice ? "#cfe6fb" : "#0d9488";
  const accentText = isInvoice ? "#111" : "#fff";
  const border = isInvoice ? "#d9d9d9" : "#99f6e4";
  const rows = getDocumentDisplayLines(document.lines, document.display_options?.package_pricing).map((line, index) => `
    <tr class="${!isInvoice && index % 2 === 0 ? "soft-row" : ""}">
      <td>${line.is_sub_item ? "" : escapeHtml(formatDocumentQuantity(line.quantity))}</td>
      <td class="${line.is_sub_item || line.is_package_item ? "sub-item" : ""}">${escapeHtml(line.description)}${line.package_items?.length ? `
        <div class="package-contents">Included equipment (total)
          <ul>${line.package_items.map((part) => `<li>${escapeHtml(formatDocumentQuantity(part.quantity))} × ${escapeHtml(part.name)}</li>`).join("")}</ul>
        </div>` : ""}</td>
      ${showLineCosts ? `<td class="right">${line.is_sub_item || line.hide_price ? "" : escapeHtml(formatDocumentCurrency(line.unit_price_cents))}</td>
      <td class="right">${line.hide_price ? "" : escapeHtml(formatDocumentCurrency(line.total_cents))}</td>` : ""}
    </tr>
  `).join("");
  const reimbursementRows = (document.reimbursable_expenses ?? []).map((expense, index) => `
    <tr class="${!isInvoice && index % 2 === 0 ? "soft-row" : ""}">
      <td>${escapeHtml(expense.name)}</td>
      <td class="right">${escapeHtml(formatDocumentCurrency(expense.amount_cents))}</td>
      <td>${expense.receipt_image_data_url ? `<img class="receipt-image" src="${escapeHtml(expense.receipt_image_data_url)}" alt="${escapeHtml(expense.receipt_filename || `${expense.name} receipt`)}"><div class="receipt-page-note">Receipt page ${index + 1}</div>` : escapeHtml(expense.receipt_filename || "No receipt photo")}</td>
    </tr>
  `).join("");
  const receiptPages = isInvoice
    ? (document.reimbursable_expenses ?? [])
        .filter((expense) => expense.receipt_image_data_url)
        .map((expense, index) => `
          <section class="page receipt-page">
            <header class="receipt-header">
              <div>
                <strong>Receipt ${index + 1}</strong>
                <div>${escapeHtml(expense.name)}</div>
              </div>
              <div class="right">
                <strong>${escapeHtml(formatDocumentCurrency(expense.amount_cents))}</strong>
                <div>${escapeHtml(document.number)}</div>
              </div>
            </header>
            <div class="receipt-frame">
              <img class="receipt-full-image" src="${escapeHtml(expense.receipt_image_data_url)}" alt="${escapeHtml(expense.receipt_filename || `${expense.name} receipt`)}">
            </div>
          </section>
        `).join("")
    : "";
  const reimbursements = isInvoice && document.reimbursable_expenses?.length ? `
    <section class="keep">
      <h2>Reimbursements</h2>
      <table class="reimbursements">
        <thead>
          <tr><th>Expense</th><th class="right" style="width: 120px;">Amount</th><th style="width: 150px;">Receipt</th></tr>
        </thead>
        <tbody>
          ${reimbursementRows}
          <tr class="reimbursement-total">
            <td><strong>Reimbursement subtotal</strong></td>
            <td class="right"><strong>${escapeHtml(formatDocumentCurrency(document.totals.reimbursable_expense_total_cents))}</strong></td>
            <td></td>
          </tr>
        </tbody>
      </table>
    </section>
  ` : "";
  const actualLabor = document.actual_labor?.length ? `
    <section class="keep">
      <h2>Actual Work Times</h2>
      <table>
        <thead>
          <tr><th>Work</th><th>Actual in</th><th>Actual out</th></tr>
        </thead>
        <tbody>
          ${document.actual_labor.map((item) => `
            <tr>
              <td>${escapeHtml(item.rate_name ? `${formatScheduledType(item.type || "Actual")} - ${item.rate_name}` : formatScheduledType(item.type || "Actual"))}</td>
              <td>${escapeHtml(formatDocumentDateTime(item.clock_in_at))}</td>
              <td>${escapeHtml(formatDocumentDateTime(item.clock_out_at))}</td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </section>
  ` : "";
  const scheduledLabor = document.type === "contract" ? `
    <section class="keep">
      <h2>Labor Schedule Included</h2>
      <table>
        <thead>
          <tr><th>Work</th><th>Scheduled Start</th><th>Scheduled End</th></tr>
        </thead>
        <tbody>
          ${document.scheduled_labor.length ? document.scheduled_labor.map((item, index) => `
            <tr class="${index % 2 === 0 ? "soft-row" : ""}">
              <td>${escapeHtml(formatScheduledType(item.type || "Scheduled"))}</td>
              <td>${escapeHtml(formatDocumentDateTime(item.starts_at))}</td>
              <td>${escapeHtml(formatDocumentDateTime(item.ends_at))}</td>
            </tr>
          `).join("") : `<tr><td colspan="3" class="center">No scheduled labor events have been added.</td></tr>`}
        </tbody>
      </table>
    </section>
  ` : "";
  const paymentMethods = document.payment_methods?.length ? `
    <div class="payment-methods">
      <strong>Payment Methods</strong>
      <ul>${document.payment_methods.map((method) => `<li>${escapeHtml(method)}</li>`).join("")}</ul>
    </div>
  ` : "";
  const clientSignature = document.client_signature;
  const signatureDate = clientSignature ? new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" }).format(new Date(clientSignature.signed_at)) : "";
  const contractSignature = document.type === "contract" ? `
    <section class="signatures keep">
      <div><span class="signature-line">${document.company.signature_image_data_url ? `<img class="signature-image" src="${escapeHtml(document.company.signature_image_data_url)}" alt="${escapeHtml(DOCUMENT_SENDER_NAME)} signature">` : ""}</span><strong>${escapeHtml(DOCUMENT_SENDER_NAME)}</strong><span class="date-line">${escapeHtml(formatDocumentDate(document.issue_date))}</span><small>Date</small></div>
      <div><span class="signature-line">${clientSignature ? (clientSignature.method === "drawn" ? `<img class="signature-image" src="${signatureDrawingDataUrl(clientSignature)}" alt="Client signature">` : `<em class="typed-signature">${escapeHtml(clientSignature.name)}</em>`) : ""}</span><strong>${escapeHtml(clientSignature?.name || document.client.name)}</strong><span class="date-line">${escapeHtml(signatureDate)}</span><small>Date</small></div>
    </section>
    ${clientSignature ? `<section class="signature-record keep"><strong>Electronic signature record</strong><p>Signed by ${escapeHtml(clientSignature.name)} (${escapeHtml(clientSignature.recipient_email)})<br>Signed at ${escapeHtml(clientSignature.signed_at)}<br>Signature method: ${escapeHtml(clientSignature.method)}<br>Reference: ${escapeHtml(clientSignature.request_id)}</p><p>${escapeHtml(clientSignature.consent)}</p><p>Original PDF SHA-256: ${escapeHtml(clientSignature.original_sha256)}</p></section>` : ""}
  ` : "";

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    @page { margin: 0; size: letter; }
    * { box-sizing: border-box; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
    body { margin: 0; background: #fff; color: #111; font-family: ${isInvoice ? '"Times New Roman", Times, serif' : 'Arial, sans-serif'}; }
    .page { min-height: 11in; width: 8.5in; padding: ${isInvoice ? "0.42in 0.625in" : "0.34in"}; }
    .keep, tr { break-inside: avoid; page-break-inside: avoid; }
    header.invoice { background: ${accent}; color: ${accentText}; font-size: 42px; font-weight: 700; line-height: 1.05; padding: 18px; text-align: center; }
    header.standard { border-bottom: 4px solid #14b8a6; display: flex; gap: 24px; justify-content: space-between; padding-bottom: 24px; }
    header.standard h1 { color: #404040; font-size: 36px; margin: 0 0 12px; }
    header.standard .company { font-size: 20px; font-weight: 700; text-align: right; }
    .meta { display: flex; font-size: 14px; justify-content: space-between; margin-top: 18px; }
    .boxes { display: grid; gap: 24px; grid-template-columns: 1fr 1fr; margin-top: 30px; }
    .box { background: #efefef; border: 1px solid ${border}; min-height: 90px; padding: 16px 18px; }
    .details { display: grid; gap: 24px; grid-template-columns: 1fr 1fr; margin-top: 28px; }
    .label { color: #0f766e; font-size: 12px; font-weight: 700; text-transform: uppercase; }
    table { border-collapse: collapse; font-size: 14px; margin-top: 26px; width: 100%; }
    th { background: ${accent}; color: ${accentText}; font-weight: 700; text-align: left; }
    th, td { border: 1px solid ${border}; padding: 10px 8px; vertical-align: top; }
    .right { text-align: right; }
    .center { text-align: center; }
    .sub-item { color: #525252; padding-left: 28px; }
    .package-contents { color: #525252; font-size: 12px; margin-top: 6px; }
    .package-contents ul { margin: 4px 0 0; padding-left: 18px; }
    .soft-row { background: #fafafa; }
    h2 { font-size: 14px; margin: 24px 0 8px; }
    .totals { border: 1px solid ${border}; font-size: 14px; margin: 24px 0 0 auto; max-width: 360px; width: 100%; }
    .totals div { display: grid; grid-template-columns: 1fr 160px; }
    .totals span { border-top: 1px solid ${border}; padding: 10px 12px; }
    .totals div:first-child span { border-top: 0; }
    .totals span:last-child { border-left: 1px solid ${border}; text-align: right; }
    .totals .total { font-weight: 700; }
    footer { border: 1px solid ${isInvoice ? border : "#e5e5e5"}; margin-top: 44px; max-width: ${isInvoice ? "420px" : "none"}; padding: ${isInvoice ? "16px 18px" : "24px 0 0"}; white-space: pre-line; }
    footer.standard { border-width: 1px 0 0; }
    .payment-methods { margin-top: 16px; }
    .payment-methods ul { margin: 6px 0 0; padding-left: 20px; }
    .receipt-image { border: 1px solid ${border}; display: block; max-height: 120px; max-width: 128px; object-fit: contain; }
    .receipt-page-note { color: #525252; font-size: 11px; margin-top: 5px; }
    .reimbursement-total td { background: #fafafa; }
    .receipt-page { break-before: page; page-break-before: always; display: flex; flex-direction: column; }
    .receipt-header { border-bottom: 1px solid ${border}; display: flex; font-size: 14px; justify-content: space-between; line-height: 1.35; padding-bottom: 12px; }
    .receipt-frame { align-items: center; display: flex; flex: 1; justify-content: center; min-height: 0; padding-top: 18px; }
    .receipt-full-image { display: block; max-height: 9.55in; max-width: 7.25in; object-fit: contain; }
    .signatures { display: grid; gap: 48px; grid-template-columns: 1fr 1fr; margin-top: 48px; }
    .signatures span { border-bottom: 1px solid #737373; display: block; height: 48px; }
    .signatures .signature-line { align-items: flex-end; display: flex; overflow: visible; padding: 0 0 2px 4px; }
    .signatures .date-line { align-items: flex-end; display: flex; font-size: 14px; height: 32px; padding: 0 0 6px 4px; }
    .signatures .signature-image { display: block; max-height: 38px; object-fit: contain; object-position: left bottom; width: 340px; }
    .signatures small { color: #737373; display: block; margin-top: 8px; }
    .typed-signature { font-family: cursive; font-size: 26px; overflow-wrap: anywhere; line-height: 1; }
    .signature-record { font-size: 10px; overflow-wrap: anywhere; margin-top: 24px; border-top: 1px solid #ddd; padding-top: 12px; }
    @media screen and (max-width: 820px) { .page { width: 100%; min-height: 0; padding: 16px; } header.standard h1 { font-size: 24px; } .signatures { gap: 16px; } }
  </style>
</head>
<body>
  <main class="page">
    ${isInvoice ? `
      <header class="invoice">${escapeHtml(document.title)}</header>
      <div class="meta"><strong>${escapeHtml(document.number)}</strong><div>Date sent: ${escapeHtml(formatDocumentDate(document.issue_date))}${document.due_date ? `<br>Payment due: ${escapeHtml(formatDocumentDate(document.due_date))}` : ""}</div></div>
      <section class="boxes keep">
        <div class="box"><strong>From</strong><br>${escapeHtml(document.company.name)}${document.company.tagline ? `<br>(${escapeHtml(document.company.tagline)})` : ""}</div>
        <div class="box"><strong>To</strong><br>${escapeHtml(document.client.name)}${document.client.email ? `<br>${escapeHtml(document.client.email)}` : ""}${document.client.phone ? `<br>${escapeHtml(document.client.phone)}` : ""}${document.show.venue ? `<br>Venue: ${escapeHtml(document.show.venue)}` : ""}</div>
      </section>
    ` : `
      <header class="standard keep">
        <div><h1>${escapeHtml(document.title)}</h1><div>${escapeHtml(document.number)}</div></div>
        <div class="company">${escapeHtml(document.company.name)}<br><small>${escapeHtml(document.company.tagline)}</small></div>
      </header>
      <section class="details keep">
        <div><div class="label">Bill To</div><strong>${escapeHtml(document.client.name)}</strong>${document.client.email ? `<br>${escapeHtml(document.client.email)}` : ""}${document.client.phone ? `<br>${escapeHtml(document.client.phone)}` : ""}</div>
        <div>Issue date: <strong>${escapeHtml(formatDocumentDate(document.issue_date))}</strong>${document.expiration_date ? `<br>Expires: <strong>${escapeHtml(formatDocumentDate(document.expiration_date))}</strong>` : ""}${document.due_date ? `<br>Due date: <strong>${escapeHtml(formatDocumentDate(document.due_date))}</strong>` : ""}</div>
      </section>
    `}
    <table>
      <thead><tr><th style="width: 90px;">Qty</th><th>Description</th>${showLineCosts ? `<th class="right" style="width: 120px;">Rate</th><th class="right" style="width: 120px;">Amount</th>` : ""}</tr></thead>
      <tbody>
        <tr class="keep"><td></td><td><strong>${escapeHtml(document.show.job)}</strong><br><small>${escapeHtml([formatDocumentDate(document.show.event_date), document.show.venue].filter(Boolean).join(" • "))}</small></td>${showLineCosts ? "<td></td><td></td>" : ""}</tr>
        ${rows || `<tr><td colspan="${showLineCosts ? 4 : 2}" class="center">No billable lines have been added to this show yet.</td></tr>`}
      </tbody>
    </table>
    ${actualLabor}
    ${reimbursements}
    <section class="totals keep">
      ${showLineCosts ? `<div><span>${document.totals.fixed_price_cents == null ? "Subtotal" : "Calculated subtotal"}</span><span>${escapeHtml(formatDocumentCurrency(document.totals.calculated_subtotal_cents))}</span></div>
      ${document.totals.fixed_price_cents != null && document.totals.fixed_price_savings_cents > 0 ? `<div><span>Discount (${escapeHtml(formatDocumentPercent(document.totals.fixed_price_discount_percent))}% off)</span><span>-${escapeHtml(formatDocumentCurrency(document.totals.fixed_price_savings_cents))}</span></div>` : ""}
      ${document.totals.discount_cents > 0 ? `<div><span>Additional discount (${escapeHtml(formatDocumentPercent(document.totals.discount_percent))}%)</span><span>-${escapeHtml(formatDocumentCurrency(document.totals.discount_cents))}</span></div>` : ""}
      ${document.totals.reimbursable_expense_total_cents > 0 ? `<div><span>Reimbursements</span><span>${escapeHtml(formatDocumentCurrency(document.totals.reimbursable_expense_total_cents))}</span></div>` : ""}` : ""}
      <div class="total"><span>Total</span><span>${escapeHtml(formatDocumentCurrency(document.totals.total_cents))}</span></div>
    </section>
    ${scheduledLabor}
    <footer class="${isInvoice ? "" : "standard"} keep">
      <strong>Terms</strong><br>${escapeHtml(document.terms)}
      ${paymentMethods}
    </footer>
    ${contractSignature}
  </main>
  ${receiptPages}
</body>
</html>`;
}

async function firstAccessiblePath(paths) {
  for (const candidate of paths) {
    try {
      await access(candidate);
      return candidate;
    } catch {}
  }

  return null;
}

async function chromeExecutablePath() {
  if (process.env.CHROME_PATH) {
    try {
      await access(process.env.CHROME_PATH);
      return process.env.CHROME_PATH;
    } catch {}
  }

  return firstAccessiblePath([
    "/usr/bin/chromium",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium-browser",
  ]);
}

export async function renderDocumentPdf(document) {
  const chromePath = await chromeExecutablePath();
  if (!chromePath) {
    throw new Error("Chrome or Chromium is required to render document PDFs.");
  }

  const tempDir = await mkdtemp(path.join(os.tmpdir(), "show-document-"));
  const htmlPath = path.join(tempDir, "document.html");
  const pdfPath = path.join(tempDir, safeDocumentFilename(document));
  const userDataDir = path.join(tempDir, "chrome-profile");

  try {
    await writeFile(htmlPath, documentHtml(document), "utf8");
    await execFileAsync(chromePath, [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      "--disable-crash-reporter",
      "--disable-crashpad",
      `--user-data-dir=${userDataDir}`,
      "--print-to-pdf-no-header",
      `--print-to-pdf=${pdfPath}`,
      `file://${htmlPath}`,
    ], { timeout: 30000 });

    return await readFile(pdfPath);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}

function normalizeHourValue(value) {
  if (value === null || value === undefined || value === "") return null;

  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) return undefined;
  return number;
}

function normalizeHourArray(value) {
  if (value == null) return [];
  if (!Array.isArray(value)) return undefined;

  const hours = [];
  for (const item of value) {
    const hour = normalizeHourValue(item);
    if (hour === null || hour === undefined) return undefined;
    hours.push(hour);
  }

  return hours;
}

function normalizeOvertimeDays(value) {
  if (value == null) return [];
  if (!Array.isArray(value)) return undefined;

  const dates = [];
  for (const item of value) {
    const date = cleanText(item);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return undefined;

    const parsed = new Date(`${date}T00:00:00Z`);
    if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
      return undefined;
    }

    dates.push(date);
  }

  return [...new Set(dates)];
}

function normalizeDateOnly(value) {
  const date = cleanText(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return undefined;

  const parsed = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) return undefined;

  return date;
}

function optionalBoolean(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "boolean") return undefined;
  return value;
}

function normalizeEffectiveRateChanges(value) {
  if (value == null) return [];
  if (!Array.isArray(value)) return undefined;

  const changes = [];
  for (const rawChange of value) {
    if (!rawChange || typeof rawChange !== "object" || Array.isArray(rawChange)) return undefined;

    const effectiveDate = normalizeDateOnly(rawChange.effective_date);
    if (!effectiveDate) return undefined;

    const rateCents = rawChange.rate_cents === null || rawChange.rate_cents === undefined || rawChange.rate_cents === ""
      ? null
      : normalizeMoneyCents(rawChange.rate_cents);
    const possibleMinimumHours = rawChange.possible_minimum_hours == null
      ? null
      : normalizeHourArray(rawChange.possible_minimum_hours);
    const flatMinimumHours = optionalBoolean(rawChange.flat_minimum_hours);
    const chargesByHour = optionalBoolean(rawChange.charges_by_hour);
    const hourlyRoundingThresholdMinutes = rawChange.hourly_rounding_threshold_minutes === null
      || rawChange.hourly_rounding_threshold_minutes === undefined
      || rawChange.hourly_rounding_threshold_minutes === ""
      ? null
      : Number(rawChange.hourly_rounding_threshold_minutes);

    if (rateCents === undefined) return undefined;
    if (possibleMinimumHours === undefined) return undefined;
    if (flatMinimumHours === undefined) return undefined;
    if (chargesByHour === undefined) return undefined;
    if (
      hourlyRoundingThresholdMinutes !== null
      && (
        !Number.isInteger(hourlyRoundingThresholdMinutes)
        || hourlyRoundingThresholdMinutes < 0
        || hourlyRoundingThresholdMinutes > 59
      )
    ) return undefined;

    changes.push({
      effective_date: effectiveDate,
      ...(rateCents !== null ? { rate_cents: rateCents } : {}),
      ...(possibleMinimumHours !== null ? { possible_minimum_hours: possibleMinimumHours } : {}),
      ...(flatMinimumHours !== null ? { flat_minimum_hours: flatMinimumHours } : {}),
      ...(chargesByHour !== null ? { charges_by_hour: chargesByHour } : {}),
      ...(hourlyRoundingThresholdMinutes !== null ? { hourly_rounding_threshold_minutes: hourlyRoundingThresholdMinutes } : {}),
    });
  }

  return changes.sort((a, b) => a.effective_date.localeCompare(b.effective_date));
}

function normalizeTimeOfDay(value) {
  const minutes = parseTimeOfDayMinutes(value);
  return minutes == null ? undefined : formatTimeOfDay(minutes);
}

function normalizeOvertimeTimeRanges(value) {
  if (value == null) return [];
  if (!Array.isArray(value)) return undefined;

  const ranges = [];
  for (const rawRange of value) {
    if (!rawRange || typeof rawRange !== "object" || Array.isArray(rawRange)) {
      return undefined;
    }

    const start = normalizeTimeOfDay(rawRange.start);
    const end = normalizeTimeOfDay(rawRange.end);
    if (!start || !end || start === end) return undefined;

    const parsedStart = parseTimeOfDayMinutes(start);
    const parsedEnd = parseTimeOfDayMinutes(end);
    const normalizedStart = parsedStart === 12 * 60 && parsedEnd != null && parsedEnd < parsedStart
      ? "00:00"
      : start;

    if (normalizedStart === end) return undefined;
    ranges.push({ start: normalizedStart, end });
  }

  return ranges;
}

export function normalizeLaborRate(body) {
  const name = cleanText(body.name);
  const rateCents = Number(body.rate_cents);
  const paysBeforeScheduledTime = body.pays_before_scheduled_time === true;
  const chargesByHour = body.charges_by_hour === true;
  const flatMinimumHours = body.flat_minimum_hours === true;
  const hourlyRoundingThresholdMinutes = body.hourly_rounding_threshold_minutes == null
    ? 1
    : Number(body.hourly_rounding_threshold_minutes);
  const possibleMinimumHours = normalizeHourArray(body.possible_minimum_hours);
  const effectiveRateChanges = normalizeEffectiveRateChanges(body.effective_rate_changes);
  const overtimeDays = normalizeOvertimeDays(body.overtime_days);
  const overtimeTimeRanges = normalizeOvertimeTimeRanges(body.overtime_time_ranges);
  const overtimeAfterHours = normalizeHourValue(body.overtime_after_hours);
  const doubleTimeAfterHours = normalizeHourValue(body.double_time_after_hours);
  const twoPointFiveTimeAfterHours = normalizeHourValue(body.two_point_five_time_after_hours);
  const tripleTimeAfterHours = normalizeHourValue(body.triple_time_after_hours);
  const rawBonuses = body.bonuses == null ? [] : body.bonuses;

  if (!name || !Number.isInteger(rateCents) || rateCents < 0) return { error: "invalid_labor_rate" };
  if (
    !Number.isInteger(hourlyRoundingThresholdMinutes)
    || hourlyRoundingThresholdMinutes < 0
    || hourlyRoundingThresholdMinutes > 59
  ) return { error: "invalid_hourly_rounding_threshold_minutes" };
  if (!possibleMinimumHours) return { error: "invalid_minimum_hours" };
  if (!effectiveRateChanges) return { error: "invalid_effective_rate_changes" };
  if (!overtimeDays) return { error: "invalid_overtime_days" };
  if (!overtimeTimeRanges) return { error: "invalid_overtime_time_ranges" };
  if (overtimeAfterHours === undefined) return { error: "invalid_overtime_after_hours" };
  if (doubleTimeAfterHours === undefined) return { error: "invalid_double_time_after_hours" };
  if (twoPointFiveTimeAfterHours === undefined) return { error: "invalid_two_point_five_time_after_hours" };
  if (tripleTimeAfterHours === undefined) return { error: "invalid_triple_time_after_hours" };
  if (!Array.isArray(rawBonuses)) return { error: "invalid_labor_rate_bonuses" };

  const bonuses = [];
  for (const rawBonus of rawBonuses) {
    if (!rawBonus || typeof rawBonus !== "object" || Array.isArray(rawBonus)) {
      return { error: "invalid_labor_rate_bonus" };
    }

    const bonusName = cleanText(rawBonus.name);
    const amountCents = normalizeMoneyCents(rawBonus.amount_cents);

    if (!bonusName) return { error: "invalid_labor_rate_bonus" };
    if (amountCents === undefined) return { error: "invalid_labor_rate_bonus_amount" };

    bonuses.push({
      name: bonusName,
      amountCents,
    });
  }

  return {
    laborRate: {
      name,
      rateCents,
      paysBeforeScheduledTime,
      chargesByHour,
      flatMinimumHours,
      hourlyRoundingThresholdMinutes,
      possibleMinimumHours,
      effectiveRateChanges,
      overtimeDays,
      overtimeTimeRanges,
      overtimeAfterHours,
      doubleTimeAfterHours,
      twoPointFiveTimeAfterHours,
      tripleTimeAfterHours,
      bonuses,
    },
  };
}

function normalizeMoneyCents(value) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 0) return undefined;
  return number;
}

function normalizeOptionalMoneyCents(value) {
  if (value == null || value === "") return null;
  return normalizeMoneyCents(value);
}

function normalizeDiscountPercent(value) {
  if (value == null || value === "") return 0;

  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || number > 100) return undefined;
  return Math.round(number * 100) / 100;
}

export function normalizeInventoryItem(body) {
  const name = cleanText(body.name);
  const legacyBarcode = cleanText(body.barcode);
  const rawBarcodes = Array.isArray(body.barcodes) ? body.barcodes : [];
  const barcodes = [...rawBarcodes, legacyBarcode]
    .map((barcode) => cleanText(barcode))
    .filter(Boolean);
  const uniqueBarcodes = [...new Set(barcodes)];
  const totalQuantity = Number(body.total_quantity);
  const costCents = normalizeMoneyCents(body.cost_cents);
  if (body.is_container != null && typeof body.is_container !== "boolean") return { error: "invalid_is_container" };
  if (body.is_rentable != null && typeof body.is_rentable !== "boolean") return { error: "invalid_is_rentable" };
  const isContainer = body.is_container === true;
  if (isContainer && uniqueBarcodes.length > 1) return { error: "container_requires_single_barcode" };
  const isRentable = !isContainer && body.is_rentable !== false;
  const defaultRentalPriceCents = isRentable ? normalizeMoneyCents(body.default_rental_price_cents) : 0;
  const linkedItems = normalizeInventoryRelations(body.linked_items);
  const contents = normalizeInventoryRelations(body.contents);
  if (linkedItems.error) return linkedItems;
  if (contents.error) return contents;
  if (!isContainer && contents.items?.length) return { error: "only_containers_have_contents" };

  if (!name) return { error: "invalid_inventory_item" };
  if (!Number.isInteger(totalQuantity) || totalQuantity < 0) return { error: "invalid_total_quantity" };
  if (costCents === undefined) return { error: "invalid_cost" };
  if (defaultRentalPriceCents === undefined) return { error: "invalid_default_rental_price" };

  return {
    inventoryItem: {
      name,
      barcodes: uniqueBarcodes,
      totalQuantity,
      costCents,
      defaultRentalPriceCents,
      isContainer,
      isRentable,
      linkedItems: linkedItems.items,
      contents: contents.items,
    },
  };
}

function normalizeInventoryRelations(value) {
  // Omitted relationships are preserved on updates from older clients.
  if (value == null) return { items: null };
  if (!Array.isArray(value)) return { error: "invalid_inventory_relations" };
  const items = [];
  const seen = new Set();
  for (const relation of value) {
    const inventoryItemId = cleanText(relation?.inventory_item_id);
    const quantity = Number(relation?.quantity);
    if (!uuidPattern.test(inventoryItemId)) return { error: "invalid_inventory_item_id" };
    if (!Number.isInteger(quantity) || quantity <= 0 || quantity > 2147483647) return { error: "invalid_quantity" };
    if (seen.has(inventoryItemId)) return { error: "duplicate_inventory_relation" };
    seen.add(inventoryItemId);
    items.push({ inventoryItemId, quantity });
  }
  return { items };
}

export function normalizeVenue(body) {
  const name = cleanText(body.name);
  const addressLine1 = cleanText(body.address_line1) || null;
  const addressLine2 = cleanText(body.address_line2) || null;
  const city = cleanText(body.city) || null;
  const state = cleanText(body.state) || null;
  const postalCode = cleanText(body.postal_code) || null;
  const contactName = cleanText(body.contact_name) || null;
  const contactEmail = cleanText(body.contact_email) || null;
  const contactPhone = cleanText(body.contact_phone) || null;
  const loadInNotes = cleanText(body.load_in_notes) || null;
  const parkingNotes = cleanText(body.parking_notes) || null;
  const powerNotes = cleanText(body.power_notes) || null;

  if (!name) return { error: "invalid_venue" };
  if (contactEmail && !isEmail(contactEmail)) return { error: "invalid_venue_email" };

  return {
    venue: {
      name,
      addressLine1,
      addressLine2,
      city,
      state,
      postalCode,
      contactName,
      contactEmail,
      contactPhone,
      loadInNotes,
      parkingNotes,
      powerNotes,
    },
  };
}

export function splitName(name) {
  const parts = cleanText(name).split(/\s+/).filter(Boolean);
  return {
    firstName: parts[0] ?? null,
    lastName: parts.length > 1 ? parts.slice(1).join(" ") : null,
  };
}

export function normalizeClientInput(body) {
  const email = cleanText(body.email).toLowerCase() || null;
  const firstName = cleanText(body.first_name) || null;
  const lastName = cleanText(body.last_name) || null;
  const companyName = cleanText(body.company_name) || null;
  const phone = cleanText(body.phone) || null;
  const hasPhone = Object.prototype.hasOwnProperty.call(body, "phone");

  if (!firstName && !companyName) return { error: "invalid_client_name" };
  if (email && !isEmail(email)) return { error: "invalid_client_email" };

  return {
    client: {
      email,
      firstName,
      lastName,
      companyName,
      phone,
      hasPhone,
    },
  };
}

export function normalizeClientUserIds(value) {
  if (value == null) return [];
  if (!Array.isArray(value)) return undefined;

  const ids = [];
  for (const item of value) {
    const id = cleanText(item);
    if (!uuidPattern.test(id)) return undefined;
    ids.push(id);
  }

  return [...new Set(ids)];
}

export async function getOrCreateClientUser(client, { email, firstName = null, lastName = null, companyName = null, phone = null }) {
  const cleanEmail = cleanText(email).toLowerCase() || null;
  const cleanPhone = cleanText(phone) || null;
  const cleanCompanyName = cleanText(companyName) || null;

  if (cleanEmail) {
    const existing = await client.query(
      `select id from users where email = $1`,
      [cleanEmail]
    );

    if (existing.rows[0]) {
      if (cleanPhone || cleanCompanyName) {
        await client.query(
          `
            update users
            set
              phone = coalesce($2, phone),
              company_name = coalesce($3, company_name)
            where id = $1
          `,
          [existing.rows[0].id, cleanPhone, cleanCompanyName]
        );
      }
      return existing.rows[0].id;
    }
  }

  const created = await client.query(
    `
      insert into users (email, first_name, last_name, company_name, phone, is_created, created_at)
      values ($1, $2, $3, $4, $5, false, null)
      returning id
    `,
    [cleanEmail, firstName, lastName, cleanCompanyName, cleanPhone]
  );

  return created.rows[0].id;
}

export async function replaceShowClients(client, showId, clientUserIds) {
  await client.query(`delete from show_clients where show_id = $1`, [showId]);

  if (clientUserIds.length > 0) {
    const params = [];
    const placeholders = [];
    let index = 1;

    for (const clientUserId of clientUserIds) {
      params.push(showId, clientUserId);
      placeholders.push(`($${index++}, $${index++})`);
    }

    await client.query(
      `
        insert into show_clients (show_id, client_user_id)
        values ${placeholders.join(", ")}
        on conflict do nothing
      `,
      params
    );
  }

  await client.query(
    `
      update shows
      set client_user_id = $2,
          updated_at = now()
      where id = $1
    `,
    [showId, clientUserIds[0] ?? null]
  );
}

export async function listClients(req, res) {
  try {
    const result = await pool.query(
      `
        select
          id,
          email,
          first_name,
          last_name,
          company_name,
          phone,
          is_created,
          created_at
        from users
        order by lower(coalesce(first_name || ' ' || last_name, company_name, email)), lower(email)
      `
    );

    return res.json({ clients: result.rows });
  } catch (err) {
    logRequestError(req, err, "Listing clients failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function createClient(req, res) {
  const normalized = normalizeClientInput(req.body ?? {});
  if (normalized.error) return res.status(400).json({ error: normalized.error });

  const input = normalized.client;
  const client = await pool.connect();

  try {
    await client.query("begin");
    const clientUserId = await getOrCreateClientUser(client, input);
    const result = await client.query(
      `
        update users
        set
          email = coalesce($4, email),
          first_name = coalesce($2, first_name),
          last_name = coalesce($3, last_name),
          company_name = coalesce($7, company_name),
          phone = case when $6 then $5 else phone end
        where id = $1
        returning id, email, first_name, last_name, company_name, phone, is_created, created_at
      `,
      [clientUserId, input.firstName, input.lastName, input.email, input.phone, input.hasPhone, input.companyName]
    );

    await client.query("commit");
    return res.status(201).json({ client: result.rows[0] });
  } catch (err) {
    try {
      await client.query("rollback");
    } catch {}
    logRequestError(req, err, "Creating client failed");
    return res.status(500).json({ error: "server_error" });
  } finally {
    client.release();
  }
}

export async function updateClient(req, res) {
  const id = cleanText(req.params.id);
  if (!uuidPattern.test(id)) return res.status(400).json({ error: "invalid_client_id" });

  const normalized = normalizeClientInput(req.body ?? {});
  if (normalized.error) return res.status(400).json({ error: normalized.error });

  const input = normalized.client;

  try {
    const existing = await pool.query(
      `select id from users where id = $1`,
      [id]
    );
    if (existing.rowCount === 0) return res.status(404).json({ error: "not_found" });

    const result = await pool.query(
      `
        update users
        set
          email = $2,
          first_name = $3,
          last_name = $4,
          company_name = $7,
          phone = case when $6 then $5 else phone end
        where id = $1
        returning id, email, first_name, last_name, company_name, phone, is_created, created_at
      `,
      [id, input.email, input.firstName, input.lastName, input.phone, input.hasPhone, input.companyName]
    );

    return res.json({ client: result.rows[0] });
  } catch (err) {
    if (err.code === "23505") {
      return res.status(409).json({ error: "email_exists" });
    }
    logRequestError(req, err, "Updating client failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function deleteClient(req, res) {
  const id = cleanText(req.params.id);
  if (!uuidPattern.test(id)) return res.status(400).json({ error: "invalid_client_id" });
  if (id === req.session?.user?.id) return res.status(400).json({ error: "cannot_delete_current_user" });

  try {
    const existing = await pool.query(
      `select is_created from users where id = $1`,
      [id]
    );
    const user = existing.rows[0];
    if (!user) return res.status(404).json({ error: "not_found" });
    if (user.is_created) return res.status(400).json({ error: "cannot_delete_registered_user" });

    await pool.query(`delete from users where id = $1`, [id]);
    return res.json({ ok: true });
  } catch (err) {
    logRequestError(req, err, "Deleting client failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function listVenues(req, res) {
  try {
    const result = await pool.query(
      `
        select
          id,
          name,
          address_line1,
          address_line2,
          city,
          state,
          postal_code,
          contact_name,
          contact_email,
          contact_phone,
          load_in_notes,
          parking_notes,
          power_notes,
          created_at,
          updated_at
        from venues
        order by lower(name), name
      `
    );

    return res.json({ venues: result.rows });
  } catch (err) {
    logRequestError(req, err, "Listing venues failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function createVenue(req, res) {
  const normalized = normalizeVenue(req.body ?? {});
  if (normalized.error) return res.status(400).json({ error: normalized.error });

  const venue = normalized.venue;

  try {
    const result = await pool.query(
      `
        insert into venues (
          name,
          address_line1,
          address_line2,
          city,
          state,
          postal_code,
          contact_name,
          contact_email,
          contact_phone,
          load_in_notes,
          parking_notes,
          power_notes
        )
        values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
        returning
          id,
          name,
          address_line1,
          address_line2,
          city,
          state,
          postal_code,
          contact_name,
          contact_email,
          contact_phone,
          load_in_notes,
          parking_notes,
          power_notes,
          created_at,
          updated_at
      `,
      [
        venue.name,
        venue.addressLine1,
        venue.addressLine2,
        venue.city,
        venue.state,
        venue.postalCode,
        venue.contactName,
        venue.contactEmail,
        venue.contactPhone,
        venue.loadInNotes,
        venue.parkingNotes,
        venue.powerNotes,
      ]
    );

    return res.status(201).json({ venue: result.rows[0] });
  } catch (err) {
    logRequestError(req, err, "Creating venue failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function updateVenue(req, res) {
  const id = cleanText(req.params.id);
  if (!uuidPattern.test(id)) return res.status(400).json({ error: "invalid_venue_id" });

  const normalized = normalizeVenue(req.body ?? {});
  if (normalized.error) return res.status(400).json({ error: normalized.error });

  const venue = normalized.venue;

  try {
    const result = await pool.query(
      `
        update venues
        set
          name = $2,
          address_line1 = $3,
          address_line2 = $4,
          city = $5,
          state = $6,
          postal_code = $7,
          contact_name = $8,
          contact_email = $9,
          contact_phone = $10,
          load_in_notes = $11,
          parking_notes = $12,
          power_notes = $13,
          updated_at = now()
        where id = $1
        returning
          id,
          name,
          address_line1,
          address_line2,
          city,
          state,
          postal_code,
          contact_name,
          contact_email,
          contact_phone,
          load_in_notes,
          parking_notes,
          power_notes,
          created_at,
          updated_at
      `,
      [
        id,
        venue.name,
        venue.addressLine1,
        venue.addressLine2,
        venue.city,
        venue.state,
        venue.postalCode,
        venue.contactName,
        venue.contactEmail,
        venue.contactPhone,
        venue.loadInNotes,
        venue.parkingNotes,
        venue.powerNotes,
      ]
    );

    if (result.rowCount === 0) return res.status(404).json({ error: "not_found" });
    return res.json({ venue: result.rows[0] });
  } catch (err) {
    logRequestError(req, err, "Updating venue failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function deleteVenue(req, res) {
  const id = cleanText(req.params.id);
  if (!uuidPattern.test(id)) return res.status(400).json({ error: "invalid_venue_id" });

  try {
    const result = await pool.query(`delete from venues where id = $1`, [id]);
    if (result.rowCount === 0) return res.status(404).json({ error: "not_found" });
    return res.json({ ok: true });
  } catch (err) {
    logRequestError(req, err, "Deleting venue failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export function normalizePackage(body) {
  const packageName = cleanText(body.package_name);
  const rawItems = Array.isArray(body.items) ? body.items : undefined;
  const defaultRentalPriceCents = body.default_rental_price_cents == null
    ? null
    : normalizeMoneyCents(body.default_rental_price_cents);

  if (!packageName) return { error: "invalid_package" };
  if (rawItems === undefined) return { error: "invalid_package_items" };
  if (defaultRentalPriceCents === undefined) return { error: "invalid_default_rental_price" };

  const items = [];
  const seenItemIds = new Set();

  for (const rawItem of rawItems) {
    const inventoryItemId = cleanText(rawItem?.inventory_item_id);
    const quantity = Number(rawItem?.quantity);

    if (!uuidPattern.test(inventoryItemId)) return { error: "invalid_inventory_item_id" };
    if (!Number.isSafeInteger(quantity) || quantity <= 0 || quantity > 2147483647) return { error: "invalid_quantity" };
    if (seenItemIds.has(inventoryItemId)) return { error: "duplicate_inventory_item" };

    seenItemIds.add(inventoryItemId);
    items.push({ inventoryItemId, quantity });
  }

  return {
    package: {
      packageName,
      defaultRentalPriceCents,
      items,
    },
  };
}

export const laborRateSelect = `
  select
    lr.id,
    lr.name,
    lr.rate_cents,
    lr.pays_before_scheduled_time,
    lr.charges_by_hour,
    lr.flat_minimum_hours,
    lr.hourly_rounding_threshold_minutes,
    lr.possible_minimum_hours,
    lr.effective_rate_changes,
    lr.overtime_days,
    lr.overtime_time_ranges,
    lr.overtime_after_hours,
    lr.double_time_after_hours,
    lr.two_point_five_time_after_hours,
    lr.triple_time_after_hours,
    lr.created_at,
    lr.updated_at,
    coalesce(
      json_agg(
        json_build_object(
          'id', lrb.id,
          'name', lrb.name,
          'amount_cents', lrb.amount_cents
        )
        order by lower(lrb.name), lrb.name
      ) filter (where lrb.id is not null),
      '[]'::json
    ) as bonuses
  from labor_rates lr
  left join labor_rate_bonuses lrb on lrb.labor_rate_id = lr.id
`;

export const inventoryItemSelect = `
  select
    id,
    name,
    is_rentable,
    is_container,
    coalesce((
      select json_agg(json_build_object('inventory_item_id', r.related_item_id, 'quantity', r.quantity) order by r.related_item_id)
      from inventory_item_relations r
      where r.inventory_item_id = inventory_item.id and r.relation_type = 'linked'
    ), '[]'::json) as linked_items,
    coalesce((
      select json_agg(json_build_object('inventory_item_id', r.related_item_id, 'quantity', r.quantity) order by r.related_item_id)
      from inventory_item_relations r
      where r.inventory_item_id = inventory_item.id and r.relation_type = 'contents'
    ), '[]'::json) as contents,
    coalesce(
      (
        select json_agg(iib.barcode order by iib.created_at, iib.barcode)
        from inventory_item_barcodes iib
        where iib.inventory_item_id = inventory_item.id
      ),
      '[]'::json
    ) as barcodes,
    total_quantity,
    cost_cents,
    default_rental_price_cents,
    created_at,
    updated_at
  from inventory_item
`;

export const packageSelect = `
  select
    p.id,
    p.package_name,
    p.default_rental_price_cents,
    p.created_at,
    p.updated_at,
    coalesce(
      json_agg(
        json_build_object(
          'inventory_item_id', pii.inventory_item_id,
          'quantity', pii.quantity,
          'name', ii.name,
          'default_rental_price_cents', ii.default_rental_price_cents
        )
        order by lower(ii.name), ii.name
      ) filter (where pii.inventory_item_id is not null),
      '[]'::json
    ) as items
  from packages p
  left join package_inventory_items pii on pii.package_id = p.id
  left join inventory_item ii on ii.id = pii.inventory_item_id
`;

export async function getPackageItemPriceSum(client, items) {
  if (items.length === 0) return 0;

  const itemIds = items.map((item) => item.inventoryItemId);
  const result = await client.query(
    `
      select id, default_rental_price_cents
      from inventory_item
      where id = any($1::uuid[]) and is_rentable and not is_container
      for share
    `,
    [itemIds]
  );
  const priceById = new Map(result.rows.map((row) => [row.id, row.default_rental_price_cents]));

  if (priceById.size !== itemIds.length) return undefined;

  return items.reduce((total, item) => (
    total + priceById.get(item.inventoryItemId) * item.quantity
  ), 0);
}

export async function replacePackageItems(client, packageId, items) {
  await client.query(`delete from package_inventory_items where package_id = $1`, [packageId]);

  if (items.length === 0) return;

  const params = [];
  const placeholders = [];
  let index = 1;

  for (const item of items) {
    params.push(packageId, item.inventoryItemId, item.quantity);
    placeholders.push(`($${index++}, $${index++}, $${index++})`);
  }

  await client.query(
    `
      insert into package_inventory_items (package_id, inventory_item_id, quantity)
      values ${placeholders.join(", ")}
    `,
    params
  );
}

export async function replaceLaborRateBonuses(client, laborRateId, bonuses) {
  await client.query(`delete from labor_rate_bonuses where labor_rate_id = $1`, [laborRateId]);

  if (bonuses.length === 0) return;

  const params = [];
  const placeholders = [];
  let index = 1;

  for (const bonus of bonuses) {
    params.push(laborRateId, bonus.name, bonus.amountCents);
    placeholders.push(`($${index++}, $${index++}, $${index++})`);
  }

  await client.query(
    `
      insert into labor_rate_bonuses (labor_rate_id, name, amount_cents)
      values ${placeholders.join(", ")}
    `,
    params
  );
}

export async function selectLaborRateById(client, laborRateId) {
  const result = await client.query(
    `
      ${laborRateSelect}
      where lr.id = $1
      group by lr.id
    `,
    [laborRateId]
  );

  return result.rows[0] ?? null;
}

export async function listLaborRates(req, res) {
  try {
    const result = await pool.query(`
      ${laborRateSelect}
      where lr.deleted_at is null
      group by lr.id
      order by lower(lr.name), lr.name, lr.rate_cents
    `);
    return res.json({ labor_rates: result.rows });
  } catch (err) {
    logRequestError(req, err, "Listing labor rates failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function createLaborRate(req, res) {
  const normalized = normalizeLaborRate(req.body ?? {});
  if (normalized.error) return res.status(400).json({ error: normalized.error });

  const rate = normalized.laborRate;

  const client = await pool.connect();

  try {
    await client.query("begin");

    const result = await client.query(
      `
        insert into labor_rates (
          name,
          rate_cents,
          pays_before_scheduled_time,
          charges_by_hour,
          flat_minimum_hours,
          hourly_rounding_threshold_minutes,
          possible_minimum_hours,
          effective_rate_changes,
          overtime_days,
          overtime_time_ranges,
          overtime_after_hours,
          double_time_after_hours,
          two_point_five_time_after_hours,
          triple_time_after_hours
        )
        values ($1, $2, $3, $4, $5, $6, $7::numeric(6,2)[], $8::jsonb, $9::text[], $10::jsonb, $11, $12, $13, $14)
        returning *
      `,
      [
        rate.name,
        rate.rateCents,
        rate.paysBeforeScheduledTime,
        rate.chargesByHour,
        rate.flatMinimumHours,
        rate.hourlyRoundingThresholdMinutes,
        rate.possibleMinimumHours,
        JSON.stringify(rate.effectiveRateChanges),
        rate.overtimeDays,
        JSON.stringify(rate.overtimeTimeRanges),
        rate.overtimeAfterHours,
        rate.doubleTimeAfterHours,
        rate.twoPointFiveTimeAfterHours,
        rate.tripleTimeAfterHours,
      ]
    );

    const laborRateId = result.rows[0].id;
    await replaceLaborRateBonuses(client, laborRateId, rate.bonuses);

    const laborRate = await selectLaborRateById(client, laborRateId);
    await client.query("commit");

    return res.status(201).json({ labor_rate: laborRate });
  } catch (err) {
    try {
      await client.query("rollback");
    } catch {}
    logRequestError(req, err, "Creating labor rate failed");
    return res.status(500).json({ error: "server_error" });
  } finally {
    client.release();
  }
}

export async function updateLaborRate(req, res) {
  const id = cleanText(req.params.id);
  if (!uuidPattern.test(id)) return res.status(400).json({ error: "invalid_labor_rate_id" });

  const normalized = normalizeLaborRate(req.body ?? {});
  if (normalized.error) return res.status(400).json({ error: normalized.error });

  const rate = normalized.laborRate;

  const client = await pool.connect();

  try {
    await client.query("begin");

    const result = await client.query(
      `
        update labor_rates
        set
          name = $2,
          rate_cents = $3,
          pays_before_scheduled_time = $4,
          charges_by_hour = $5,
          flat_minimum_hours = $6,
          hourly_rounding_threshold_minutes = $7,
          possible_minimum_hours = $8::numeric(6,2)[],
          effective_rate_changes = $9::jsonb,
          overtime_days = $10::text[],
          overtime_time_ranges = $11::jsonb,
          overtime_after_hours = $12,
          double_time_after_hours = $13,
          two_point_five_time_after_hours = $14,
          triple_time_after_hours = $15,
          updated_at = now()
        where id = $1 and deleted_at is null
        returning *
      `,
      [
        id,
        rate.name,
        rate.rateCents,
        rate.paysBeforeScheduledTime,
        rate.chargesByHour,
        rate.flatMinimumHours,
        rate.hourlyRoundingThresholdMinutes,
        rate.possibleMinimumHours,
        JSON.stringify(rate.effectiveRateChanges),
        rate.overtimeDays,
        JSON.stringify(rate.overtimeTimeRanges),
        rate.overtimeAfterHours,
        rate.doubleTimeAfterHours,
        rate.twoPointFiveTimeAfterHours,
        rate.tripleTimeAfterHours,
      ]
    );

    if (result.rowCount === 0) {
      await client.query("rollback");
      return res.status(404).json({ error: "not_found" });
    }

    await replaceLaborRateBonuses(client, id, rate.bonuses);

    const laborRate = await selectLaborRateById(client, id);
    await client.query("commit");

    return res.json({ labor_rate: laborRate });
  } catch (err) {
    try {
      await client.query("rollback");
    } catch {}
    logRequestError(req, err, "Updating labor rate failed");
    return res.status(500).json({ error: "server_error" });
  } finally {
    client.release();
  }
}

export async function deleteLaborRate(req, res) {
  const id = cleanText(req.params.id);
  if (!uuidPattern.test(id)) return res.status(400).json({ error: "invalid_labor_rate_id" });

  try {
    const result = await pool.query(`update labor_rates set deleted_at = now() where id = $1 and deleted_at is null`, [id]);
    if (result.rowCount === 0) return res.status(404).json({ error: "not_found" });
    return res.json({ ok: true });
  } catch (err) {
    logRequestError(req, err, "Deleting labor rate failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function listInventoryItems(req, res) {
  try {
    const result = await pool.query(`${inventoryItemSelect} order by lower(name), name`);
    return res.json({ inventory_items: result.rows });
  } catch (err) {
    logRequestError(req, err, "Listing inventory items failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function createInventoryItem(req, res) {
  const normalized = normalizeInventoryItem(req.body ?? {});
  if (normalized.error) return res.status(400).json({ error: normalized.error });

  const item = normalized.inventoryItem;

  try {
    const result = await pool.query(
      `
        insert into inventory_item (
          name,
          total_quantity,
          cost_cents,
          default_rental_price_cents
        )
        values ($1, $2, $3, $4)
        returning *
      `,
      [
        item.name,
        item.totalQuantity,
        item.costCents,
        item.defaultRentalPriceCents,
      ]
    );

    return res.status(201).json({ inventory_item: result.rows[0] });
  } catch (err) {
    if (err?.code === "23505" && (err?.constraint === "inventory_item_barcode_unique_idx" || err?.constraint === "inventory_item_barcodes_barcode_key")) {
      return res.status(409).json({ error: "duplicate_barcode" });
    }

    logRequestError(req, err, "Creating inventory item failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function updateInventoryItem(req, res) {
  const id = cleanText(req.params.id);
  if (!uuidPattern.test(id)) return res.status(400).json({ error: "invalid_inventory_item_id" });

  const normalized = normalizeInventoryItem(req.body ?? {});
  if (normalized.error) return res.status(400).json({ error: normalized.error });

  const item = normalized.inventoryItem;

  try {
    const result = await pool.query(
      `
        update inventory_item
        set
          name = $2,
          total_quantity = $3,
          cost_cents = $4,
          default_rental_price_cents = $5,
          updated_at = now()
        where id = $1
        returning *
      `,
      [
        id,
        item.name,
        item.totalQuantity,
        item.costCents,
        item.defaultRentalPriceCents,
      ]
    );

    if (result.rowCount === 0) return res.status(404).json({ error: "not_found" });
    return res.json({ inventory_item: result.rows[0] });
  } catch (err) {
    if (err?.code === "23505" && (err?.constraint === "inventory_item_barcode_unique_idx" || err?.constraint === "inventory_item_barcodes_barcode_key")) {
      return res.status(409).json({ error: "duplicate_barcode" });
    }

    logRequestError(req, err, "Updating inventory item failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function deleteInventoryItem(req, res) {
  const id = cleanText(req.params.id);
  if (!uuidPattern.test(id)) return res.status(400).json({ error: "invalid_inventory_item_id" });

  try {
    const result = await pool.query(`delete from inventory_item where id = $1`, [id]);
    if (result.rowCount === 0) return res.status(404).json({ error: "not_found" });
    return res.json({ ok: true });
  } catch (err) {
    logRequestError(req, err, "Deleting inventory item failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function listPackages(req, res) {
  try {
    const result = await pool.query(`
      ${packageSelect}
      group by p.id
      order by lower(p.package_name), p.package_name
    `);
    return res.json({ packages: result.rows });
  } catch (err) {
    logRequestError(req, err, "Listing packages failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function createPackage(req, res) {
  const normalized = normalizePackage(req.body ?? {});
  if (normalized.error) return res.status(400).json({ error: normalized.error });

  const packageInput = normalized.package;
  const client = await pool.connect();

  try {
    await client.query("begin");

    const summedPriceCents = await getPackageItemPriceSum(client, packageInput.items);
    if (summedPriceCents === undefined) {
      await client.query("rollback");
      return res.status(400).json({ error: "invalid_inventory_item_id" });
    }

    const result = await client.query(
      `
        insert into packages (
          package_name,
          default_rental_price_cents
        )
        values ($1, $2)
        returning *
      `,
      [
        packageInput.packageName,
        packageInput.defaultRentalPriceCents ?? summedPriceCents,
      ]
    );

    const packageId = result.rows[0].id;
    await replacePackageItems(client, packageId, packageInput.items);

    const packageResult = await client.query(
      `
        ${packageSelect}
        where p.id = $1
        group by p.id
      `,
      [packageId]
    );

    await client.query("commit");
    return res.status(201).json({ package: packageResult.rows[0] });
  } catch (err) {
    try {
      await client.query("rollback");
    } catch {}
    logRequestError(req, err, "Creating package failed");
    return res.status(500).json({ error: "server_error" });
  } finally {
    client.release();
  }
}

export async function updatePackage(req, res) {
  const id = cleanText(req.params.id);
  if (!uuidPattern.test(id)) return res.status(400).json({ error: "invalid_package_id" });

  const normalized = normalizePackage(req.body ?? {});
  if (normalized.error) return res.status(400).json({ error: normalized.error });

  const packageInput = normalized.package;
  const client = await pool.connect();

  try {
    await client.query("begin");

    const summedPriceCents = await getPackageItemPriceSum(client, packageInput.items);
    if (summedPriceCents === undefined) {
      await client.query("rollback");
      return res.status(400).json({ error: "invalid_inventory_item_id" });
    }

    const updateResult = await client.query(
      `
        update packages
        set
          package_name = $2,
          default_rental_price_cents = $3,
          updated_at = now()
        where id = $1
        returning *
      `,
      [
        id,
        packageInput.packageName,
        packageInput.defaultRentalPriceCents ?? summedPriceCents,
      ]
    );

    if (updateResult.rowCount === 0) {
      await client.query("rollback");
      return res.status(404).json({ error: "not_found" });
    }

    await replacePackageItems(client, id, packageInput.items);

    const packageResult = await client.query(
      `
        ${packageSelect}
        where p.id = $1
        group by p.id
      `,
      [id]
    );

    await client.query("commit");
    return res.json({ package: packageResult.rows[0] });
  } catch (err) {
    try {
      await client.query("rollback");
    } catch {}
    logRequestError(req, err, "Updating package failed");
    return res.status(500).json({ error: "server_error" });
  } finally {
    client.release();
  }
}

export async function deletePackage(req, res) {
  const id = cleanText(req.params.id);
  if (!uuidPattern.test(id)) return res.status(400).json({ error: "invalid_package_id" });

  try {
    const result = await pool.query(`delete from packages where id = $1`, [id]);
    if (result.rowCount === 0) return res.status(404).json({ error: "not_found" });
    return res.json({ ok: true });
  } catch (err) {
    logRequestError(req, err, "Deleting package failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function createQuoteRequest(req, res) {
  const body = req.body ?? {};

  const name = cleanText(body.name);
  const email = cleanText(body.email);
  const phone = cleanText(body.phone);
  const date = cleanText(body.date); // expected YYYY-MM-DD from <input type="date">
  const location = cleanText(body.location);
  const service = cleanText(body.service) || "both";
  const pkg = cleanText(body.pkg) || "essentials";
  const audience = cleanText(body.audience);
  const notes = cleanText(body.notes);
  const company = cleanText(body.company); // honeypot
  const quoteSummarySubject = `Quote request from ${name}`;
  const quoteSummaryBody = [
    `Name: ${name}`,
    `Email: ${email}`,
    `Phone: ${phone || "Not provided"}`,
    `Date: ${date}`,
    `Location: ${location}`,
    `Service: ${service}`,
    `Package: ${pkg}`,
    `Audience: ${audience || "Not provided"}`,
    `Notes: ${notes || "None"}`,
  ].join("\n");

  // Honeypot (bot trap)
  if (company) return res.status(204).end();

  // Required fields
  if (!name || !isEmail(email) || !date || !location) {
    return res.status(400).json({ error: "invalid_input" });
  }

  // Validate selects (treat invalid as invalid input)
  if (!allowedService.has(service) || !allowedPkg.has(pkg)) {
    return res.status(400).json({ error: "invalid_input" });
  }

  const client = await pool.connect();
  try {
    await client.query("begin");

    // Create a show record
    const showIns = await client.query(
      `insert into shows default values returning id, created_at`
    );
    const showId = showIns.rows[0].id;
    const createdAt = showIns.rows[0].created_at;
    const { firstName, lastName } = splitName(name);
    const clientUserId = await getOrCreateClientUser(client, {
      email,
      firstName,
      lastName,
      phone,
    });
    await replaceShowClients(client, showId, [clientUserId]);

    // Resolve parameter ids by key
    const keys = [
      "name",
      "email",
      "phone",
      "date",
      "location",
      "service",
      "pkg",
      "audience",
      "notes",
    ];

    const defs = await client.query(
      `select id, key from show_parameter_definitions where parent_id is null and key = any($1::text[])`,
      [keys]
    );

    const idByKey = new Map(defs.rows.map((r) => [r.key, r.id]));

    // Ensure schema seed ran
    for (const k of keys) {
      if (!idByKey.has(k)) {
        await client.query("rollback");
        return res.status(500).json({ error: "schema_not_seeded", missing: k });
      }
    }

    // Insert parameter values
    const values = [
      ["name", name],
      ["email", email],
      ["phone", phone], // allow empty string
      ["date", date],
      ["location", location],
      ["service", service],
      ["pkg", pkg],
      ["audience", audience],
      ["notes", notes],
    ];

    // Insert only non-empty optional fields; keep required fields always inserted
    const requiredKeys = new Set(["name", "email", "date", "location", "service", "pkg"]);
    const rowsToInsert = values.filter(([k, v]) => requiredKeys.has(k) || (v && v.length));

    const params = [];
    const placeholders = [];
    let i = 1;

    for (const [k, v] of rowsToInsert) {
      params.push(showId, idByKey.get(k), String(v));
      placeholders.push(`($${i++}, $${i++}, $${i++})`);
    }

    await client.query(
      `insert into show_parameter_values (show_id, parameter_id, value)
       values ${placeholders.join(", ")}`,
      params
    );

    await client.query("commit");

    let quoteMessage = null;
    if (MASTER_USER_ID) {
      const spamAssessment = assessGarbageSpam({
        fromEmail: email,
        fromName: name,
        subject: quoteSummarySubject,
        body: quoteSummaryBody,
      });

      try {
        quoteMessage = await createMessageFromEmail(
          email,
          name,
          MASTER_USER_ID,
          quoteSummarySubject,
          quoteSummaryBody,
          {
            isFiltered: spamAssessment.blocked,
            filterReasons: spamAssessment.reasons,
          }
        );

        sendAdminNotification({
          subject: `New quote request from ${name}`,
          heading: "New quote request received",
          lines: [
            `From: ${name} <${email}>`,
            `Date: ${date}`,
            `Location: ${location}`,
            `Service: ${service}`,
            `Package: ${pkg}`,
            `Filtered: ${spamAssessment.blocked ? "Yes" : "No"}`,
          ],
          messageId: quoteMessage.id,
          showFiltered: spamAssessment.blocked,
        }).catch((error) => {
          logRequestError(req, error, "Sending quote notification failed");
        });
      } catch (messageError) {
        logRequestError(req, messageError, "Creating quote summary message failed");
      }
    }

    return res.status(201).json({
      ok: true,
      show_id: showId,
      created_at: createdAt,
      message_id: quoteMessage?.id ?? null,
    });
  } catch (err) {
    try {
      await client.query("rollback");
    } catch {}
    logRequestError(req, err, "Quote request creation failed");
    return res.status(500).json({ error: "server_error" });
  } finally {
    client.release();
  }
}

export async function listShows(req, res) {
  const view = cleanText(req.query.view) || "upcoming";
  const allowedViews = new Set(["quotes", "upcoming", "past", "cancelled", "deleted"]);

  if (!allowedViews.has(view)) {
    return res.status(400).json({ error: "invalid_view" });
  }

  try {
    return res.json({ shows: await loadPricedShows(view) });
  } catch (err) {
    logRequestError(req, err, "Listing shows failed");
    return res.status(500).json({ error: "server_error" });
  }
}

// Reuse the Shows page's billing rules for business reporting.
export async function loadPricedShows(view) {
  const whereByView = {
    analytics: `s.deleted_at is null and s.status in ('QUOTE', 'CONFIRMED')`,
    quotes: `s.deleted_at is null and s.status = 'QUOTE'`,
    upcoming: `s.deleted_at is null and s.status = 'CONFIRMED'
      and coalesce(params.event_date, schedule.first_schedule_date) >= current_date`,
    past: `s.deleted_at is null and s.status = 'CONFIRMED'
      and coalesce(params.event_date, schedule.first_schedule_date) < current_date`,
    cancelled: `s.deleted_at is null and s.status = 'CANCELLED'`,
    deleted: `s.deleted_at is not null`,
  };

  const orderByView = {
    analytics: `coalesce(params.event_date, schedule.first_schedule_date) desc nulls last, s.created_at desc`,
    quotes: `s.created_at desc`,
    upcoming: `coalesce(params.event_date, schedule.first_schedule_date) asc nulls last, s.created_at desc`,
    past: `coalesce(params.event_date, schedule.first_schedule_date) desc nulls last, s.created_at desc`,
    cancelled: `s.updated_at desc, s.created_at desc`,
    deleted: `s.deleted_at desc, s.updated_at desc, s.created_at desc`,
  };

    const result = await pool.query(
      `
        with params as (
          select
            spv.show_id,
            max(spv.value) filter (where spd.key = 'name') as contact_name,
            max(spv.value) filter (where spd.key = 'email') as contact_email,
            max(spv.value) filter (where spd.key = 'phone') as contact_phone,
            max(spv.value) filter (where spd.key = 'location') as location,
            max(spv.value) filter (where spd.key = 'service') as requested_service,
            max(spv.value) filter (where spd.key = 'pkg') as requested_package,
            max(spv.value) filter (where spd.key = 'notes') as notes,
            max(
              case
                when spd.key = 'date' and spv.value ~ '^\\d{4}-\\d{2}-\\d{2}$'
                  then spv.value::date
                else null
              end
            ) as event_date
          from show_parameter_values spv
          join show_parameter_definitions spd on spd.id = spv.parameter_id
          group by spv.show_id
        ),
        schedule as (
          select distinct on (show_id)
            show_id,
            coalesce(starts_at, ends_at)::date as first_schedule_date
          from show_schedule_items
          where starts_at is not null or ends_at is not null
          order by show_id, sort_order, coalesce(starts_at, ends_at), created_at
        ),
        first_schedule as (
          select distinct on (ssi.show_id)
            ssi.show_id,
            coalesce(slr.rate->>'name', lr.name) as first_schedule_role
          from show_schedule_items ssi
          left join labor_rates lr on lr.id = ssi.labor_rate_id
          left join show_labor_rates slr on slr.show_id = ssi.show_id and slr.labor_rate_id = ssi.labor_rate_id
          order by ssi.show_id, ssi.sort_order, ssi.starts_at nulls last, ssi.created_at
        ),
        schedule_actuals as (
          select
            ssi.show_id,
            count(*) as scheduled_event_count,
            bool_or(not exists (
              select 1
              from show_labor_entries sle
              where sle.schedule_item_id = ssi.id
                and sle.clock_in_at is not null
                and sle.clock_out_at is not null
            )) as has_schedule_without_actual_time,
            bool_and(exists (
              select 1
              from show_labor_entries sle
              where sle.schedule_item_id = ssi.id
                and sle.clock_in_at is not null
                and sle.clock_out_at is not null
            )) as all_scheduled_events_have_actual_times
          from show_schedule_items ssi
          group by ssi.show_id
        ),
        sent_documents as (
          select
            show_id,
            bool_or(document_type = 'invoice') as has_sent_invoice
          from show_document_sends
          group by show_id
        )
        select
          s.id,
          s.title,
          s.status,
          s.show_importance,
          s.location_text,
          s.subtotal_override_cents,
          s.discount_percent,
          s.paid_amount_cents,
          s.paid_in_full,
          s.deleted_at,
          s.created_at,
          s.updated_at,
          v.name as venue_name,
          exists (
            select 1 from show_clients sc where sc.show_id = s.id
          ) as has_client,
          params.contact_name,
          params.contact_email,
          params.contact_phone,
          params.location,
          params.requested_service,
          params.requested_package,
          params.notes,
          first_schedule.first_schedule_role,
          coalesce(params.event_date, schedule.first_schedule_date) as event_date,
          coalesce(schedule_actuals.has_schedule_without_actual_time, false) as has_schedule_without_actual_time,
          coalesce(sent_documents.has_sent_invoice, false) as has_sent_invoice,
          ep.id as event_page_id,
          ep.slug as event_page_slug,
          ep.title as event_page_title,
          coalesce(ep.is_published, false) as event_page_is_published,
          ep.published_at as event_page_published_at,
          (
            coalesce(schedule_actuals.scheduled_event_count, 0) > 0
            and coalesce(schedule_actuals.all_scheduled_events_have_actual_times, false)
            and not coalesce(sent_documents.has_sent_invoice, false)
          ) as can_view_invoice
        from shows s
        left join venues v on v.id = s.venue_id
        left join params on params.show_id = s.id
        left join schedule on schedule.show_id = s.id
        left join first_schedule on first_schedule.show_id = s.id
        left join schedule_actuals on schedule_actuals.show_id = s.id
        left join sent_documents on sent_documents.show_id = s.id
        left join event_pages ep on ep.show_id = s.id
        where ${whereByView[view]}
        order by ${orderByView[view]}
      `
    );

    const showIds = result.rows.map((show) => show.id);
    if (showIds.length === 0) {
      return [];
    }

    const [
      scheduleItemsResult,
      laborEntriesResult,
      laborRatesResult,
      showEquipmentItemsResult,
    ] = await Promise.all([
      pool.query(
        `
          select
            id,
            show_id,
            item_type,
            starts_at,
            ends_at,
            labor_rate_id,
            ${appliedBonusSelect("schedule_item_id", "show_schedule_items.id")},
            sort_order,
            created_at
          from show_schedule_items
          where show_id = any($1::uuid[])
          order by show_id, sort_order, starts_at nulls last, created_at
        `,
        [showIds]
      ),
      pool.query(
        `
          select
            id,
            show_id,
            schedule_item_id,
            rate_id,
            ${appliedBonusSelect("labor_entry_id", "show_labor_entries.id")},
            clock_in_at,
            clock_out_at,
            created_at
          from show_labor_entries
          where show_id = any($1::uuid[])
          order by show_id, clock_in_at nulls last, created_at
        `,
        [showIds]
      ),
      pool.query(
        `
          select
            lr.id,
            lr.name,
            lr.rate_cents,
            lr.pays_before_scheduled_time,
            lr.charges_by_hour,
            lr.flat_minimum_hours,
            lr.hourly_rounding_threshold_minutes,
            lr.possible_minimum_hours,
            lr.effective_rate_changes,
            lr.overtime_days,
            lr.overtime_time_ranges,
            lr.overtime_after_hours,
            lr.double_time_after_hours,
            lr.two_point_five_time_after_hours,
            lr.triple_time_after_hours,
            coalesce(
              json_agg(
                json_build_object(
                  'id', lrb.id,
                  'name', lrb.name,
                  'amount_cents', lrb.amount_cents
                )
                order by lower(lrb.name), lrb.name
              ) filter (where lrb.id is not null),
              '[]'::json
            ) as bonuses
          from labor_rates lr
          left join labor_rate_bonuses lrb on lrb.labor_rate_id = lr.id
          where lr.deleted_at is null
          group by lr.id
        `
      ),
      pool.query(
        `
          select
            sei.show_id,
            sei.quantity,
            sei.price_cents,
            p.default_rental_price_cents as package_default_rental_price_cents,
            ii.default_rental_price_cents as equipment_default_rental_price_cents
          from show_equipment_items sei
          left join packages p on p.id = sei.package_id
          left join inventory_item ii on ii.id = sei.equipment_id
          where sei.show_id = any($1::uuid[])
        `,
        [showIds]
      ),
    ]);

    const laborRatesByShow = await showLaborRateMaps(pool, showIds, laborRatesResult.rows);
    const scheduleItemsByShowId = new Map();
    const scheduleItemById = new Map();
    for (const item of scheduleItemsResult.rows) {
      if (!scheduleItemsByShowId.has(item.show_id)) scheduleItemsByShowId.set(item.show_id, []);
      scheduleItemsByShowId.get(item.show_id).push(item);
      scheduleItemById.set(item.id, item);
    }

    const laborEntriesByShowId = new Map();
    for (const entry of laborEntriesResult.rows) {
      if (!laborEntriesByShowId.has(entry.show_id)) laborEntriesByShowId.set(entry.show_id, []);
      laborEntriesByShowId.get(entry.show_id).push(entry);
    }

    const equipmentCostByShowId = new Map();
    for (const item of showEquipmentItemsResult.rows) {
      const defaultPriceCents = Number(item.package_default_rental_price_cents ?? item.equipment_default_rental_price_cents ?? 0);
      const unitPriceCents = item.price_cents == null ? defaultPriceCents : Number(item.price_cents);
      const itemTotalCents = unitPriceCents * Number(item.quantity ?? 0);
      equipmentCostByShowId.set(item.show_id, (equipmentCostByShowId.get(item.show_id) ?? 0) + itemTotalCents);
    }

    const shows = result.rows.map((show) => {
      const laborRateById = laborRatesByShow.get(show.id);
      const scheduleItems = scheduleItemsByShowId.get(show.id) ?? [];
      const laborEntries = laborEntriesByShowId.get(show.id) ?? [];
      const completeActualEntries = laborEntries.filter((entry) => entry.clock_in_at && entry.clock_out_at);
      const actualWorkCount = completeActualEntries.length;
      const scheduledLaborItems = scheduleItems
        .filter((item) => item.starts_at && item.ends_at && item.labor_rate_id)
        .map((item) => ({
          start: item.starts_at,
          end: item.ends_at,
          rateId: item.labor_rate_id,
          rate: rateWithAppliedBonuses(laborRateById.get(item.labor_rate_id), item),
        }));
      const actualLaborItems = completeActualEntries
        .filter((entry) => entry.rate_id)
        .map((entry) => {
          const rate = rateWithAppliedBonuses(laborRateById.get(entry.rate_id), entry);
          const billedStart = payableActualStart(entry, rate, scheduleItemById);
          const scheduleItem = scheduleItemById.get(entry.schedule_item_id);

          return {
            start: billedStart,
            end: entry.clock_out_at,
            rateId: entry.rate_id,
            scheduleItemId: entry.schedule_item_id,
            scheduledHours: hoursBetween(scheduleItem?.starts_at, scheduleItem?.ends_at),
            rate,
          };
        })
        .filter((item) => item.start && item.end);
      const laborCostCents = completeActualEntries.length > 0
        ? chainedLaborCostCents(actualLaborItems)
        : chainedLaborCostCents(scheduledLaborItems);
      const calculatedSubtotalCents = laborCostCents + (equipmentCostByShowId.get(show.id) ?? 0);
      const subtotalCents = show.subtotal_override_cents == null
        ? calculatedSubtotalCents
        : Number(show.subtotal_override_cents);
      const discountPercent = Math.min(Math.max(numberFromDb(show.discount_percent), 0), 100);
      const discountCents = Math.round(subtotalCents * (discountPercent / 100));
      const totalCents = Math.max(subtotalCents - discountCents, 0);

      return {
        ...show,
        scheduled_event_count: scheduleItems.length,
        actual_work_count: actualWorkCount,
        total_cents: totalCents,
        revenue_total_cents: totalCents,
      };
    });

    return shows;
}

export async function parseQuoteDescription(req, res) {
  const description = cleanText(req.body?.description);
  if (!description) return res.status(400).json({ error: "missing_description" });

  const possibleVenues = normalizePossibleVenues(req.body?.venues);

  try {
    const job = await createLlmJob({
      jobType: "quote_parse",
      input: {
        description,
        possible_venue_count: possibleVenues.length,
      },
      createdBy: cleanText(req.session?.user?.id) || null,
      run: async () => ({
        quote: await parseQuoteDescriptionWithLlm(req, description, possibleVenues),
      }),
    });
    return res.status(202).json({ llm_job: job });
  } catch (err) {
    logRequestError(req, err, "Queueing quote parse LLM job failed");
    return res.status(500).json({ error: "server_error" });
  }
}

async function parseQuoteDescriptionWithLlm(req, description, possibleVenues) {
  const model = await quoteCreationLlmModel();
  const { rows: laborRates } = await pool.query("select id, name, possible_minimum_hours from labor_rates where deleted_at is null order by name");
  const now = new Date();

  const llmStartedAt = Date.now();

  try {
    const llmRes = await sendChatCompletion({
      baseUrl: localLlmBaseUrl,
      workflow: "quoteParse",
      model,
      temperature: 0,
      max_tokens: 2500,
      messages: await buildConfiguredPromptMessages("quoteParse", {
        current_date: now.toISOString(),
        possible_venues: possibleVenues,
        possible_labor_rates: laborRates,
        description,
      }),
    });

    const llmDurationMs = Date.now() - llmStartedAt;
    const llmBodyText = await llmRes.text().catch((bodyErr) => {
      logLlmParseIssue(req, "Reading quote parse LLM response body failed", {
        durationMs: llmDurationMs,
        model,
        status: llmRes.status,
        statusText: llmRes.statusText,
        error: bodyErr?.message,
      });
      return "";
    });
    const llmData = parseLlmResponseBody(llmBodyText);
    if (!llmRes.ok) {
      logLlmParseIssue(req, "Quote parse LLM request failed", {
        durationMs: llmDurationMs,
        model,
        status: llmRes.status,
        statusText: llmRes.statusText,
        detail: typeof llmData.error?.message === "string" ? llmData.error.message : undefined,
        responsePreview: previewForLog(llmBodyText),
        descriptionChars: description.length,
        possibleVenueCount: possibleVenues.length,
      });
      throw new Error("llm_request_failed");
    }

    const content = llmData.choices?.[0]?.message?.content;
    if (!cleanText(content)) {
      logLlmParseIssue(req, "Quote parse LLM response had no message content", {
        durationMs: llmDurationMs,
        model,
        responsePreview: previewForLog(llmBodyText),
        responseKeys: llmData && typeof llmData === "object" ? Object.keys(llmData) : [],
        descriptionChars: description.length,
        possibleVenueCount: possibleVenues.length,
      });
      throw new Error("llm_parse_failed_missing_message_content");
    }

    const extracted = extractJsonObject(content);
    if (!extracted) {
      logLlmParseIssue(req, "Quote parse LLM content was not valid JSON", {
        durationMs: llmDurationMs,
        model,
        contentPreview: previewForLog(content),
        responsePreview: previewForLog(llmBodyText),
        descriptionChars: description.length,
        possibleVenueCount: possibleVenues.length,
      });
      throw new Error("llm_parse_failed_invalid_json");
    }

    const normalized = normalizeParsedQuotePayload(extracted, description, possibleVenues);
    if (!normalized) {
      logLlmParseIssue(req, "Quote parse LLM JSON did not match expected payload shape", {
        durationMs: llmDurationMs,
        parsedType: Array.isArray(extracted) ? "array" : typeof extracted,
        parsedKeys: extracted && typeof extracted === "object" && !Array.isArray(extracted) ? Object.keys(extracted) : [],
        contentPreview: previewForLog(content),
        descriptionChars: description.length,
        possibleVenueCount: possibleVenues.length,
      });
      throw new Error("llm_parse_failed_invalid_payload_shape");
    }

    const scheduleItems = normalizeQuoteSchedule(Array.isArray(extracted.schedule_items)
      ? extracted.schedule_items
      : normalized.starts_at || normalized.ends_at
        ? [{ item_type: "show", starts_at: normalized.starts_at, ends_at: normalized.ends_at, notes: normalized.notes }]
        : [], laborRates);
    const parsed = await applyLlmVenueMatch({
      ...normalized,
      schedule_items: scheduleItems,
      starts_at: scheduleItems[0]?.starts_at ?? null,
      ends_at: scheduleItems[0]?.ends_at ?? null,
    }, possibleVenues, model);

    return parsed;
  } catch (err) {
    logLlmParseIssue(req, "Parsing quote description with local LLM failed", {
      durationMs: Date.now() - llmStartedAt,
      model,
      errorName: err?.name,
      errorMessage: err?.message,
      errorCode: err?.code,
      descriptionChars: description.length,
      possibleVenueCount: possibleVenues.length,
    });
    logRequestError(req, err, "Parsing quote description with local LLM failed");
    throw err;
  }
}

export async function getQuoteParseLlmJob(req, res) {
  const jobId = cleanText(req.params.jobId);
  if (!uuidPattern.test(jobId)) return res.status(400).json({ error: "invalid_job_id" });

  try {
    const job = await selectLlmJob(jobId);
    const userId = cleanText(req.session?.user?.id) || null;
    if (!job || job.job_type !== "quote_parse" || (job.created_by && job.created_by !== userId)) {
      return res.status(404).json({ error: "not_found" });
    }
    return res.json({ llm_job: job });
  } catch (err) {
    logRequestError(req, err, "Fetching quote parse LLM job failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function getLatestQuoteParseLlmJob(req, res) {
  try {
    const job = await selectLatestLlmJob({
      jobType: "quote_parse",
      createdBy: cleanText(req.session?.user?.id) || null,
    });
    return res.json({ llm_job: job });
  } catch (err) {
    logRequestError(req, err, "Fetching latest quote parse LLM job failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function parseShowUpdateDescription(req, res) {
  const description = cleanText(req.body?.description);
  if (!description) return res.status(400).json({ error: "missing_description" });

  const scheduleItems = Array.isArray(req.body?.schedule_items)
    ? req.body.schedule_items.map((item, index) => ({
        index: index + 1,
        item_type: cleanText(item?.item_type),
        starts_at: cleanText(item?.starts_at) || null,
        ends_at: cleanText(item?.ends_at) || null,
        notes: cleanText(item?.notes) || null,
      }))
    : [];
  const possibleVenues = normalizePossibleVenues(req.body?.venues);
  const model = await eventEditingLlmModel();
  const showContext = {
    title: cleanText(req.body?.title) || null,
    status: cleanText(req.body?.status) || null,
    location_text: cleanText(req.body?.location_text) || null,
    schedule_items: scheduleItems,
    possible_venues: possibleVenues,
  };
  const now = new Date();

  const llmStartedAt = Date.now();

  try {
    const llmRes = await sendChatCompletion({
      baseUrl: localLlmBaseUrl,
      workflow: "showUpdate",
      model,
      temperature: 0,
      max_tokens: 700,
      messages: await buildConfiguredPromptMessages("showUpdate", {
        current_date: now.toISOString(),
        show_context: showContext,
        description,
      }),
    });

    const llmDurationMs = Date.now() - llmStartedAt;
    const llmBodyText = await llmRes.text().catch((bodyErr) => {
      logLlmParseIssue(req, "Reading show update LLM response body failed", {
        durationMs: llmDurationMs,
        model,
        status: llmRes.status,
        statusText: llmRes.statusText,
        error: bodyErr?.message,
      });
      return "";
    });
    const llmData = parseLlmResponseBody(llmBodyText);
    if (!llmRes.ok) {
      logLlmParseIssue(req, "Show update LLM request failed", {
        durationMs: llmDurationMs,
        model,
        status: llmRes.status,
        statusText: llmRes.statusText,
        detail: typeof llmData.error?.message === "string" ? llmData.error.message : undefined,
        responsePreview: previewForLog(llmBodyText),
        descriptionChars: description.length,
        scheduleItemCount: scheduleItems.length,
        possibleVenueCount: possibleVenues.length,
      });
      return res.status(502).json({
        error: "llm_request_failed",
        detail: typeof llmData.error?.message === "string" ? llmData.error.message : undefined,
      });
    }

    const content = llmData.choices?.[0]?.message?.content;
    if (!cleanText(content)) {
      logLlmParseIssue(req, "Show update LLM response had no message content", {
        durationMs: llmDurationMs,
        model,
        responsePreview: previewForLog(llmBodyText),
        responseKeys: llmData && typeof llmData === "object" ? Object.keys(llmData) : [],
        descriptionChars: description.length,
        scheduleItemCount: scheduleItems.length,
        possibleVenueCount: possibleVenues.length,
      });
      return res.status(502).json({ error: "llm_parse_failed", detail: "missing_message_content" });
    }

    const extracted = extractJsonObject(content);
    if (!extracted) {
      logLlmParseIssue(req, "Show update LLM content was not valid JSON", {
        durationMs: llmDurationMs,
        model,
        contentPreview: previewForLog(content),
        responsePreview: previewForLog(llmBodyText),
        descriptionChars: description.length,
        scheduleItemCount: scheduleItems.length,
        possibleVenueCount: possibleVenues.length,
      });
      return res.status(502).json({ error: "llm_parse_failed", detail: "invalid_json" });
    }

    const normalized = normalizeParsedShowUpdatePayload(extracted, description, scheduleItems, possibleVenues);
    if (!normalized) {
      logLlmParseIssue(req, "Show update LLM JSON did not match expected payload shape", {
        durationMs: llmDurationMs,
        parsedType: Array.isArray(extracted) ? "array" : typeof extracted,
        parsedKeys: extracted && typeof extracted === "object" && !Array.isArray(extracted) ? Object.keys(extracted) : [],
        contentPreview: previewForLog(content),
        descriptionChars: description.length,
        scheduleItemCount: scheduleItems.length,
        possibleVenueCount: possibleVenues.length,
      });
      return res.status(502).json({ error: "llm_parse_failed", detail: "invalid_payload_shape" });
    }

    const parsed = await applyLlmVenueMatch(normalized, possibleVenues, model);

    return res.json({ update: parsed });
  } catch (err) {
    logLlmParseIssue(req, "Parsing show update with local LLM failed", {
      durationMs: Date.now() - llmStartedAt,
      model,
      errorName: err?.name,
      errorMessage: err?.message,
      errorCode: err?.code,
      descriptionChars: description.length,
      scheduleItemCount: scheduleItems.length,
      possibleVenueCount: possibleVenues.length,
    });
    logRequestError(req, err, "Parsing show update with local LLM failed");
    return res.status(502).json({ error: "llm_unavailable" });
  }
}

export async function createShow(req, res) {
  const body = req.body ?? {};
  const title = cleanText(body.title) || null;
  const status = cleanText(body.status) || "QUOTE";
  const showImportance = cleanText(body.show_importance) || "setup_support";
  const locationText = cleanText(body.location_text) || null;
  const venueId = cleanText(body.venue_id) || null;
  const clientUserIds = normalizeClientUserIds(body.client_user_ids);
  const normalizedScheduleItems = normalizeScheduleItems(body.schedule_items);

  if (!allowedShowStatus.has(status)) {
    return res.status(400).json({ error: "invalid_status" });
  }

  if (!allowedShowImportance.has(showImportance)) {
    return res.status(400).json({ error: "invalid_show_importance" });
  }

  if (normalizedScheduleItems.error) {
    return res.status(400).json({ error: normalizedScheduleItems.error });
  }

  if (venueId && !uuidPattern.test(venueId)) {
    return res.status(400).json({ error: "invalid_venue_id" });
  }

  if (!clientUserIds) {
    return res.status(400).json({ error: "invalid_client_user_ids" });
  }

  const client = await pool.connect();

  try {
    await client.query("begin");

    const result = await client.query(
      `
        insert into shows (
          title,
          status,
          show_importance,
          location_text,
          client_user_id,
          venue_id
        )
        values ($1, $2, $3, $4, $5, $6)
        returning id
      `,
      [title, status, showImportance, locationText, clientUserIds[0] ?? null, venueId]
    );
    await replaceShowClients(client, result.rows[0].id, clientUserIds);

    const scheduleItems = normalizedScheduleItems.items;
    if (scheduleItems) {
      for (const item of scheduleItems) {
        const inserted = await client.query(
          `
            insert into show_schedule_items
              (show_id, item_type, starts_at, ends_at, labor_rate_id, notes, sort_order)
            values
              ($1, $2, $3::timestamptz, $4::timestamptz, $5, $6, $7)
            returning id
          `,
          [
            result.rows[0].id,
            item.itemType,
            item.startsAt,
            item.endsAt,
            item.laborRateId,
            item.notes,
            item.sortOrder,
          ]
        );
        await saveAppliedBonuses(client, { scheduleItemId: inserted.rows[0].id, rateId: item.laborRateId, bonuses: item.laborBonuses });
      }
    }

    await client.query("commit");

    const show = await selectShowById(result.rows[0].id);
    return res.status(201).json({ show });
  } catch (err) {
    try {
      await client.query("rollback");
    } catch {}
    if (err instanceof InvalidLaborBonusError) return res.status(400).json({ error: err.message });
    logRequestError(req, err, "Creating show failed");
    return res.status(500).json({ error: "server_error" });
  } finally {
    client.release();
  }
}

export async function deleteShow(req, res) {
  const showId = cleanText(req.params.id);
  if (!uuidPattern.test(showId)) return res.status(400).json({ error: "invalid_show_id" });

  try {
    const result = await pool.query(
      `
        update shows
        set
          deleted_at = coalesce(deleted_at, now()),
          updated_at = now()
        where id = $1
        returning id
      `,
      [showId]
    );

    if (result.rowCount === 0) return res.status(404).json({ error: "not_found" });
    return res.json({ ok: true });
  } catch (err) {
    logRequestError(req, err, "Deleting show failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function restoreShow(req, res) {
  const showId = cleanText(req.params.id);
  if (!uuidPattern.test(showId)) return res.status(400).json({ error: "invalid_show_id" });

  try {
    const result = await pool.query(
      `
        update shows
        set
          deleted_at = null,
          updated_at = now()
        where id = $1
        returning id
      `,
      [showId]
    );

    if (result.rowCount === 0) return res.status(404).json({ error: "not_found" });
    return res.json({ ok: true });
  } catch (err) {
    logRequestError(req, err, "Restoring show failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function permanentlyDeleteShow(req, res) {
  const showId = cleanText(req.params.id);
  if (!uuidPattern.test(showId)) return res.status(400).json({ error: "invalid_show_id" });

  try {
    const result = await pool.query(
      `delete from shows where id = $1 and deleted_at is not null`,
      [showId]
    );

    if (result.rowCount === 0) return res.status(404).json({ error: "not_found" });
    return res.json({ ok: true });
  } catch (err) {
    logRequestError(req, err, "Permanently deleting show failed");
    return res.status(500).json({ error: "server_error" });
  }
}

async function selectShowById(showId) {
  const [
    showResult,
    parametersResult,
    showExpensesResult,
    laborEntriesResult,
    scheduleItemsResult,
    laborRatesResult,
    showEquipmentItemsResult,
    inventoryItemsResult,
    packagesResult,
    venuesResult,
    showClientsResult,
    clientsResult,
    mediaUploadsResult,
    documentSendsResult,
  ] = await Promise.all([
    pool.query(
      `
        with params as (
          select
            spv.show_id,
            max(spv.value) filter (where spd.key = 'name') as contact_name,
            max(spv.value) filter (where spd.key = 'email') as contact_email,
            max(spv.value) filter (where spd.key = 'phone') as contact_phone,
            max(spv.value) filter (where spd.key = 'location') as location,
            max(spv.value) filter (where spd.key = 'service') as requested_service,
            max(spv.value) filter (where spd.key = 'pkg') as requested_package,
            max(spv.value) filter (where spd.key = 'notes') as notes,
            max(
              case
                when spd.key = 'date' and spv.value ~ '^\\d{4}-\\d{2}-\\d{2}$'
                  then spv.value::date
                else null
              end
            ) as event_date
          from show_parameter_values spv
          join show_parameter_definitions spd on spd.id = spv.parameter_id
          group by spv.show_id
        ),
        schedule as (
          select
            show_id,
            max(starts_at::date) filter (where starts_at is not null) as latest_schedule_date
          from show_schedule_items
          group by show_id
        )
        select
          s.id,
          s.title,
          s.status,
          s.show_importance,
          s.venue_id,
          s.location_text,
          s.subtotal_override_cents,
          s.discount_percent,
          s.paid_amount_cents,
          s.paid_in_full,
          s.deleted_at,
          s.created_at,
          s.updated_at,
          v.name as venue_name,
          params.contact_name,
          params.contact_email,
          params.contact_phone,
          params.location,
          params.requested_service,
          params.requested_package,
          params.notes,
          coalesce(schedule.latest_schedule_date, params.event_date) as event_date
        from shows s
        left join venues v on v.id = s.venue_id
        left join params on params.show_id = s.id
        left join schedule on schedule.show_id = s.id
        where s.id = $1
      `,
      [showId]
    ),
    pool.query(
      `
        select
          spd.id,
          spd.key,
          spd.label,
          spd.description,
          spd.data_type,
          spd.is_active,
          spd.is_required,
          spd.sort_order,
          coalesce(spv.value, '') as value,
          coalesce(
            json_agg(
              json_build_object(
                'id', options.id,
                'key', options.key,
                'label', options.label,
                'is_active', options.is_active,
                'sort_order', options.sort_order
              )
              order by options.sort_order, options.label
            ) filter (where options.id is not null),
            '[]'::json
          ) as options
        from show_parameter_definitions spd
        left join show_parameter_values spv
          on spv.parameter_id = spd.id
          and spv.show_id = $1
        left join show_parameter_definitions options
          on options.parent_id = spd.id
          and (options.is_active = true or options.key = any(string_to_array(coalesce(spv.value, ''), ',')))
        where spd.parent_id is null
          and (spd.is_active = true or spv.id is not null)
        group by spd.id, spv.id, spv.value
        order by spd.sort_order, spd.label
      `,
      [showId]
    ),
    pool.query(
      `
        select
          se.id,
          se.show_id,
          se.name,
          se.amount_cents,
          se.is_reimbursable,
          se.receipt_media_upload_id,
          se.sort_order,
          se.created_at,
          se.updated_at,
          mu.filename as receipt_filename,
          mu.original_filename as receipt_original_filename,
          mu.mime_type as receipt_mime_type,
          mu.storage_path
        from show_expenses se
        left join media_uploads mu
          on mu.id = se.receipt_media_upload_id
          and mu.show_id = se.show_id
        where se.show_id = $1
        order by se.sort_order, se.created_at
      `,
      [showId]
    ),
    pool.query(
      `
        select
          sle.id,
          sle.show_id,
          sle.schedule_item_id,
          sle.person_user_id,
          u.email as person_email,
          u.first_name as person_first_name,
          u.last_name as person_last_name,
          sle.rate_id,
          ${appliedBonusSelect("labor_entry_id", "sle.id")},
          sle.clock_in_at,
          sle.clock_out_at,
          sle.created_at,
          sle.updated_at
        from show_labor_entries sle
        left join users u on u.id = sle.person_user_id
        where sle.show_id = $1
        order by sle.clock_in_at nulls last, sle.created_at
      `,
      [showId]
    ),
    pool.query(
      `
        select
          id,
          item_type,
          starts_at,
          ends_at,
          labor_rate_id,
          ${appliedBonusSelect("schedule_item_id", "show_schedule_items.id")},
          notes,
          google_calendar_id,
          google_event_id,
          google_event_html_link,
          google_synced_at,
          sort_order,
          created_at,
          updated_at
        from show_schedule_items
        where show_id = $1
        order by sort_order, starts_at nulls last, created_at
      `,
      [showId]
    ),
    pool.query(
      `
        select
          lr.id,
          lr.name,
          lr.rate_cents,
          lr.pays_before_scheduled_time,
          lr.charges_by_hour,
          lr.flat_minimum_hours,
          lr.hourly_rounding_threshold_minutes,
          lr.possible_minimum_hours,
          lr.effective_rate_changes,
          lr.overtime_days,
          lr.overtime_time_ranges,
          lr.overtime_after_hours,
          lr.double_time_after_hours,
          lr.two_point_five_time_after_hours,
          lr.triple_time_after_hours,
          coalesce(
            json_agg(
              json_build_object(
                'id', lrb.id,
                'name', lrb.name,
                'amount_cents', lrb.amount_cents
              )
              order by lower(lrb.name), lrb.name
            ) filter (where lrb.id is not null),
            '[]'::json
          ) as bonuses
        from labor_rates lr
        left join labor_rate_bonuses lrb on lrb.labor_rate_id = lr.id
        where lr.deleted_at is null
        group by lr.id
        order by lr.name, lr.rate_cents
      `
    ),
    pool.query(
      `
        select
          sei.id,
          sei.package_id,
          sei.equipment_id,
          sei.quantity,
          sei.price_cents,
          p.package_name,
          p.default_rental_price_cents as package_default_rental_price_cents,
          ii.name as equipment_name,
          ii.default_rental_price_cents as equipment_default_rental_price_cents,
          sei.created_at,
          sei.updated_at
        from show_equipment_items sei
        left join packages p on p.id = sei.package_id
        left join inventory_item ii on ii.id = sei.equipment_id
        where sei.show_id = $1
        order by sei.created_at
      `,
      [showId]
    ),
    pool.query(`${inventoryItemSelect} order by lower(name), name`),
    pool.query(`${packageSelect} group by p.id order by lower(p.package_name), p.package_name`),
    pool.query(
      `
        select
          id,
          name,
          address_line1,
          address_line2,
          city,
          state,
          postal_code,
          contact_name,
          contact_email,
          contact_phone,
          load_in_notes,
          parking_notes,
          power_notes,
          created_at,
          updated_at
        from venues
        order by lower(name), name
      `
    ),
    pool.query(
      `
        select
          u.id,
          u.email,
          u.first_name,
          u.last_name,
          u.company_name,
          u.phone,
          u.is_created,
          u.created_at
        from show_clients sc
        join shows s on s.id = sc.show_id
        join users u on u.id = sc.client_user_id
        where sc.show_id = $1
        order by (u.id = s.client_user_id) desc, sc.created_at, lower(coalesce(u.first_name || ' ' || u.last_name, u.company_name, u.email)), lower(u.email)
      `,
      [showId]
    ),
    pool.query(
      `
        select
          id,
          email,
          first_name,
          last_name,
          company_name,
          phone,
          is_created,
          created_at
        from users
        order by lower(coalesce(first_name || ' ' || last_name, company_name, email)), lower(email)
      `
    ),
    pool.query(
      `
        select
          id,
          venue_id,
          show_id,
          uploaded_by_user_id,
          filename,
          coalesce(original_filename, filename) as original_filename,
          coalesce(mime_type, 'application/octet-stream') as mime_type,
          byte_size,
          taken_at,
          uploaded_at,
          compressed_at,
          compressed_from_media_upload_id,
          is_public_approved,
          is_social_approved
        from media_uploads
        where show_id = $1
        order by coalesce(taken_at, uploaded_at) desc, uploaded_at desc
      `,
      [showId]
    ),
    pool.query(
      `
        select
          id,
          show_id,
          document_type,
          document_number,
          recipient_user_id,
          bcc_user_id,
          sent_at
        from show_document_sends
        where show_id = $1
        order by sent_at desc
      `,
      [showId]
    ),
  ]);

  const show = showResult.rows[0] ?? null;
  if (!show) return null;

  return {
    ...show,
    parameters: parametersResult.rows,
    schedule_items: scheduleItemsResult.rows,
    labor_entries: laborEntriesResult.rows,
    labor_rates: [...(await showLaborRateMaps(pool, [showId], laborRatesResult.rows)).get(showId).values()],
    show_equipment_items: showEquipmentItemsResult.rows,
    show_inventory_items: resolveShowInventory(showEquipmentItemsResult.rows, inventoryItemsResult.rows, packagesResult.rows),
    inventory_items: inventoryItemsResult.rows,
    packages: packagesResult.rows,
    venues: venuesResult.rows,
    show_clients: showClientsResult.rows,
    client_user_ids: showClientsResult.rows.map((client) => client.id),
    clients: clientsResult.rows,
    show_expenses: showExpensesResult.rows,
    document_sends: documentSendsResult.rows,
    media_uploads: mediaUploadsResult.rows.map((media) => ({
      ...media,
      byte_size: media.byte_size == null ? null : Number(media.byte_size),
      view_url: `/api/shows/${media.show_id}/media/${media.id}/content`,
      download_url: `/api/shows/${media.show_id}/media/${media.id}/download`,
    })),
  };
}

export async function getShow(req, res) {
  try {
    const show = await selectShowById(req.params.id);
    if (!show) return res.status(404).json({ error: "not_found" });
    return res.json({ show });
  } catch (err) {
    logRequestError(req, err, "Fetching show failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function getShowDocument(req, res) {
  const showId = cleanText(req.params.id);
  const documentType = cleanText(req.query.type) || "quote";
  const displayOptions = documentDisplayOptionsFromSource(req.query);

  if (!uuidPattern.test(showId)) return res.status(400).json({ error: "invalid_show_id" });
  if (!["quote", "invoice", "contract"].includes(documentType)) return res.status(400).json({ error: "invalid_document_type" });

  try {
    const show = await selectShowById(showId);
    if (!show) return res.status(404).json({ error: "not_found" });

    res.setHeader("Cache-Control", "no-store");
    return res.json({ document: buildShowDocument(show, documentType, displayOptions) });
  } catch (err) {
    logRequestError(req, err, "Generating show document failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function sendShowDocument(req, res) {
  const showId = cleanText(req.params.id);
  const documentType = cleanText(req.body?.type) || cleanText(req.query.type) || "quote";
  const recipientId = cleanText(req.body?.recipient_id);
  const displayOptions = documentDisplayOptionsFromSource(req.body ?? req.query);

  if (!uuidPattern.test(showId)) return res.status(400).json({ error: "invalid_show_id" });
  if (!["quote", "invoice", "contract"].includes(documentType)) return res.status(400).json({ error: "invalid_document_type" });

  try {
    const show = await selectShowById(showId);
    if (!show) return res.status(404).json({ error: "not_found" });

    const document = buildShowDocument(show, documentType, displayOptions);
    const recipient = recipientId
      ? (document.recipients ?? []).find((candidate) => candidate.id === recipientId)
      : (document.recipients ?? []).find((candidate) => isEmail(candidate.email)) ?? {
          id: "",
          name: document.client.name,
          email: document.client.email,
        };

    if (!recipient) return res.status(400).json({ error: "invalid_recipient" });
    if (!uuidPattern.test(recipient.id)) return res.status(400).json({ error: "invalid_recipient" });
    if (!isEmail(recipient.email)) return res.status(400).json({ error: "missing_client_email" });

    const pdf = await renderDocumentPdf(document);
    const filename = safeDocumentFilename(document);
    const bccRecipient = await masterBccRecipient();
    const signature = req.session?.user?.id ? await getEmailSignature(req.session.user.id) : '';
    const signingRequest = document.type === "contract"
      ? await contractSigning.createRequest({ document, recipient, pdf })
      : null;
    const { subject, text, html } = documentEmailContent(document, recipient, signingRequest?.url, signature);

    try {
      await sendEmail({
        to: recipient.email,
        bcc: bccRecipient?.email,
        from: {
          address: process.env.INVOICE_FROM_ADDRESS || process.env.MAIL_FROM_ADDRESS || "invoices@waddellsoundandlights.com",
          name: process.env.INVOICE_FROM_NAME || "Waddell Sound & Lights Invoices",
        },
        subject,
        text,
        html,
        category: "show_document",
        attachments: [
          {
            filename,
            content: pdf,
            contentType: "application/pdf",
          },
        ],
      });
    } catch (error) {
      if (signingRequest) await contractSigning.revokeRequest(signingRequest.id);
      throw error;
    }

    const sendResult = await pool.query(
      `
        insert into show_document_sends (
          show_id,
          document_type,
          document_number,
          recipient_user_id,
          bcc_user_id
        )
        values ($1, $2, $3, $4, $5)
        returning id, sent_at
      `,
      [
        showId,
        document.type,
        document.number,
        recipient.id,
        bccRecipient?.id ?? null,
      ]
    );
    const sendRow = sendResult.rows[0];

    return res.json({
      sent: true,
      id: sendRow.id,
      recipient_id: recipient.id,
      to: recipient.email,
      sent_at: sendRow.sent_at,
    });
  } catch (err) {
    logRequestError(req, err, "Sending show document failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function clockShowLabor(req, res) {
  const showId = cleanText(req.params.id);
  if (!uuidPattern.test(showId)) return res.status(400).json({ error: "invalid_show_id" });

  const action = cleanText(req.body?.action);
  const currentUserId = req.session?.user?.id;
  const laborEntryId = cleanText(req.body?.labor_entry_id);
  const scheduleItemId = cleanText(req.body?.schedule_item_id) || null;
  const rateId = cleanText(req.body?.rate_id) || null;

  if (!currentUserId || !uuidPattern.test(currentUserId)) return res.status(401).json({ error: "unauthorized" });
  if (!["clock_in", "clock_out"].includes(action)) return res.status(400).json({ error: "invalid_clock_action" });
  if (laborEntryId && !uuidPattern.test(laborEntryId)) return res.status(400).json({ error: "invalid_labor_entry_id" });
  if (scheduleItemId && !uuidPattern.test(scheduleItemId)) return res.status(400).json({ error: "invalid_labor_schedule_item_id" });
  if (rateId && !uuidPattern.test(rateId)) return res.status(400).json({ error: "invalid_labor_rate_id" });

  const client = await pool.connect();

  try {
    await client.query("begin");

    const showResult = await client.query(`select id from shows where id = $1`, [showId]);
    if (showResult.rowCount === 0) {
      await client.query("rollback");
      return res.status(404).json({ error: "not_found" });
    }

    if (scheduleItemId) {
      const scheduleResult = await client.query(
        `select id from show_schedule_items where id = $1 and show_id = $2`,
        [scheduleItemId, showId]
      );
      if (scheduleResult.rowCount === 0) {
        await client.query("rollback");
        return res.status(400).json({ error: "invalid_labor_schedule_item_id" });
      }
    }

    if (action === "clock_in") {
      const openResult = await client.query(
        `
          select id
          from show_labor_entries
          where show_id = $1
            and person_user_id = $2
            and clock_out_at is null
          order by clock_in_at desc nulls last, created_at desc
          limit 1
        `,
        [showId, currentUserId]
      );

      if (openResult.rowCount === 0) {
        const inserted = await client.query(
          `
            insert into show_labor_entries (
              show_id,
              schedule_item_id,
              person_user_id,
              rate_id,
              clock_in_at
            )
            values ($1, $2, $3, $4, now())
            returning id
          `,
          [showId, scheduleItemId, currentUserId, rateId]
        );
        await inheritScheduledBonuses(client, inserted.rows[0].id, scheduleItemId);
      }
    } else {
      const currentScheduleResult = await client.query(
        `
          select id, labor_rate_id, starts_at
          from show_schedule_items
          where show_id = $1
            and starts_at is not null
            and starts_at <= now()
          order by
            case
              when ends_at is null then 1
              when ends_at >= now() then 0
              else 1
            end,
            starts_at desc,
            sort_order desc,
            created_at desc
          limit 1
        `,
        [showId]
      );

      if (currentScheduleResult.rowCount === 0) {
        await client.query("rollback");
        return res.status(400).json({ error: "no_started_schedule_item" });
      }

      const currentScheduleItem = currentScheduleResult.rows[0];
      const result = await client.query(
        `
          update show_labor_entries
          set
            schedule_item_id = $5,
            rate_id = coalesce($6, rate_id),
            clock_in_at = $4::timestamptz - interval '15 minutes',
            clock_out_at = now(),
            updated_at = now()
          where show_id = $1
            and clock_out_at is null
            and (
              ($2::uuid is not null and id = $2::uuid)
              or
              ($2::uuid is null and person_user_id = $3)
            )
          returning id
        `,
        [
          showId,
          laborEntryId || null,
          currentUserId,
          currentScheduleItem.starts_at,
          currentScheduleItem.id,
          currentScheduleItem.labor_rate_id,
        ]
      );

      if (result.rowCount === 0) {
        const inserted = await client.query(
          `
            insert into show_labor_entries (
              show_id,
              schedule_item_id,
              person_user_id,
              rate_id,
              clock_in_at,
              clock_out_at
            )
            values ($1, $2, $3, $4, $5::timestamptz - interval '15 minutes', now())
            returning id
          `,
          [
            showId,
            currentScheduleItem.id,
            currentUserId,
            currentScheduleItem.labor_rate_id,
            currentScheduleItem.starts_at,
          ]
        );
        await inheritScheduledBonuses(client, inserted.rows[0].id, currentScheduleItem.id);
      }
    }

    await client.query("commit");

    const show = await selectShowById(showId);
    return res.json({ show });
  } catch (err) {
    try {
      await client.query("rollback");
    } catch {}
    logRequestError(req, err, "Clocking show labor failed");
    return res.status(500).json({ error: "server_error" });
  } finally {
    client.release();
  }
}

export async function updateShow(req, res) {
  const showId = req.params.id;
  const body = req.body ?? {};
  const title = cleanText(body.title) || null;
  const status = cleanText(body.status);
  const showImportance = cleanText(body.show_importance) || "setup_support";
  const locationText = cleanText(body.location_text) || null;
  const venueId = cleanText(body.venue_id) || null;
  const clientUserIds = normalizeClientUserIds(body.client_user_ids);
  const subtotalOverrideCents = normalizeOptionalMoneyCents(body.subtotal_override_cents);
  const discountPercent = normalizeDiscountPercent(body.discount_percent);
  const paidAmountCents = normalizeMoneyCents(body.paid_amount_cents ?? 0);
  const paidInFull = body.paid_in_full === true;

  if (!allowedShowStatus.has(status)) {
    return res.status(400).json({ error: "invalid_status" });
  }

  if (!allowedShowImportance.has(showImportance)) {
    return res.status(400).json({ error: "invalid_show_importance" });
  }

  if (subtotalOverrideCents === undefined) {
    return res.status(400).json({ error: "invalid_subtotal_override" });
  }

  if (discountPercent === undefined) {
    return res.status(400).json({ error: "invalid_discount_percent" });
  }

  if (paidAmountCents === undefined) {
    return res.status(400).json({ error: "invalid_paid_amount" });
  }

  if (venueId && !uuidPattern.test(venueId)) {
    return res.status(400).json({ error: "invalid_venue_id" });
  }

  if (!clientUserIds) {
    return res.status(400).json({ error: "invalid_client_user_ids" });
  }

  const normalizedScheduleItems = normalizeScheduleItems(body.schedule_items);
  if (normalizedScheduleItems.error) {
    return res.status(400).json({ error: normalizedScheduleItems.error });
  }

  const normalizedLaborEntries = normalizeLaborEntries(body.labor_entries, req.session?.user?.id);
  if (normalizedLaborEntries.error) {
    return res.status(400).json({ error: normalizedLaborEntries.error });
  }

  const normalizedShowEquipmentItems = normalizeShowEquipmentItems(body.show_equipment_items);
  if (normalizedShowEquipmentItems.error) {
    return res.status(400).json({ error: normalizedShowEquipmentItems.error });
  }

  const normalizedShowExpenses = normalizeShowExpenses(body.show_expenses);
  if (normalizedShowExpenses.error) {
    return res.status(400).json({ error: normalizedShowExpenses.error });
  }

  const parameterValues =
    body.parameters && typeof body.parameters === "object" && !Array.isArray(body.parameters)
      ? body.parameters
      : {};

  const client = await pool.connect();
  let deletedScheduleItems = [];
  let shouldSyncCalendar = false;

  try {
    await client.query("begin");

    const updateResult = await client.query(
      `
        update shows
        set
          title = $2,
          status = $3,
          show_importance = $11,
          location_text = $4,
          venue_id = $5,
          client_user_id = $8,
          subtotal_override_cents = $6,
          discount_percent = $7,
          paid_amount_cents = $9,
          paid_in_full = $10,
          updated_at = now()
        where id = $1
        returning id
      `,
      [
        showId,
        title,
        status,
        locationText,
        venueId,
        subtotalOverrideCents,
        discountPercent,
        clientUserIds[0] ?? null,
        paidAmountCents,
        paidInFull,
        showImportance,
      ]
    );

    if (updateResult.rowCount === 0) {
      await client.query("rollback");
      return res.status(404).json({ error: "not_found" });
    }

    const defs = await client.query(
      `
        select spd.id, spd.key
        from show_parameter_definitions spd
        left join show_parameter_values spv
          on spv.parameter_id = spd.id
          and spv.show_id = $1
        where spd.parent_id is null
          and (spd.is_active = true or spv.id is not null)
      `,
      [showId]
    );

    await replaceShowClients(client, showId, clientUserIds);

    for (const definition of defs.rows) {
      const value = cleanText(parameterValues[definition.key]);
      if (value) {
        await client.query(
          `
            insert into show_parameter_values (show_id, parameter_id, value)
            values ($1, $2, $3)
            on conflict (show_id, parameter_id)
            do update set value = excluded.value
          `,
          [showId, definition.id, value]
        );
      } else {
        await client.query(
          `delete from show_parameter_values where show_id = $1 and parameter_id = $2`,
          [showId, definition.id]
        );
      }
    }

    const scheduleItems = normalizedScheduleItems.items;

    if (scheduleItems) {
      shouldSyncCalendar = true;
      const existingScheduleItemIds = scheduleItems
        .map((item) => item.id)
        .filter(Boolean);

      if (existingScheduleItemIds.length > 0) {
        const deletedScheduleItemsResult = await client.query(
          `
            select
              id,
              google_calendar_id,
              google_event_id
            from show_schedule_items
            where show_id = $1
              and id <> all($2::uuid[])
              and google_event_id is not null
          `,
          [showId, existingScheduleItemIds]
        );
        deletedScheduleItems = deletedScheduleItemsResult.rows;

        await client.query(
          `
            delete from show_schedule_items
            where show_id = $1
              and id <> all($2::uuid[])
          `,
          [showId, existingScheduleItemIds]
        );
      } else {
        const deletedScheduleItemsResult = await client.query(
          `
            select
              id,
              google_calendar_id,
              google_event_id
            from show_schedule_items
            where show_id = $1
              and google_event_id is not null
          `,
          [showId]
        );
        deletedScheduleItems = deletedScheduleItemsResult.rows;

        await client.query(
          `delete from show_schedule_items where show_id = $1`,
          [showId]
        );
      }

      for (const item of scheduleItems) {
        let savedItem;
        if (item.id) {
          savedItem = await client.query(
            `
              update show_schedule_items
              set
                item_type = $3,
                starts_at = $4::timestamptz,
                ends_at = $5::timestamptz,
                labor_rate_id = $6,
                notes = $7,
                sort_order = $8,
                updated_at = now()
              where show_id = $1
                and id = $2
              returning id
            `,
            [
              showId,
              item.id,
              item.itemType,
              item.startsAt,
              item.endsAt,
              item.laborRateId,
              item.notes,
              item.sortOrder,
            ]
          );
        } else {
          savedItem = await client.query(
            `
            insert into show_schedule_items
              (show_id, item_type, starts_at, ends_at, labor_rate_id, notes, sort_order)
            values
              ($1, $2, $3::timestamptz, $4::timestamptz, $5, $6, $7)
            returning id
            `,
            [
              showId,
              item.itemType,
              item.startsAt,
              item.endsAt,
              item.laborRateId,
              item.notes,
              item.sortOrder,
            ]
          );
        }
        if (savedItem.rowCount) {
          await saveAppliedBonuses(client, { scheduleItemId: savedItem.rows[0].id, rateId: item.laborRateId, bonuses: item.laborBonuses });
        }
      }
    }

    const laborEntries = normalizedLaborEntries.entries;

    if (laborEntries) {
      const linkedScheduleItemIds = [...new Set(laborEntries.map((entry) => entry.scheduleItemId).filter(Boolean))];
      if (linkedScheduleItemIds.length > 0) {
        const linkedScheduleItemsResult = await client.query(
          `
            select id
            from show_schedule_items
            where show_id = $1
              and id = any($2::uuid[])
          `,
          [showId, linkedScheduleItemIds]
        );

        if (linkedScheduleItemsResult.rowCount !== linkedScheduleItemIds.length) {
          await client.query("rollback");
          return res.status(400).json({ error: "invalid_labor_schedule_item_id" });
        }
      }

      const existingLaborEntryIds = laborEntries
        .map((entry) => entry.id)
        .filter(Boolean);

      if (existingLaborEntryIds.length > 0) {
        await client.query(
          `
            delete from show_labor_entries
            where show_id = $1
              and id <> all($2::uuid[])
          `,
          [showId, existingLaborEntryIds]
        );
      } else {
        await client.query(`delete from show_labor_entries where show_id = $1`, [showId]);
      }

      for (const entry of laborEntries) {
        let savedEntry;
        let shouldInherit = !entry.id;
        if (entry.id) {
          const previous = await client.query(`select schedule_item_id from show_labor_entries where show_id = $1 and id = $2`, [showId, entry.id]);
          shouldInherit = previous.rows[0]?.schedule_item_id !== entry.scheduleItemId;
          savedEntry = await client.query(
            `
              update show_labor_entries
              set
                schedule_item_id = $3,
                person_user_id = $4,
                rate_id = $5,
                clock_in_at = $6::timestamptz,
                clock_out_at = $7::timestamptz,
                updated_at = now()
              where show_id = $1
                and id = $2
              returning id
            `,
            [
              showId,
              entry.id,
              entry.scheduleItemId,
              entry.personUserId,
              entry.rateId,
              entry.clockInAt,
              entry.clockOutAt,
            ]
          );
        } else {
          savedEntry = await client.query(
            `
              insert into show_labor_entries (
                show_id,
                schedule_item_id,
                person_user_id,
                rate_id,
                clock_in_at,
                clock_out_at
              )
              values ($1, $2, $3, $4, $5::timestamptz, $6::timestamptz)
              returning id
            `,
            [
              showId,
              entry.scheduleItemId,
              entry.personUserId,
              entry.rateId,
              entry.clockInAt,
              entry.clockOutAt,
            ]
          );
        }
        if (savedEntry.rowCount) {
          const laborEntryId = savedEntry.rows[0].id;
          if (shouldInherit) await inheritScheduledBonuses(client, laborEntryId, entry.scheduleItemId);
          await saveAppliedBonuses(client, { laborEntryId, rateId: entry.rateId, bonuses: entry.laborBonuses });
        }
      }
    }

    const showEquipmentItems = normalizedShowEquipmentItems.items;

    if (showEquipmentItems) {
      await client.query("select pg_advisory_xact_lock(82017001)");
      const catalog = await client.query(inventoryItemSelect);
      const packageCatalog = await client.query(`${packageSelect} group by p.id`);
      try {
        const requirements = resolveShowInventory(showEquipmentItems.map((item) => ({
          equipment_id: item.equipmentId,
          package_id: item.packageId,
          quantity: item.quantity,
        })), catalog.rows, packageCatalog.rows);
        const conflicts = findInventoryStockConflicts(requirements, catalog.rows);
        if (conflicts.length) {
          await client.query("rollback");
          return res.status(409).json({ error: "show_quantity_exceeds_stock", stock_conflicts: conflicts });
        }
      } catch (err) {
        await client.query("rollback");
        return res.status(400).json({ error: err.message });
      }
      const nonRentableIds = new Set(catalog.rows.filter((item) => !item.is_rentable).map((item) => item.id));
      if (showEquipmentItems.some((item) => nonRentableIds.has(item.equipmentId) && item.priceCents > 0)) {
        await client.query("rollback");
        return res.status(400).json({ error: "non_rentable_item_price" });
      }
      await client.query(`delete from show_equipment_items where show_id = $1`, [showId]);

      for (const item of showEquipmentItems) {
        await client.query(
          `
            insert into show_equipment_items (
              show_id,
              package_id,
              equipment_id,
              quantity,
              price_cents
            )
            values ($1, $2, $3, $4, $5)
          `,
          [
            showId,
            item.packageId,
            item.equipmentId,
            item.quantity,
            nonRentableIds.has(item.equipmentId) ? 0 : item.priceCents,
          ]
        );
      }
    }

    const showExpenses = normalizedShowExpenses.expenses;

    if (showExpenses) {
      const receiptMediaUploadIds = [...new Set(showExpenses.map((expense) => expense.receiptMediaUploadId).filter(Boolean))];
      if (receiptMediaUploadIds.length > 0) {
        const receiptMediaResult = await client.query(
          `
            select id
            from media_uploads
            where show_id = $1
              and id = any($2::uuid[])
          `,
          [showId, receiptMediaUploadIds]
        );

        if (receiptMediaResult.rowCount !== receiptMediaUploadIds.length) {
          await client.query("rollback");
          return res.status(400).json({ error: "invalid_show_expense_receipt_media_upload_id" });
        }
      }

      await client.query(`delete from show_expenses where show_id = $1`, [showId]);

      for (const expense of showExpenses) {
        await client.query(
          `
            insert into show_expenses (
              show_id,
              name,
              amount_cents,
              is_reimbursable,
              receipt_media_upload_id,
              sort_order
            )
            values ($1, $2, $3, $4, $5, $6)
          `,
          [
            showId,
            expense.name,
            expense.amountCents,
            expense.isReimbursable,
            expense.receiptMediaUploadId,
            expense.sortOrder,
          ]
        );
      }
    }

    await client.query("commit");

    let show = await selectShowById(showId);
    let calendarSync = null;

    if (shouldSyncCalendar) {
      try {
        calendarSync = await syncScheduleItemsToGoogleCalendar(req.session.user.id, show, {
          deletedScheduleItems,
        });

        if (!calendarSync.skipped) {
          show = await selectShowById(showId);
        }
      } catch (err) {
        logRequestError(req, err, "Syncing updated show to Google Calendar failed");
        return res.status(502).json({
          error: "google_calendar_sync_failed",
          show,
        });
      }
    }

    return res.json({ show, calendar_sync: calendarSync });
  } catch (err) {
    try {
      await client.query("rollback");
    } catch {}
    if (err instanceof InvalidLaborBonusError) return res.status(400).json({ error: err.message });
    logRequestError(req, err, "Updating show failed");
    return res.status(500).json({ error: "server_error" });
  } finally {
    client.release();
  }
}

export async function updateShowMarketing(req, res) {
  const showId = cleanText(req.params.id);
  const showImportance = cleanText(req.body?.show_importance) || "setup_support";

  if (!uuidPattern.test(showId)) return res.status(400).json({ error: "invalid_show_id" });
  if (!allowedShowImportance.has(showImportance)) {
    return res.status(400).json({ error: "invalid_show_importance" });
  }

  try {
    const result = await pool.query(
      `
        update shows
        set show_importance = $2, updated_at = now()
        where id = $1
        returning id, show_importance
      `,
      [showId, showImportance]
    );

    if (result.rowCount === 0) return res.status(404).json({ error: "not_found" });
    return res.json({ show: result.rows[0] });
  } catch (err) {
    logRequestError(req, err, "Updating show marketing failed");
    return res.status(500).json({ error: "server_error" });
  }
}
