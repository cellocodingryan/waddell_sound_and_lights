import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertCircle,
  ArrowLeft,
  CalendarCheck,
  CheckCircle2,
  DollarSign,
  Loader2,
  Plus,
  Save,
  ShieldCheck,
  Settings as SettingsIcon,
  Trash2,
  Unlink,
} from "lucide-react";
import { useAuth } from "../AuthContext";

type CalendarStatus = {
  configured: boolean;
  connected: boolean;
  calendar_id?: string;
  calendar_summary?: string;
};

type SettingsTab = "integrations" | "labor-rates";

type LaborRate = {
  id: string;
  name: string;
  rate_cents: number;
  possible_minimum_hours: Array<string | number> | null;
  overtime_days: string[] | null;
  overtime_after_hours: string | number | null;
  double_time_after_hours: string | number | null;
  two_point_five_time_after_hours: string | number | null;
  triple_time_after_hours: string | number | null;
};

type LaborRateForm = {
  id: string | null;
  name: string;
  rate: string;
  possible_minimum_hours: string;
  overtime_days: string;
  overtime_after_hours: string;
  double_time_after_hours: string;
  two_point_five_time_after_hours: string;
  triple_time_after_hours: string;
};

const emptyLaborRateForm: LaborRateForm = {
  id: null,
  name: "",
  rate: "",
  possible_minimum_hours: "",
  overtime_days: "",
  overtime_after_hours: "",
  double_time_after_hours: "",
  two_point_five_time_after_hours: "",
  triple_time_after_hours: "",
};

function joinValues(values: Array<string | number> | null | undefined) {
  return (values ?? []).join(", ");
}

function laborRateToForm(rate: LaborRate): LaborRateForm {
  return {
    id: rate.id,
    name: rate.name,
    rate: String((rate.rate_cents / 100).toFixed(2)),
    possible_minimum_hours: joinValues(rate.possible_minimum_hours),
    overtime_days: joinValues(rate.overtime_days),
    overtime_after_hours: rate.overtime_after_hours == null ? "" : String(rate.overtime_after_hours),
    double_time_after_hours: rate.double_time_after_hours == null ? "" : String(rate.double_time_after_hours),
    two_point_five_time_after_hours: rate.two_point_five_time_after_hours == null ? "" : String(rate.two_point_five_time_after_hours),
    triple_time_after_hours: rate.triple_time_after_hours == null ? "" : String(rate.triple_time_after_hours),
  };
}

function parseNumberList(value: string) {
  return value.split(",")
    .map((item) => item.trim())
    .filter(Boolean)
    .map(Number);
}

function parseDateList(value: string) {
  return value.split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function nullableNumber(value: string) {
  const text = value.trim();
  return text ? Number(text) : null;
}

function laborRatePayload(form: LaborRateForm) {
  return {
    name: form.name.trim(),
    rate_cents: Math.round(Number(form.rate) * 100),
    possible_minimum_hours: parseNumberList(form.possible_minimum_hours),
    overtime_days: parseDateList(form.overtime_days),
    overtime_after_hours: nullableNumber(form.overtime_after_hours),
    double_time_after_hours: nullableNumber(form.double_time_after_hours),
    two_point_five_time_after_hours: nullableNumber(form.two_point_five_time_after_hours),
    triple_time_after_hours: nullableNumber(form.triple_time_after_hours),
  };
}

function laborRateFormKey(rate: LaborRateForm, index: number) {
  return rate.id ?? `new-${index}`;
}

function formatBaseRate(value: string) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "$0.00";

  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "USD",
  }).format(amount);
}

