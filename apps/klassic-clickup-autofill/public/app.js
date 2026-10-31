const state = {
  config: null,
  user: null,
  shows: [],
  busy: false,
};

const defaultMapping = {
  full_name: "First & Last Name",
  first_name: "",
  last_name: "",
  email: "Email",
  client: "Client",
  show_title: "Show",
  event_date: "Date",
  actual_hours: "Actual Time",
  actual_in_date: "In-Time",
  actual_in_time: "In Time",
  actual_out_date: "Out-Time",
  actual_out_time: "Out Time",
  actual_time_range: "Time",
  took_lunch: "Did you take a lunch",
  location: "Location",
  notes: "Notes",
};

const elements = {
  connectionLabel: document.querySelector("#connectionLabel"),
  runtimeLabel: document.querySelector("#runtimeLabel"),
  loginPanel: document.querySelector("#loginPanel"),
  loginForm: document.querySelector("#loginForm"),
  emailInput: document.querySelector("#emailInput"),
  passwordInput: document.querySelector("#passwordInput"),
  appPanel: document.querySelector("#appPanel"),
  logoutButton: document.querySelector("#logoutButton"),
  refreshButton: document.querySelector("#refreshButton"),
  viewSelect: document.querySelector("#viewSelect"),
  searchInput: document.querySelector("#searchInput"),
  includeSubmittedInput: document.querySelector("#includeSubmittedInput"),
  status: document.querySelector("#status"),
  showList: document.querySelector("#showList"),
  showCount: document.querySelector("#showCount"),
  hourCount: document.querySelector("#hourCount"),
  submittedCount: document.querySelector("#submittedCount"),
  helperButton: document.querySelector("#helperButton"),
  helperDialog: document.querySelector("#helperDialog"),
  bookmarkletLink: document.querySelector("#bookmarkletLink"),
  saveMappingButton: document.querySelector("#saveMappingButton"),
};

function getMapping() {
  try {
    const saved = JSON.parse(localStorage.getItem("klassicClickupMapping") || "{}");
    if (saved.first_name === "First Name") saved.first_name = "";
    if (saved.last_name === "Last Name") saved.last_name = "";
    return { ...defaultMapping, ...saved };
  } catch {
    return { ...defaultMapping };
  }
}

function setMapping(mapping) {
  localStorage.setItem("klassicClickupMapping", JSON.stringify(mapping));
}

function selectedViews() {
  return [...elements.viewSelect.selectedOptions].map((option) => option.value);
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: {
      Accept: "application/json",
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(options.headers || {}),
    },
  });
  const text = await response.text();
  const data = text ? JSON.parse(text) : null;
  if (!response.ok) {
    const error = new Error(data?.error || "request_failed");
    error.data = data;
    error.status = response.status;
    throw error;
  }
  return data;
}

function setStatus(message, tone = "info") {
  elements.status.hidden = !message;
  elements.status.textContent = message || "";
  elements.status.dataset.tone = tone;
}

function setBusy(value) {
  state.busy = value;
  elements.refreshButton.disabled = value;
  elements.loginForm.querySelector("button").disabled = value;
}

function renderAuth() {
  const isLoggedIn = Boolean(state.user);
  elements.loginPanel.hidden = isLoggedIn;
  elements.appPanel.hidden = !isLoggedIn;
  elements.logoutButton.hidden = !isLoggedIn;
  elements.refreshButton.hidden = !isLoggedIn;

  elements.connectionLabel.textContent = isLoggedIn
    ? `Logged in as ${state.user.email}. Pulling from ${state.config?.waddell_api_base || "Waddell API"}.`
    : `Connect to ${state.config?.waddell_api_base || "Waddell Sound & Lights"} to pull Klassic show actual time.`;

  if (state.config) {
    const headless = ["1", "true", "yes"].includes(String(state.config.clickup_browser_headless).toLowerCase());
    const displayText = state.config.has_desktop_display
      ? `display ${state.config.display}`
      : "no desktop display";
    const clickupText = state.config.clickup_form_url ? "ClickUp form configured" : "ClickUp form URL missing";
    elements.runtimeLabel.textContent = `Autofill browser: ${state.config.clickup_browser}${headless ? " headless" : ""}; ${displayText}; ${clickupText}.`;
    elements.runtimeLabel.dataset.tone = (state.config.has_desktop_display || headless) && state.config.clickup_form_url ? "ok" : "warn";
  }
}

function formatDate(value) {
  if (!value) return "No date";
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" }).format(date);
}

