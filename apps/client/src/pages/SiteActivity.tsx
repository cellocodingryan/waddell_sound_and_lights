import { useEffect, useMemo, useState } from "react";
import { BarChart3, Clock, ExternalLink, MousePointerClick, UserCheck, UsersRound } from "lucide-react";
import { Navigate } from "react-router-dom";
import { useAuth } from "../AuthContext";

type Overview = {
  page_views: number;
  visitors: number;
  sessions: number;
  actions: number;
  known_visitors: number;
  returning_visitors: number;
  return_visits: number;
};

type QuoteFunnel = {
  started_visitors: number;
  submitted_visitors: number;
  abandoned_visitors: number;
  starts: number;
  submissions: number;
  abandons: number;
};

type AnalyticsSummary = {
  days: number;
  overview: Overview;
  quote_funnel: QuoteFunnel;
  bot_overview: { bot_events: number; bot_sources: number };
  top_bots: Array<{ user_agent: string; hits: number; last_seen_at: string }>;
  bot_reasons: Array<{ reason: string; hits: number }>;
  garbage_ips: Array<{
    probe_count: number;
    is_garbage: boolean;
    reasons: string[];
    sample_paths: string[];
    first_seen_at: string;
    last_seen_at: string;
  }>;
  top_pages: Array<{ path: string; views: number; visitors: number }>;
  top_referrers: Array<{ referrer: string; visits: number }>;
  top_actions: Array<{ event_name: string; count: number }>;
  daily_visitors: Array<{ day: string; visitors: number; page_views: number }>;
  fingerprint_journeys: Array<{
    fingerprint_id: string;
    visitors: number;
    visits: number;
    page_views: number;
    actions: number;
    first_seen_at: string;
    last_seen_at: string;
    quote_started: boolean;
    quote_submitted: boolean;
    quote_abandoned: boolean;
    paths: string[];
    user_emails: string[] | null;
    traits: {
      user_agent?: string;
      vendor?: string;
      language?: string;
      platform?: string;
      timezone?: string;
      screen?: string;
      viewport?: string;
      device_pixel_ratio?: number;
      touch_points?: number;
      plugins?: string;
      canvas_hash?: string;
      webgl_vendor?: string;
      webgl_renderer?: string;
    } | null;
  }>;
  visitor_journeys: Array<{
    visitor_id: string;
    fingerprint_id: string | null;
    visits: number;
    page_views: number;
    actions: number;
    first_seen_at: string;
    last_seen_at: string;
    quote_started: boolean;
    quote_submitted: boolean;
    quote_abandoned: boolean;
    paths: string[];
    user_email: string | null;
    user_first_name: string | null;
    user_last_name: string | null;
  }>;
  recent_events: Array<{
    id: string;
    visitor_id: string;
    session_id: string | null;
    event_name: string;
    path: string;
    title: string | null;
    element_text: string | null;
    element_selector: string | null;
    metadata: Record<string, string> | null;
    occurred_at: string;
    landing_path: string | null;
    first_referrer: string | null;
    user_agent: string | null;
    user_email: string | null;
    user_first_name: string | null;
    user_last_name: string | null;
  }>;
};

const emptySummary: AnalyticsSummary = {
  days: 30,
  overview: {
    page_views: 0,
    visitors: 0,
    sessions: 0,
    actions: 0,
    known_visitors: 0,
    returning_visitors: 0,
    return_visits: 0,
  },
  quote_funnel: {
    started_visitors: 0,
    submitted_visitors: 0,
    abandoned_visitors: 0,
    starts: 0,
    submissions: 0,
    abandons: 0,
  },
  bot_overview: { bot_events: 0, bot_sources: 0 },
  top_bots: [],
  bot_reasons: [],
  garbage_ips: [],
  top_pages: [],
  top_referrers: [],
  top_actions: [],
  daily_visitors: [],
  fingerprint_journeys: [],
  visitor_journeys: [],
  recent_events: [],
};

