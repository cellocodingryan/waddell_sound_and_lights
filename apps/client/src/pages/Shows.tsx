import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { Archive, CalendarDays, ClipboardList, Clock, Loader2, MapPin, Pencil, Plus, ReceiptText, RotateCcw, Trash2, Upload, UserRound } from "lucide-react";
import { useAuth } from "../AuthContext";
import { useCompressionJobs, type CompressionJob } from "../CompressionJobsContext";
import { SavedToast } from "../components/SavedToast";

type ShowView = "quotes" | "upcoming" | "past" | "cancelled" | "deleted";

type ShowRow = {
  id: string;
  title: string | null;
  status: string;
  location_text: string | null;
  subtotal_override_cents: number | null;
  discount_percent: string | number | null;
  paid_amount_cents: number | null;
  paid_in_full: boolean;
  created_at: string;
  deleted_at: string | null;
  venue_name: string | null;
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  location: string | null;
  notes: string | null;
  first_schedule_role: string | null;
  event_date: string | null;
  scheduled_event_count: number | null;
  actual_work_count: number | null;
  total_cents: number | null;
  revenue_total_cents: number | null;
  has_schedule_without_actual_time: boolean;
  has_sent_invoice: boolean;
  can_view_invoice: boolean;
};

const viewConfig = {
  quotes: {
    title: "Quotes",
    description: "Quote requests waiting for review or follow-up.",
    icon: ClipboardList,
    empty: "No quote requests found.",
  },
  upcoming: {
    title: "Upcoming Shows",
    description: "Shows and requests with event dates today or later.",
    icon: CalendarDays,
    empty: "No upcoming shows found.",
  },
  past: {
    title: "Past Shows",
    description: "Shows with event dates before today.",
    icon: Clock,
    empty: "No past shows found.",
  },
  cancelled: {
    title: "Cancelled Shows",
    description: "Shows that have been cancelled.",
    icon: ClipboardList,
    empty: "No cancelled shows found.",
  },
  deleted: {
    title: "Deleted Shows",
    description: "Shows waiting for restore or permanent deletion.",
    icon: Trash2,
    empty: "No deleted shows found.",
  },
} satisfies Record<ShowView, {
  title: string;
  description: string;
  icon: typeof ClipboardList;
  empty: string;
}>;

const tabs: Array<{ view: ShowView; label: string; to: string }> = [
  { view: "quotes", label: "Quotes", to: "/quotes" },
  { view: "upcoming", label: "Upcoming", to: "/upcoming-shows" },
  { view: "past", label: "Past", to: "/past-shows" },
  { view: "cancelled", label: "Cancelled", to: "/cancelled-shows" },
  { view: "deleted", label: "Deleted", to: "/deleted-shows" },
];

function formatDate(value: string | null) {
  if (!value) return "Date TBD";

  const dateOnly = value.match(/^\d{4}-\d{2}-\d{2}/)?.[0];
  const parsed = dateOnly ? new Date(`${dateOnly}T00:00:00`) : new Date(value);
  if (Number.isNaN(parsed.getTime())) return "Date TBD";

  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(parsed);
}

function formatCurrencyFromCents(cents: number | null | undefined) {
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "USD",
  }).format((cents ?? 0) / 100);
}

function formatFileSize(value: number | null | undefined) {
  if (!value || value < 1) return "0 B";
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  if (value < 1024 * 1024 * 1024) return `${(value / 1024 / 1024).toFixed(1)} MB`;
  return `${(value / 1024 / 1024 / 1024).toFixed(1)} GB`;
}

