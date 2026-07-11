import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, MapPin } from "lucide-react";
import SEO from "../components/SEO";

type EventPageListItem = {
  id: string;
  slug: string;
  title: string;
  event_type: string;
  city: string;
  state: string | null;
  venue_name: string | null;
  services_provided: string[];
};

export default function EventPages() {
  const [pages, setPages] = useState<EventPageListItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    async function loadPages() {
      try {
        const res = await fetch("/api/event-pages");
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled) setPages(data.event_pages ?? []);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadPages();

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="min-h-screen bg-black px-4 pb-12 pt-28 text-white md:px-6">
      <SEO
        title="Event Production Work | Waddell Sound & Lights"
        description="Browse local sound, lighting, and event production work by Waddell Sound & Lights."
        path="/events"
      />

      <main className="mx-auto max-w-7xl">
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div>
            <h1 className="text-3xl font-semibold md:text-5xl">Event Production Work</h1>
            <p className="mt-3 max-w-2xl text-white/65">Local sound, lighting, and production pages from recent events.</p>
          </div>
          <Link to="/request-quote" className="inline-flex items-center justify-center gap-2 rounded-lg bg-white px-4 py-2.5 text-sm font-semibold text-black transition hover:bg-white/90">
            Request a quote <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        {loading ? (
          <div className="mt-10 text-white/60">Loading events...</div>
        ) : pages.length === 0 ? (
          <div className="mt-10 rounded-lg border border-dashed border-white/20 bg-white/5 px-4 py-10 text-center text-white/55">
            No published event pages yet.
          </div>
        ) : (
          <div className="mt-8 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {pages.map((page) => (
              <Link key={page.id} to={`/events/${page.slug}`} className="rounded-lg border border-white/10 bg-white/5 p-5 transition hover:border-white/30 hover:bg-white/10">
                <div className="text-sm text-white/55">{page.event_type}</div>
                <h2 className="mt-2 text-xl font-semibold">{page.title}</h2>
                <div className="mt-3 inline-flex items-center gap-2 text-sm text-white/60">
                  <MapPin className="h-4 w-4" />
                  {[page.venue_name, [page.city, page.state].filter(Boolean).join(", ")].filter(Boolean).join(" in ")}
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  {page.services_provided.slice(0, 3).map((service) => (
                    <span key={service} className="rounded-full border border-white/15 bg-black/30 px-2.5 py-1 text-xs text-white/70">{service}</span>
                  ))}
                </div>
              </Link>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
