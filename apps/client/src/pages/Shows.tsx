import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { CalendarDays, ClipboardList, Clock, Loader2, MapPin, Plus, ReceiptText, RotateCcw, Trash2, Upload, UserRound } from "lucide-react";
import { useAuth } from "../AuthContext";
import { SavedToast } from "../components/SavedToast";

type ShowView = "quotes" | "upcoming" | "past" | "cancelled" | "deleted";

type ShowRow = {
  id: string;
  title: string | null;
  status: string;
  location_text: string | null;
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

function pad2(value: number) {
  return String(value).padStart(2, "0");
}

function localDateFromFile(file: File) {
  const date = new Date(file.lastModified);
  if (Number.isNaN(date.getTime())) return "";

  return [
    date.getFullYear(),
    pad2(date.getMonth() + 1),
    pad2(date.getDate()),
  ].join("-");
}

function timestampFromFile(file: File) {
  const date = new Date(file.lastModified);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

function displayTitleForShow(show: ShowRow) {
  if (show.title) return show.title;
  if (!show.first_schedule_role) return "Untitled show";

  const titleLocation = show.venue_name || show.location_text || "Location TBD";
  return `${show.first_schedule_role}@${titleLocation}`;
}

export default function ShowsPage({ view }: { view: ShowView }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, loading: authLoading } = useAuth();
  const [shows, setShows] = useState<ShowRow[]>([]);
  const [showsLoading, setShowsLoading] = useState(true);
  const [actionShowId, setActionShowId] = useState<string | null>(null);
  const [clockingShowId, setClockingShowId] = useState<string | null>(null);
  const [mediaAutoUploading, setMediaAutoUploading] = useState(false);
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

  const counts = useMemo(() => {
    return shows.reduce(
      (acc, show) => {
        if (show.status === "QUOTE") acc.quotes += 1;
        if (show.status === "CONFIRMED") acc.confirmed += 1;
        return acc;
      },
      { quotes: 0, confirmed: 0 }
    );
  }, [shows]);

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

  async function autoMatchMediaFiles(files: FileList | null) {
    if (!files || files.length === 0) return;

    setMediaAutoUploading(true);
    setError(null);
    setSavedMessage(null);

    const selectedFiles = Array.from(files);
    const body = new FormData();
    selectedFiles.forEach((file) => body.append("media", file));
    body.append("capture_dates", JSON.stringify(selectedFiles.map(localDateFromFile)));
    body.append("taken_at", JSON.stringify(selectedFiles.map(timestampFromFile)));

    try {
      const res = await fetch("/api/shows/media/auto-match", {
        method: "POST",
        credentials: "include",
        body,
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setError(data.error ? `Could not auto-match media: ${data.error}` : "Could not auto-match media.");
        return;
      }

      const matchedCount = Array.isArray(data.media) ? data.media.length : 0;
      const unmatchedCount = Array.isArray(data.unmatched) ? data.unmatched.length : 0;
      setSavedMessage(`Auto-matched ${matchedCount} file${matchedCount === 1 ? "" : "s"}${unmatchedCount ? `; ${unmatchedCount} had no show on that date` : ""}.`);
    } catch {
      setError("Unable to reach the server.");
    } finally {
      setMediaAutoUploading(false);
    }
  }

  return (
    <div className="min-h-screen bg-black px-4 pb-12 pt-28 text-white md:px-6">
      <main className="mx-auto max-w-7xl">
        <SavedToast message={savedMessage} />

        <div className="mb-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <div className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-white/10">
              <Icon className="h-5 w-5" />
            </div>
            <h1 className="text-3xl font-semibold md:text-4xl">{config.title}</h1>
            <p className="mt-2 max-w-2xl text-sm text-white/70">{config.description}</p>
          </div>

          <div className="flex flex-col gap-3 sm:items-end">
            <div className="flex flex-wrap gap-2 sm:justify-end">
              <label className={`inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/80 transition hover:border-white/40 hover:text-white ${mediaAutoUploading ? "cursor-not-allowed opacity-60" : ""}`}>
                {mediaAutoUploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                Auto-match media
                <input
                  type="file"
                  multiple
                  className="sr-only"
                  disabled={mediaAutoUploading}
                  onChange={(event) => {
                    void autoMatchMediaFiles(event.target.files);
                    event.target.value = "";
                  }}
                />
              </label>
              <Link
                to="/shows/import"
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/80 transition hover:border-white/40 hover:text-white"
              >
                <Upload className="h-4 w-4" />
                Import CSV
              </Link>
              <Link
                to="/shows/new"
                state={{ returnTo }}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white px-3 py-2 text-sm font-medium text-black transition hover:bg-white/90"
              >
                <Plus className="h-4 w-4" />
                Add Quote
              </Link>
            </div>

            <nav className="flex flex-wrap gap-2">
              {tabs.map((tab) => (
                <Link
                  key={tab.view}
                  to={tab.to}
                  className={`rounded-xl border px-3 py-2 text-sm transition ${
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

        <section className="mb-4 grid gap-3 md:grid-cols-3">
          <div className="rounded-2xl border border-white/15 bg-white/10 p-4">
            <div className="text-2xl font-semibold">{shows.length}</div>
            <div className="mt-1 text-xs uppercase tracking-wide text-white/50">Total</div>
          </div>
          <div className="rounded-2xl border border-white/15 bg-white/10 p-4">
            <div className="text-2xl font-semibold">{counts.quotes}</div>
            <div className="mt-1 text-xs uppercase tracking-wide text-white/50">Open quotes</div>
          </div>
          <div className="rounded-2xl border border-white/15 bg-white/10 p-4">
            <div className="text-2xl font-semibold">{counts.confirmed}</div>
            <div className="mt-1 text-xs uppercase tracking-wide text-white/50">Confirmed</div>
          </div>
        </section>

        <section className="rounded-2xl border border-white/15 bg-white/10">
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
                  <article key={show.id} className="grid gap-4 p-4 md:grid-cols-[12rem_minmax(0,1fr)_minmax(22rem,max-content)] md:p-5">
                    <div>
                      <div className="text-sm font-medium text-white">{formatDate(show.event_date)}</div>
                      <div className="mt-2 inline-flex rounded-full border border-white/15 bg-black/30 px-2 py-1 text-xs capitalize text-white/70">
                        {show.status}
                      </div>
                      {show.has_sent_invoice && (
                        <div className="mt-2 w-fit rounded-full border border-emerald-300/30 bg-emerald-400/10 px-2 py-1 text-xs text-emerald-100">
                          Invoice sent
                        </div>
                      )}
                      {show.paid_in_full ? (
                        <div className="mt-2 w-fit rounded-full border border-teal-300/30 bg-teal-400/10 px-2 py-1 text-xs text-teal-100">
                          Paid in full
                        </div>
                      ) : Number(show.paid_amount_cents ?? 0) > 0 ? (
                        <div className="mt-2 w-fit rounded-full border border-amber-300/30 bg-amber-400/10 px-2 py-1 text-xs text-amber-100">
                          Paid {formatCurrencyFromCents(show.paid_amount_cents)}
                        </div>
                      ) : null}
                      <div className="mt-2 text-xs text-white/45">
                        Created {new Date(show.created_at).toLocaleDateString()}
                      </div>
                    </div>

                    <div className="min-w-0">
                      <h2 className="truncate text-lg font-semibold">{title}</h2>
                      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2 text-sm text-white/65">
                        <span className="inline-flex items-center gap-1.5">
                          <MapPin className="h-4 w-4" />
                          {location}
                        </span>
                        {show.contact_email && (
                          <span className="inline-flex items-center gap-1.5">
                            <UserRound className="h-4 w-4" />
                            {show.contact_email}
                          </span>
                        )}
                        {show.contact_phone && (
                          <span>{show.contact_phone}</span>
                        )}
                      </div>
                      {show.notes && (
                        <p className="mt-3 line-clamp-2 text-sm text-white/60">{show.notes}</p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-start gap-2 md:flex-nowrap md:justify-end">
                      {view !== "deleted" ? (
                        <>
                          {show.can_view_invoice && (
                            <Link
                              to={`/shows/${show.id}/document?type=invoice`}
                              state={{ returnTo }}
                              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 text-sm leading-none text-white/75 transition hover:border-white/40 hover:text-white"
                            >
                              <ReceiptText className="h-4 w-4" />
                              View invoice
                            </Link>
                          )}
                          {show.has_schedule_without_actual_time && (
                            <button
                              type="button"
                              onClick={() => clockOutShow(show.id)}
                              disabled={clockingShowId === show.id}
                              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white px-3 text-sm font-medium leading-none text-black transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-60"
                            >
                              {clockingShowId === show.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Clock className="h-4 w-4" />}
                              Clock out
                            </button>
                          )}
                          <Link
                            to={`/shows/${show.id}`}
                            state={{ returnTo }}
                            className="inline-flex h-10 items-center justify-center rounded-xl border border-white/15 bg-white/10 px-3 text-sm leading-none text-white/75 transition hover:border-white/40 hover:text-white"
                          >
                            Edit
                          </Link>
                          <button
                            type="button"
                            onClick={() => runShowAction(show.id, "delete")}
                            disabled={actionShowId === show.id}
                            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-red-300/25 bg-red-500/10 px-3 text-sm leading-none text-red-100 transition hover:border-red-200/50 hover:bg-red-500/20 disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            {actionShowId === show.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                            Delete
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => runShowAction(show.id, "restore")}
                            disabled={actionShowId === show.id}
                            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 text-sm leading-none text-white/75 transition hover:border-white/40 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            {actionShowId === show.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}
                            Restore
                          </button>
                          <button
                            type="button"
                            onClick={() => runShowAction(show.id, "permanent-delete")}
                            disabled={actionShowId === show.id}
                            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-red-300/25 bg-red-500/10 px-3 text-sm leading-none text-red-100 transition hover:border-red-200/50 hover:bg-red-500/20 disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            {actionShowId === show.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                            Delete forever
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
