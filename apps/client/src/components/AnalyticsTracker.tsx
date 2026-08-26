import { useEffect, useMemo } from "react";
import { useLocation } from "react-router-dom";

const VISITOR_KEY = "wsl_analytics_visitor_id";
const SESSION_KEY = "wsl_analytics_session";
const SESSION_TIMEOUT_MS = 30 * 60 * 1000;

function getStoredId(key: string) {
  const existing = window.localStorage.getItem(key);
  if (existing) return existing;

  const id = window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  window.localStorage.setItem(key, id);
  return id;
}

function getSessionId() {
  const now = Date.now();
  const raw = window.localStorage.getItem(SESSION_KEY);

  if (raw) {
    try {
      const session = JSON.parse(raw);
      if (typeof session.id === "string" && Number(session.expiresAt) > now) {
        window.localStorage.setItem(SESSION_KEY, JSON.stringify({
          id: session.id,
          expiresAt: now + SESSION_TIMEOUT_MS,
        }));
        return session.id;
      }
    } catch {
      window.localStorage.removeItem(SESSION_KEY);
    }
  }

  const id = window.crypto?.randomUUID?.() || `${now}-${Math.random().toString(16).slice(2)}`;
  window.localStorage.setItem(SESSION_KEY, JSON.stringify({
    id,
    expiresAt: now + SESSION_TIMEOUT_MS,
  }));
  return id;
}

function selectorFor(element: Element) {
  const tag = element.tagName.toLowerCase();
  const id = element.id ? `#${element.id}` : "";
  const classes = Array.from(element.classList || []).slice(0, 4).join(".");
  return `${tag}${id}${classes ? `.${classes}` : ""}`;
}

function queryObject(search: string) {
  const query = Object.fromEntries(new URLSearchParams(search).entries());
  return query;
}

function hashString(value: string) {
  let hash = 5381;
  for (let i = 0; i < value.length; i += 1) {
    hash = ((hash << 5) + hash) + value.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash).toString(36);
}

function listPlugins() {
  return Array.from(navigator.plugins || [])
    .map((plugin) => plugin.name)
    .filter(Boolean)
    .slice(0, 30)
    .join(",");
}

function listMimeTypes() {
  return Array.from(navigator.mimeTypes || [])
    .map((mimeType) => mimeType.type)
    .filter(Boolean)
    .slice(0, 40)
    .join(",");
}

function canvasFingerprint() {
  try {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) return "";

    canvas.width = 240;
    canvas.height = 80;
    context.textBaseline = "top";
    context.font = "16px Arial";
    context.fillStyle = "#f60";
    context.fillRect(0, 0, 120, 30);
    context.fillStyle = "#069";
    context.fillText("Waddell Sound & Lights analytics", 4, 8);
    context.fillStyle = "rgba(102, 204, 0, 0.7)";
    context.font = "18px Georgia";
    context.fillText("fingerprint sample 12345", 8, 36);
    return hashString(canvas.toDataURL());
  } catch {
    return "";
  }
}

function webglFingerprint() {
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl") || canvas.getContext("experimental-webgl");
    if (!gl || !("getExtension" in gl)) {
      return { webgl_vendor: "", webgl_renderer: "" };
    }

    const debugInfo = gl.getExtension("WEBGL_debug_renderer_info");
    if (!debugInfo) {
      return { webgl_vendor: "", webgl_renderer: "" };
    }

    return {
      webgl_vendor: String(gl.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL) || ""),
      webgl_renderer: String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) || ""),
    };
  } catch {
    return { webgl_vendor: "", webgl_renderer: "" };
  }
}

function detectFonts() {
  const fonts = [
    "Arial",
    "Courier New",
    "Georgia",
    "Times New Roman",
    "Trebuchet MS",
    "Verdana",
    "Comic Sans MS",
    "Impact",
    "Tahoma",
    "Ubuntu",
    "Cantarell",
    "Roboto",
    "Helvetica Neue",
  ];
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) return "";

  const sample = "mmmmmmmmmmlli";
  context.font = "72px monospace";
  const baseline = context.measureText(sample).width;

  return fonts
    .filter((font) => {
      context.font = `72px "${font}", monospace`;
      return context.measureText(sample).width !== baseline;
    })
    .join(",");
}

type AnalyticsEvent = {
  event_name: string;
  element_text?: string | null;
  element_selector?: string | null;
  metadata?: Record<string, string | number | null>;
};

