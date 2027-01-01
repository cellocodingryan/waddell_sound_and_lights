import ArticleManager from "../components/ArticleManager";
import SitePageManager from "../components/SitePageManager";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Archive, CalendarDays, Clock, ExternalLink, EyeOff, ImageUp, Loader2, Megaphone, Pencil, Upload } from "lucide-react";
import { useAuth } from "../AuthContext";
import { useCompressionJobs, type CompressionJob } from "../CompressionJobsContext";
import { SavedToast } from "../components/SavedToast";

type PastShow = {
  id: string;
  title: string | null;
  status: string;
  show_importance: ShowImportance;
  venue_name: string | null;
  location_text: string | null;
  location: string | null;
  first_schedule_role: string | null;
  event_date: string | null;
  scheduled_event_count: number | null;
  actual_work_count: number | null;
  event_page_id: string | null;
  event_page_slug: string | null;
  event_page_title: string | null;
  event_page_is_published: boolean;
  event_page_published_at: string | null;
};

type MarketingTab = "unpublished" | "published";
type ShowImportance = "setup_support" | "a2" | "v1" | "l1" | "l2" | "a1" | "monitor_tech_a2" | "unimportant_stagehand" | "support_role" | "standard_support" | "featured_production" | "full_waddell_production";

const showImportanceMeta: Record<ShowImportance, { label: string; rank: number }> = {
  setup_support: { label: "Setup support", rank: 1 },
  a2: { label: "A2", rank: 2 },
  v1: { label: "V1", rank: 3 },
  l2: { label: "L2", rank: 3 },
  l1: { label: "L1", rank: 4 },
  monitor_tech_a2: { label: "Monitor Tech/A2", rank: 5 },
  a1: { label: "A1", rank: 6 },
  unimportant_stagehand: { label: "Unimportant stagehand", rank: 1 },
  support_role: { label: "Support role", rank: 2 },
  standard_support: { label: "Standard support", rank: 3 },
  featured_production: { label: "Featured production", rank: 4 },
  full_waddell_production: { label: "Full Waddell production", rank: 5 },
};

function showImportanceRank(show: PastShow) {
  return showImportanceMeta[show.show_importance ?? "setup_support"]?.rank ?? 1;
}

function showImportanceLabel(show: PastShow) {
  return showImportanceMeta[show.show_importance ?? "setup_support"]?.label ?? "Setup support";
}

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

function formatFileSize(value: number | null | undefined) {
  if (!value || value < 1) return "0 B";
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  if (value < 1024 * 1024 * 1024) return `${(value / 1024 / 1024).toFixed(1)} MB`;
  return `${(value / 1024 / 1024 / 1024).toFixed(1)} GB`;
}

