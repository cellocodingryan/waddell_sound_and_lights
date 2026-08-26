import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, Bot, CalendarDays, Check, Loader2, Mail, MapPin, MessageCircle, Send, Sparkles, User, X } from "lucide-react";
import { useLocation } from "react-router-dom";

type Message = {
  id: number;
  role: "bot" | "user";
  text: string;
};

type QuoteParameterOption = {
  id: number | string;
  key: string;
  value: string;
  label: string;
  sort_order: number;
};

type QuoteParameter = {
  id: number | string;
  key: string;
  label: string;
  description: string | null;
  data_type: "text" | "date" | "int" | "bool" | "json" | "select" | "multi_select";
  is_required: boolean;
  sort_order: number;
  options: QuoteParameterOption[];
};

type Draft = {
  eventText: string;
  name: string;
  email: string;
  phone: string;
  date: string;
  location: string;
};

type Estimate = {
  service: string;
  packageName: string;
  audience: string;
  range: string;
  labor: string;
  equipment: string[];
};

const fallbackParameters: QuoteParameter[] = [
  { id: "name", key: "name", label: "Name", description: null, data_type: "text", is_required: true, sort_order: 10, options: [] },
  { id: "email", key: "email", label: "Email", description: null, data_type: "text", is_required: true, sort_order: 20, options: [] },
  { id: "phone", key: "phone", label: "Phone", description: null, data_type: "text", is_required: false, sort_order: 30, options: [] },
  { id: "date", key: "date", label: "Event date", description: null, data_type: "date", is_required: true, sort_order: 40, options: [] },
  { id: "location", key: "location", label: "Location / Venue", description: null, data_type: "text", is_required: true, sort_order: 50, options: [] },
  { id: "service", key: "service", label: "Service", description: null, data_type: "select", is_required: false, sort_order: 60, options: [] },
  { id: "pkg", key: "pkg", label: "Package", description: null, data_type: "select", is_required: false, sort_order: 70, options: [] },
  { id: "audience", key: "audience", label: "Audience size", description: null, data_type: "text", is_required: false, sort_order: 80, options: [] },
  { id: "notes", key: "notes", label: "Notes", description: null, data_type: "text", is_required: false, sort_order: 90, options: [] },
];

const emptyDraft: Draft = {
  eventText: "",
  name: "",
  email: "",
  phone: "",
  date: "",
  location: "",
};

function nextId() {
  return Date.now() + Math.floor(Math.random() * 1000);
}

function firstMatch(text: string, patterns: RegExp[]) {
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match?.[1]) return match[1].trim();
  }

  return "";
}

function inferEstimate(text: string): Estimate {
  const lower = text.toLowerCase();
  const audienceNumber = Number(firstMatch(lower, [/(\d{2,5})\s*(?:people|guests|attendees|capacity|pax|audience)?/]));
  const audience = audienceNumber ? `${audienceNumber}` : firstMatch(lower, [/(?:about|around|for)\s+([a-z0-9 -]+?)\s+(?:people|guests|attendees)/]) || "TBD";
  const wantsLighting = /light|uplight|wash|stage|dance floor|moving head|color/.test(lower);
  const wantsSound = /sound|audio|pa|speaker|mic|microphone|band|dj|podium|lav|wireless/.test(lower);
  const isCorporate = /corporate|conference|panel|meeting|keynote|podium|presentation/.test(lower);
  const isWedding = /wedding|ceremony|reception/.test(lower);
  const service = wantsLighting && !wantsSound ? "lighting" : wantsLighting && wantsSound ? "sound + lighting" : "sound";
  const scale = audienceNumber >= 300 ? "large" : audienceNumber >= 120 ? "medium" : "small";
  const packageName = scale === "large" ? "showcase" : service === "sound + lighting" ? "lights-sound" : scale === "medium" ? "custom" : "essentials";
  const baseLow = scale === "large" ? 1800 : scale === "medium" ? 950 : 475;
  const baseHigh = scale === "large" ? 3800 : scale === "medium" ? 1900 : 900;
  const lightingAdd = wantsLighting ? 350 : 0;
  const corporateAdd = isCorporate ? 250 : 0;
  const weddingAdd = isWedding ? 200 : 0;
  const low = baseLow + lightingAdd + corporateAdd + weddingAdd;
  const high = baseHigh + lightingAdd + corporateAdd + weddingAdd;
  const equipment = [
    wantsSound ? "PA sized to the room" : "control and power support",
    wantsSound ? "wired/wireless mic package" : "DMX lighting control",
    wantsLighting ? "stage or room lighting package" : "basic stage support",
    scale === "large" ? "subwoofers and coverage fill as needed" : "compact mixer and cabling",
  ];

  return {
    service,
    packageName,
    audience,
    range: `$${low.toLocaleString()}-${high.toLocaleString()}`,
    labor: scale === "large" ? "lead engineer plus crew" : scale === "medium" ? "lead engineer, helper if needed" : "single engineer setup",
    equipment,
  };
}