function browserFingerprint() {
  const screenSize = window.screen
    ? `${window.screen.width}x${window.screen.height}x${window.screen.colorDepth}`
    : "";
  const availableScreen = window.screen
    ? `${window.screen.availWidth}x${window.screen.availHeight}`
    : "";
  const viewport = `${window.innerWidth}x${window.innerHeight}`;
  const webgl = webglFingerprint();

  return {
    user_agent: navigator.userAgent || "",
    app_name: navigator.appName || "",
    app_version: navigator.appVersion || "",
    vendor: navigator.vendor || "",
    product: navigator.product || "",
    language: navigator.language || "",
    languages: Array.from(navigator.languages || []).slice(0, 5).join(","),
    platform: navigator.platform || "",
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "",
    timezone_offset: new Date().getTimezoneOffset(),
    screen: screenSize,
    available_screen: availableScreen,
    viewport,
    color_depth: window.screen?.colorDepth || 0,
    pixel_depth: window.screen?.pixelDepth || 0,
    device_pixel_ratio: window.devicePixelRatio || 0,
    hardware_concurrency: navigator.hardwareConcurrency || 0,
    device_memory: "deviceMemory" in navigator ? Number(navigator.deviceMemory) || 0 : 0,
    touch_points: navigator.maxTouchPoints || 0,
    cookie_enabled: navigator.cookieEnabled ? 1 : 0,
    do_not_track: navigator.doNotTrack || "",
    webdriver: navigator.webdriver ? 1 : 0,
    plugins: listPlugins(),
    mime_types: listMimeTypes(),
    fonts: detectFonts(),
    canvas_hash: canvasFingerprint(),
    ...webgl,
  };
}

function sendAnalytics(event: AnalyticsEvent, visitorId: string, sessionId: string) {
  const body = JSON.stringify({
    ...event,
    visitor_id: visitorId,
    session_id: sessionId,
    fingerprint: browserFingerprint(),
    path: `${window.location.pathname}${window.location.search}`,
    title: document.title,
    referrer: document.referrer,
    query: queryObject(window.location.search),
    occurred_at: new Date().toISOString(),
  });

  if (navigator.sendBeacon) {
    const blob = new Blob([body], { type: "application/json" });
    navigator.sendBeacon("/api/analytics/events", blob);
    return;
  }

  void fetch("/api/analytics/events", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
    keepalive: true,
  });
}

export default function AnalyticsTracker() {
  const location = useLocation();
  const ids = useMemo(() => {
    if (typeof window === "undefined") {
      return null;
    }

    if (navigator.webdriver) {
      return null;
    }

    return {
      visitorId: getStoredId(VISITOR_KEY),
      sessionId: getSessionId(),
    };
  }, []);

  useEffect(() => {
    if (!ids) return;

    sendAnalytics({ event_name: "page_view" }, ids.visitorId, ids.sessionId);
  }, [ids, location.pathname, location.search]);

  useEffect(() => {
    if (!ids) return;

    const handleClick = (event: MouseEvent) => {
      const target = event.target instanceof Element
        ? event.target.closest("a, button, [role='button']")
        : null;
      if (!target) return;

      const text = target.textContent?.replace(/\s+/g, " ").trim().slice(0, 200) || null;
      const href = target instanceof HTMLAnchorElement ? target.href : null;
      sendAnalytics(
        {
          event_name: target instanceof HTMLAnchorElement ? "link_click" : "button_click",
          element_text: text,
          element_selector: selectorFor(target),
          metadata: {
            href,
            element_id: target.id || null,
            classes: target.className || null,
          },
        },
        ids.visitorId,
        ids.sessionId
      );
    };

    const handleSubmit = (event: SubmitEvent) => {
      const form = event.target instanceof HTMLFormElement ? event.target : null;
      if (!form) return;

      sendAnalytics(
        {
          event_name: "form_submit",
          element_selector: selectorFor(form),
          metadata: {
            form_id: form.id || null,
            form_name: form.getAttribute("name"),
          },
        },
        ids.visitorId,
        ids.sessionId
      );
    };

    const handleCustomEvent = (event: Event) => {
      const detail = event instanceof CustomEvent ? event.detail : null;
      if (!detail || typeof detail.event_name !== "string") return;

      sendAnalytics(detail, ids.visitorId, ids.sessionId);
    };

    document.addEventListener("click", handleClick, { capture: true });
    document.addEventListener("submit", handleSubmit, { capture: true });
    window.addEventListener("wsl:analytics", handleCustomEvent);

    return () => {
      document.removeEventListener("click", handleClick, { capture: true });
      document.removeEventListener("submit", handleSubmit, { capture: true });
      window.removeEventListener("wsl:analytics", handleCustomEvent);
    };
  }, [ids]);

  return null;
}
