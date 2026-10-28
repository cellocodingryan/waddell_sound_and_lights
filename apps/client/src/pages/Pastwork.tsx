import { useEffect, useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { ArrowUpRight, X, Search, SlidersHorizontal } from "lucide-react";
import { Link } from "react-router-dom";
import { WORK_ITEMS, TAGS, ROLES, type WorkItem } from "../data/past_work";

type WorkTag = WorkItem["tags"][number];
type ShowImportance = "setup_support" | "a2" | "v1" | "l1" | "l2" | "a1" | "monitor_tech_a2" | "unimportant_stagehand" | "support_role" | "standard_support" | "featured_production" | "full_waddell_production";

type EventPageListItem = {
  id: string;
  slug: string;
  title: string;
  event_type: string;
  city: string;
  state: string | null;
  venue_name: string | null;
  services_provided: string[];
  summary: string | null;
  media_upload_ids: string[];
  show_importance: ShowImportance;
  published_at: string | null;
  updated_at: string;
};

type DisplayWork =
  | (WorkItem & { kind: "static"; href?: never })
  | {
      kind: "event";
      id: string;
      title: string;
      img: string;
      tags: WorkTag[];
      year: number;
      location?: string;
      roleDescription?: string;
      href: string;
      eventType: string;
      services: string[];
      importanceRank: number;
    };
type EventDisplayWork = Extract<DisplayWork, { kind: "event" }>;
type StaticDisplayWork = Extract<DisplayWork, { kind: "static" }>;

const showImportanceRank: Record<ShowImportance, number> = {
  setup_support: 1,
  a2: 2,
  v1: 3,
  l2: 3,
  l1: 4,
  monitor_tech_a2: 5,
  a1: 6,
  unimportant_stagehand: 1,
  support_role: 2,
  standard_support: 3,
  featured_production: 4,
  full_waddell_production: 5,
};
const pastWorkImportanceThreshold = showImportanceRank.v1;

function inferEventTags(page: EventPageListItem): WorkTag[] {
  const text = `${page.event_type} ${page.services_provided.join(" ")}`.toLowerCase();
  const tags = new Set<WorkTag>();

  if (text.includes("wedding")) tags.add("wedding");
  if (text.includes("corporate") || text.includes("meeting") || text.includes("conference")) tags.add("corporate");
  if (text.includes("concert") || text.includes("live music") || text.includes("band")) tags.add("concert");
  if (text.includes("festival")) tags.add("festival");
  if (text.includes("theater") || text.includes("theatre")) tags.add("theater");

  return Array.from(tags);
}

function yearFromDate(value: string | null) {
  const year = value ? new Date(value).getFullYear() : NaN;
  return Number.isFinite(year) ? year : new Date().getFullYear();
}

function eventPageToDisplayWork(page: EventPageListItem): EventDisplayWork {
  const location = [page.venue_name, [page.city, page.state].filter(Boolean).join(", ")]
    .filter(Boolean)
    .join(" in ");
  const firstMediaId = page.media_upload_ids[0];

  return {
    kind: "event",
    id: page.id,
    title: page.title,
    img: firstMediaId ? `/api/event-pages/${page.slug}/media/${firstMediaId}/content` : "/images/site/hero.webp",
    tags: inferEventTags(page),
    year: yearFromDate(page.published_at || page.updated_at),
    location,
    roleDescription: page.summary || `${page.event_type} production${location ? ` at ${location}` : ""}.`,
    href: `/events/${page.slug}`,
    eventType: page.event_type,
    services: page.services_provided,
    importanceRank: showImportanceRank[page.show_importance ?? "setup_support"] ?? showImportanceRank.setup_support,
  };
}

export default function WorkPage() {
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState<(typeof TAGS)[number]["key"]>("all");
  const [year, setYear] = useState<number | "all">("all");
  const [lightboxWork, setLightboxWork] = useState<StaticDisplayWork | null>(null);
  const [eventPages, setEventPages] = useState<EventPageListItem[]>([]);

  useEffect(() => {
    let cancelled = false;

    async function loadEventPages() {
      try {
        const res = await fetch("/api/event-pages");
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled) setEventPages(data.event_pages ?? []);
      } catch {
        if (!cancelled) setEventPages([]);
      }
    }

    void loadEventPages();

    return () => {
      cancelled = true;
    };
  }, []);

  const workItems = useMemo<DisplayWork[]>(() => {
    const staticWork = WORK_ITEMS.map((item) => ({ ...item, kind: "static" as const }));
    const publishedWork = eventPages
      .map(eventPageToDisplayWork)
      .filter((item) => item.importanceRank >= pastWorkImportanceThreshold)
      .sort((a, b) => b.importanceRank - a.importanceRank || b.year - a.year);
    return [...publishedWork, ...staticWork];
  }, [eventPages]);

  const years = useMemo(() => {
    const ys = Array.from(new Set(workItems.map((w) => w.year))).sort((a, b) => b - a);
    return ys;
  }, [workItems]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return workItems.filter((w) => {
      const matchesQ =
        !q ||
        w.title.toLowerCase().includes(q) ||
        w.location?.toLowerCase().includes(q) ||
        ("eventType" in w && w.eventType.toLowerCase().includes(q)) ||
        ("services" in w && w.services.some((service) => service.toLowerCase().includes(q)));
      const matchesTag = tag === "all" || w.tags.includes(tag);
      const matchesYear = year === "all" || w.year === year;
      return matchesQ && matchesTag && matchesYear;
    });
  }, [query, tag, workItems, year]);

  return (
    <div className="min-h-screen bg-black text-white">
      <main className="mx-auto max-w-7xl px-4 py-6 md:px-6">
        <section className="mb-6 rounded-3xl border border-white/15 bg-white/10 p-5 backdrop-blur-xl md:p-6">
          <p className="text-sm uppercase tracking-[0.2em] text-white/55">Recent projects</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-5xl">Past work</h1>
          <p className="mt-3 max-w-3xl text-sm leading-6 text-white/80 sm:text-base">
            A look at live sound, lighting, technical setup, and production work from recent events.
          </p>
        </section>

        <section className="rounded-2xl border border-white/15 bg-white/5 p-4 backdrop-blur-xl">
          <div className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2 rounded-2xl border border-white/15 bg-black/30 px-3 py-2 backdrop-blur">
              <Search className="h-4 w-4" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search by title or location"
                className="w-56 bg-transparent text-sm text-white placeholder:text-white/60 focus:outline-none"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-2 rounded-2xl border border-white/15 bg-black/30 px-3 py-2 text-sm backdrop-blur">
                <SlidersHorizontal className="h-4 w-4" />
                <select
                  value={tag}
                  onChange={(e) => setTag(e.target.value as any)}
                  className="bg-transparent text-white focus:outline-none"
                >
                  {TAGS.map((t) => (
                    <option key={t.key} value={t.key} className="bg-black">{t.label}</option>
                  ))}
                </select>
                <span className="mx-1 text-white/40">•</span>
                <select
                  value={year}
                  onChange={(e) => setYear(e.target.value === "all" ? "all" : Number(e.target.value))}
                  className="bg-transparent text-white focus:outline-none"
                >
                  <option value="all" className="bg-black">All years</option>
                  {years.map((y) => (
                    <option key={y} value={y} className="bg-black">{y}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        </section>

        <section className="mt-6">
          {filtered.length === 0 ? (
            <div className="rounded-3xl border border-white/15 bg-white/5 p-10 text-center text-sm text-gray-300">
              No results. Try a different tag or year.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filtered.map((w, idx) => (
                <motion.figure
                  key={w.kind === "event" ? w.id : `${w.title}-${idx}`}
                  layout
                  className="group overflow-hidden rounded-2xl border border-white/10 bg-white/5 p-1 backdrop-blur transition hover:border-white/30 hover:bg-white/10"
                >
                  {w.kind === "event" ? (
                    <Link
                      to={w.href}
                      className="relative block w-full text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                      aria-label={`Open event page for ${w.title}`}
                    >
                      <img src={w.img} alt={`${w.title}${w.location ? ` in ${w.location}` : ""} event production photo`} className="h-64 w-full rounded-xl object-cover transition-transform duration-300 group-hover:scale-105" />
                      <div className="absolute inset-x-0 top-0 h-24 rounded-t-xl bg-gradient-to-b from-black/75 via-black/30 to-transparent" />
                      <div className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-lg border border-white/25 bg-black/75 px-2.5 py-1 text-xs font-medium text-white shadow-lg shadow-black/50 backdrop-blur-md">
                        View event <ArrowUpRight className="h-3.5 w-3.5" />
                      </div>
                      <figcaption className="absolute inset-x-0 bottom-0 rounded-xl bg-gradient-to-t from-black/85 via-black/55 to-transparent p-3 text-sm">
                        <div className="flex items-end justify-between gap-3">
                          <div>
                            <div className="font-medium drop-shadow">{w.title}</div>
                            <div className="text-white/80 drop-shadow">{w.location ?? ""}</div>
                          </div>
                          <div className="rounded-full border border-white/20 bg-black/70 px-2 py-0.5 text-xs text-white/90 backdrop-blur">{w.year}</div>
                        </div>
                      </figcaption>
                    </Link>
                  ) : (
                    <button
                      onClick={() => setLightboxWork(w)}
                      className="relative block w-full text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                      aria-label={`Open details for ${w.title}`}
                    >
                    <img src={w.img} alt={`${w.title}${w.location ? ` in ${w.location}` : ""} event production photo`} className="h-64 w-full rounded-xl object-cover transition-transform duration-300 group-hover:scale-105" />
                    <div className="absolute inset-x-0 top-0 h-24 rounded-t-xl bg-gradient-to-b from-black/75 via-black/30 to-transparent" />
                    <div className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-lg border border-white/25 bg-black/75 px-2.5 py-1 text-xs font-medium text-white shadow-lg shadow-black/50 backdrop-blur-md">
                      View details <ArrowUpRight className="h-3.5 w-3.5" />
                    </div>
                    <figcaption className="absolute inset-x-0 bottom-0 rounded-xl bg-gradient-to-t from-black/85 via-black/55 to-transparent p-3 text-sm">
                      <div className="flex items-end justify-between gap-3">
                        <div>
                          <div className="font-medium drop-shadow">{w.title}</div>
                          <div className="text-white/80 drop-shadow">{w.location ?? ""}</div>
                        </div>
                        <div className="rounded-full border border-white/20 bg-black/70 px-2 py-0.5 text-xs text-white/90 backdrop-blur">{w.year}</div>
                      </div>
                    </figcaption>
                    </button>
                  )}
                </motion.figure>
              ))}
            </div>
          )}
        </section>
      </main>

      <AnimatePresence>
        {lightboxWork && (
          <motion.div
            className="fixed inset-0 z-50 grid place-items-center bg-black/80 p-4"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setLightboxWork(null)}
          >
            <div
              className="relative max-h-[90vh] w-full max-w-5xl overflow-y-auto rounded-2xl border border-white/15 bg-neutral-950 shadow-2xl"
              onClick={(event) => event.stopPropagation()}
            >
              <button
                onClick={() => setLightboxWork(null)}
                className="absolute right-3 top-3 z-10 rounded-lg border border-white/20 bg-black/70 p-2 text-white backdrop-blur transition hover:bg-black"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
              <img
                src={lightboxWork.img}
                alt={`${lightboxWork.title}${lightboxWork.location ? ` in ${lightboxWork.location}` : ""} event production photo`}
                className="h-72 w-full object-cover sm:h-96"
              />
              <div className="p-5 md:p-6">
                <div className="flex flex-wrap items-center gap-2 text-xs text-white/65">
                  <span className="rounded-full border border-white/15 bg-white/10 px-2.5 py-1">{lightboxWork.year}</span>
                  {lightboxWork.location && (
                    <span className="rounded-full border border-white/15 bg-white/10 px-2.5 py-1">{lightboxWork.location}</span>
                  )}
                  <span className="rounded-full border border-white/15 bg-white/10 px-2.5 py-1">
                    {ROLES[lightboxWork.role || "Setup"].label}
                  </span>
                </div>
                <h2 className="mt-4 text-2xl font-semibold sm:text-3xl">{lightboxWork.title}</h2>
                <section className="mt-5 rounded-lg border border-white/10 bg-white/10 p-4">
                  <h3 className="text-lg font-semibold">What I did</h3>
                  <p className="mt-2 text-base leading-7 text-white/88">
                    {lightboxWork.roleDescription || ROLES[lightboxWork.role || "Setup"].description}
                  </p>
                </section>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <footer className="mx-auto max-w-7xl px-4 py-10 text-center text-sm text-gray-400 md:px-6">
        © {new Date().getFullYear()} Waddell Sound & Lights
      </footer>
    </div>
  );
}