export default function SettingsPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user, loading: authLoading } = useAuth();
  const [calendarStatus, setCalendarStatus] = useState<CalendarStatus | null>(null);
  const [calendarLoading, setCalendarLoading] = useState(true);
  const [calendarMessage, setCalendarMessage] = useState<string | null>(null);
  const [disconnecting, setDisconnecting] = useState(false);
  const [syncingShows, setSyncingShows] = useState(false);
  const [activeTab, setActiveTab] = useState<SettingsTab>("integrations");
  const [laborRates, setLaborRates] = useState<LaborRateForm[]>([]);
  const [laborRatesLoading, setLaborRatesLoading] = useState(false);
  const [laborRatesSavingId, setLaborRatesSavingId] = useState<string | null>(null);
  const [laborRatesMessage, setLaborRatesMessage] = useState<string | null>(null);
  const [expandedLaborRateId, setExpandedLaborRateId] = useState<string | null>(null);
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

  useEffect(() => {
    if (!user || authLoading) return;

    let cancelled = false;

    async function loadLaborRates() {
      setLaborRatesLoading(true);

      try {
        const res = await fetch("/api/quotes/labor-rates", {
          credentials: "include",
        });
        const data = await res.json();

        if (!cancelled) {
          setLaborRates((data.labor_rates ?? []).map(laborRateToForm));
        }
      } catch {
        if (!cancelled) setLaborRatesMessage("Unable to load labor rates.");
      } finally {
        if (!cancelled) setLaborRatesLoading(false);
      }
    }

    loadLaborRates();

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

  function updateLaborRateForm(index: number, patch: Partial<LaborRateForm>) {
    setLaborRates((current) => current.map((rate, rateIndex) => (
      rateIndex === index ? { ...rate, ...patch } : rate
    )));
  }

  function addLaborRate() {
    setActiveTab("labor-rates");
    setExpandedLaborRateId("new-0");
    setLaborRates((current) => [{ ...emptyLaborRateForm }, ...current]);
  }

  async function saveLaborRate(index: number) {
    const form = laborRates[index];
    if (!form) return;

    setLaborRatesSavingId(form.id ?? `new-${index}`);
    setLaborRatesMessage(null);

    try {
      const res = await fetch(form.id ? `/api/quotes/labor-rates/${form.id}` : "/api/quotes/labor-rates", {
        method: form.id ? "PATCH" : "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(laborRatePayload(form)),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setLaborRatesMessage(data.error ? `Could not save labor rate: ${data.error}` : "Could not save labor rate.");
        return;
      }

      setLaborRates((current) => current.map((rate, rateIndex) => (
        rateIndex === index ? laborRateToForm(data.labor_rate) : rate
      )));
      setExpandedLaborRateId(data.labor_rate.id);
      setLaborRatesMessage("Labor rate saved.");
    } catch {
      setLaborRatesMessage("Unable to reach the server.");
    } finally {
      setLaborRatesSavingId(null);
    }
  }

  async function deleteLaborRate(index: number) {
    const form = laborRates[index];
    if (!form) return;

    if (!form.id) {
      setLaborRates((current) => current.filter((_, rateIndex) => rateIndex !== index));
      setExpandedLaborRateId(null);
      return;
    }

    setLaborRatesSavingId(form.id);
    setLaborRatesMessage(null);

    try {
      const res = await fetch(`/api/quotes/labor-rates/${form.id}`, {
        method: "DELETE",
        credentials: "include",
      });

      if (!res.ok) {
        setLaborRatesMessage("Could not delete labor rate.");
        return;
      }

      setLaborRates((current) => current.filter((_, rateIndex) => rateIndex !== index));
      setExpandedLaborRateId(null);
      setLaborRatesMessage("Labor rate deleted.");
    } catch {
      setLaborRatesMessage("Unable to reach the server.");
    } finally {
      setLaborRatesSavingId(null);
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

        <div className="mb-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("integrations")}
            className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm transition ${
              activeTab === "integrations"
                ? "border-white/30 bg-white text-black"
                : "border-white/15 bg-white/10 text-white/75 hover:text-white"
            }`}
          >
            <CalendarCheck className="h-4 w-4" />
            Integrations
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("labor-rates")}
            className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm transition ${
              activeTab === "labor-rates"
                ? "border-white/30 bg-white text-black"
                : "border-white/15 bg-white/10 text-white/75 hover:text-white"
            }`}
          >
            <DollarSign className="h-4 w-4" />
            Labor Rates
          </button>
        </div>

        {activeTab === "integrations" && (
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
        )}

        {activeTab === "labor-rates" && (
          <section className="overflow-hidden rounded-2xl border border-white/15 bg-white/10">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-4 py-4 md:px-6">
              <div>
                <h2 className="text-lg font-semibold">Labor Rates</h2>
                <p className="mt-1 text-sm text-white/60">
                  Manage base rates, minimum-hour options, overtime days, time windows, and multiplier thresholds.
                </p>
              </div>
              <button
                type="button"
                onClick={addLaborRate}
                className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white px-3 py-2 text-sm font-medium text-black transition hover:bg-white/90"
              >
                <Plus className="h-4 w-4" />
                Add rate
              </button>
            </div>

            <div className="p-4 md:p-6">
              {laborRatesMessage && (
                <p className="mb-4 rounded-xl border border-white/15 bg-black/25 px-3 py-2 text-sm text-white/75">
                  {laborRatesMessage}
                </p>
              )}

              {laborRatesLoading ? (
                <div className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-black/25 px-3 py-2 text-sm text-white/65">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading labor rates
                </div>
              ) : laborRates.length === 0 ? (
                <div className="rounded-xl border border-white/15 bg-black/25 px-4 py-6 text-sm text-white/60">
                  No labor rates yet.
                </div>
              ) : (
                <div className="grid gap-4">
                  {laborRates.map((rate, index) => {
                    const rateKey = laborRateFormKey(rate, index);
                    const saving = laborRatesSavingId === rateKey;
                    const expanded = expandedLaborRateId === rateKey;

                    return (
                      <div key={rateKey} className="rounded-xl border border-white/15 bg-black/25 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <div className="text-sm font-semibold text-white">
                              {rate.name.trim() || "New labor rate"}
                            </div>
                            <div className="mt-1 text-sm text-white/60">
                              {formatBaseRate(rate.rate)}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => setExpandedLaborRateId(expanded ? null : rateKey)}
                            className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/75 transition hover:border-white/35 hover:text-white"
                          >
                            {expanded ? "Done" : "Edit"}
                          </button>
                        </div>

                        {expanded && (
                        <>
                        <div className="mt-4 grid gap-4 md:grid-cols-[minmax(0,1.2fr)_10rem]">
                          <label className="text-sm text-white/75">
                            Name
                            <input
                              value={rate.name}
                              onChange={(event) => updateLaborRateForm(index, { name: event.target.value })}
                              className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                              placeholder="Stagehand"
                            />
                          </label>

                          <label className="text-sm text-white/75">
                            Base rate
                            <input
                              value={rate.rate}
                              onChange={(event) => updateLaborRateForm(index, { rate: event.target.value })}
                              className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                              inputMode="decimal"
                              placeholder="50.00"
                            />
                          </label>
                        </div>

                        <div className="mt-4 grid gap-4 md:grid-cols-2">
                          <label className="text-sm text-white/75">
                            Minimum-hour options
                            <input
                              value={rate.possible_minimum_hours}
                              onChange={(event) => updateLaborRateForm(index, { possible_minimum_hours: event.target.value })}
                              className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                              placeholder="4, 6, 8"
                            />
                          </label>

                          <label className="text-sm text-white/75">
                            Holiday overtime dates
                            <input
                              value={rate.overtime_days}
                              onChange={(event) => updateLaborRateForm(index, { overtime_days: event.target.value })}
                              className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                              placeholder="2026-01-01, 2026-07-04"
                            />
                          </label>
                        </div>

                        <div className="mt-4 grid gap-4 md:grid-cols-4">
                          <label className="text-sm text-white/75">
                            OT after hours
                            <input
                              value={rate.overtime_after_hours}
                              onChange={(event) => updateLaborRateForm(index, { overtime_after_hours: event.target.value })}
                              className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                              inputMode="decimal"
                              placeholder="Default minimum"
                            />
                          </label>

                          <label className="text-sm text-white/75">
                            2x after hours
                            <input
                              value={rate.double_time_after_hours}
                              onChange={(event) => updateLaborRateForm(index, { double_time_after_hours: event.target.value })}
                              className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                              inputMode="decimal"
                            />
                          </label>

                          <label className="text-sm text-white/75">
                            2.5x after hours
                            <input
                              value={rate.two_point_five_time_after_hours}
                              onChange={(event) => updateLaborRateForm(index, { two_point_five_time_after_hours: event.target.value })}
                              className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                              inputMode="decimal"
                            />
                          </label>

                          <label className="text-sm text-white/75">
                            3x after hours
                            <input
                              value={rate.triple_time_after_hours}
                              onChange={(event) => updateLaborRateForm(index, { triple_time_after_hours: event.target.value })}
                              className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                              inputMode="decimal"
                            />
                          </label>
                        </div>
                        </>
                        )}

                        {expanded && (
                        <div className="mt-4 flex flex-wrap justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => deleteLaborRate(index)}
                            disabled={saving}
                            className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-black/30 px-3 py-2 text-sm text-white/70 transition hover:border-red-300/50 hover:text-red-100 disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            <Trash2 className="h-4 w-4" />
                            Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => saveLaborRate(index)}
                            disabled={saving}
                            className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white px-3 py-2 text-sm font-medium text-black transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                            Save
                          </button>
                        </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
