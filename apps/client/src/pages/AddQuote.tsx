import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, Check, Loader2, Plus, Sparkles, X } from "lucide-react";
import { useAuth } from "../AuthContext";

type ShowStatus = "QUOTE" | "CONFIRMED" | "CANCELLED";

type ParsedSchedule = {
  starts_at: string | null;
  ends_at: string | null;
  notes: string;
};

type ParsedScheduleItem = ParsedSchedule & {
  item_type: "load in" | "load out" | "show" | "travel day" | "prep";
  duration_minutes: number | null;
  labor_rate_id?: string | null;
  end_time_source?: "explicit" | "duration" | "labor_minimum" | "default" | null;
};

type LaborRateOption = {
  id: string;
  name: string;
  possible_minimum_hours: Array<string | number> | null;
};

type ParsedQuote = ParsedSchedule & {
  title: string;
  location_text: string;
  venue_id: string | null;
  venue_name: string;
  suggested_new_venue: SuggestedVenue | null;
  status: ShowStatus | "";
  schedule_items: ParsedScheduleItem[];
};

type SuggestedVenue = {
  name: string;
  address_line1: string;
  address_line2: string;
  city: string;
  state: string;
  postal_code: string;
  contact_name: string;
  contact_email: string;
  contact_phone: string;
};

type VenueOption = {
  id: string;
  name: string;
  address_line1: string | null;
  city: string | null;
  state: string | null;
  postal_code: string | null;
};

type LlmJob = {
  id: string;
  job_type: string;
  status: "queued" | "running" | "completed" | "failed";
  result: {
    quote?: Partial<ParsedQuote>;
  } | null;
  error: string | null;
  created_at: string;
};

const quoteParseJobStorageKey = "wsl:quote-parse-job:v1";

function fieldClass() {
  return "mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45";
}

function formatParsedDateTime(value: string | null) {
  if (!value) return "Not found";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not found";
  return `${date.toLocaleString("en-US", { timeZone: "America/New_York" })} ET`;
}

function formatDuration(minutes: number | null) {
  if (minutes == null || minutes <= 0) return "Not specified";
  const hours = Math.floor(minutes / 60);
  const remainder = Math.round((minutes % 60) * 100) / 100;
  return [hours ? `${hours} hr` : "", remainder ? `${remainder} min` : ""].filter(Boolean).join(" ");
}

function scheduleNotes(item: ParsedScheduleItem) {
  return [
    item.notes,
    item.duration_minutes && !(item.starts_at && item.ends_at)
      ? `Duration: ${formatDuration(item.duration_minutes)}`
      : "",
  ].filter(Boolean).join("\n");
}

function withLaborRate(item: ParsedScheduleItem, rateId: string, rates: LaborRateOption[]): ParsedScheduleItem {
  const next = { ...item, labor_rate_id: rateId || null };
  const usesDefault = item.end_time_source === "labor_minimum" || item.end_time_source === "default"
    || (!item.ends_at && !item.duration_minutes);
  if (!usesDefault || !item.starts_at) return next;
  const minimums = (rates.find((rate) => rate.id === rateId)?.possible_minimum_hours ?? [])
    .map(Number).filter((hours) => Number.isFinite(hours) && hours > 0);
  const hours = minimums.length ? Math.max(...minimums) : 10;
  return {
    ...next,
    ends_at: new Date(new Date(item.starts_at).getTime() + hours * 3_600_000).toISOString(),
    duration_minutes: hours * 60,
    end_time_source: minimums.length ? "labor_minimum" : "default",
  };
}

function parsedValue(value: string | null | undefined) {
  return value?.trim() || "Not found";
}

function suggestedVenueAddress(venue: SuggestedVenue) {
  return [
    venue.address_line1,
    [venue.city, venue.state, venue.postal_code].filter(Boolean).join(", "),
  ].filter(Boolean).join(" ");
}

