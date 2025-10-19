import { useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, Search, SlidersHorizontal } from "lucide-react";

// Image assets: place files under ./assets/photos/
// Example filenames shown below; adjust to your actual set
export type WorkItem = {
  title: string;
  img: string;
  tags: ("wedding" | "corporate" | "concert" | "festival" | "theater")[];
  year: number;
  location?: string;
};

const WORK_ITEMS: WorkItem[] = [
  { title: "Nationals Park Pre‑game", img: "./assets/photos/work1.jpg", tags: ["concert", "festival"], year: 2025, location: "Washington, DC" },
  { title: "University Concert", img: "./assets/photos/work2.jpg", tags: ["concert"], year: 2024, location: "College Park, MD" },
  { title: "Corporate Keynote", img: "./assets/photos/work3.jpg", tags: ["corporate"], year: 2025, location: "Tysons, VA" },
  { title: "Outdoor Festival", img: "./assets/photos/work4.jpg", tags: ["festival"], year: 2024, location: "Gaithersburg, MD" },
  { title: "Wedding Reception", img: "./assets/photos/work5.jpg", tags: ["wedding"], year: 2025, location: "Frederick, MD" },
  { title: "Theater Showcase", img: "./assets/photos/work6.jpg", tags: ["theater"], year: 2023, location: "Baltimore, MD" },
  // Duplicate entries as placeholders so the grid looks full; replace with real gigs
  { title: "Corporate Summit", img: "./assets/photos/work3.jpg", tags: ["corporate"], year: 2023 },
  { title: "Campus Spring Fest", img: "./assets/photos/work2.jpg", tags: ["concert", "festival"], year: 2024 },
  { title: "Black‑Tie Wedding", img: "./assets/photos/work5.jpg", tags: ["wedding"], year: 2025 },
];

const TAGS: { key: WorkItem["tags"][number] | "all"; label: string }[] = [
  { key: "all", label: "All" },
  { key: "wedding", label: "Weddings" },
  { key: "corporate", label: "Corporate" },
  { key: "concert", label: "Concerts" },
  { key: "festival", label: "Festivals" },
  { key: "theater", label: "Theater" },
];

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
                  className="group relative overflow-hidden rounded-2xl border border-white/10 bg-white/5 p-1 backdrop-blur"
                >
                  <button
                    onClick={() => setLightboxIdx(idx)}
                    className="block w-full"
                    aria-label={`Open ${w.title}`}
                  >
                    <img src={w.img} alt={w.title} className="h-64 w-full rounded-xl object-cover transition-transform duration-300 group-hover:scale-105" />
                  </button>
                  <figcaption className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 rounded-xl bg-gradient-to-t from-black/70 to-transparent p-3 text-sm">
                    <div>
                      <div className="font-medium drop-shadow">{w.title}</div>
                      <div className="text-white/80 drop-shadow">{w.location ?? ""}</div>
                    </div>
                    <div className="rounded-full border border-white/20 bg-black/60 px-2 py-0.5 text-xs text-white/90 backdrop-blur">{w.year}</div>
                  </figcaption>
                </motion.figure>
              ))}
            </div>
          )}
        </section>
      </main>

      <AnimatePresence>
        {lightboxIdx !== null && (
          <motion.div
            className="fixed inset-0 z-50 grid place-items-center bg-black/80 p-4"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <div className="relative w-full max-w-5xl">
              <button
                onClick={() => setLightboxIdx(null)}
                className="absolute right-2 top-2 rounded-full border border-white/20 bg-black/60 p-2 text-white backdrop-blur"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
              <img
                src={filtered[lightboxIdx!].img}
                alt={filtered[lightboxIdx!].title}
                className="max-h-[80vh] w-full rounded-2xl object-contain"
              />
              <div className="mt-3 text-center text-sm text-white/90">
                {filtered[lightboxIdx!].title} {filtered[lightboxIdx!].location ? `— ${filtered[lightboxIdx!].location}` : ""}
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