function compressionJobFromResponse(data: Record<string, unknown>) {
  const startedJob = data.compression_job as CompressionJob | undefined;
  if (startedJob?.id) return startedJob;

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

function displayTitleForShow(show: PastShow) {
  if (show.title) return show.title;
  if (!show.first_schedule_role) return "Untitled show";

  const titleLocation = show.venue_name || show.location_text || "Location TBD";
  return `${show.first_schedule_role}@${titleLocation}`;
}

function displayLocationForShow(show: PastShow) {
  return show.venue_name || show.location || show.location_text || "Location TBD";
}

function isInteractiveClickTarget(target: EventTarget | null) {
  return target instanceof HTMLElement && Boolean(target.closest("a, button, input, label, select, textarea"));
}

export default function MediaMarketing() {
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();
  const { startTracking } = useCompressionJobs();
  const [pastShows, setPastShows] = useState<PastShow[]>([]);
  const [activeTab, setActiveTab] = useState<MarketingTab>("unpublished");
  const [showsLoading, setShowsLoading] = useState(true);
  const [compressingAllMedia, setCompressingAllMedia] = useState(false);
  const [unpublishingId, setUnpublishingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && !user) {
      navigate("/login", { replace: true });
    }
  }, [authLoading, navigate, user]);

  const loadPastShows = useCallback(async () => {
    if (!user || authLoading) return;

    setShowsLoading(true);
    setError(null);

    try {
      const url = new URL("/api/shows", window.location.origin);
      url.searchParams.set("view", "past");

      const res = await fetch(url.toString(), {
        credentials: "include",
      });

      if (!res.ok) {
        setError("Failed to load past events.");
        return;
      }

      const data = await res.json();
      setPastShows(data.shows ?? []);
    } catch {
      setError("Unable to reach the server.");
    } finally {
      setShowsLoading(false);
    }
  }, [authLoading, user]);

  useEffect(() => {
    void loadPastShows();
  }, [loadPastShows]);

  useEffect(() => {
    if (!savedMessage) return;

    const timer = window.setTimeout(() => {
      setSavedMessage(null);
    }, 3500);

    return () => {
      window.clearTimeout(timer);
    };
  }, [savedMessage]);

  const totals = useMemo(() => {
    return pastShows.reduce(
      (acc, show) => {
        acc.scheduled += Number(show.scheduled_event_count ?? 0);
        acc.actual += Number(show.actual_work_count ?? 0);
        return acc;
      },
      { scheduled: 0, actual: 0 }
    );
  }, [pastShows]);

  const publishedShows = useMemo(
    () => pastShows.filter((show) => show.event_page_is_published),
    [pastShows]
  );
  const unpublishedShows = useMemo(
    () => pastShows.filter((show) => !show.event_page_is_published),
    [pastShows]
  );
  const visibleShows = activeTab === "published" ? publishedShows : unpublishedShows;
  const sortedVisibleShows = useMemo(() => (
    [...visibleShows].sort((a, b) => {
      const rankDiff = showImportanceRank(b) - showImportanceRank(a);
      if (rankDiff !== 0) return rankDiff;
      return String(b.event_date ?? "").localeCompare(String(a.event_date ?? ""));
    })
  ), [visibleShows]);
  const emptyTabText = activeTab === "published"
    ? "No published event pages yet."
    : "No unpublished past events found.";
  const tabDescription = activeTab === "published"
    ? "Published event pages that are live on the public site."
    : "Past events that still need a public page drafted, reviewed, or published.";

  async function unpublishShow(show: PastShow) {
    if (unpublishingId) return;
    setUnpublishingId(show.id);
    setError(null);
    setSavedMessage(null);
    try {
      const res = await fetch(`/api/shows/${show.id}/event-page/unpublish`, {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) {
        setError("Could not unpublish the event page. Please try again.");
        return;
      }
      setPastShows((current) => current.map((item) => item.id === show.id
        ? { ...item, event_page_is_published: false, event_page_published_at: null }
        : item));
      setSavedMessage("Event page unpublished. Your draft is saved.");
    } catch {
      setError("Unable to reach the server.");
    } finally {
      setUnpublishingId(null);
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

      const job = compressionJobFromResponse(data);
      if (job.id !== "completed") {
        startTracking(job);
        setSavedMessage(`Compression queued for ${job.total} file${job.total === 1 ? "" : "s"}.`);
        return;
      }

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
        <SitePageManager kinds={["about","home","service","event"]} allowCreate/>
        <ArticleManager />

        <Link className="mb-5 inline-block rounded-xl border border-white/20 p-3" to="/media-marketing/contacts">Prospects and client outreach</Link>
        <Link className="mb-5 ml-3 inline-block rounded-xl border border-white/20 p-3" to="/media-marketing/campaigns">Email outreach campaigns</Link>
        <SavedToast message={savedMessage} />

        <div className="mb-5 flex flex-col gap-4 md:mb-6 md:flex-row md:items-end md:justify-between">
          <div>
            <div className="flex items-center gap-2.5 md:block">
              <div className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-white/10 md:mb-3 md:h-10 md:w-10 md:rounded-xl">
                <Megaphone className="h-4 w-4 md:h-5 md:w-5" />
              </div>
              <h1 className="text-2xl font-semibold md:text-4xl">Media & Marketing</h1>
            </div>
            <p className="mt-1.5 max-w-2xl text-xs text-white/70 md:mt-2 md:text-sm">
              Upload event media, compress files, and edit public event pages from past work.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <Link
              to="/media-marketing/auto-match"
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white px-3 py-2 text-xs font-medium text-black transition hover:bg-white/90 md:gap-2 md:rounded-xl md:text-sm"
            >
              <Upload className="h-4 w-4" />
              Auto-match media
            </Link>
            <button
              type="button"
              onClick={() => void compressAllMedia()}
              disabled={compressingAllMedia}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/10 px-3 py-2 text-xs text-white/80 transition hover:border-white/40 hover:text-white disabled:cursor-not-allowed disabled:opacity-60 md:gap-2 md:rounded-xl md:text-sm"
            >
              {compressingAllMedia ? <Loader2 className="h-4 w-4 animate-spin" /> : <Archive className="h-4 w-4" />}
              Compress media
            </button>
            <Link
              to="/events"
              target="_blank"
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/10 px-3 py-2 text-xs text-white/80 transition hover:border-white/40 hover:text-white md:gap-2 md:rounded-xl md:text-sm"
            >
              <ExternalLink className="h-4 w-4" />
              Public events
            </Link>
          </div>
        </div>

        <section className="mb-4 grid grid-cols-3 gap-2 md:gap-3">
          <div className="rounded-xl border border-white/15 bg-white/10 p-3 md:rounded-2xl md:p-4">
            <div className="text-xl font-semibold md:text-2xl">{pastShows.length}</div>
            <div className="mt-0.5 text-[10px] uppercase tracking-wide text-white/50 md:text-xs">Past events</div>
          </div>
          <div className="rounded-xl border border-white/15 bg-white/10 p-3 md:rounded-2xl md:p-4">
            <div className="text-xl font-semibold md:text-2xl">{totals.actual}</div>
            <div className="mt-0.5 text-[10px] uppercase tracking-wide text-white/50 md:text-xs">Actual work</div>
          </div>
          <div className="rounded-xl border border-white/15 bg-white/10 p-3 md:rounded-2xl md:p-4">
            <div className="text-xl font-semibold md:text-2xl">{totals.scheduled}</div>
            <div className="mt-0.5 text-[10px] uppercase tracking-wide text-white/50 md:text-xs">Scheduled items</div>
          </div>
        </section>

        <section className="rounded-xl border border-white/15 bg-white/10 md:rounded-2xl">
          <div className="border-b border-white/10 p-4 md:p-5">
            <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
              <div>
                <h2 className="text-lg font-semibold">Past Event Marketing</h2>
                <p className="mt-1 text-sm text-white/55">{tabDescription}</p>
              </div>
              <nav className="grid grid-cols-2 gap-2 sm:w-fit" aria-label="Event page status">
                {([
                  { value: "unpublished", label: "Unpublished", count: unpublishedShows.length },
                  { value: "published", label: "Published", count: publishedShows.length },
                ] satisfies Array<{ value: MarketingTab; label: string; count: number }>).map((tab) => (
                  <button
                    key={tab.value}
                    type="button"
                    onClick={() => setActiveTab(tab.value)}
                    className={`inline-flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm transition ${
                      activeTab === tab.value
                        ? "border-white/50 bg-white/20 text-white"
                        : "border-white/15 bg-white/5 text-white/70 hover:border-white/35 hover:text-white"
                    }`}
                  >
                    {tab.label}
                    <span className="rounded-full border border-white/15 bg-black/30 px-2 py-0.5 text-[11px] text-white/70">
                      {tab.count}
                    </span>
                  </button>
                ))}
              </nav>
            </div>
          </div>

          {showsLoading && (
            <div className="flex items-center justify-center py-16">
              <div className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-black/40 px-4 py-2 text-sm text-white/80">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading past events...
              </div>
            </div>
          )}

          {!showsLoading && error && (
            <div className="m-4 rounded-xl border border-red-500/60 bg-red-500/10 px-3 py-2 text-sm text-red-100">
              {error}
            </div>
          )}

          {!showsLoading && !error && sortedVisibleShows.length === 0 && (
            <p className="py-16 text-center text-sm text-white/70">{emptyTabText}</p>
          )}

          {!showsLoading && !error && sortedVisibleShows.length > 0 && (
            <div className="divide-y divide-white/10">
              {sortedVisibleShows.map((show) => (
                <article
                  key={show.id}
                  role="link"
                  tabIndex={0}
                  onClick={(event) => {
                    if (isInteractiveClickTarget(event.target)) return;
                    navigate(`/media-marketing/shows/${show.id}#marketing`);
                  }}
                  onKeyDown={(event) => {
                    if (event.key !== "Enter" && event.key !== " ") return;
                    if (isInteractiveClickTarget(event.target)) return;
                    event.preventDefault();
                    navigate(`/media-marketing/shows/${show.id}#marketing`);
                  }}
                  className="grid cursor-pointer gap-3 p-4 transition hover:bg-white/[0.03] focus:outline-none focus-visible:bg-white/[0.04] focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-white/25 md:grid-cols-[11rem_minmax(0,1fr)_auto] md:items-center md:gap-4 md:p-5"
                >
                  <div>
                    <div className="inline-flex items-center gap-1.5 text-sm font-medium text-white">
                      <CalendarDays className="h-4 w-4 text-white/55" />
                      {formatDate(show.event_date)}
                    </div>
                    <div className="mt-2 inline-flex rounded-full border border-white/15 bg-black/30 px-2 py-0.5 text-xs capitalize text-white/70">
                      {show.status}
                    </div>
                  </div>

                  <div className="min-w-0">
                    <h3 className="truncate text-base font-semibold md:text-lg">{displayTitleForShow(show)}</h3>
                    <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-white/60 md:text-sm">
                      <span>{displayLocationForShow(show)}</span>
                      <span className="inline-flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5" />
                        {Number(show.actual_work_count ?? 0)} actual
                      </span>
                      <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] ${
                        show.event_page_is_published
                          ? "border-emerald-300/30 bg-emerald-400/10 text-emerald-100"
                          : show.event_page_id
                            ? "border-amber-300/30 bg-amber-400/10 text-amber-100"
                            : "border-white/15 bg-white/10 text-white/65"
                      }`}>
                        {show.event_page_is_published ? "Published" : show.event_page_id ? "Draft" : "No page yet"}
                      </span>
                      <span className="inline-flex rounded-full border border-white/15 bg-black/30 px-2 py-0.5 text-[11px] text-white/70">
                        {showImportanceLabel(show)}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2 md:justify-end">
                    {show.event_page_is_published && (
                      <button
                        type="button"
                        onClick={() => void unpublishShow(show)}
                        disabled={unpublishingId !== null}
                        className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 text-sm text-white/80 transition hover:border-white/40 hover:text-white disabled:opacity-60"
                      >
                        {unpublishingId === show.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <EyeOff className="h-4 w-4" />}
                        Unpublish
                      </button>
                    )}
                    {show.event_page_is_published && show.event_page_slug && (
                      <Link
                        to={`/events/${show.event_page_slug}`}
                        target="_blank"
                        className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 text-sm text-white/80 transition hover:border-white/40 hover:text-white"
                      >
                        <ExternalLink className="h-4 w-4" />
                        View
                      </Link>
                    )}
                    <Link
                      to={`/media-marketing/shows/${show.id}#media`}
                      className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 text-sm text-white/80 transition hover:border-white/40 hover:text-white"
                    >
                      <ImageUp className="h-4 w-4" />
                      Media
                    </Link>
                    <Link
                      to={`/media-marketing/shows/${show.id}#marketing`}
                      className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white px-3 text-sm font-medium text-black transition hover:bg-white/90"
                    >
                      <Pencil className="h-4 w-4" />
                      Edit event page
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
