import { useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { ArrowUpRight, X, Search, SlidersHorizontal } from "lucide-react";
import { WORK_ITEMS, TAGS, ROLES } from "../data/past_work";

export default function WorkPage() {
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState<(typeof TAGS)[number]["key"]>("all");
  const [year, setYear] = useState<number | "all">("all");
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);

  const years = useMemo(() => {
    const ys = Array.from(new Set(WORK_ITEMS.map((w) => w.year))).sort((a, b) => b - a);
    return ys;
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return WORK_ITEMS.filter((w) => {
      const matchesQ = !q || w.title.toLowerCase().includes(q) || w.location?.toLowerCase().includes(q);
      const matchesTag = tag === "all" || w.tags.includes(tag);
      const matchesYear = year === "all" || w.year === year;
      return matchesQ && matchesTag && matchesYear;
    });
  }, [query, tag, year]);

  const activeWork = lightboxIdx === null ? null : filtered[lightboxIdx];

  return (
    <div className="min-h-screen bg-black text-white">
      <header className="sticky top-0 z-40 border-b border-white/10 bg-black/30 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 md:px-6">
          <a href="/" className="text-sm text-gray-200 hover:text-white">← Home</a>
          <h1 className="text-lg font-semibold">Past Work</h1>
          <div className="w-16" />
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 md:px-6">
        <section className="rounded-3xl border border-white/15 bg-white/10 p-4 backdrop-blur-xl">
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
                  key={`${w.title}-${idx}`}
                  layout
                  className="group overflow-hidden rounded-2xl border border-white/10 bg-white/5 p-1 backdrop-blur transition hover:border-white/30 hover:bg-white/10"
                >
                  <button
                    onClick={() => setLightboxIdx(idx)}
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
                </motion.figure>
              ))}
            </div>
          )}
        </section>
      </main>

      <AnimatePresence>
        {activeWork && (
          <motion.div
            className="fixed inset-0 z-50 grid place-items-center bg-black/80 p-4"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setLightboxIdx(null)}
          >
            <div
              className="relative max-h-[90vh] w-full max-w-5xl overflow-y-auto rounded-2xl border border-white/15 bg-neutral-950 shadow-2xl"
              onClick={(event) => event.stopPropagation()}
            >
              <button
                onClick={() => setLightboxIdx(null)}
                className="absolute right-3 top-3 z-10 rounded-lg border border-white/20 bg-black/70 p-2 text-white backdrop-blur transition hover:bg-black"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
              <img
                src={activeWork.img}
                alt={`${activeWork.title}${activeWork.location ? ` in ${activeWork.location}` : ""} event production photo`}
                className="h-72 w-full object-cover sm:h-96"
              />
              <div className="p-5 md:p-6">
                <div className="flex flex-wrap items-center gap-2 text-xs text-white/65">
                  <span className="rounded-full border border-white/15 bg-white/10 px-2.5 py-1">{activeWork.year}</span>
                  {activeWork.location && (
                    <span className="rounded-full border border-white/15 bg-white/10 px-2.5 py-1">{activeWork.location}</span>
                  )}
                  <span className="rounded-full border border-white/15 bg-white/10 px-2.5 py-1">
                    {ROLES[activeWork.role || "Setup"].label}
                  </span>
                </div>
                <h2 className="mt-4 text-2xl font-semibold sm:text-3xl">{activeWork.title}</h2>
                <section className="mt-5 rounded-lg border border-white/10 bg-white/10 p-4">
                  <h3 className="text-lg font-semibold">What I did</h3>
                  <p className="mt-2 text-base leading-7 text-white/88">
                    {activeWork.roleDescription || ROLES[activeWork.role || "Setup"].description}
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