function numberFromDb(value: string | number | null | undefined) {
  if (value == null || value === "") return 0;
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function totalCentsForShow(show: ShowRow) {
  if (show.total_cents != null) return Number(show.total_cents);
  if (show.revenue_total_cents != null) return Number(show.revenue_total_cents);
  if (show.subtotal_override_cents == null) return 0;

  const subtotalCents = Number(show.subtotal_override_cents);
  const discountPercent = Math.min(Math.max(numberFromDb(show.discount_percent), 0), 100);
  return Math.max(subtotalCents - Math.round(subtotalCents * (discountPercent / 100)), 0);
}

function compressionJobFromResponse(data: Record<string, unknown>) {
  const startedJob = data.compression_job as CompressionJob | undefined;
  if (startedJob?.id) {
    return startedJob;
  }

  if (data.summary) {
    return {
      id: "completed",
      status: "completed",
      total: Number((data.summary as { total?: unknown }).total ?? 0),
      completed: Number((data.summary as { total?: unknown }).total ?? 0),
      summary: data.summary as CompressionJob["summary"],
      error: null,
    } satisfies CompressionJob;
  }

  throw new Error("Could not start media compression.");
}

function compressionErrorMessage(data: Record<string, unknown>) {
  if (data.error === "compression_tool_missing") {
    const tools = Array.isArray(data.missing_tools)
      ? data.missing_tools.filter((tool): tool is string => typeof tool === "string" && tool.trim().length > 0)
      : [];
    const toolText = tools.length > 0 ? tools.join(", ") : "a required compression tool";
    return `Media compression is not available because ${toolText} is not installed on the server.`;
  }

  if (typeof data.message === "string" && data.message.trim()) return data.message;
  if (typeof data.error === "string" && data.error.trim()) return `Could not compress media: ${data.error}`;
  return "Could not compress media.";
}

function displayTitleForShow(show: ShowRow) {
  if (show.title) return show.title;
  if (!show.first_schedule_role) return "Untitled show";

  const titleLocation = show.venue_name || show.location_text || "Location TBD";
  return `${show.first_schedule_role}@${titleLocation}`;
}

function isInteractiveClickTarget(target: EventTarget | null) {
  return target instanceof HTMLElement && Boolean(target.closest("a, button, input, label, select, textarea"));
}

export default function ShowsPage({ view }: { view: ShowView }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, loading: authLoading } = useAuth();
  const { startTracking } = useCompressionJobs();
  const [shows, setShows] = useState<ShowRow[]>([]);
  const [showsLoading, setShowsLoading] = useState(true);
  const [actionShowId, setActionShowId] = useState<string | null>(null);
  const [clockingShowId, setClockingShowId] = useState<string | null>(null);
  const [compressingAllMedia, setCompressingAllMedia] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);

  const config = viewConfig[view];
  const Icon = config.icon;
  const returnTo = `${location.pathname}${location.search}`;

  useEffect(() => {
    if (!authLoading && !user) {
      navigate("/login", { replace: true });
    }
  }, [user, authLoading, navigate]);

  useEffect(() => {
    if (searchParams.get("saved") !== "show") return;

    setSavedMessage("Show saved.");

    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete("saved");
    setSearchParams(nextParams, { replace: true });
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    if (!savedMessage) return;

    const timer = window.setTimeout(() => {
      setSavedMessage(null);
    }, 3500);

    return () => {
      window.clearTimeout(timer);
    };
  }, [savedMessage]);

  const loadShows = useCallback(async ({ showLoading = true }: { showLoading?: boolean } = {}) => {
    if (!user || authLoading) return;

    if (showLoading) setShowsLoading(true);
    setError(null);

    try {
      const url = new URL("/api/shows", window.location.origin);
      url.searchParams.set("view", view);

      const res = await fetch(url.toString(), {
        credentials: "include",
      });

      if (!res.ok) {
        setError("Failed to load shows.");
        return;
      }

      const data = await res.json();
      setShows(data.shows ?? []);
    } catch {
      setError("Unable to reach the server.");
    } finally {
      if (showLoading) setShowsLoading(false);
    }
  }, [authLoading, user, view]);

  useEffect(() => {
    let active = true;

    async function loadActiveShows() {
      if (!active) return;
      await loadShows();
    }

    loadActiveShows();

    return () => {
      active = false;
    };
  }, [loadShows]);

  const summary = useMemo(() => {
    return shows.reduce(
      (acc, show) => {
        acc.scheduledEvents += Number(show.scheduled_event_count ?? 0);
        acc.actualWork += Number(show.actual_work_count ?? 0);
        acc.revenueCents += totalCentsForShow(show);
        return acc;
      },
      { scheduledEvents: 0, actualWork: 0, revenueCents: 0 }
    );
  }, [shows]);
  const workSummary = view === "past"
    ? { value: summary.actualWork, label: "Actual work" }
    : { value: summary.scheduledEvents, label: "Scheduled events" };

  async function runShowAction(showId: string, action: "delete" | "restore" | "permanent-delete") {
    const confirmed = action === "permanent-delete"
      ? window.confirm("Permanently delete this show? This cannot be undone.")
      : true;
    if (!confirmed) return;

    setActionShowId(showId);
    setError(null);
    setSavedMessage(null);

    try {
      const endpoint = action === "restore"
        ? `/api/shows/${showId}/restore`
        : action === "permanent-delete"
          ? `/api/shows/${showId}/permanent`
          : `/api/shows/${showId}`;
      const method = action === "restore" ? "PATCH" : "DELETE";
      const res = await fetch(endpoint, {
        method,
        credentials: "include",
      });

      if (!res.ok) {
        setError("Could not update show.");
        return;
      }

      setShows((current) => current.filter((show) => show.id !== showId));
      setSavedMessage(
        action === "restore"
          ? "Show restored."
          : action === "permanent-delete"
            ? "Show permanently deleted."
            : "Show moved to deleted."
      );
    } catch {
      setError("Unable to reach the server.");
    } finally {
      setActionShowId(null);
    }
  }

  async function clockOutShow(showId: string) {
    setClockingShowId(showId);
    setError(null);
    setSavedMessage(null);

    try {
      const res = await fetch(`/api/shows/${showId}/labor-clock`, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action: "clock_out" }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setError(data.error ? `Could not clock out: ${data.error}` : "Could not clock out.");
        return;
      }

      await loadShows({ showLoading: false });
      setSavedMessage("Clocked out. You can edit the actual times from the show page.");
    } catch {
      setError("Unable to reach the server.");
    } finally {
      setClockingShowId(null);
    }
  }

  async function compressAllMedia() {
    if (!window.confirm("Compress all image and video media? PDFs and other files will be skipped.")) return;

    setCompressingAllMedia(true);
    setError(null);
    setSavedMessage(null);

    try {
      const res = await fetch("/api/shows/media/compress", {
        method: "POST",
        credentials: "include",
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setError(compressionErrorMessage(data));
        return;
      }

      const startedJob = data.compression_job as CompressionJob | undefined;
      if (startedJob?.id) {
        startTracking(startedJob);
        setSavedMessage(`Compression queued for ${startedJob.total} file${startedJob.total === 1 ? "" : "s"}.`);
        return;
      }
      const job = compressionJobFromResponse(data);
      const summary = job.summary ?? {};
      setSavedMessage(
        `Compressed ${summary.compressed ?? 0} file${summary.compressed === 1 ? "" : "s"} and saved ${formatFileSize(summary.saved_bytes ?? 0)}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to reach the server.");
    } finally {
      setCompressingAllMedia(false);
    }
  }

  return (
    <div className="min-h-screen bg-black px-3 pb-10 pt-8 text-white sm:px-4 md:px-6 md:pb-12">
      <main className="mx-auto max-w-7xl">
        <SavedToast message={savedMessage} />

        <div className="mb-4 flex flex-col gap-3 md:mb-6 md:flex-row md:items-end md:justify-between md:gap-4">
          <div>
            <div className="flex items-center gap-2.5 md:block">
              <div className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-white/10 md:mb-3 md:h-10 md:w-10 md:rounded-xl">
                <Icon className="h-4 w-4 md:h-5 md:w-5" />
              </div>
              <h1 className="text-2xl font-semibold md:text-4xl">{config.title}</h1>
            </div>
            <p className="mt-1.5 max-w-2xl text-xs text-white/70 md:mt-2 md:text-sm">{config.description}</p>
          </div>

          <div className="flex flex-col gap-2.5 sm:items-end md:gap-3">
            <div className="flex flex-wrap gap-2 sm:justify-end">
              <Link
                to="/shows/media/auto-match"
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/10 px-2.5 py-1.5 text-xs text-white/80 transition hover:border-white/40 hover:text-white md:gap-2 md:rounded-xl md:px-3 md:py-2 md:text-sm"
              >
                <Upload className="h-4 w-4" />
                Auto-match media
              </Link>
              <button
                type="button"
                onClick={() => void compressAllMedia()}
                disabled={compressingAllMedia}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/10 px-2.5 py-1.5 text-xs text-white/80 transition hover:border-white/40 hover:text-white disabled:cursor-not-allowed disabled:opacity-60 md:gap-2 md:rounded-xl md:px-3 md:py-2 md:text-sm"
              >
                {compressingAllMedia ? <Loader2 className="h-4 w-4 animate-spin" /> : <Archive className="h-4 w-4" />}
                Compress media
              </button>
              <Link
                to="/shows/import"
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/10 px-2.5 py-1.5 text-xs text-white/80 transition hover:border-white/40 hover:text-white md:gap-2 md:rounded-xl md:px-3 md:py-2 md:text-sm"
              >
                <Upload className="h-4 w-4" />
                Import CSV
              </Link>
              <Link
                to="/shows/new"
                state={{ returnTo }}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white px-2.5 py-1.5 text-xs font-medium text-black transition hover:bg-white/90 md:gap-2 md:rounded-xl md:px-3 md:py-2 md:text-sm"
              >
                <Plus className="h-4 w-4" />
                Add Quote
              </Link>
            </div>

            <nav className="grid w-full grid-cols-5 gap-1.5 sm:max-w-xl md:flex md:w-auto md:flex-wrap md:gap-2">
              {tabs.map((tab) => (
                <Link
                  key={tab.view}
                  to={tab.to}
                  className={`flex min-w-0 items-center justify-center rounded-lg border px-1 py-2 text-center text-[11px] transition md:block md:px-3 md:py-2 md:text-sm ${
                    tab.view === view
                      ? "border-white/50 bg-white/20 text-white"
                      : "border-white/15 bg-white/5 text-white/70 hover:border-white/35 hover:text-white"
                  }`}
                >
                  {tab.label}
                </Link>
              ))}
            </nav>
          </div>
        </div>

        <section className="mb-3 grid grid-cols-3 gap-2 md:mb-4 md:gap-3">
          <div className="rounded-xl border border-white/15 bg-white/10 p-2.5 md:rounded-2xl md:p-4">
            <div className="text-xl font-semibold md:text-2xl">{shows.length}</div>
            <div className="mt-0.5 text-[10px] uppercase tracking-wide text-white/50 md:mt-1 md:text-xs">Total shows</div>
          </div>
          <div className="rounded-xl border border-white/15 bg-white/10 p-2.5 md:rounded-2xl md:p-4">
            <div className="text-xl font-semibold md:text-2xl">{workSummary.value}</div>
            <div className="mt-0.5 text-[10px] uppercase tracking-wide text-white/50 md:mt-1 md:text-xs">{workSummary.label}</div>
          </div>
          <div className="rounded-xl border border-white/15 bg-white/10 p-2.5 md:rounded-2xl md:p-4">
            <div className="truncate text-lg font-semibold leading-tight md:text-2xl">{formatCurrencyFromCents(summary.revenueCents)}</div>
            <div className="mt-0.5 text-[10px] uppercase tracking-wide text-white/50 md:mt-1 md:text-xs">Revenue</div>
          </div>
        </section>

        <section className="rounded-xl border border-white/15 bg-white/10 md:rounded-2xl">
          {showsLoading && (
            <div className="flex items-center justify-center py-16">
              <div className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-black/40 px-4 py-2 text-sm text-white/80">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Loading {config.title.toLowerCase()}...</span>
              </div>
            </div>
          )}

          {!showsLoading && error && (
            <div className="m-4 rounded-xl border border-red-500/60 bg-red-500/10 px-3 py-2 text-sm text-red-100">
              {error}
            </div>
          )}

          {!showsLoading && !error && shows.length === 0 && (
            <p className="py-16 text-center text-sm text-white/70">{config.empty}</p>
          )}

          {!showsLoading && !error && shows.length > 0 && (
            <div className="divide-y divide-white/10">
              {shows.map((show) => {
                const location = show.venue_name || show.location || show.location_text || "Location TBD";
                const title = displayTitleForShow(show);

                return (
                  <article
                    key={show.id}
                    role="link"
                    tabIndex={0}
                    onClick={(event) => {
                      if (isInteractiveClickTarget(event.target)) return;
                      navigate(`/shows/${show.id}`, { state: { returnTo } });
                    }}
                    onKeyDown={(event) => {
                      if (event.key !== "Enter" && event.key !== " ") return;
                      if (isInteractiveClickTarget(event.target)) return;
                      event.preventDefault();
                      navigate(`/shows/${show.id}`, { state: { returnTo } });
                    }}
                    className="grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] gap-x-2.5 gap-y-1.5 p-3 transition hover:bg-white/[0.03] focus:outline-none focus-visible:bg-white/[0.04] focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-white/25 md:grid-cols-[12rem_minmax(0,1fr)_minmax(22rem,max-content)] md:gap-4 md:p-5"
                  >
                    <div className="col-start-1 row-start-1 md:col-auto md:row-auto">
                      <div className="flex flex-wrap items-center gap-1.5 md:block">
                        <div className="text-xs font-medium text-white md:text-sm">{formatDate(show.event_date)}</div>
                        <div className="inline-flex rounded-full border border-white/15 bg-black/30 px-2 py-0.5 text-[11px] capitalize text-white/70 md:mt-2 md:py-1 md:text-xs">
                          {show.status}
                        </div>
                        {show.has_sent_invoice && (
                          <div className="w-fit rounded-full border border-emerald-300/30 bg-emerald-400/10 px-2 py-0.5 text-[11px] text-emerald-100 md:mt-2 md:py-1 md:text-xs">
                            Invoice sent
                          </div>
                        )}
                        {show.paid_in_full ? (
                          <div className="w-fit rounded-full border border-teal-300/30 bg-teal-400/10 px-2 py-0.5 text-[11px] text-teal-100 md:mt-2 md:py-1 md:text-xs">
                            Paid in full
                          </div>
                        ) : Number(show.paid_amount_cents ?? 0) > 0 ? (
                          <div className="w-fit rounded-full border border-amber-300/30 bg-amber-400/10 px-2 py-0.5 text-[11px] text-amber-100 md:mt-2 md:py-1 md:text-xs">
                            Paid {formatCurrencyFromCents(show.paid_amount_cents)}
                          </div>
                        ) : null}
                      </div>
                    </div>

                    <div className="col-start-1 row-start-2 min-w-0 md:col-auto md:row-auto">
                      <h2 className="truncate text-base font-semibold md:text-lg">{title}</h2>
                      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-white/65 md:mt-2 md:gap-x-4 md:gap-y-2 md:text-sm">
                        <span className="inline-flex items-center gap-1.5">
                          <MapPin className="h-3.5 w-3.5 md:h-4 md:w-4" />
                          {location}
                        </span>
                        {show.contact_email && (
                          <span className="inline-flex items-center gap-1.5">
                            <UserRound className="h-3.5 w-3.5 md:h-4 md:w-4" />
                            {show.contact_email}
                          </span>
                        )}
                        {show.contact_phone && (
                          <span>{show.contact_phone}</span>
                        )}
                      </div>
                      {show.notes && (
                        <p className="mt-1.5 line-clamp-1 text-xs text-white/60 md:mt-3 md:line-clamp-2 md:text-sm">{show.notes}</p>
                      )}
                    </div>

                    <div className="col-start-2 row-span-2 row-start-1 flex flex-nowrap items-start justify-end gap-1.5 justify-self-end md:col-auto md:row-auto md:row-span-1 md:w-auto md:gap-2">
                      {view !== "deleted" ? (
                        <>
                          {show.can_view_invoice && (
                            <Link
                              to={`/shows/${show.id}/document?type=invoice`}
                              state={{ returnTo }}
                              aria-label="View invoice"
                              className="inline-flex h-10 w-11 items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/10 text-xs leading-none text-white/75 transition hover:border-white/40 hover:text-white md:w-auto md:gap-2 md:rounded-xl md:px-3 md:text-sm"
                            >
                              <ReceiptText className="h-4 w-4" />
                              <span className="hidden md:inline">View invoice</span>
                            </Link>
                          )}
                          {show.has_schedule_without_actual_time && (
                            <button
                              type="button"
                              onClick={() => clockOutShow(show.id)}
                              disabled={clockingShowId === show.id}
                              aria-label="Clock out"
                              className="inline-flex h-10 w-11 items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white text-xs font-medium leading-none text-black transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-60 md:w-auto md:gap-2 md:rounded-xl md:px-3 md:text-sm"
                            >
                              {clockingShowId === show.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Clock className="h-4 w-4" />}
                              <span className="hidden md:inline">Clock out</span>
                            </button>
                          )}
                          <Link
                            to={`/shows/${show.id}`}
                            state={{ returnTo }}
                            aria-label="Edit show"
                            className="inline-flex h-10 w-11 items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/10 text-xs leading-none text-white/75 transition hover:border-white/40 hover:text-white md:w-auto md:rounded-xl md:px-3 md:text-sm"
                          >
                            <Pencil className="h-4 w-4" />
                            <span className="hidden md:inline">Edit</span>
                          </Link>
                          <button
                            type="button"
                            onClick={() => runShowAction(show.id, "delete")}
                            disabled={actionShowId === show.id}
                            aria-label="Delete show"
                            className="inline-flex h-10 w-11 items-center justify-center gap-1.5 rounded-lg border border-red-300/25 bg-red-500/10 text-xs leading-none text-red-100 transition hover:border-red-200/50 hover:bg-red-500/20 disabled:cursor-not-allowed disabled:opacity-60 md:w-auto md:gap-2 md:rounded-xl md:px-3 md:text-sm"
                          >
                            {actionShowId === show.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                            <span className="hidden md:inline">Delete</span>
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => runShowAction(show.id, "restore")}
                            disabled={actionShowId === show.id}
                            aria-label="Restore show"
                            className="inline-flex h-10 w-11 items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/10 text-xs leading-none text-white/75 transition hover:border-white/40 hover:text-white disabled:cursor-not-allowed disabled:opacity-60 md:w-auto md:gap-2 md:rounded-xl md:px-3 md:text-sm"
                          >
                            {actionShowId === show.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}
                            <span className="hidden md:inline">Restore</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => runShowAction(show.id, "permanent-delete")}
                            disabled={actionShowId === show.id}
                            aria-label="Delete forever"
                            className="inline-flex h-10 w-11 items-center justify-center gap-1.5 rounded-lg border border-red-300/25 bg-red-500/10 text-xs leading-none text-red-100 transition hover:border-red-200/50 hover:bg-red-500/20 disabled:cursor-not-allowed disabled:opacity-60 md:w-auto md:gap-2 md:rounded-xl md:px-3 md:text-sm"
                          >
                            {actionShowId === show.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                            <span className="hidden md:inline">Delete forever</span>
                          </button>
                        </>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
