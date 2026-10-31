import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import express from "express";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function loadEnvFile(filePath) {
  let text = "";
  try {
    text = await fs.readFile(filePath, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return;
    throw error;
  }

  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const separatorIndex = trimmed.indexOf("=");
    if (separatorIndex === -1) continue;

    const key = trimmed.slice(0, separatorIndex).trim();
    let value = trimmed.slice(separatorIndex + 1).trim();
    if (!key || process.env[key] != null) continue;

    const quote = value[0];
    if ((quote === "\"" || quote === "'") && value.endsWith(quote)) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

await loadEnvFile(path.join(__dirname, ".env"));

const {
  PORT = 4320,
  WADDELL_API_BASE = "https://waddellsoundandlights.com",
  CLICKUP_FORM_URL = "",
  CLICKUP_BROWSER = "chromium",
  CLICKUP_BROWSER_PATH = "",
  CLICKUP_BROWSER_HEADLESS = "false",
  WADDELL_USERNAME = "",
  WADDELL_PASSWORD = "",
  CLICKUP_FULL_NAME = "",
  CLICKUP_EMAIL = "",
} = process.env;

const app = express();
const sessions = new Map();
const dataFile = path.join(__dirname, "data", "submissions.json");
const cookieName = "klassic_autofill_sid";
let clickupBrowserPromise = null;

function hasDesktopDisplay() {
  return Boolean(process.env.DISPLAY || process.env.WAYLAND_DISPLAY);
}

app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

function parseCookies(header = "") {
  return Object.fromEntries(
    header
      .split(";")
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const index = part.indexOf("=");
        return index === -1
          ? [part, ""]
          : [decodeURIComponent(part.slice(0, index)), decodeURIComponent(part.slice(index + 1))];
      })
  );
}