function formatEventName(value: string) {
  return value.replace(/_/g, " ");
}

function formatReason(value: string) {
  return value.replace(/_/g, " ");
}

function shortVisitor(id: string) {
  return id.slice(0, 8);
}

function visitorLabel(event: AnalyticsSummary["recent_events"][number]) {
  const name = [event.user_first_name, event.user_last_name].filter(Boolean).join(" ");
  return event.user_email || name || shortVisitor(event.visitor_id);
}

function journeyVisitorLabel(visitor: AnalyticsSummary["visitor_journeys"][number]) {
  const name = [visitor.user_first_name, visitor.user_last_name].filter(Boolean).join(" ");
  return visitor.user_email || name || shortVisitor(visitor.visitor_id);
}

function isKnownEvent(event: AnalyticsSummary["recent_events"][number]) {
  return Boolean(event.user_email || event.user_first_name || event.user_last_name);
}

function isKnownVisitor(visitor: AnalyticsSummary["visitor_journeys"][number]) {
  return Boolean(visitor.user_email || visitor.user_first_name || visitor.user_last_name);
}

function isKnownFingerprint(fingerprint: AnalyticsSummary["fingerprint_journeys"][number]) {
  return Boolean(fingerprint.user_emails?.length);
}

function LoggedInBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300/30 bg-emerald-300/10 px-2 py-0.5 text-[11px] font-medium text-emerald-100">
      <UserCheck className="h-3 w-3" aria-hidden />
      Logged-in user
    </span>
  );
}

function quoteStatus(record: { quote_started: boolean; quote_submitted: boolean; quote_abandoned: boolean }) {
  if (record.quote_submitted) return "Submitted";
  if (record.quote_abandoned) return "Left unfinished";
  if (record.quote_started) return "Started";
  return "-";
}

function browserLabel(userAgent: string | null) {
  if (!userAgent) return "Unknown browser";
  if (userAgent.includes("Firefox")) return "Firefox";
  if (userAgent.includes("Edg/")) return "Edge";
  if (userAgent.includes("Chrome")) return "Chrome";
  if (userAgent.includes("Safari")) return "Safari";
  return "Browser";
}