function inferDraft(text: string, current: Draft): Draft {
  const location = firstMatch(text, [
    /\b(?:at|in|near)\s+([^,.]+(?:,\s*[A-Z]{2})?)/i,
    /\bvenue\s*(?:is|:)?\s*([^,.]+)/i,
  ]);
  const date = firstMatch(text, [
    /\b(20\d{2}-\d{2}-\d{2})\b/,
    /\b(\d{1,2}\/\d{1,2}\/\d{2,4})\b/,
  ]);

  return {
    ...current,
    eventText: [current.eventText, text].filter(Boolean).join("\n\n"),
    location: current.location || location,
    date: current.date || date,
  };
}

function normalizeDate(value: string) {
  const trimmed = value.trim();
  const slash = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (!slash) return trimmed;

  const month = slash[1].padStart(2, "0");
  const day = slash[2].padStart(2, "0");
  const year = slash[3].length === 2 ? `20${slash[3]}` : slash[3];
  return `${year}-${month}-${day}`;
}

function hasOption(parameter: QuoteParameter | undefined, value: string) {
  if (!parameter || parameter.options.length === 0) return true;
  return parameter.options.some((option) => option.value === value);
}

export default function InstantQuoteChat() {
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [parameters, setParameters] = useState<QuoteParameter[]>(fallbackParameters);
  const [messages, setMessages] = useState<Message[]>([
    {
      id: 1,
      role: "bot",
      text: "Tell me the event type, city or venue, audience size, and whether you need sound, lighting, or both. I’ll sketch a fast quote.",
    },
  ]);
  const [submitState, setSubmitState] = useState<"idle" | "submitting" | "sent" | "error">("idle");
  const messagesRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function loadParameters() {
      try {
        const response = await fetch("/api/quotes/parameters");
        const data = await response.json();
        if (!cancelled && data.parameters?.length) setParameters(data.parameters);
      } catch {
        if (!cancelled) setParameters(fallbackParameters);
      }
    }

    loadParameters();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (location.pathname === "/request-quote") return;
    const timer = window.setTimeout(() => setOpen(true), 1800);
    return () => window.clearTimeout(timer);
  }, [location.pathname]);

  useEffect(() => {
    messagesRef.current?.scrollTo({ top: messagesRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, open]);

  const estimate = useMemo(() => inferEstimate(draft.eventText), [draft.eventText]);
  const hasEventDetails = draft.eventText.trim().length > 12;
  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.email.trim());
  const readyToSubmit = hasEventDetails
    && draft.name.trim()
    && emailValid
    && draft.location.trim()
    && draft.date.trim()
    && (submitState === "idle" || submitState === "error");

  function sendMessage() {
    const text = input.trim();
    if (!text) return;

    const nextDraft = inferDraft(text, draft);
    const nextEstimate = inferEstimate(nextDraft.eventText);
    setDraft(nextDraft);
    setInput("");
    setSubmitState("idle");
    setMessages((current) => [
      ...current,
      { id: nextId(), role: "user", text },
      {
        id: nextId() + 1,
        role: "bot",
        text: `Fast read: ${nextEstimate.service}, ${nextEstimate.audience} guests, likely ${nextEstimate.range}. I’d plan ${nextEstimate.labor} and ${nextEstimate.equipment.slice(0, 3).join(", ")}.`,
      },
    ]);
  }

  function updateDraft(key: keyof Draft, value: string) {
    setDraft((current) => ({ ...current, [key]: value }));
    setSubmitState("idle");
  }

  async function submitQuote() {
    if (!readyToSubmit) return;
    setSubmitState("submitting");

    const parameterByKey = new Map(parameters.map((parameter) => [parameter.key, parameter]));
    const service = estimate.service === "sound + lighting" ? "both" : estimate.service;
    const pkg = estimate.packageName;
    const notes = [
      "Instant quote chatbot draft",
      "",
      draft.eventText,
      "",
      `Draft range: ${estimate.range}`,
      `Suggested labor: ${estimate.labor}`,
      `Suggested equipment: ${estimate.equipment.join(", ")}`,
    ].join("\n");
    const payload: Record<string, string> = {
      name: draft.name.trim(),
      email: draft.email.trim(),
      phone: draft.phone.trim(),
      date: normalizeDate(draft.date),
      location: draft.location.trim(),
      audience: estimate.audience,
      notes,
    };

    if (hasOption(parameterByKey.get("service"), service)) payload.service = service;
    if (hasOption(parameterByKey.get("pkg"), pkg)) payload.pkg = pkg;

    try {
      const response = await fetch("/api/quotes?source=instant_quote_chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ parameters: payload, company: "" }),
      });

      if (!response.ok && response.status !== 204) throw new Error("Quote request failed");
      setSubmitState("sent");
      setMessages((current) => [
        ...current,
        { id: nextId(), role: "bot", text: "Sent. Ryan will review the labor and gear details and follow up with a real quote." },
      ]);
    } catch {
      setSubmitState("error");
    }
  }

  if (location.pathname.startsWith("/shows") || location.pathname === "/messages" || location.pathname === "/settings") {
    return null;
  }

  return (
    <div className="no-print fixed bottom-4 right-4 z-[60] w-[min(24rem,calc(100vw-2rem))] text-white">
      <AnimatePresence>
        {!open && (
          <motion.button
            type="button"
            initial={{ opacity: 0, y: 18, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 18, scale: 0.96 }}
            onClick={() => setOpen(true)}
            className="ml-auto flex items-center gap-3 rounded-2xl border border-teal-300/40 bg-teal-400 px-4 py-3 text-left text-sm font-semibold text-black shadow-2xl shadow-teal-950/50"
          >
            <MessageCircle className="h-5 w-5 shrink-0" />
            Instant quote
            <ArrowRight className="h-4 w-4" />
          </motion.button>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {open && (
          <motion.aside
            initial={{ opacity: 0, y: 24, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 24, scale: 0.96 }}
            className="overflow-hidden rounded-2xl border border-white/15 bg-neutral-950 shadow-2xl shadow-black/60 backdrop-blur-xl"
            role="dialog"
            aria-label="Instant quote chatbot"
          >
            <header className="flex items-start justify-between gap-3 border-b border-white/10 bg-white/10 p-4">
              <div className="flex gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-teal-300 text-black">
                  <Sparkles className="h-5 w-5" />
                </span>
                <div>
                  <h2 className="text-base font-semibold">Instant event quote</h2>
                  <p className="mt-0.5 text-xs text-white/65">Fast draft now, real follow-up after review.</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg border border-white/15 bg-black/30 p-2 text-white/80 hover:bg-white/10 hover:text-white"
                aria-label="Close instant quote"
              >
                <X className="h-4 w-4" />
              </button>
            </header>

            <div ref={messagesRef} className="max-h-56 space-y-3 overflow-y-auto p-4">
              {messages.map((message) => (
                <div key={message.id} className={`flex gap-2 ${message.role === "user" ? "justify-end" : "justify-start"}`}>
                  {message.role === "bot" && <Bot className="mt-1 h-4 w-4 shrink-0 text-teal-200" />}
                  <p className={`max-w-[85%] rounded-xl px-3 py-2 text-sm leading-5 ${message.role === "user" ? "bg-white text-black" : "bg-white/10 text-white/85"}`}>
                    {message.text}
                  </p>
                </div>
              ))}
            </div>

            <div className="border-y border-white/10 bg-black/35 p-4">
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg border border-white/10 bg-white/5 p-2">
                  <p className="text-[0.65rem] uppercase tracking-[0.14em] text-white/45">Range</p>
                  <p className="mt-1 text-sm font-semibold">{hasEventDetails ? estimate.range : "Ready"}</p>
                </div>
                <div className="rounded-lg border border-white/10 bg-white/5 p-2">
                  <p className="text-[0.65rem] uppercase tracking-[0.14em] text-white/45">Crew</p>
                  <p className="mt-1 truncate text-sm font-semibold">{hasEventDetails ? estimate.labor : "TBD"}</p>
                </div>
                <div className="rounded-lg border border-white/10 bg-white/5 p-2">
                  <p className="text-[0.65rem] uppercase tracking-[0.14em] text-white/45">Fit</p>
                  <p className="mt-1 text-sm font-semibold capitalize">{hasEventDetails ? estimate.packageName.replace("-", " + ") : "Chat"}</p>
                </div>
              </div>
            </div>

            <div className="space-y-3 p-4">
              <label className="grid gap-1 text-xs text-white/70">
                Event details
                <textarea
                  value={input}
                  onChange={(event) => setInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) sendMessage();
                  }}
                  className="min-h-20 rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none placeholder:text-white/45 focus:border-teal-200"
                  placeholder="Example: 180 person corporate party in Frederick, need PA, two wireless mics, and dance floor lighting..."
                />
              </label>
              <button
                type="button"
                onClick={sendMessage}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white px-3 py-2 text-sm font-semibold text-black hover:bg-teal-100"
              >
                <Send className="h-4 w-4" />
                Price this
              </button>

              <div className="grid grid-cols-2 gap-2">
                <QuickField icon={<User className="h-4 w-4" />} label="Name" value={draft.name} onChange={(value) => updateDraft("name", value)} />
                <QuickField icon={<Mail className="h-4 w-4" />} label="Email" value={draft.email} onChange={(value) => updateDraft("email", value)} />
                <QuickField icon={<CalendarDays className="h-4 w-4" />} label="Date" value={draft.date} onChange={(value) => updateDraft("date", value)} />
                <QuickField icon={<MapPin className="h-4 w-4" />} label="Venue / city" value={draft.location} onChange={(value) => updateDraft("location", value)} />
              </div>
              <input
                value={draft.phone}
                onChange={(event) => updateDraft("phone", event.target.value)}
                className="w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none placeholder:text-white/45 focus:border-teal-200"
                placeholder="Phone optional"
              />

              {submitState === "error" && (
                <p className="rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-100">
                  Could not send the draft. Check the required fields and try again.
                </p>
              )}

              <button
                type="button"
                disabled={!readyToSubmit}
                onClick={submitQuote}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-teal-200/40 bg-teal-300 px-3 py-2.5 text-sm font-bold text-black shadow-lg shadow-teal-950/30 transition hover:bg-teal-200 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {submitState === "submitting" ? <Loader2 className="h-4 w-4 animate-spin" /> : submitState === "sent" ? <Check className="h-4 w-4" /> : <ArrowRight className="h-4 w-4" />}
                {submitState === "sent" ? "Quote request sent" : "Send this quote"}
              </button>
            </div>
          </motion.aside>
        )}
      </AnimatePresence>
    </div>
  );
}

function QuickField({
  icon,
  label,
  value,
  onChange,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="relative">
      <span className="pointer-events-none absolute left-2.5 top-2.5 text-white/45">{icon}</span>
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-9 w-full rounded-lg border border-white/15 bg-black/35 pl-8 pr-2 text-sm text-white outline-none placeholder:text-white/45 focus:border-teal-200"
        placeholder={label}
      />
    </label>
  );
}