function serializeCookie(name, value, options = {}) {
  const attrs = [
    `${encodeURIComponent(name)}=${encodeURIComponent(value)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
  ];
  if (options.maxAge != null) attrs.push(`Max-Age=${options.maxAge}`);
  return attrs.join("; ");
}

function getSession(req, res) {
  const cookies = parseCookies(req.headers.cookie);
  let sid = cookies[cookieName];
  if (!sid || !sessions.has(sid)) {
    sid = crypto.randomUUID();
    sessions.set(sid, { remoteCookie: "", createdAt: Date.now() });
    res.setHeader("Set-Cookie", serializeCookie(cookieName, sid, { maxAge: 60 * 60 * 24 * 14 }));
  }
  return sessions.get(sid);
}

function cleanApiBase() {
  return WADDELL_API_BASE.replace(/\/+$/, "");
}

function mergeSetCookie(existingCookie, setCookieHeaders = []) {
  const cookies = new Map(
    String(existingCookie || "")
      .split(";")
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const index = part.indexOf("=");
        return index === -1 ? [part, ""] : [part.slice(0, index), part.slice(index + 1)];
      })
  );

  for (const header of setCookieHeaders) {
    const firstPart = String(header).split(";")[0];
    const index = firstPart.indexOf("=");
    if (index === -1) continue;
    const name = firstPart.slice(0, index);
    const value = firstPart.slice(index + 1);
    if (!value) cookies.delete(name);
    else cookies.set(name, value);
  }

  return [...cookies.entries()].map(([name, value]) => `${name}=${value}`).join("; ");
}

function getSetCookie(headers) {
  if (typeof headers.getSetCookie === "function") return headers.getSetCookie();
  const header = headers.get("set-cookie");
  return header ? [header] : [];
}

async function waddellFetch(req, res, apiPath, options = {}) {
  const session = getSession(req, res);
  const headers = {
    Accept: "application/json",
    ...(options.body ? { "Content-Type": "application/json" } : {}),
    ...(session.remoteCookie ? { Cookie: session.remoteCookie } : {}),
    ...(options.headers || {}),
  };

  const response = await fetch(`${cleanApiBase()}${apiPath}`, {
    ...options,
    headers,
    redirect: "manual",
  });

  const setCookieHeaders = getSetCookie(response.headers);
  if (setCookieHeaders.length) {
    session.remoteCookie = mergeSetCookie(session.remoteCookie, setCookieHeaders);
  }

  return response;
}

async function readJsonResponse(response) {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

async function loadSubmissions() {
  try {
    return JSON.parse(await fs.readFile(dataFile, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return {};
    throw error;
  }
}

async function saveSubmissions(submissions) {
  await fs.mkdir(path.dirname(dataFile), { recursive: true });
  await fs.writeFile(dataFile, `${JSON.stringify(submissions, null, 2)}\n`);
}

function textIncludesKlassic(value) {
  return String(value || "").toLowerCase().includes("klassic");
}

function clientDisplayName(client) {
  return [client.first_name, client.last_name].filter(Boolean).join(" ").trim()
    || client.company_name
    || client.email
    || "Unnamed client";
}

function hoursBetween(startValue, endValue) {
  if (!startValue || !endValue) return 0;
  const start = new Date(startValue);
  const end = new Date(endValue);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) return 0;
  return (end.getTime() - start.getTime()) / 36e5;
}

function formatDateOnly(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value).slice(0, 10);
  return date.toISOString().slice(0, 10);
}

function formatDateTime(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString();
}

function formatDateTimeInput(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  const pad = (number) => String(number).padStart(2, "0");
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
  ].join("-") + `T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function formatTimePickerParts(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const pad = (number) => String(number).padStart(2, "0");
  const hours = date.getHours();
  return {
    hour: pad(hours % 12 || 12),
    minute: pad(date.getMinutes()),
    meridiem: hours >= 12 ? "PM" : "AM",
  };
}

function showMatchesKlassic(show) {
  const clientText = (show.show_clients || [])
    .map((client) => [
      clientDisplayName(client),
      client.company_name,
      client.email,
      client.phone,
    ].filter(Boolean).join(" "))
    .join(" ");

  return [
    clientText,
    show.contact_name,
    show.contact_email,
    show.title,
    show.location,
    show.location_text,
  ].some(textIncludesKlassic);
}

function summarizeShow(show, submissions) {
  const completeEntries = (show.labor_entries || [])
    .filter((entry) => entry.clock_in_at && entry.clock_out_at)
    .sort((a, b) => String(a.clock_in_at || "").localeCompare(String(b.clock_in_at || "")));
  const clients = (show.show_clients || []).map(clientDisplayName).filter(Boolean);
  const entries = completeEntries.length ? completeEntries : [{ id: "missing-actual", clock_in_at: null, clock_out_at: null }];

  return entries.map((entry, index) => {
    const summaryId = `${show.id}:${entry.id || index}`;
    const actualHours = hoursBetween(entry.clock_in_at, entry.clock_out_at);
    const submission = submissions[summaryId] || null;
    const actualInTimeParts = formatTimePickerParts(entry.clock_in_at);
    const actualOutTimeParts = formatTimePickerParts(entry.clock_out_at);

    return {
      id: summaryId,
      show_id: show.id,
      labor_entry_id: entry.id || null,
      labor_entry_index: index + 1,
      title: show.title || show.contact_name || "Untitled show",
      status: show.status,
      event_date: formatDateOnly(show.event_date),
      location: show.venue_name || show.location_text || show.location || "",
      clients,
      contact_name: show.contact_name || "",
      contact_email: show.contact_email || "",
      actual_hours: Math.round(actualHours * 100) / 100,
      actual_entry_count: 1,
      first_clock_in_at: entry.clock_in_at || null,
      last_clock_out_at: entry.clock_out_at || null,
      notes: show.notes || "",
      submitted: Boolean(submission),
      submitted_at: submission?.submitted_at || null,
      submission,
      clickup_payload: {
        show_id: show.id,
        labor_entry_id: entry.id || null,
        full_name: CLICKUP_FULL_NAME,
        email: CLICKUP_EMAIL,
        show_title: show.title || show.contact_name || "Untitled show",
        client: clients.join(", ") || show.contact_name || "",
        event_date: formatDateOnly(show.event_date),
        location: show.venue_name || show.location_text || show.location || "",
        actual_hours: Math.round(actualHours * 100) / 100,
        actual_in_date: formatDateOnly(entry.clock_in_at),
        actual_in_time: formatDateTimeInput(entry.clock_in_at),
        actual_in_time_hour: actualInTimeParts?.hour || "",
        actual_in_time_minute: actualInTimeParts?.minute || "",
        actual_in_time_meridiem: actualInTimeParts?.meridiem || "",
        actual_out_time: formatDateTimeInput(entry.clock_out_at),
        actual_out_date: formatDateOnly(entry.clock_out_at),
        actual_out_time_hour: actualOutTimeParts?.hour || "",
        actual_out_time_minute: actualOutTimeParts?.minute || "",
        actual_out_time_meridiem: actualOutTimeParts?.meridiem || "",
        actual_in_time_display: formatDateTime(entry.clock_in_at),
        actual_out_time_display: formatDateTime(entry.clock_out_at),
        actual_time_range: entry.clock_in_at && entry.clock_out_at
          ? `${formatDateTime(entry.clock_in_at)} - ${formatDateTime(entry.clock_out_at)}`
          : "",
        took_lunch: "No",
        notes: show.notes || "",
        source_show_url: `${cleanApiBase()}/api/shows/${show.id}`,
      },
    };
  });
}

async function getPlaywright() {
  try {
    return await import("playwright");
  } catch {
    const error = new Error("Playwright is not installed. Run `npm install playwright` in apps/klassic-clickup-autofill to enable one-click autofill.");
    error.code = "PLAYWRIGHT_MISSING";
    throw error;
  }
}

async function firstExistingPath(paths) {
  for (const candidate of paths.filter(Boolean)) {
    if (await fs.access(candidate).then(() => true).catch(() => false)) return candidate;
  }
  return "";
}

async function launchClickupBrowser() {
  const playwright = await getPlaywright();
  const requestedBrowser = String(CLICKUP_BROWSER || "chromium").toLowerCase();
  const headless = ["1", "true", "yes"].includes(String(CLICKUP_BROWSER_HEADLESS).toLowerCase());
  if (!headless && process.platform === "linux" && !hasDesktopDisplay()) {
    const error = new Error("Cannot open a visible browser because this app is running without a desktop display. Run `npm start` directly on your desktop instead of Docker, or set CLICKUP_BROWSER_HEADLESS=true for invisible automation.");
    error.code = "NO_BROWSER_DISPLAY";
    throw error;
  }
  const launchOptions = { headless };

  if (requestedBrowser === "firefox") {
    const executablePath = CLICKUP_BROWSER_PATH || await firstExistingPath([
      "/usr/bin/firefox",
      "/usr/local/bin/firefox",
      "/snap/bin/firefox",
      "/usr/bin/firefox-esr",
    ]);
    try {
      return await playwright.firefox.launch({ ...launchOptions, ...(executablePath ? { executablePath } : {}) });
    } catch (error) {
      error.message = `${error.message} Firefox could not be opened. Set CLICKUP_BROWSER=chromium to use Chrome/Chromium, or run npx playwright install firefox locally.`;
      throw error;
    }
  }

  if (requestedBrowser === "chromium" || requestedBrowser === "chrome") {
    const executablePath = CLICKUP_BROWSER_PATH || await firstExistingPath([
      "/usr/bin/google-chrome",
      "/usr/bin/chromium-browser",
      "/usr/bin/chromium",
    ]);
    if (executablePath) return playwright.chromium.launch({ ...launchOptions, executablePath });
    try {
      return await playwright.chromium.launch({ ...launchOptions, channel: "chrome" });
    } catch {
      return playwright.chromium.launch(launchOptions);
    }
  }

  const error = new Error(`Unsupported CLICKUP_BROWSER "${CLICKUP_BROWSER}". Use "chromium" or "firefox".`);
  error.code = "UNSUPPORTED_CLICKUP_BROWSER";
  throw error;
}

async function getClickupBrowser() {
  if (!clickupBrowserPromise) {
    clickupBrowserPromise = launchClickupBrowser().catch((error) => {
      clickupBrowserPromise = null;
      throw error;
    });
  }
  const browser = await clickupBrowserPromise;
  if (!browser.isConnected()) {
    clickupBrowserPromise = launchClickupBrowser();
    return clickupBrowserPromise;
  }
  return browser;
}

async function fillClickupForm(payload) {
  if (!CLICKUP_FORM_URL) {
    const error = new Error("ClickUp form URL is not configured. Add CLICKUP_FORM_URL to apps/klassic-clickup-autofill/.env and relaunch the app.");
    error.code = "CLICKUP_FORM_URL_MISSING";
    throw error;
  }
  try {
    new URL(CLICKUP_FORM_URL);
  } catch {
    const error = new Error("CLICKUP_FORM_URL is not a valid URL. Update it in apps/klassic-clickup-autofill/.env and relaunch the app.");
    error.code = "CLICKUP_FORM_URL_INVALID";
    throw error;
  }
  const browser = await getClickupBrowser();
  const page = await browser.newPage();
  await page.goto(CLICKUP_FORM_URL, { waitUntil: "domcontentloaded", timeout: 60_000 });

  const genericMapping = { ...(payload.mapping || {}) };
  delete genericMapping.actual_in_date;
  delete genericMapping.actual_out_date;

  const result = await page.evaluate(async ({ mapping, values }) => {
    const normalize = (value) => String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const visible = (el) => Boolean(el && el.offsetParent !== null);
    const comparePosition = Node.DOCUMENT_POSITION_FOLLOWING;
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const dateValue = (value, input) => {
      if (input.type === "date" && /^\d{4}-\d{2}-\d{2}$/.test(String(value))) return String(value);
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return String(value);
      const pad = (number) => String(number).padStart(2, "0");
      const dateOnly = [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join("-");
      if (input.type === "date") return dateOnly;
      if (input.type === "time") return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
      if (input.type === "datetime-local") return `${dateOnly}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
      return String(value);
    };
    const setValue = (input, value) => {
      const finalValue = ["date", "time", "datetime-local"].includes(input.type) ? dateValue(value, input) : String(value);
      const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")?.set;
      if (setter) setter.call(input, finalValue);
      else input.value = finalValue;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
      input.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true }));
    };
    const clickMatchingOption = (root, value) => {
      const wanted = normalize(value);
      const candidates = [...root.querySelectorAll("label, button, [role='radio'], [role='option'], [role='menuitem'], [aria-label]")]
        .filter(visible);
      for (const candidate of candidates) {
        const text = normalize(candidate.getAttribute("aria-label") || candidate.textContent);
        if (text === wanted || text.includes(wanted)) {
          candidate.click();
          return true;
        }
      }
      return false;
    };
    const calendarRoot = () => {
      const selector = "[role='dialog'], [role='tooltip'], [class*='popover'], [class*='dropdown'], [class*='calendar'], [class*='date']";
      const candidates = [...document.querySelectorAll(selector)]
        .filter((el) => visible(el) && el.textContent.trim().length < 5000);
      return candidates.at(-1) || document.body;
    };
    const clickCalendarNav = async (root, direction) => {
      if (direction === "previous") {
        const exactPrevious = document.evaluate(
          "/html/body/app-root/cu-public-auth-checker/cu-form/div/div[2]/div/div[3]/div/div/div/div[1]/span[1]",
          document,
          null,
          XPathResult.FIRST_ORDERED_NODE_TYPE,
          null
        ).singleNodeValue;
        if (exactPrevious && visible(exactPrevious)) {
          exactPrevious.click();
          await sleep(120);
          return true;
        }
      }
      const words = direction === "previous"
        ? ["previous", "prev", "back"]
        : ["next", "forward"];
      const buttons = [...root.querySelectorAll("button, [role='button'], [aria-label], [title]")]
        .filter(visible);
      let button = buttons.find((candidate) => {
        const text = normalize([
          candidate.getAttribute("aria-label"),
          candidate.getAttribute("title"),
          candidate.textContent,
        ].filter(Boolean).join(" "));
        return words.some((word) => text.includes(word));
      });
      if (!button) {
        const iconButtons = buttons.filter((candidate) => normalize(candidate.textContent).length <= 2);
        button = direction === "previous" ? iconButtons[0] : iconButtons.at(-1);
      }
      if (!button) return false;
      button.click();
      await sleep(120);
      return true;
    };
    const clickCalendarDay = async (root, target) => {
      const dayText = String(target.day);
      const targetLabel = new Date(target.year, target.month - 1, target.day).toLocaleDateString("en-US", {
        month: "long",
        day: "numeric",
        year: "numeric",
      });
      const disabled = (el) => el.matches("[disabled], [aria-disabled='true']") || normalize(el.className).includes("disabled");
      const candidates = [...root.querySelectorAll("button, [role='button'], [role='gridcell'], td, div, span")]
        .filter((el) => visible(el) && !disabled(el));
      let day = candidates.find((el) => String(el.getAttribute("aria-label") || "").trim() === targetLabel);
      if (!day) {
        day = [...document.querySelectorAll("[aria-label]")]
          .filter((el) => visible(el) && !disabled(el))
          .find((el) => String(el.getAttribute("aria-label") || "").trim() === targetLabel);
      }
      if (!day) day = candidates.find((el) => normalize(el.textContent) === dayText);
      if (!day) {
        const monthName = new Date(target.year, target.month - 1, target.day).toLocaleString(undefined, { month: "long" }).toLowerCase();
        day = candidates.find((el) => {
          const label = String(el.getAttribute("aria-label") || "").toLowerCase();
          return label.includes(monthName) && label.includes(dayText) && label.includes(String(target.year));
        });
      }
      if (!day) return false;
      day.click();
      await sleep(120);
      return true;
    };
    const selectCalendarDate = async (value) => {
      const match = String(value).match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (!match) return false;
      const target = {
        year: Number(match[1]),
        month: Number(match[2]),
        day: Number(match[3]),
      };
      const now = new Date();
      const monthDelta = (now.getFullYear() - target.year) * 12 + (now.getMonth() + 1 - target.month);
      for (let index = 0; index < Math.abs(monthDelta); index += 1) {
        const root = calendarRoot();
        const moved = await clickCalendarNav(root, monthDelta >= 0 ? "previous" : "next");
        if (!moved) break;
      }
      return clickCalendarDay(calendarRoot(), target);
    };
    const fillControl = async (control, value, labelElement, key) => {
      if (key === "actual_in_date" && (control.getAttribute("role") === "combobox" || control.tagName === "BUTTON")) {
        control.click();
        await sleep(250);
        if (await selectCalendarDate(value)) return true;
        const active = document.activeElement;
        const popupInput = active?.matches?.("input, textarea, [contenteditable='true']")
          ? active
          : [...document.querySelectorAll("input, textarea, [contenteditable='true']")].filter(visible).at(-1);
        if (popupInput) {
          if (popupInput.isContentEditable) {
            popupInput.textContent = String(value);
            popupInput.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: String(value) }));
          } else {
            setValue(popupInput, String(value));
          }
          popupInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true }));
          popupInput.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", code: "Enter", bubbles: true }));
        }
        return true;
      }
      if (control.getAttribute("role") === "combobox" || control.tagName === "BUTTON") {
        control.click();
        const root = labelElement?.closest("[class]") || control.closest("[class]") || document.body;
        return clickMatchingOption(document.body, value) || clickMatchingOption(root, value);
      }
      if (control.tagName === "SELECT") {
        const wanted = normalize(value);
        const option = [...control.options].find((item) => normalize(item.textContent) === wanted || normalize(item.value) === wanted);
        if (!option) return false;
        control.value = option.value;
        control.dispatchEvent(new Event("input", { bubbles: true }));
        control.dispatchEvent(new Event("change", { bubbles: true }));
        return true;
      }
      if (control.type === "radio" || control.type === "checkbox") {
        const root = labelElement?.closest("[class]") || control.closest("[class]") || control.parentElement || document.body;
        if (clickMatchingOption(root, value)) return true;
        if (normalize(value) === "no" && control.checked) control.click();
        if (normalize(value) !== "no" && !control.checked) control.click();
        return true;
      }
      if (control.isContentEditable) {
        control.textContent = String(value);
        control.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: String(value) }));
        control.dispatchEvent(new Event("change", { bubbles: true }));
        return true;
      }
      setValue(control, String(value));
      return true;
    };
    const controlsNear = (element) => {
      const controlSelector = "input, textarea, select, button, [role='combobox'], [contenteditable='true']";
      const roots = [element.closest("label"), element.parentElement, element.parentElement?.parentElement].filter(Boolean);
      for (const root of roots) {
        const controls = [...root.querySelectorAll(controlSelector)].filter(visible);
        const following = controls.find((control) => element.compareDocumentPosition(control) & comparePosition);
        const control = following || controls[0];
        if (control) return control;
      }
      let sibling = element.nextElementSibling;
      while (sibling) {
        if (sibling.matches?.(controlSelector) && visible(sibling)) return sibling;
        const control = [...(sibling.querySelectorAll?.(controlSelector) || [])].find(visible);
        if (control) return control;
        sibling = sibling.nextElementSibling;
      }
      return null;
    };
    const findControl = (label) => {
      const needle = normalize(label);
      const labelEls = [...document.querySelectorAll("label")];
      for (const labelEl of labelEls) {
        if (normalize(labelEl.textContent) === needle) {
          const forControl = labelEl.htmlFor ? document.getElementById(labelEl.htmlFor) : null;
          return forControl || controlsNear(labelEl);
        }
      }
      for (const labelEl of labelEls) {
        if (normalize(labelEl.textContent).includes(needle)) {
          const forControl = labelEl.htmlFor ? document.getElementById(labelEl.htmlFor) : null;
          return forControl || controlsNear(labelEl);
        }
      }
      const textEls = [...document.querySelectorAll("div, span, p")].filter(visible);
      for (const el of textEls) {
        const text = normalize(el.textContent);
        if (text && text.length < 140 && text.includes(needle)) {
          const control = controlsNear(el);
          if (control) return control;
        }
      }
      return null;
    };
    const desiredEntries = Object.entries(mapping || {}).filter(([key, label]) => {
      const value = values?.[key];
      return label && value != null && value !== "";
    });
    const filledKeys = new Set();
    const filled = [];

    for (let attempt = 0; attempt < 24 && filledKeys.size < desiredEntries.length; attempt += 1) {
      for (const [key, label] of desiredEntries) {
        if (filledKeys.has(key)) continue;
        const control = findControl(label);
        if (!control) continue;
        control.focus();
        if (!await fillControl(control, values[key], control.closest("label"), key)) continue;
        filledKeys.add(key);
        filled.push(label);
      }
      if (filledKeys.size < desiredEntries.length) await sleep(500);
    }

    return {
      filled,
      missing: desiredEntries.filter(([key]) => !filledKeys.has(key)).map(([, label]) => label),
    };
  }, {
    mapping: genericMapping,
    values: payload.values || {},
  });

  const clickXPath = async (xpath) => {
    const element = page.locator(`xpath=${xpath}`);
    await element.click({ timeout: 10_000 });
  };
  const fillXPathInput = async (xpath, value) => {
    const element = page.locator(`xpath=${xpath}`);
    await element.fill(String(value), { timeout: 10_000 });
  };

  if (payload.values?.email) {
    await fillXPathInput(
      "/html/body/app-root/cu-public-auth-checker/cu-form/div/div[2]/div/div[2]/div/cu-form-field/cu3-form-field/div/input",
      payload.values.email
    );
    result.filled.push("Email");
  }
  await clickXPath("/html/body/app-root/cu-public-auth-checker/cu-form/div/div[2]/div/div[5]/div/cu-select");
  await clickXPath("/html/body/div/div[2]/div/div/div/cu-select-option[3]/div/cu-custom-field-value-tag/span");
  result.filled.push("ClickUp select option");

  const fillDateTimeField = async ({ key, label, date, hour, minute, meridiem, openXPath, previousXPath }) => {
    if (!label || !date || !hour || !minute || !meridiem) return false;
    const selected = await page.evaluate(async ({ label, date, openXPath, previousXPath }) => {
      const normalize = (value) => String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      const visible = (el) => Boolean(el && el.offsetParent !== null);
      const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      const findByXPath = (xpath) => xpath
        ? document.evaluate(xpath, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue
        : null;
      const findControl = () => {
        const exact = findByXPath(openXPath);
        if (exact && visible(exact)) return exact;
        const needle = normalize(label);
        for (const labelEl of [...document.querySelectorAll("label")]) {
          if (normalize(labelEl.textContent) === needle || normalize(labelEl.textContent).includes(needle)) {
            if (labelEl.htmlFor) {
              const forControl = document.getElementById(labelEl.htmlFor);
              if (forControl) return forControl;
            }
            const root = labelEl.parentElement?.parentElement || labelEl.parentElement || labelEl;
            const control = [...root.querySelectorAll("button, [role='combobox'], input, [role='button']")].find(visible);
            if (control) return control;
          }
        }
        return null;
      };
      const clickPrevious = async () => {
        const exact = findByXPath(previousXPath);
        if (exact && visible(exact)) {
          exact.click();
          await sleep(120);
          return true;
        }
        return false;
      };
      const clickDate = async () => {
        const [year, month, day] = String(date).split("-").map(Number);
        const targetLabel = new Date(year, month - 1, day).toLocaleDateString("en-US", {
          month: "long",
          day: "numeric",
          year: "numeric",
        });
        const target = [...document.querySelectorAll("[aria-label]")]
          .filter(visible)
          .find((el) => String(el.getAttribute("aria-label") || "").trim() === targetLabel);
        if (!target) return false;
        target.click();
        await sleep(120);
        return true;
      };
      const control = findControl();
      if (!control) return false;
      control.click();
      await sleep(250);
      const [year, month] = String(date).split("-").map(Number);
      const now = new Date();
      const monthDelta = (now.getFullYear() - year) * 12 + (now.getMonth() + 1 - month);
      for (let index = 0; index < Math.max(0, monthDelta); index += 1) {
        if (!await clickPrevious()) break;
      }
      return clickDate();
    }, { label, date, openXPath, previousXPath });
    if (!selected) return false;
    const replaceFocusedText = async (value) => {
      await page.keyboard.press("Control+A");
      await page.keyboard.type(String(value));
    };
    await replaceFocusedText(hour);
    await page.keyboard.press("Tab");
    await replaceFocusedText(minute);
    await page.keyboard.press("Tab");
    await page.keyboard.press("Control+A");
    await page.keyboard.press(meridiem === "AM" ? "ArrowUp" : "ArrowDown");
    await page.keyboard.type(String(meridiem));
    await page.keyboard.press("Enter");
    result.filled.push(label);
    return true;
  };

  await fillDateTimeField({
    key: "actual_in_date",
    label: payload.mapping?.actual_in_date,
    date: payload.values?.actual_in_date,
    hour: payload.values?.actual_in_time_hour,
    minute: payload.values?.actual_in_time_minute,
    meridiem: payload.values?.actual_in_time_meridiem,
    openXPath: "/html/body/app-root/cu-public-auth-checker/cu-form/div/div[2]/div/div[3]/div/div/button",
    previousXPath: "/html/body/app-root/cu-public-auth-checker/cu-form/div/div[2]/div/div[3]/div/div/div/div[1]/span[1]",
  });
  await fillDateTimeField({
    key: "actual_out_date",
    label: payload.mapping?.actual_out_date,
    date: payload.values?.actual_out_date,
    hour: payload.values?.actual_out_time_hour,
    minute: payload.values?.actual_out_time_minute,
    meridiem: payload.values?.actual_out_time_meridiem,
    openXPath: "/html/body/app-root/cu-public-auth-checker/cu-form/div/div[2]/div/div[4]/div/div/button",
    previousXPath: "/html/body/app-root/cu-public-auth-checker/cu-form/div/div[2]/div/div[4]/div/div/div/div[1]/span[1]",
  });

  const submitXPath = "/html/body/app-root/cu-public-auth-checker/cu-form/div/div[2]/button";
  await page.waitForTimeout(10_000);
  await clickXPath(submitXPath);
  result.submitted = true;
  await page.waitForTimeout(1_000);
  await page.close();
  result.closed = true;
  return result;
}

async function requireRemoteLogin(req, res) {
  const response = await waddellFetch(req, res, "/api/auth/me");
  const data = await readJsonResponse(response);
  return response.ok && data?.user ? data.user : null;
}

app.get("/api/config", (_req, res) => {
  res.json({
    waddell_api_base: cleanApiBase(),
    clickup_form_url: CLICKUP_FORM_URL,
    clickup_browser: CLICKUP_BROWSER,
    clickup_browser_headless: CLICKUP_BROWSER_HEADLESS,
    has_desktop_display: hasDesktopDisplay(),
    has_waddell_credentials: Boolean(WADDELL_USERNAME && WADDELL_PASSWORD),
    display: process.env.DISPLAY || process.env.WAYLAND_DISPLAY || "",
    hostname: process.env.HOSTNAME || "",
  });
});

app.post("/api/login", async (req, res) => {
  try {
    const response = await waddellFetch(req, res, "/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: req.body?.email || WADDELL_USERNAME,
        password: req.body?.password || WADDELL_PASSWORD,
      }),
    });
    const data = await readJsonResponse(response);
    return res.status(response.status).json(data);
  } catch (error) {
    return res.status(502).json({ error: "waddell_api_unavailable", detail: error.message });
  }
});

app.post("/api/logout", async (req, res) => {
  const session = getSession(req, res);
  try {
    await waddellFetch(req, res, "/api/auth/logout", { method: "POST" });
  } catch {}
  session.remoteCookie = "";
  return res.json({ ok: true });
});

app.get("/api/me", async (req, res) => {
  try {
    const response = await waddellFetch(req, res, "/api/auth/me");
    const data = await readJsonResponse(response);
    return res.status(response.status).json(data);
  } catch (error) {
    return res.status(502).json({ error: "waddell_api_unavailable", detail: error.message });
  }
});

app.get("/api/shows/klassic", async (req, res) => {
  try {
    const user = await requireRemoteLogin(req, res);
    if (!user) return res.status(401).json({ error: "unauthorized" });

    const viewParam = String(req.query.views || "past,upcoming,quotes");
    const views = [...new Set(viewParam.split(",").map((view) => view.trim()).filter(Boolean))];
    const submissions = await loadSubmissions();
    const summaries = [];
    const seen = new Set();

    for (const view of views) {
      const listResponse = await waddellFetch(req, res, `/api/shows?view=${encodeURIComponent(view)}`);
      const listData = await readJsonResponse(listResponse);
      if (!listResponse.ok) return res.status(listResponse.status).json(listData);

      for (const showSummary of listData?.shows || []) {
        if (!showSummary?.id || seen.has(showSummary.id)) continue;
        seen.add(showSummary.id);

        const detailResponse = await waddellFetch(req, res, `/api/shows/${encodeURIComponent(showSummary.id)}`);
        const detailData = await readJsonResponse(detailResponse);
        if (!detailResponse.ok || !detailData?.show) continue;

        if (showMatchesKlassic(detailData.show)) {
          summaries.push(...summarizeShow(detailData.show, submissions));
        }
      }
    }

    summaries.sort((a, b) => String(b.first_clock_in_at || b.event_date || "").localeCompare(String(a.first_clock_in_at || a.event_date || "")));
    return res.json({ shows: summaries });
  } catch (error) {
    return res.status(502).json({ error: "waddell_api_unavailable", detail: error.message });
  }
});

app.get("/api/submissions", async (_req, res) => {
  return res.json({ submissions: await loadSubmissions() });
});

app.post("/api/submissions/:showId", async (req, res) => {
  const showId = String(req.params.showId || "").trim();
  if (!showId) return res.status(400).json({ error: "missing_show_id" });

  const submissions = await loadSubmissions();
  submissions[showId] = {
    show_id: showId,
    submitted_at: new Date().toISOString(),
    clickup_task_id: String(req.body?.clickup_task_id || "").trim() || null,
    notes: String(req.body?.notes || "").trim() || null,
    payload: req.body?.payload || null,
  };
  await saveSubmissions(submissions);
  return res.status(201).json({ submission: submissions[showId] });
});

app.post("/api/clickup/autofill", async (req, res) => {
  try {
    const payload = {
      mapping: req.body?.mapping || {},
      values: req.body?.values || {},
    };
    const result = await fillClickupForm(payload);
    return res.json({
      ok: true,
      clickup_form_url: CLICKUP_FORM_URL,
      ...result,
    });
  } catch (error) {
    const isConfigError = ["CLICKUP_FORM_URL_MISSING", "CLICKUP_FORM_URL_INVALID"].includes(error.code);
    const status = isConfigError ? 503 : error.code === "PLAYWRIGHT_MISSING" ? 501 : 500;
    return res.status(status).json({
      error: isConfigError
        ? "clickup_form_url_not_configured"
        : error.code === "PLAYWRIGHT_MISSING"
          ? "playwright_missing"
          : "clickup_autofill_failed",
      detail: error.message,
      clickup_form_url: CLICKUP_FORM_URL,
    });
  }
});

app.delete("/api/submissions/:showId", async (req, res) => {
  const submissions = await loadSubmissions();
  delete submissions[String(req.params.showId || "").trim()];
  await saveSubmissions(submissions);
  return res.json({ ok: true });
});

app.get("/{*splat}", (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

const server = app.listen(PORT, () => {
  console.log(`Klassic ClickUp Autofill listening on http://localhost:${PORT}`);
  console.log(`Using Waddell API: ${cleanApiBase()}`);
});

async function closeClickupBrowser() {
  if (!clickupBrowserPromise) return;
  try {
    const browser = await clickupBrowserPromise;
    await browser.close();
  } catch {}
}

function shutdown(signal) {
  console.log(`Received ${signal}; shutting down Klassic ClickUp Autofill.`);
  server.close(async () => {
    await closeClickupBrowser();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5_000).unref();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
