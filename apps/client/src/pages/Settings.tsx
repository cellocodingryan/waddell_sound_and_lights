import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertCircle,
  ArrowLeft,
  CalendarCheck,
  CheckCircle2,
  Loader2,
  ShieldCheck,
  Settings as SettingsIcon,
  Unlink,
} from "lucide-react";
import { useAuth } from "../AuthContext";

type CalendarStatus = {
  configured: boolean;
  connected: boolean;
  calendar_id?: string;
  calendar_summary?: string;
};

export default function SettingsPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user, loading: authLoading } = useAuth();
  const [calendarStatus, setCalendarStatus] = useState<CalendarStatus | null>(null);
  const [calendarLoading, setCalendarLoading] = useState(true);
  const [calendarMessage, setCalendarMessage] = useState<string | null>(null);
  const [disconnecting, setDisconnecting] = useState(false);
  const [syncingShows, setSyncingShows] = useState(false);
  const calendarConfigured = Boolean(calendarStatus?.configured);
  const calendarConnected = Boolean(calendarStatus?.connected);

  useEffect(() => {
    if (!authLoading && !user) {
      navigate("/login", { replace: true });
    }
  }, [user, authLoading, navigate]);

  useEffect(() => {
    const calendarResult = searchParams.get("calendar");
    if (calendarResult === "connected") {
      setCalendarMessage("Google Calendar connected.");
    } else if (calendarResult === "failed") {
      setCalendarMessage("Google Calendar connection failed. Try again.");
    } else if (calendarResult === "not_configured") {
      setCalendarMessage("Google Calendar is not configured on the server.");
    }
  }, [searchParams]);

  useEffect(() => {
    if (!user || authLoading) return;

    let cancelled = false;

    async function loadCalendarStatus() {
      setCalendarLoading(true);

      try {
        const res = await fetch("/api/google-calendar/status", {
          credentials: "include",
        });
        const data = await res.json();
        if (!cancelled) setCalendarStatus(data);
      } catch {
        if (!cancelled) {
          setCalendarStatus({ configured: false, connected: false });
          setCalendarMessage("Unable to check Google Calendar status.");
        }
      } finally {
        if (!cancelled) setCalendarLoading(false);
      }
    }

    loadCalendarStatus();

    return () => {
      cancelled = true;
    };
  }, [user, authLoading]);

  function connectCalendar() {
    window.location.assign("/api/google-calendar/connect?return_to=/settings");
  }

  async function disconnectCalendar() {
    setDisconnecting(true);
    setCalendarMessage(null);

    try {
      const res = await fetch("/api/google-calendar/disconnect", {
        method: "POST",
        credentials: "include",
      });

      if (!res.ok) {
        setCalendarMessage("Could not disconnect Google Calendar.");
        return;
      }

      setCalendarStatus((current) => ({
        configured: current?.configured ?? true,
        connected: false,
        calendar_id: current?.calendar_id,
      }));
      setCalendarMessage("Google Calendar disconnected.");
    } catch {
      setCalendarMessage("Unable to reach the server.");
    } finally {
      setDisconnecting(false);
    }
  }

  async function syncAllShows() {
    setSyncingShows(true);
    setCalendarMessage(null);

    try {
      const res = await fetch("/api/google-calendar/shows/sync-all", {
        method: "POST",
        credentials: "include",
      });
      const data = await res.json().catch(() => ({}));

      if (res.status === 400 && data.error === "no_schedulable_events") {
        setCalendarMessage("No unsynced scheduled show events were found.");
        return;
      }

      if (res.status === 409) {
        setCalendarStatus((current) => ({
          configured: current?.configured ?? true,
          connected: false,
          calendar_id: current?.calendar_id,
          calendar_summary: current?.calendar_summary,
        }));
        setCalendarMessage("Reconnect Google Calendar before syncing shows.");
        return;
      }

      if (!res.ok) {
        setCalendarMessage("Could not sync shows to Google Calendar.");
        return;
      }

      const count = data.synced?.length ?? 0;
      setCalendarMessage(`Synced ${count} show event${count === 1 ? "" : "s"} to Google Calendar.`);
    } catch {
      setCalendarMessage("Unable to reach the server.");
    } finally {
      setSyncingShows(false);
    }
  }

  return (
    <div className="min-h-screen bg-black px-4 pb-12 pt-28 text-white md:px-6">
      <main className="mx-auto max-w-5xl">
        <div className="mb-6">
          <Link to="/upcoming-shows" className="mb-4 inline-flex items-center gap-2 text-sm text-white/65 hover:text-white">
            <ArrowLeft className="h-4 w-4" />
            Shows
          </Link>
          <div className="flex items-center gap-3">
            <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-white/10">
              <SettingsIcon className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-3xl font-semibold md:text-4xl">Settings</h1>
              <p className="mt-1 text-sm text-white/60">{user?.email}</p>
            </div>
          </div>
        </div>

        <section className="overflow-hidden rounded-2xl border border-white/15 bg-white/10">
          <div className="border-b border-white/10 px-4 py-4 md:px-6">
            <h2 className="text-lg font-semibold">Integrations</h2>
          </div>

          <div className="grid gap-0 md:grid-cols-[minmax(0,1fr)_16rem]">
            <div className="p-4 md:p-6">
              <div className="flex flex-wrap items-center gap-3">
                <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-white/15 bg-black/30">
                  <CalendarCheck className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-xl font-semibold">Google Calendar</h3>
                  <p className="mt-1 text-sm text-white/60">
                    Create a Waddell Sound & Lights calendar and sync scheduled show events.
                  </p>
                </div>
              </div>

              <div className="mt-5 grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-white/15 bg-black/25 px-3 py-3">
                  <div className="text-xs uppercase tracking-wide text-white/45">Status</div>
                  <div className="mt-2 flex items-center gap-2 text-sm font-medium">
                    {calendarLoading ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin text-white/60" />
                        Checking
                      </>
                    ) : calendarConnected ? (
                      <>
                        <CheckCircle2 className="h-4 w-4 text-emerald-300" />
                        Connected
                      </>
                    ) : calendarConfigured ? (
                      <>
                        <AlertCircle className="h-4 w-4 text-amber-300" />
                        Not connected
                      </>
                    ) : (
                      <>
                        <AlertCircle className="h-4 w-4 text-red-300" />
                        Setup needed
                      </>
                    )}
                  </div>
                </div>

                <div className="rounded-xl border border-white/15 bg-black/25 px-3 py-3">
                  <div className="text-xs uppercase tracking-wide text-white/45">Calendar</div>
                  <div className="mt-2 text-sm font-medium text-white">
                    {calendarConnected ? calendarStatus?.calendar_summary ?? "Waddell Sound & Lights" : "Not created"}
                  </div>
                </div>
              </div>

              {calendarMessage && (
                <p className="mt-4 rounded-xl border border-white/15 bg-black/25 px-3 py-2 text-sm text-white/75">
                  {calendarMessage}
                </p>
              )}

              {!calendarLoading && !calendarConfigured && (
                <p className="mt-4 rounded-xl border border-amber-300/25 bg-amber-500/10 px-3 py-2 text-sm text-amber-100">
                  Google OAuth is not configured on the server yet.
                </p>
              )}

              {!calendarLoading && calendarConfigured && !calendarConnected && (
                <div className="mt-4 rounded-xl border border-white/15 bg-black/25 p-3">
                  <div className="flex items-center gap-2 text-sm font-medium text-white">
                    <ShieldCheck className="h-4 w-4" />
                    Google will ask for consent
                  </div>
                  <div className="mt-3 grid gap-2 text-sm text-white/65">
                    <div className="rounded-lg border border-white/10 bg-white/5 px-3 py-2">
                      Create a dedicated calendar named Waddell Sound & Lights.
                    </div>
                    <div className="rounded-lg border border-white/10 bg-white/5 px-3 py-2">
                      Add and update events that this app syncs.
                    </div>
                    <div className="rounded-lg border border-white/10 bg-white/5 px-3 py-2">
                      Keep access until you disconnect Google Calendar.
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="border-t border-white/10 p-4 md:border-l md:border-t-0 md:p-6">
              <div className="text-xs uppercase tracking-wide text-white/45">Action</div>
              <div className="mt-3">
                {calendarLoading && (
                  <div className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-black/25 px-3 py-2 text-sm text-white/65">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Loading
                  </div>
                )}

                {!calendarLoading && calendarConfigured && !calendarConnected && (
                <button
                  type="button"
                  onClick={connectCalendar}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white px-3 py-2 text-sm font-medium text-black transition hover:bg-white/90"
                >
                  <ShieldCheck className="h-4 w-4" />
                  Review Google Consent
                </button>
                )}

                {!calendarLoading && calendarConfigured && calendarConnected && (
                  <div className="grid gap-2">
                    <button
                      type="button"
                      onClick={syncAllShows}
                      disabled={syncingShows}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white px-3 py-2 text-sm font-medium text-black transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {syncingShows ? <Loader2 className="h-4 w-4 animate-spin" /> : <CalendarCheck className="h-4 w-4" />}
                      Sync all shows
                    </button>
                    <button
                      type="button"
                      onClick={disconnectCalendar}
                      disabled={disconnecting}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-black/30 px-3 py-2 text-sm text-white/75 transition hover:border-white/40 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {disconnecting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Unlink className="h-4 w-4" />}
                      Disconnect Calendar
                    </button>
                  </div>
                )}

                {!calendarLoading && !calendarConfigured && (
                  <button
                    type="button"
                    disabled
                    className="inline-flex w-full cursor-not-allowed items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/40"
                  >
                    <AlertCircle className="h-4 w-4" />
                    Unavailable
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
