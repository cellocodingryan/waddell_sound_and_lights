import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import SEO from "./SEO";
export type SiteMedia = {
  id: string;
  role: "hero" | "gallery";
  alt: string;
  caption: string;
  url?: string;
};
export type SitePage = {
  id?: string;
  ai_status?: string;
  ai_prompt?: string;
  ai_error?: string;
  ai_result?: Partial<SitePage>;
  path: string;
  kind: string;
  title: string;
  description: string;
  intro: string;
  sections: { heading: string; body: string }[];
  faqs: { question: string; answer: string }[];
  testimonials: { quote: string; attribution: string }[];
  media: SiteMedia[];
  featured_event_ids: string[];
  featured_events?: { id: string; title: string; slug: string }[];
  related_paths: string[];
  is_published: boolean;
};
export default function ManagedSitePage({
  path,
  fallback,
}: {
  path: string;
  fallback?: SitePage;
}) {
  const [page, setPage] = useState<SitePage | null>(fallback || null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    setFailed(false);
    setPage(fallback || null);
    fetch(`/api/site-content/public?path=${encodeURIComponent(path)}`, {
      signal: abort.signal,
    })
      .then(async (response) => {
        if (response.status === 404) {
          setPage(null);
          setFailed(true);
          return;
        }
        if (!response.ok) throw Error();
        const data = await response.json();
        if (!data.page) throw Error();
        setPage(data.page);
      })
      .catch(() => {
        if (!abort.signal.aborted) setFailed(true);
      });
    return () => abort.abort();
  }, [path, fallback]);
  if (!page)
    return (
      <main className="mx-auto max-w-5xl p-6">
        <h1>{failed ? "Page unavailable" : "Loading…"}</h1>
        <Link to="/request-quote">Request a quote</Link>
      </main>
    );
  const hero = page.media.find((image) => image.role === "hero");
  return (
    <main className="mx-auto max-w-6xl space-y-8 px-4 py-10 text-white">
      <SEO
        title={`${page.title} | Waddell Sound & Lights`}
        description={page.description}
        path={page.path}
      />
      <section className="grid gap-8 rounded-3xl border border-white/15 bg-white/5 p-6 md:grid-cols-2">
        <div>
          <p className="text-sm uppercase tracking-widest text-white/60">
            Waddell Sound & Lights
          </p>
          <h1 className="my-4 text-4xl font-semibold">{page.title}</h1>
          <p className="whitespace-pre-wrap leading-8 text-white/80">
            {page.intro}
          </p>
          <Link
            className="mt-6 inline-block rounded-xl bg-white px-5 py-3 text-black"
            to="/request-quote"
          >
            Request a quote
          </Link>
        </div>
        {hero && (
          <figure>
            <img
              className="aspect-[4/3] w-full rounded-2xl object-cover"
              src={hero.url}
              alt={hero.alt}
            />
            {hero.caption && <figcaption>{hero.caption}</figcaption>}
          </figure>
        )}
      </section>
      <div className="grid gap-5 md:grid-cols-2">
        {page.sections.map((section, index) => (
          <section
            className="rounded-2xl border border-white/15 p-6"
            key={index}
          >
            <h2 className="mb-3 text-2xl">{section.heading}</h2>
            <p className="whitespace-pre-wrap leading-7 text-white/80">
              {section.body}
            </p>
          </section>
        ))}
      </div>
      {page.media.some((image) => image.role === "gallery") && (
        <section>
          <h2 className="mb-4 text-2xl">Production photographs</h2>
          <div className="grid gap-5 sm:grid-cols-2 md:grid-cols-3">
            {page.media
              .filter((image) => image.role === "gallery")
              .map((image) => (
                <figure key={image.id}>
                  <img
                    className="aspect-[4/3] w-full rounded-xl object-cover"
                    src={image.url}
                    alt={image.alt}
                    loading="lazy"
                  />
                  <figcaption className="mt-2 text-sm text-white/70">
                    {image.caption}
                  </figcaption>
                </figure>
              ))}
          </div>
        </section>
      )}
      {page.testimonials.map((item, index) => (
        <blockquote key={index} className="border-l-2 border-white/40 pl-5">
          <p>{item.quote}</p>
          <cite>{item.attribution}</cite>
        </blockquote>
      ))}
      {!!page.featured_events?.length && (
        <section>
          <h2 className="text-2xl">Related past events</h2>
          {page.featured_events.map((event) => (
            <Link
              className="mr-5 underline"
              key={event.id}
              to={`/events/${event.slug}`}
            >
              {event.title}
            </Link>
          ))}
        </section>
      )}
      {!!page.faqs.length && (
        <section>
          <h2 className="text-2xl">Frequently asked questions</h2>
          {page.faqs.map((faq, index) => (
            <details
              className="my-3 rounded-xl border border-white/15 p-4"
              key={index}
            >
              <summary>{faq.question}</summary>
              <p className="mt-3 whitespace-pre-wrap">{faq.answer}</p>
            </details>
          ))}
        </section>
      )}
      <nav className="flex flex-wrap gap-4">
        {page.related_paths.map((link) => (
          <Link className="underline" key={link} to={link}>
            {link.split("/").at(-1)?.replaceAll("-", " ")}
          </Link>
        ))}
        <Link className="underline" to="/pastwork">
          See past work
        </Link>
        <Link className="underline" to="/packages">
          Production packages
        </Link>
        <Link
          className="rounded-xl bg-white px-5 py-3 text-black"
          to="/request-quote"
        >
          Plan your event
        </Link>
      </nav>
    </main>
  );
}