function relativeTime(dateString: string) {
  const diffMs = Date.now() - new Date(dateString).getTime();
  const minutes = Math.max(0, Math.round(diffMs / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return `${days}d ago`;
}

export default function SiteActivity() {
  const { user, loading } = useAuth();
  const [days, setDays] = useState(30);
  const [summary, setSummary] = useState<AnalyticsSummary>(emptySummary);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;

    const controller = new AbortController();
    setIsLoading(true);
    setError(null);

    fetch(`/api/analytics/summary?days=${days}`, {
      credentials: "include",
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) throw new Error("Unable to load analytics.");
        return res.json();
      })
      .then((data) => setSummary(data))
      .catch((err) => {
        if (err.name !== "AbortError") setError(err.message || "Unable to load analytics.");
      })
      .finally(() => setIsLoading(false));

    return () => controller.abort();
  }, [days, user]);

  const maxDailyViews = useMemo(
    () => Math.max(1, ...summary.daily_visitors.map((day) => day.page_views)),
    [summary.daily_visitors]
  );

  if (loading) {
    return <div className="min-h-screen px-4 py-20 text-center text-white/70">Loading...</div>;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  const stats = [
    { label: "Visitors", value: summary.overview.visitors, icon: UsersRound },
    { label: "Logged-in users", value: summary.overview.known_visitors, icon: UserCheck },
    { label: "Returning", value: summary.overview.returning_visitors, icon: UsersRound },
    { label: "Page views", value: summary.overview.page_views, icon: BarChart3 },
    { label: "Sessions", value: summary.overview.sessions, icon: Clock },
    { label: "Actions", value: summary.overview.actions, icon: MousePointerClick },
  ];

  return (
    <div className="min-h-screen bg-[#080b10] px-4 py-10 text-white md:px-8">
      <div className="mx-auto max-w-7xl space-y-8">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="text-sm font-medium uppercase tracking-[0.18em] text-cyan-300">Analytics</p>
            <h1 className="mt-2 text-3xl font-semibold md:text-4xl">Site activity</h1>
          </div>
          <div className="inline-flex w-fit rounded-lg border border-white/10 bg-white/5 p-1">
            {[7, 30, 90].map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => setDays(value)}
                className={`rounded-md px-4 py-2 text-sm font-medium transition ${
                  days === value ? "bg-white text-slate-950" : "text-white/70 hover:text-white"
                }`}
              >
                {value}d
              </button>
            ))}
          </div>
        </div>

        {error && (
          <div className="rounded-lg border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-100">
            {error}
          </div>
        )}

        <section className="grid gap-4 md:grid-cols-3 lg:grid-cols-6">
          {stats.map((stat) => {
            const Icon = stat.icon;
            return (
              <div key={stat.label} className="rounded-lg border border-white/10 bg-white/[0.04] p-5">
                <div className="flex items-center justify-between text-white/55">
                  <span className="text-sm">{stat.label}</span>
                  <Icon className="h-5 w-5" aria-hidden />
                </div>
                <p className="mt-4 text-3xl font-semibold">{isLoading ? "--" : stat.value.toLocaleString()}</p>
              </div>
            );
          })}
        </section>

        <section className="grid gap-4 md:grid-cols-3">
          <div className="rounded-lg border border-white/10 bg-white/[0.04] p-5">
            <p className="text-sm text-white/55">Quote starts</p>
            <p className="mt-3 text-3xl font-semibold">{summary.quote_funnel.started_visitors.toLocaleString()}</p>
          </div>
          <div className="rounded-lg border border-white/10 bg-white/[0.04] p-5">
            <p className="text-sm text-white/55">Quote submissions</p>
            <p className="mt-3 text-3xl font-semibold">{summary.quote_funnel.submitted_visitors.toLocaleString()}</p>
          </div>
          <div className="rounded-lg border border-white/10 bg-white/[0.04] p-5">
            <p className="text-sm text-white/55">Started but left</p>
            <p className="mt-3 text-3xl font-semibold">{summary.quote_funnel.abandoned_visitors.toLocaleString()}</p>
          </div>
        </section>

        <section className="grid gap-6 lg:grid-cols-[1fr_1fr]">
          <div className="rounded-lg border border-white/10 bg-white/[0.04] p-5">
            <div className="flex items-center justify-between gap-4">
              <h2 className="text-lg font-semibold">Bot traffic</h2>
              <div className="text-right">
                <p className="text-2xl font-semibold">{summary.bot_overview.bot_events.toLocaleString()}</p>
                <p className="text-xs text-white/45">{summary.bot_overview.bot_sources.toLocaleString()} sources</p>
              </div>
            </div>
            <div className="mt-4 divide-y divide-white/10">
              {summary.bot_reasons.map((reason) => (
                <div key={reason.reason} className="grid grid-cols-[1fr_auto] gap-4 py-3 text-sm">
                  <span className="capitalize text-white/75">{formatReason(reason.reason)}</span>
                  <span className="text-white">{reason.hits.toLocaleString()}</span>
                </div>
              ))}
              {summary.bot_reasons.length === 0 && <p className="py-3 text-sm text-white/55">No bot traffic recorded yet.</p>}
            </div>
          </div>

          <div className="rounded-lg border border-white/10 bg-white/[0.04] p-5">
            <h2 className="text-lg font-semibold">Top bot user agents</h2>
            <div className="mt-4 divide-y divide-white/10">
              {summary.top_bots.map((bot) => (
                <div key={`${bot.user_agent}-${bot.last_seen_at}`} className="grid grid-cols-[1fr_auto] gap-4 py-3 text-sm">
                  <span className="truncate text-white/75" title={bot.user_agent}>{bot.user_agent}</span>
                  <span className="text-white">{bot.hits.toLocaleString()}</span>
                </div>
              ))}
              {summary.top_bots.length === 0 && <p className="py-3 text-sm text-white/55">No bot user agents yet.</p>}
            </div>
          </div>
        </section>

        <section className="rounded-lg border border-white/10 bg-white/[0.04] p-5">
          <h2 className="text-lg font-semibold">Garbage IPs</h2>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[780px] text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-white/45">
                <tr>
                  <th className="py-3 pr-4 font-medium">Status</th>
                  <th className="py-3 pr-4 font-medium">Probes</th>
                  <th className="py-3 pr-4 font-medium">Reason</th>
                  <th className="py-3 pr-4 font-medium">Last seen</th>
                  <th className="py-3 pr-4 font-medium">Bad paths</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {summary.garbage_ips.map((ip) => (
                  <tr key={`${ip.last_seen_at}-${ip.probe_count}`} className="text-white/72">
                    <td className="py-3 pr-4">{ip.is_garbage ? "Garbage" : "Watching"}</td>
                    <td className="py-3 pr-4">{ip.probe_count.toLocaleString()}</td>
                    <td className="py-3 pr-4 capitalize">{ip.reasons.map(formatReason).join(", ")}</td>
                    <td className="py-3 pr-4 whitespace-nowrap">{relativeTime(ip.last_seen_at)}</td>
                    <td className="py-3 pr-4">
                      <span className="line-clamp-2">{ip.sample_paths.join(" -> ")}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {summary.garbage_ips.length === 0 && <p className="py-6 text-sm text-white/55">No unknown-path probes recorded yet.</p>}
          </div>
        </section>

        <section className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
          <div className="rounded-lg border border-white/10 bg-white/[0.04] p-5">
            <h2 className="text-lg font-semibold">Traffic by day</h2>
            <div className="mt-5 flex h-56 items-end gap-2">
              {summary.daily_visitors.length === 0 ? (
                <p className="self-center text-sm text-white/55">No traffic recorded yet.</p>
              ) : (
                summary.daily_visitors.map((day) => (
                  <div key={day.day} className="flex min-w-0 flex-1 flex-col items-center gap-2">
                    <div
                      className="w-full rounded-t bg-cyan-300"
                      style={{ height: `${Math.max(4, (day.page_views / maxDailyViews) * 200)}px` }}
                      title={`${day.page_views} page views, ${day.visitors} visitors`}
                    />
                    <span className="w-full truncate text-center text-[11px] text-white/45">
                      {new Date(day.day).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="rounded-lg border border-white/10 bg-white/[0.04] p-5">
            <h2 className="text-lg font-semibold">Actions</h2>
            <div className="mt-4 space-y-3">
              {summary.top_actions.length === 0 ? (
                <p className="text-sm text-white/55">No clicks or form submits recorded yet.</p>
              ) : (
                summary.top_actions.map((action) => (
                  <div key={action.event_name} className="flex items-center justify-between gap-4 text-sm">
                    <span className="capitalize text-white/75">{formatEventName(action.event_name)}</span>
                    <span className="font-semibold">{action.count.toLocaleString()}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </section>

        <section className="grid gap-6 lg:grid-cols-2">
          <div className="rounded-lg border border-white/10 bg-white/[0.04] p-5">
            <h2 className="text-lg font-semibold">Top pages</h2>
            <div className="mt-4 divide-y divide-white/10">
              {summary.top_pages.map((page) => (
                <div key={page.path} className="grid grid-cols-[1fr_auto] gap-4 py-3 text-sm">
                  <span className="truncate text-white/75">{page.path}</span>
                  <span className="text-white">{page.views.toLocaleString()} views</span>
                </div>
              ))}
              {summary.top_pages.length === 0 && <p className="py-3 text-sm text-white/55">No page views yet.</p>}
            </div>
          </div>

          <div className="rounded-lg border border-white/10 bg-white/[0.04] p-5">
            <h2 className="text-lg font-semibold">Referrers</h2>
            <div className="mt-4 divide-y divide-white/10">
              {summary.top_referrers.map((referrer) => (
                <div key={referrer.referrer} className="grid grid-cols-[1fr_auto] gap-4 py-3 text-sm">
                  <span className="truncate text-white/75">{referrer.referrer}</span>
                  <span className="text-white">{referrer.visits.toLocaleString()}</span>
                </div>
              ))}
              {summary.top_referrers.length === 0 && <p className="py-3 text-sm text-white/55">No referrers yet.</p>}
            </div>
          </div>
        </section>

        <section className="rounded-lg border border-white/10 bg-white/[0.04] p-5">
          <h2 className="text-lg font-semibold">Fingerprinted users</h2>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[980px] text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-white/45">
                <tr>
                  <th className="py-3 pr-4 font-medium">Fingerprint</th>
                  <th className="py-3 pr-4 font-medium">User type</th>
                  <th className="py-3 pr-4 font-medium">Visits</th>
                  <th className="py-3 pr-4 font-medium">Pages</th>
                  <th className="py-3 pr-4 font-medium">Quote</th>
                  <th className="py-3 pr-4 font-medium">Device</th>
                  <th className="py-3 pr-4 font-medium">Last seen</th>
                  <th className="py-3 pr-4 font-medium">Path</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {summary.fingerprint_journeys.map((fingerprint) => {
                  const isKnown = isKnownFingerprint(fingerprint);
                  return (
                  <tr
                    key={fingerprint.fingerprint_id}
                    className={isKnown ? "bg-emerald-300/[0.06] text-emerald-50" : "text-white/72"}
                  >
                    <td className="py-3 pr-4 font-mono text-xs">{shortVisitor(fingerprint.fingerprint_id)}</td>
                    <td className="py-3 pr-4">
                      <div className="flex flex-wrap items-center gap-2">
                        {isKnown ? <LoggedInBadge /> : <span className="text-white/45">Anonymous visitor</span>}
                        <span>{fingerprint.user_emails?.join(", ") || ""}</span>
                      </div>
                    </td>
                    <td className="py-3 pr-4">{fingerprint.visits.toLocaleString()}</td>
                    <td className="py-3 pr-4">{fingerprint.page_views.toLocaleString()}</td>
                    <td className="py-3 pr-4">{quoteStatus(fingerprint)}</td>
                    <td className="py-3 pr-4">
                      <span className="line-clamp-2">
                        {[
                          fingerprint.traits?.platform,
                          fingerprint.traits?.timezone,
                          fingerprint.traits?.screen,
                          fingerprint.traits?.viewport,
                          fingerprint.traits?.webgl_renderer,
                        ]
                          .filter(Boolean)
                          .join(" / ") || "-"}
                      </span>
                    </td>
                    <td className="py-3 pr-4 whitespace-nowrap">{relativeTime(fingerprint.last_seen_at)}</td>
                    <td className="py-3 pr-4">
                      <span className="line-clamp-2">{fingerprint.paths.join(" -> ") || "-"}</span>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
            {summary.fingerprint_journeys.length === 0 && <p className="py-6 text-sm text-white/55">No fingerprints recorded yet.</p>}
          </div>
        </section>

        <section className="rounded-lg border border-white/10 bg-white/[0.04] p-5">
          <h2 className="text-lg font-semibold">Visitor journeys</h2>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[1040px] text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-white/45">
                <tr>
                  <th className="py-3 pr-4 font-medium">Visitor</th>
                  <th className="py-3 pr-4 font-medium">User type</th>
                  <th className="py-3 pr-4 font-medium">Fingerprint</th>
                  <th className="py-3 pr-4 font-medium">Visits</th>
                  <th className="py-3 pr-4 font-medium">Pages</th>
                  <th className="py-3 pr-4 font-medium">Quote</th>
                  <th className="py-3 pr-4 font-medium">Last seen</th>
                  <th className="py-3 pr-4 font-medium">Path</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {summary.visitor_journeys.map((visitor) => {
                  const isKnown = isKnownVisitor(visitor);
                  return (
                  <tr
                    key={visitor.visitor_id}
                    className={isKnown ? "bg-emerald-300/[0.06] text-emerald-50" : "text-white/72"}
                  >
                    <td className="py-3 pr-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <span>{journeyVisitorLabel(visitor)}</span>
                      </div>
                    </td>
                    <td className="py-3 pr-4">
                      {isKnown ? <LoggedInBadge /> : <span className="text-white/45">Anonymous visitor</span>}
                    </td>
                    <td className="py-3 pr-4 font-mono text-xs">
                      {visitor.fingerprint_id ? shortVisitor(visitor.fingerprint_id) : "-"}
                    </td>
                    <td className="py-3 pr-4">{visitor.visits.toLocaleString()}</td>
                    <td className="py-3 pr-4">{visitor.page_views.toLocaleString()}</td>
                    <td className="py-3 pr-4">
                      {quoteStatus(visitor)}
                    </td>
                    <td className="py-3 pr-4 whitespace-nowrap">{relativeTime(visitor.last_seen_at)}</td>
                    <td className="py-3 pr-4">
                      <span className="line-clamp-2">{visitor.paths.join(" -> ") || "-"}</span>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
            {summary.visitor_journeys.length === 0 && <p className="py-6 text-sm text-white/55">No visitor journeys yet.</p>}
          </div>
        </section>

        <section className="rounded-lg border border-white/10 bg-white/[0.04] p-5">
          <h2 className="text-lg font-semibold">Recent activity</h2>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[840px] text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-white/45">
                <tr>
                  <th className="py-3 pr-4 font-medium">When</th>
                  <th className="py-3 pr-4 font-medium">Visitor</th>
                  <th className="py-3 pr-4 font-medium">User type</th>
                  <th className="py-3 pr-4 font-medium">Event</th>
                  <th className="py-3 pr-4 font-medium">Page</th>
                  <th className="py-3 pr-4 font-medium">Detail</th>
                  <th className="py-3 pr-4 font-medium">Browser</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {summary.recent_events.map((event) => {
                  const isKnown = isKnownEvent(event);
                  return (
                  <tr
                    key={event.id}
                    className={isKnown ? "bg-emerald-300/[0.06] text-emerald-50" : "text-white/72"}
                  >
                    <td className="py-3 pr-4 whitespace-nowrap">{relativeTime(event.occurred_at)}</td>
                    <td className="py-3 pr-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <span>{visitorLabel(event)}</span>
                      </div>
                    </td>
                    <td className="py-3 pr-4">
                      {isKnown ? <LoggedInBadge /> : <span className="text-white/45">Anonymous visitor</span>}
                    </td>
                    <td className="py-3 pr-4 capitalize">{formatEventName(event.event_name)}</td>
                    <td className="py-3 pr-4">
                      <span className="line-clamp-1">{event.path}</span>
                    </td>
                    <td className="py-3 pr-4">
                      {event.metadata?.href ? (
                        <span className="inline-flex items-center gap-1">
                          {event.element_text || "Link"}
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                        </span>
                      ) : (
                        event.element_text || event.element_selector || "-"
                      )}
                    </td>
                    <td className="py-3 pr-4">{browserLabel(event.user_agent)}</td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
            {summary.recent_events.length === 0 && <p className="py-6 text-sm text-white/55">No activity yet.</p>}
          </div>
        </section>
      </div>
    </div>
  );
}
