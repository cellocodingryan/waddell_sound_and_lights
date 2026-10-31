import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowRight, Camera, CheckCircle2, MapPin } from "lucide-react";
import SEO from "../components/SEO";
import StructuredData from "../components/StructuredData";
import { SITE_URL } from "../config/site";

type EventPageMedia = {
  id: string;
  original_filename: string;
  mime_type: string;
  taken_at: string | null;
  uploaded_at: string;
  view_url: string;
};

type PublishedEventPage = {
  id: string;
  slug: string;
  title: string;
  event_type: string | null;
  city: string;
  state: string | null;
  venue_name: string | null;
  services_provided: string[];
  equipment_used: string | null;
  summary: string | null;
  quote_cta: string;
  media: EventPageMedia[];
};

function locationLabel(page: PublishedEventPage) {
  return [page.venue_name, [page.city, page.state].filter(Boolean).join(", ")].filter(Boolean).join(" in ");
}

export default function EventPage() {
  const { slug } = useParams();
  const [page, setPage] = useState<PublishedEventPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!slug) return;
    let cancelled = false;

    async function loadEventPage() {
      setLoading(true);
      setError(null);

      try {
        const res = await fetch(`/api/event-pages/${slug}`);
        if (res.status === 404) {
          setError("Event page not found.");
          return;
        }
        if (!res.ok) {
          setError("Could not load this event page.");
          return;
        }
        const data = await res.json();
        if (!cancelled) setPage(data.event_page ?? null);
      } catch {
        if (!cancelled) setError("Unable to reach the server.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadEventPage();

    return () => {
      cancelled = true;
    };
  }, [slug]);

  const description = useMemo(() => {
    if (!page) return "Event production by Waddell Sound & Lights.";
    const place = [page.city, page.state].filter(Boolean).join(", ");
    return page.summary || `${page.event_type ? `${page.event_type} production` : "Event production"}${place ? ` in ${place}` : ""} by Waddell Sound & Lights.`;
  }, [page]);

  if (loading) {
    return <div className="min-h-screen bg-black px-4 pt-8 text-center text-white/70">Loading event page...</div>;
  }

  if (error || !page) {
    return (
      <div className="min-h-screen bg-black px-4 pt-8 text-center text-white">
        <h1 className="text-2xl font-semibold">{error || "Event page not found."}</h1>
        <Link to="/pastwork" className="mt-4 inline-flex items-center gap-2 text-white/70 hover:text-white">
          View past work <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    );
  }

  const heroMedia = page.media[0];
  const pagePath = `/events/${page.slug}`;
  const placeLabel = [page.city, page.state].filter(Boolean).join(", ");
  const fullLocationLabel = locationLabel(page);
  const detailCount = Number(Boolean(page.event_type)) + Number(Boolean(fullLocationLabel));
  const servicesClass = detailCount >= 2 ? "md:col-span-2" : detailCount === 1 ? "md:col-span-3" : "md:col-span-4";
  const productionDetails = page.equipment_used || page.summary;

  return (
    <div className="min-h-screen bg-neutral-950 text-white">
      <SEO title={`${page.title} | Waddell Sound & Lights`} description={description} path={pagePath} />
      <StructuredData
        id={`event-page-${page.slug}`}
        data={{
          "@context": "https://schema.org",
          "@type": "Service",
          name: page.title,
          serviceType: page.services_provided.join(", "),
          areaServed: placeLabel || undefined,
          provider: {
            "@type": "LocalBusiness",
            name: "Waddell Sound & Lights",
            url: SITE_URL,
          },
        }}
      />

      <header className="relative min-h-[82vh] overflow-hidden">
        {heroMedia?.mime_type.startsWith("video/") ? (
          <video src={heroMedia.view_url} autoPlay muted loop playsInline className="absolute inset-0 h-full w-full object-cover" />
        ) : heroMedia ? (
          <img src={heroMedia.view_url} alt={`${page.title} event production`} className="absolute inset-0 h-full w-full object-cover" />
        ) : (
          <div className="absolute inset-0 bg-neutral-900" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-neutral-950 via-black/45 to-black/30" />
        <div className="relative mx-auto flex min-h-[82vh] max-w-7xl flex-col justify-end px-4 pb-12 pt-8 md:px-6">
          <div className="mb-4 flex flex-wrap gap-2 text-sm text-white/85">
            {placeLabel && (
              <span className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-black/45 px-3 py-1 backdrop-blur">
                <MapPin className="h-4 w-4" />
                {placeLabel}
              </span>
            )}
            {page.event_type && (
              <span className="rounded-full border border-white/25 bg-black/45 px-3 py-1 backdrop-blur">{page.event_type}</span>
            )}
          </div>
          <h1 className="max-w-4xl text-4xl font-semibold leading-tight sm:text-5xl md:text-6xl">{page.title}</h1>
          <p className="mt-5 max-w-2xl text-lg leading-8 text-white/88">{description}</p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link to="/request-quote" className="inline-flex items-center justify-center gap-2 rounded-lg bg-white px-5 py-3 text-sm font-semibold text-black transition hover:bg-white/90">
              {page.quote_cta} <ArrowRight className="h-4 w-4" />
            </Link>
            <Link to="/pastwork" className="inline-flex items-center justify-center gap-2 rounded-lg border border-white/25 bg-black/35 px-5 py-3 text-sm font-semibold text-white transition hover:border-white/50">
              More past work
            </Link>
          </div>
        </div>
      </header>

      <main>
        <section className="border-y border-white/10 bg-black py-8">
          <div className="mx-auto grid max-w-7xl gap-4 px-4 md:grid-cols-4 md:px-6">
            {page.event_type && (
              <div>
                <div className="text-xs uppercase tracking-wider text-white/45">Event type</div>
                <div className="mt-2 text-lg font-semibold">{page.event_type}</div>
              </div>
            )}
            {fullLocationLabel && (
              <div>
                <div className="text-xs uppercase tracking-wider text-white/45">Location</div>
                <div className="mt-2 text-lg font-semibold">{fullLocationLabel}</div>
              </div>
            )}
            <div className={servicesClass}>
              <div className="text-xs uppercase tracking-wider text-white/45">Services</div>
              <div className="mt-2 flex flex-wrap gap-2">
                {page.services_provided.map((service) => (
                  <span key={service} className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-sm">
                    <CheckCircle2 className="h-4 w-4" />
                    {service}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-7xl px-4 py-12 md:px-6">
          <div className="grid gap-8 lg:grid-cols-[0.9fr_1.1fr]">
            <div>
              {productionDetails && (
                <>
                  <h2 className="text-2xl font-semibold">Production Details</h2>
                  <p className="mt-4 leading-8 text-white/72">{productionDetails}</p>
                </>
              )}
              <Link to="/request-quote" className="mt-6 inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2.5 text-sm font-semibold text-black transition hover:bg-white/90">
                Request a quote <ArrowRight className="h-4 w-4" />
              </Link>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {page.media.slice(0, 10).map((media, index) => (
                <figure key={media.id} className={index === 0 ? "sm:col-span-2" : ""}>
                  {media.mime_type.startsWith("video/") ? (
                    <video src={media.view_url} controls preload="metadata" className="aspect-video w-full rounded-lg object-cover" />
                  ) : (
                    <img src={media.view_url} alt={`${page.title} photo ${index + 1}`} className="aspect-video w-full rounded-lg object-cover" loading={index === 0 ? "eager" : "lazy"} />
                  )}
                </figure>
              ))}
              {page.media.length === 0 && (
                <div className="grid min-h-64 place-items-center rounded-lg border border-dashed border-white/20 bg-white/5 text-white/50 sm:col-span-2">
                  <Camera className="h-10 w-10" />
                </div>
              )}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