function formatDateTime(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function filteredShows() {
  const query = elements.searchInput.value.trim().toLowerCase();
  const includeSubmitted = elements.includeSubmittedInput.checked;
  return state.shows.filter((show) => {
    if (!includeSubmitted && show.submitted) return false;
    if (!query) return true;
    return [
      show.title,
      show.location,
      show.contact_name,
      show.contact_email,
      ...(show.clients || []),
    ].some((value) => String(value || "").toLowerCase().includes(query));
  });
}

function renderStats(shows) {
  elements.showCount.textContent = String(shows.length);
  elements.hourCount.textContent = shows.reduce((total, show) => total + Number(show.actual_hours || 0), 0).toFixed(2);
  elements.submittedCount.textContent = String(state.shows.filter((show) => show.submitted).length);
}

function showCard(show) {
  const article = document.createElement("article");
  article.className = `show-card${show.submitted ? " submitted" : ""}`;

  const clientText = show.clients?.length ? show.clients.join(", ") : show.contact_name || "No client name";
  const timeRange = show.first_clock_in_at && show.last_clock_out_at
    ? `${formatDateTime(show.first_clock_in_at)} - ${formatDateTime(show.last_clock_out_at)}`
    : "No complete actual time";

  article.innerHTML = `
    <div class="show-head">
      <div>
        <h2 class="show-title"></h2>
        <div class="meta">
          <span class="pill">${show.status || "Unknown"}</span>
          <span class="pill ${show.submitted ? "done" : "warn"}">${show.submitted ? "Submitted" : "Needs ClickUp"}</span>
          <span>${formatDate(show.event_date)}</span>
          <span>${escapeHtml(show.location || "No location")}</span>
        </div>
      </div>
      <div class="show-actions">
        <button type="button" data-action="fill">Fill ClickUp</button>
        <button type="button" class="secondary" data-action="${show.submitted ? "unmark" : "mark"}">${show.submitted ? "Unmark" : "Mark submitted"}</button>
      </div>
    </div>
    <div class="show-grid">
      <div><strong>Client</strong><span>${escapeHtml(clientText)}</span></div>
      <div><strong>Actual Hours</strong><span>${Number(show.actual_hours || 0).toFixed(2)}</span></div>
      <div><strong>Actual Range</strong><span>${escapeHtml(timeRange)}</span></div>
      <div><strong>Entry</strong><span>${show.labor_entry_index || 1}</span></div>
    </div>
  `;

  article.querySelector(".show-title").textContent = show.title || "Untitled show";
  article.querySelector('[data-action="fill"]').addEventListener("click", () => fillClickUp(show));
  article.querySelector("[data-action='mark'], [data-action='unmark']").addEventListener("click", () => toggleSubmitted(show));
  return article;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function renderShows() {
  const shows = filteredShows();
  renderStats(shows);
  elements.showList.replaceChildren();

  if (!shows.length) {
    const empty = document.createElement("section");
    empty.className = "panel";
    empty.textContent = "No matching Klassic shows found.";
    elements.showList.append(empty);
    return;
  }

  elements.showList.append(...shows.map(showCard));
}

async function loadShows() {
  if (!state.user) return;
  setBusy(true);
  setStatus("Loading Klassic shows and actual time...");
  try {
    const views = selectedViews();
    const data = await api(`/api/shows/klassic?views=${encodeURIComponent(views.join(","))}`);
    state.shows = data.shows || [];
    setStatus("");
    renderShows();
  } catch (error) {
    if (error.status === 401) {
      state.user = null;
      renderAuth();
      setStatus("Your Waddell session expired. Log in again.", "error");
    } else {
      setStatus(`Could not load shows: ${error.data?.detail || error.message}`, "error");
    }
  } finally {
    setBusy(false);
  }
}

async function loadMe() {
  try {
    const data = await api("/api/me");
    state.user = data.user || null;
  } catch {
    state.user = null;
  }
  if (!state.user && state.config?.has_waddell_credentials) {
    await loginWithSavedCredentials();
  }
  renderAuth();
  if (state.user) await loadShows();
}

async function loginWithSavedCredentials() {
  setStatus("Logging in to Waddell Sound & Lights...");
  try {
    const data = await api("/api/login", {
      method: "POST",
      body: JSON.stringify({}),
    });
    state.user = data.user;
    setStatus("");
  } catch (error) {
    setStatus(`Saved Waddell login failed: ${error.data?.error || error.message}`, "error");
  }
}

async function login(event) {
  event.preventDefault();
  setBusy(true);
  setStatus("");
  try {
    const data = await api("/api/login", {
      method: "POST",
      body: JSON.stringify({
        email: elements.emailInput.value,
        password: elements.passwordInput.value,
      }),
    });
    state.user = data.user;
    elements.passwordInput.value = "";
    renderAuth();
    await loadShows();
  } catch (error) {
    setStatus(`Login failed: ${error.data?.error || error.message}`, "error");
  } finally {
    setBusy(false);
  }
}

async function logout() {
  await api("/api/logout", { method: "POST" }).catch(() => null);
  state.user = null;
  state.shows = [];
  renderAuth();
  renderShows();
}

async function toggleSubmitted(show) {
  if (show.submitted) {
    await api(`/api/submissions/${encodeURIComponent(show.id)}`, { method: "DELETE" });
    show.submitted = false;
    show.submitted_at = null;
    show.submission = null;
  } else {
    await markSubmitted(show);
  }
  renderShows();
}

async function markSubmitted(show, notes = "") {
  const data = await api(`/api/submissions/${encodeURIComponent(show.id)}`, {
    method: "POST",
    body: JSON.stringify({
      payload: show.clickup_payload,
      notes,
    }),
  });
  show.submitted = true;
  show.submitted_at = data.submission.submitted_at;
  show.submission = data.submission;
}

async function fillClickUp(show) {
  const mapping = getMapping();
  const payload = {
    mapping: {
      full_name: mapping.full_name || "First & Last Name",
      actual_in_date: mapping.actual_in_date || "In-Time",
      actual_out_date: mapping.actual_out_date || "Out-Time",
    },
    values: show.clickup_payload,
  };
  localStorage.setItem("klassicClickupAutofillPayload", JSON.stringify(payload));

  try {
    await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
  } catch {
    // Clipboard access is a convenience for the helper fallback, not required for server autofill.
  }

  setStatus("Opening ClickUp and filling the form...");
  try {
    const result = await api("/api/clickup/autofill", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    const filledText = result.filled?.length ? ` Filled: ${result.filled.join(", ")}.` : "";
    const missingText = result.missing?.length ? ` Could not find: ${result.missing.join(", ")}.` : "";
    if (result.submitted) {
      await markSubmitted(show, "Submitted automatically after ClickUp autofill.");
      renderShows();
    }
    const submittedText = result.submitted ? " Marked submitted." : "";
    setStatus(`ClickUp form submitted.${filledText}${missingText}${submittedText}`, result.missing?.length ? "warn" : "success");
  } catch (error) {
    const detail = error.data?.detail || error.message;
    const displayHint = error.data?.error === "no_browser_display"
      ? " Stop the Docker service, start this app from a desktop terminal with npm start, then reload this page."
      : "";
    setStatus(`Could not auto-open/fill ClickUp: ${detail}${displayHint} Copied this show's payload; open ClickUp and click the Klassic Autofill bookmarklet.`, "error");
    if (state.config.clickup_form_url) {
      window.open(state.config.clickup_form_url, "_blank", "noopener,noreferrer");
    }
  }
}

function buildBookmarklet() {
  const script = `(() => {
  const normalize = value => String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const visible = el => Boolean(el && el.offsetParent !== null);
  const comparePosition = Node.DOCUMENT_POSITION_FOLLOWING;
  const dateValue = (value, input) => {
    if (input.type === "date" && /^\\d{4}-\\d{2}-\\d{2}$/.test(String(value))) return String(value);
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    const pad = number => String(number).padStart(2, "0");
    const dateOnly = [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join("-");
    if (input.type === "date") return dateOnly;
    if (input.type === "time") return pad(date.getHours()) + ":" + pad(date.getMinutes());
    if (input.type === "datetime-local") return dateOnly + "T" + pad(date.getHours()) + ":" + pad(date.getMinutes());
    return String(value);
  };
  const setValue = (input, value) => {
    const finalValue = ["date", "time", "datetime-local"].includes(input.type) ? dateValue(value, input) : String(value);
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")?.set;
    if (setter) setter.call(input, finalValue);
    else input.value = finalValue;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const controlsNear = element => {
    const controlSelector = "input, textarea, select, button, [role='combobox'], [contenteditable='true']";
    const roots = [element.closest("label"), element.parentElement, element.parentElement?.parentElement].filter(Boolean);
    for (const root of roots) {
      const controls = [...root.querySelectorAll(controlSelector)].filter(visible);
      const following = controls.find(control => element.compareDocumentPosition(control) & comparePosition);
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
  const clickMatchingOption = (root, value) => {
    const wanted = normalize(value);
    const candidates = [...root.querySelectorAll("label, button, [role='radio'], [role='option'], [role='menuitem'], [aria-label]")].filter(visible);
    for (const candidate of candidates) {
      const text = normalize(candidate.getAttribute("aria-label") || candidate.textContent);
      if (text === wanted || text.includes(wanted)) {
        candidate.click();
        return true;
      }
    }
    return false;
  };
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const fillControl = async (control, value, key) => {
    if (key === "actual_in_date" && (control.getAttribute("role") === "combobox" || control.tagName === "BUTTON")) {
      control.click();
      await sleep(250);
      const active = document.activeElement;
      const popupInput = active?.matches?.("input, textarea, [contenteditable='true']")
        ? active
        : [...document.querySelectorAll("input, textarea, [contenteditable='true']")].filter(visible).at(-1);
      if (popupInput) {
        if (popupInput.isContentEditable) {
          popupInput.textContent = String(value);
          popupInput.dispatchEvent(new Event("input", { bubbles: true }));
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
      return clickMatchingOption(document.body, value) || clickMatchingOption(control.closest("[class]") || document.body, value);
    }
    if (control.tagName === "SELECT") {
      const wanted = normalize(value);
      const option = [...control.options].find(item => normalize(item.textContent) === wanted || normalize(item.value) === wanted);
      if (!option) return false;
      control.value = option.value;
      control.dispatchEvent(new Event("input", { bubbles: true }));
      control.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }
    if (control.type === "radio" || control.type === "checkbox") {
      const root = control.closest("[class]") || control.parentElement || document.body;
      if (clickMatchingOption(root, value)) return true;
      if (normalize(value) === "no" && control.checked) control.click();
      if (normalize(value) !== "no" && !control.checked) control.click();
      return true;
    }
    if (control.isContentEditable) {
      control.textContent = String(value);
      control.dispatchEvent(new Event("input", { bubbles: true }));
      control.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }
    setValue(control, String(value));
    return true;
  };
  const findControl = label => {
    const needle = normalize(label);
    const labels = [...document.querySelectorAll("label")];
    for (const labelEl of labels) {
      if (normalize(labelEl.textContent).includes(needle)) {
        const forControl = labelEl.htmlFor ? document.getElementById(labelEl.htmlFor) : null;
        return forControl || controlsNear(labelEl);
      }
    }
    const textNodes = [...document.querySelectorAll("div, span, p")].filter(visible);
    for (const el of textNodes) {
      const text = normalize(el.textContent);
      if (text && text.length < 120 && text.includes(needle)) {
        const control = controlsNear(el);
        if (control) return control;
      }
    }
    return null;
  };
  const readPayload = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) return JSON.parse(text);
    } catch {}
    const pasted = prompt("Paste the Klassic ClickUp payload JSON");
    return pasted ? JSON.parse(pasted) : null;
  };
  readPayload().then(async payload => {
    if (!payload) return;
    const mapping = payload.mapping || {};
    const values = payload.values || {};
    const filled = [];
    for (const [key, label] of Object.entries(mapping)) {
      const value = values[key];
      if (value == null || value === "" || !label) continue;
      const control = findControl(label);
      if (!control) continue;
      if (!await fillControl(control, value, key)) continue;
      filled.push(label);
    }
    alert(filled.length ? "Filled: " + filled.join(", ") : "No matching ClickUp fields found. Update labels in the helper settings.");
  }).catch(error => alert("Klassic autofill failed: " + error.message));
})();`;

  return `javascript:${encodeURIComponent(script)}`;
}

function openHelper() {
  const mapping = getMapping();
  for (const input of elements.helperDialog.querySelectorAll("[data-map-key]")) {
    input.value = mapping[input.dataset.mapKey] || "";
  }
  elements.bookmarkletLink.href = buildBookmarklet();
  elements.helperDialog.showModal();
}

function saveHelperMapping() {
  const mapping = {};
  for (const input of elements.helperDialog.querySelectorAll("[data-map-key]")) {
    mapping[input.dataset.mapKey] = input.value.trim();
  }
  setMapping(mapping);
  elements.bookmarkletLink.href = buildBookmarklet();
  setStatus("Saved ClickUp helper labels.");
}

async function init() {
  state.config = await api("/api/config");
  renderAuth();
  await loadMe();
}

elements.loginForm.addEventListener("submit", login);
elements.logoutButton.addEventListener("click", logout);
elements.refreshButton.addEventListener("click", loadShows);
elements.viewSelect.addEventListener("change", loadShows);
elements.searchInput.addEventListener("input", renderShows);
elements.includeSubmittedInput.addEventListener("change", renderShows);
elements.helperButton.addEventListener("click", openHelper);
elements.saveMappingButton.addEventListener("click", saveHelperMapping);

init().catch((error) => {
  setStatus(`App failed to start: ${error.message}`, "error");
});