function getReturnTo(state: unknown) {
  const returnTo = (state as { returnTo?: unknown } | null)?.returnTo;
  return typeof returnTo === "string" && returnTo.startsWith("/") ? returnTo : "/quotes";
}

function wait(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export default function AddQuotePage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, loading: authLoading } = useAuth();
  const [title, setTitle] = useState("");
  const [venueId, setVenueId] = useState("");
  const [locationText, setLocationText] = useState("");
  const [status, setStatus] = useState<ShowStatus>("QUOTE");
  const [venues, setVenues] = useState<VenueOption[]>([]);
  const [laborRates, setLaborRates] = useState<LaborRateOption[]>([]);
  const [description, setDescription] = useState("");
  const [pendingParsedQuote, setPendingParsedQuote] = useState<ParsedQuote | null>(null);
  const [parsedSchedule, setParsedSchedule] = useState<ParsedScheduleItem[]>([]);
  const [parsing, setParsing] = useState(false);
  const [parseMessage, setParseMessage] = useState<string | null>(null);
  const [creatingSuggestedVenue, setCreatingSuggestedVenue] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const returnTo = getReturnTo(location.state);
  const pendingVenue = pendingParsedQuote?.venue_id
    ? venues.find((venue) => venue.id === pendingParsedQuote.venue_id) ?? null
    : null;

  useEffect(() => {
    if (!authLoading && !user) {
      navigate("/login", { replace: true });
    }
  }, [user, authLoading, navigate]);

  useEffect(() => {
    if (!user || authLoading) return;

    let cancelled = false;

    async function loadVenues() {
      try {
        const res = await fetch("/api/venues", { credentials: "include" });
        const data = await res.json().catch(() => ({}));
        if (!cancelled && res.ok) {
          setVenues(data.venues ?? []);
        }
      } catch {
        if (!cancelled) setVenues([]);
      }
    }

    loadVenues();
    async function loadLaborRates() {
      try {
        const res = await fetch("/api/labor-rates", { credentials: "include" });
        const data = await res.json().catch(() => ({}));
        if (!cancelled && res.ok) setLaborRates(data.labor_rates ?? []);
      } catch {
        if (!cancelled) setLaborRates([]);
      }
    }
    void loadLaborRates();

    return () => {
      cancelled = true;
    };
  }, [user, authLoading]);

  function applyParsedQuote(quote: Partial<ParsedQuote>) {
    const scheduleItems: ParsedScheduleItem[] = quote.schedule_items ?? (quote.starts_at || quote.ends_at
      ? [{ item_type: "show", starts_at: quote.starts_at ?? null, ends_at: quote.ends_at ?? null, duration_minutes: null, notes: quote.notes ?? "" }]
      : []);
    setPendingParsedQuote({
      title: quote.title ?? "",
      location_text: quote.location_text ?? "",
      venue_id: quote.venue_id ?? null,
      venue_name: quote.venue_name ?? "",
      suggested_new_venue: quote.suggested_new_venue ?? null,
      status: quote.status || "QUOTE",
      starts_at: quote.starts_at ?? null,
      ends_at: quote.ends_at ?? null,
      notes: quote.notes ?? "",
      schedule_items: scheduleItems.map((item) => item.ends_at ? item : withLaborRate(item, item.labor_rate_id ?? "", laborRates)),
    });
  }

  async function fetchQuoteParseJob(jobId: string) {
    const res = await fetch(`/api/shows/parse-quote/jobs/${jobId}`, { credentials: "include" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.llm_job) return null;
    return data.llm_job as LlmJob;
  }

  async function pollQuoteParseJob(initialJob: LlmJob) {
    let job = initialJob;
    setParsing(job.status !== "completed" && job.status !== "failed");
    setParseMessage("Quote parsing started on the server. You can leave this page and come back.");
    window.localStorage.setItem(quoteParseJobStorageKey, job.id);

    try {
      while (job.status !== "completed" && job.status !== "failed") {
        await wait(1500);
        const nextJob = await fetchQuoteParseJob(job.id);
        if (!nextJob) throw new Error("job_unavailable");
        job = nextJob;
      }

      if (job.status === "failed") {
        setError(job.error ? `Could not parse description: ${job.error}` : "Could not parse description.");
        return;
      }

      if (job.result?.quote) {
        applyParsedQuote(job.result.quote);
        setParseMessage("Quote parsed. Review the fields before applying them.");
      }
    } catch {
      setParseMessage("Quote parsing is still running on the server. You can come back to this page.");
    } finally {
      if (job.status === "completed" || job.status === "failed") {
        window.localStorage.removeItem(quoteParseJobStorageKey);
      }
      setParsing(false);
    }
  }

  useEffect(() => {
    if (!user || authLoading) return;
    const jobId = window.localStorage.getItem(quoteParseJobStorageKey);
    if (!jobId) return;
    const storedJobId = jobId;

    let cancelled = false;

    async function recoverQuoteParseJob() {
      const job = await fetchQuoteParseJob(storedJobId);
      if (cancelled) return;
      if (!job) {
        window.localStorage.removeItem(quoteParseJobStorageKey);
        return;
      }
      if (job.status === "completed" && job.result?.quote) {
        applyParsedQuote(job.result.quote);
        window.localStorage.removeItem(quoteParseJobStorageKey);
        setParseMessage("Quote parsing finished while you were away.");
      } else if (job.status !== "failed") {
        void pollQuoteParseJob(job);
      } else {
        window.localStorage.removeItem(quoteParseJobStorageKey);
      }
    }

    void recoverQuoteParseJob();

    return () => {
      cancelled = true;
    };
  }, [user, authLoading]);

  async function parseDescription() {
    if (!description.trim()) {
      setError("Paste a text, email, or show description first.");
      return;
    }

    setParsing(true);
    setError(null);
    setParseMessage(null);
    let startedJob = false;

    try {
      const res = await fetch("/api/shows/parse-quote", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          description,
          venues: venues.map((venue) => ({
            id: venue.id,
            venue_id: venue.id,
            name: venue.name,
            address_line1: venue.address_line1,
            city: venue.city,
            state: venue.state,
            postal_code: venue.postal_code,
          })),
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (res.status === 202 && data.show_id) {
        navigate(`/shows/${data.show_id}`, { state: { returnTo: "/quotes" } });
        return;
      }

      if (res.status === 202 && data.llm_job) {
        startedJob = true;
        void pollQuoteParseJob(data.llm_job as LlmJob);
        return;
      }

      if (!res.ok || !data.quote) {
        setError(data.error ? `Could not parse description: ${data.error}` : "Could not parse description.");
        return;
      }

      applyParsedQuote(data.quote as Partial<ParsedQuote>);
    } catch {
      setError("Unable to reach the server.");
    } finally {
      if (!startedJob) setParsing(false);
    }
  }

  function approveParsedQuote() {
    if (!pendingParsedQuote) return;

    if (pendingParsedQuote.title) setTitle(pendingParsedQuote.title);
    if (pendingParsedQuote.venue_id) {
      setVenueId(pendingParsedQuote.venue_id);
    } else if (pendingParsedQuote.location_text) {
      setLocationText(pendingParsedQuote.location_text);
    }
    if (pendingParsedQuote.status) setStatus(pendingParsedQuote.status);
    setParsedSchedule(pendingParsedQuote.schedule_items.map((item, index) => ({
      ...item,
      notes: index === 0
        ? [...new Set([item.notes, pendingParsedQuote.notes].filter(Boolean))].join("\n")
        : item.notes,
    })));
    setPendingParsedQuote(null);
    setError(null);
  }

  function removePendingParsedField(field: keyof ParsedQuote) {
    setPendingParsedQuote((current) => {
      if (!current) return current;

      if (field === "starts_at" || field === "ends_at") {
        return { ...current, [field]: null };
      }

      if (field === "venue_id") {
        return { ...current, venue_id: null, venue_name: "" };
      }

      if (field === "suggested_new_venue") {
        return { ...current, suggested_new_venue: null };
      }

      return { ...current, [field]: "" };
    });
  }

  async function createSuggestedVenue() {
    const suggestedVenue = pendingParsedQuote?.suggested_new_venue;
    if (!suggestedVenue?.name) return;

    setCreatingSuggestedVenue(true);
    setError(null);

    try {
      const res = await fetch("/api/venues", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(suggestedVenue),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok || !data.venue?.id) {
        setError(data.error ? `Could not create venue: ${data.error}` : "Could not create venue.");
        return;
      }

      const venue = data.venue as VenueOption;
      setVenues((current) => [...current, venue].sort((a, b) => a.name.localeCompare(b.name)));
      setVenueId(venue.id);
      setPendingParsedQuote((current) => current
        ? {
            ...current,
            venue_id: venue.id,
            venue_name: venue.name,
            suggested_new_venue: null,
          }
        : current
      );
    } catch {
      setError("Unable to reach the server.");
    } finally {
      setCreatingSuggestedVenue(false);
    }
  }

  function rejectParsedQuote() {
    setPendingParsedQuote(null);
    setError(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (pendingParsedQuote) {
      setError("Approve or reject the parsed result before creating the quote.");
      return;
    }

    setSaving(true);
    setError(null);

    try {
      const res = await fetch("/api/shows", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title,
          status,
          location_text: locationText,
          venue_id: venueId || null,
          schedule_items: parsedSchedule.map((item) => ({
            id: null,
            item_type: item.item_type,
            starts_at: item.starts_at,
            ends_at: item.ends_at,
            labor_rate_id: item.labor_rate_id || null,
            labor_bonuses: [],
            notes: scheduleNotes(item),
          })),
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok || !data.show?.id) {
        setError("Could not create quote.");
        return;
      }

      navigate(`/shows/${data.show.id}`, { state: { returnTo } });
    } catch {
      setError("Unable to reach the server.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="min-h-screen bg-black px-4 pb-12 pt-8 text-white md:px-6">
      <main className="mx-auto max-w-3xl">
        <div className="mb-6">
          <Link to={returnTo} className="mb-4 inline-flex items-center gap-2 text-sm text-white/65 hover:text-white">
            <ArrowLeft className="h-4 w-4" />
            Shows
          </Link>
          <h1 className="text-3xl font-semibold md:text-4xl">Add Quote</h1>
          <p className="mt-2 text-sm text-white/60">
            Start a blank show quote, then add schedule, labor, equipment, packages, and pricing.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="rounded-2xl border border-white/15 bg-white/10 p-4 md:p-6">
          {error && (
            <div className="mb-4 rounded-xl border border-red-500/60 bg-red-500/10 px-3 py-2 text-sm text-red-100">
              {error}
            </div>
          )}
          {parseMessage && !error && (
            <div className="mb-4 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/75">
              {parseMessage}
            </div>
          )}

          <div className="mb-5 rounded-xl border border-white/15 bg-black/25 p-4">
            <label className="text-sm text-white/75">
              Paste a text, email, or show description
              <textarea
                aria-describedby="quote-ai-limits"
                value={description}
                onChange={(event) => {
                  setDescription(event.target.value);
                  setPendingParsedQuote(null);
                  setParseMessage(null);
                }}
                className={`${fieldClass()} min-h-32 resize-y`}
                placeholder="Example: Quote audio for the Johnson gala at Union Mills on Sept 14, 2027. Load in at 2pm for 90 minutes, show 6-10pm, then load out at 10pm for 1 hour."
              />
            </label>
            <div id="quote-ai-limits" className="mt-3 text-xs leading-relaxed text-white/65">
              <h2 className="text-sm font-medium text-white/80">What the AI can do and its limits</h2>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                <li>Extract a title, location, status, and notes, plus scheduled events for load in, show, load out, travel day, and prep. Include a date, start time, and end time or duration for each event.</li>
                <li>Match an existing venue or suggest a new venue in DC, Maryland, or Virginia. New venues require you to select Add venue to save them.</li>
                <li>Match requested labor to an existing rate for each event. Review or change the rate before approval. It does not add crew, equipment, packages, or custom pricing.</li>
                <li>Times use Eastern Time. Explicit end times or durations take priority. Otherwise, the end defaults to the labor rate’s largest configured minimum, or 10 hours when no rate/minimum is available. A date without a start time defaults to 8:00 AM.</li>
                <li>It does not check availability, book an event, or send a quote.</li>
                <li>AI results can be incomplete or incorrect. Review every field and approve the result before it is applied.</li>
              </ul>
            </div>
            <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              {pendingParsedQuote ? (
                <div className="text-xs text-amber-100/80">Review the parsed result before applying it.</div>
              ) : parsedSchedule.length > 0 ? (
                <div className="text-xs text-white/60">
                  {parsedSchedule.length} scheduled event{parsedSchedule.length === 1 ? "" : "s"} approved.
                </div>
              ) : (
                <div className="text-xs text-white/45">The parser will fill the fields below for review.</div>
              )}
              <button
                type="button"
                onClick={parseDescription}
                disabled={parsing}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-4 py-2 text-sm font-medium text-white transition hover:border-white/40 hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {parsing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                Parse with LLM
              </button>
            </div>

            {parsedSchedule.length > 0 && !pendingParsedQuote && (
              <div className="mt-4 rounded-xl border border-white/15 p-3" role="region" aria-label="Approved schedule">
                <h2 className="text-sm font-medium text-white/80">Approved schedule</h2>
                <ul className="mt-2 space-y-2 text-xs text-white/65">
                  {parsedSchedule.map((item, index) => (
                    <li key={index}>
                      <span className="font-medium capitalize text-white/85">{item.item_type}</span>
                      {`: ${formatParsedDateTime(item.starts_at)} → ${formatParsedDateTime(item.ends_at)} · ${formatDuration(item.duration_minutes)}`}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {pendingParsedQuote && (
              <div className="mt-4 rounded-xl border border-amber-300/30 bg-amber-300/10 p-4">
                <div className="grid gap-3 text-sm sm:grid-cols-2">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-xs uppercase text-white/45">Title</div>
                      <button
                        type="button"
                        onClick={() => removePendingParsedField("title")}
                        aria-label="Remove parsed title"
                        className="rounded-full p-1 text-white/55 transition hover:bg-white/10 hover:text-white"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="mt-1 text-white">{parsedValue(pendingParsedQuote.title)}</div>
                  </div>
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-xs uppercase text-white/45">Status</div>
                      <button
                        type="button"
                        onClick={() => removePendingParsedField("status")}
                        aria-label="Remove parsed status"
                        className="rounded-full p-1 text-white/55 transition hover:bg-white/10 hover:text-white"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="mt-1 text-white">{parsedValue(pendingParsedQuote.status)}</div>
                  </div>
	                  <div className="sm:col-span-2">
	                    <div className="flex items-center justify-between gap-2">
	                      <div className="text-xs uppercase text-white/45">Location</div>
                      <button
                        type="button"
                        onClick={() => removePendingParsedField("location_text")}
                        aria-label="Remove parsed location"
                        className="rounded-full p-1 text-white/55 transition hover:bg-white/10 hover:text-white"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
	                    </div>
	                    <div className="mt-1 text-white">{parsedValue(pendingParsedQuote.location_text)}</div>
	                  </div>
		                  <div className="sm:col-span-2">
		                    <div className="flex items-center justify-between gap-2">
		                      <div className="text-xs uppercase text-white/45">Existing Venue</div>
	                      <button
	                        type="button"
	                        onClick={() => removePendingParsedField("venue_id")}
	                        aria-label="Remove parsed existing venue"
	                        className="rounded-full p-1 text-white/55 transition hover:bg-white/10 hover:text-white"
	                      >
	                        <X className="h-3.5 w-3.5" />
	                      </button>
		                    </div>
		                    <div className="mt-1 text-white">{pendingVenue?.name ?? parsedValue(pendingParsedQuote.venue_name)}</div>
		                  </div>
		                  {pendingParsedQuote.suggested_new_venue && (
		                    <div className="sm:col-span-2 rounded-xl border border-sky-300/30 bg-sky-300/10 p-3">
		                      <div className="flex items-start justify-between gap-3">
		                        <div>
		                          <div className="text-xs uppercase text-white/45">Suggested New Venue</div>
		                          <div className="mt-1 font-medium text-white">{pendingParsedQuote.suggested_new_venue.name}</div>
		                          <div className="mt-1 text-xs text-white/65">
		                            {suggestedVenueAddress(pendingParsedQuote.suggested_new_venue) || "Address not found"}
		                          </div>
		                        </div>
		                        <button
		                          type="button"
		                          onClick={() => removePendingParsedField("suggested_new_venue")}
		                          aria-label="Remove suggested new venue"
		                          className="rounded-full p-1 text-white/55 transition hover:bg-white/10 hover:text-white"
		                        >
		                          <X className="h-3.5 w-3.5" />
		                        </button>
		                      </div>
		                      <button
		                        type="button"
		                        onClick={createSuggestedVenue}
		                        disabled={creatingSuggestedVenue}
		                        className="mt-3 inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white px-3 py-2 text-sm font-medium text-black transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-60"
		                      >
		                        {creatingSuggestedVenue ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
		                        Add venue
		                      </button>
		                    </div>
		                  )}
                  <section className="sm:col-span-2" aria-label="Parsed schedule">
                    <h2 className="text-xs uppercase text-white/65">Scheduled events</h2>
                    {pendingParsedQuote.schedule_items.length === 0 && (
                      <p className="mt-2 text-white/60">No scheduled events found.</p>
                    )}
                    <div className="mt-2 space-y-3">
                      {pendingParsedQuote.schedule_items.map((item, index) => (
                        <div key={index} className="rounded-xl border border-white/15 bg-black/20 p-3">
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="font-medium capitalize">{item.item_type}</h3>
                            <button
                              type="button"
                              onClick={() => setPendingParsedQuote((current) => current ? {
                                ...current,
                                schedule_items: current.schedule_items.filter((_, itemIndex) => itemIndex !== index),
                              } : current)}
                              aria-label={`Remove parsed ${item.item_type} event`}
                              className="rounded-full p-1 text-white/55 transition hover:bg-white/10 hover:text-white"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          <dl className="mt-2 grid gap-2 text-xs text-white/75 sm:grid-cols-3">
                            <div><dt className="text-white/50">Start (Eastern)</dt><dd className="mt-1">{formatParsedDateTime(item.starts_at)}</dd></div>
                            <div><dt className="text-white/50">End (Eastern)</dt><dd className="mt-1">{formatParsedDateTime(item.ends_at)}</dd></div>
                            <div><dt className="text-white/50">Duration</dt><dd className="mt-1">{formatDuration(item.duration_minutes)}</dd></div>
                          </dl>
                          <label className="mt-3 block text-xs text-white/65">
                            Labor rate for {item.item_type}
                            <select
                              value={item.labor_rate_id ?? ""}
                              onChange={(event) => {
                                const rateId = event.target.value;
                                setPendingParsedQuote((current) => current ? {
                                  ...current,
                                  schedule_items: current.schedule_items.map((entry, itemIndex) => itemIndex === index
                                    ? withLaborRate(entry, rateId, laborRates) : entry),
                                } : current);
                              }}
                              className={fieldClass()}
                            >
                              <option value="">No rate</option>
                              {laborRates.map((rate) => <option key={rate.id} value={rate.id}>{rate.name}</option>)}
                            </select>
                          </label>
                          {(item.end_time_source === "labor_minimum" || item.end_time_source === "default") && (
                            <p className="mt-2 text-xs text-white/55">
                              End defaulted to {formatDuration(item.duration_minutes)}{item.end_time_source === "labor_minimum" ? " using the labor rate minimum." : " because no labor minimum is available."}
                            </p>
                          )}
                          {item.notes && <p className="mt-2 whitespace-pre-wrap text-xs text-white/65">{item.notes}</p>}
                        </div>
                      ))}
                    </div>
                  </section>
	                  <div className="sm:col-span-2">
	                    <div className="flex items-center justify-between gap-2">
	                      <div className="text-xs uppercase text-white/45">Notes</div>
                      <button
                        type="button"
                        onClick={() => removePendingParsedField("notes")}
                        aria-label="Remove parsed notes"
                        className="rounded-full p-1 text-white/55 transition hover:bg-white/10 hover:text-white"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
	                    </div>
	                    <div className="mt-1 whitespace-pre-wrap text-white">{parsedValue(pendingParsedQuote.notes)}</div>
	                  </div>
	                </div>
	                <div className="mt-4">
	                  <div className="text-xs uppercase text-white/45">Parsed JSON</div>
	                  <pre className="mt-2 max-h-64 overflow-auto rounded-xl border border-white/10 bg-black/35 p-3 text-xs leading-5 text-white/80">
	                    {JSON.stringify(pendingParsedQuote, null, 2)}
	                  </pre>
	                </div>
	                <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <button
                    type="button"
                    onClick={rejectParsedQuote}
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-black/20 px-3 py-2 text-sm font-medium text-white transition hover:border-white/40 hover:bg-white/10"
                  >
                    <X className="h-4 w-4" />
                    Reject
                  </button>
                  <button
                    type="button"
                    onClick={approveParsedQuote}
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white px-3 py-2 text-sm font-medium text-black transition hover:bg-white/90"
                  >
                    <Check className="h-4 w-4" />
                    Approve
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <label className="text-sm text-white/75">
              Title
              <input
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                className={fieldClass()}
                placeholder="Smith wedding reception"
              />
            </label>

            <label className="text-sm text-white/75">
              Status
              <select
                value={status}
                onChange={(event) => setStatus(event.target.value as ShowStatus)}
                className={fieldClass()}
              >
                <option value="QUOTE">QUOTE</option>
                <option value="CONFIRMED">CONFIRMED</option>
                <option value="CANCELLED">CANCELLED</option>
              </select>
            </label>

            <label className="text-sm text-white/75 md:col-span-2">
              Venue
              <select
                value={venueId}
                onChange={(event) => setVenueId(event.target.value)}
                className={fieldClass()}
              >
                <option value="">{venues.length === 0 ? "No venues yet" : "Select venue"}</option>
                {venues.map((venue) => (
                  <option key={venue.id} value={venue.id}>
                    {venue.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="text-sm text-white/75 md:col-span-2">
              Location
              <input
                value={locationText}
                onChange={(event) => setLocationText(event.target.value)}
                className={fieldClass()}
                placeholder="Venue or address"
              />
            </label>
          </div>

          <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <Link
              to={returnTo}
              className="inline-flex items-center justify-center rounded-xl border border-white/15 bg-white/10 px-4 py-2 text-sm font-medium text-white transition hover:border-white/40 hover:bg-white/15"
            >
              Cancel
            </Link>
            <button
              type="submit"
              disabled={saving || Boolean(pendingParsedQuote)}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white px-4 py-2 text-sm font-medium text-black transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              Create Quote
            </button>
          </div>
        </form>
      </main>
    </div>
  );
}
