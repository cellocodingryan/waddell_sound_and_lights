import { Link, useParams } from "react-router-dom";
import { ArrowRight, CheckCircle2, MapPin } from "lucide-react";
import SEO from "../components/SEO";
import StructuredData from "../components/StructuredData";
import NotFound from "./404";
import { getServiceBySlug } from "../data/services";

const SITE_URL = "https://waddellsoundandlights.com";

export default function ServicePage() {
  const { slug } = useParams();
  const service = getServiceBySlug(slug);

  if (!service) {
    return <NotFound />;
  }

  const path = `/services/${service.slug}`;

  return (
    <div className="min-h-screen bg-black text-white">
      <SEO
        title={`${service.seoTitle} | Waddell Sound & Lights`}
        description={service.description}
        path={path}
      />
      <StructuredData
        id={`service-${service.slug}`}
        data={{
          "@context": "https://schema.org",
          "@type": "Service",
          name: service.name,
          serviceType: service.name,
          description: service.description,
          areaServed: service.areas,
          provider: {
            "@type": "ProfessionalService",
            name: "Waddell Sound & Lights",
            url: SITE_URL,
            telephone: "+1-301-337-8307",
            email: "hello@waddellsoundandlights.com",
          },
          url: `${SITE_URL}${path}`,
        }}
      />
      <StructuredData
        id={`faq-${service.slug}`}
        data={{
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: service.faqs.map((faq) => ({
            "@type": "Question",
            name: faq.question,
            acceptedAnswer: {
              "@type": "Answer",
              text: faq.answer,
            },
          })),
        }}
      />

      <header className="sticky top-0 z-40 border-b border-white/10 bg-black/30 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 md:px-6">
          <Link to="/" className="text-sm text-gray-200 hover:text-white">← Home</Link>
          <h1 className="text-lg font-semibold">{service.name}</h1>
          <div className="w-16" />
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 md:px-6">
        <section className="rounded-3xl border border-white/15 bg-white/10 p-6 backdrop-blur-xl">
          <div className="max-w-3xl">
            <p className="text-sm uppercase tracking-[0.2em] text-white/60">Service</p>
            <h2 className="mt-2 text-3xl font-semibold sm:text-4xl">{service.seoTitle}</h2>
            <p className="mt-4 text-white/80">{service.intro}</p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link
                to="/request-quote"
                className="inline-flex items-center gap-2 rounded-2xl border border-white/15 bg-white/10 px-4 py-2 text-sm font-medium text-white hover:bg-white/20"
              >
                Request a quote <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                to="/contact"
                className="inline-flex items-center gap-2 rounded-2xl border border-white/15 bg-black/50 px-4 py-2 text-sm font-medium text-white hover:bg-black/60"
              >
                Ask a question
              </Link>
            </div>
          </div>
        </section>

        <section className="mt-6 grid gap-6 lg:grid-cols-3">
          <Card title="Best fit for">
            {service.idealFor.map((item) => (
              <li key={item} className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{item}</span>
              </li>
            ))}
          </Card>

          <Card title="What is included">
            {service.deliverables.map((item) => (
              <li key={item} className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{item}</span>
              </li>
            ))}
          </Card>

          <Card title="Service area">
            {service.areas.map((item) => (
              <li key={item} className="flex items-start gap-2">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{item}</span>
              </li>
            ))}
          </Card>
        </section>

        <section className="mt-6 rounded-3xl border border-white/15 bg-white/10 p-5 backdrop-blur-xl">
          <h3 className="text-xl font-semibold">Frequently asked questions</h3>
          <div className="mt-4 space-y-3">
            {service.faqs.map((faq) => (
              <details
                key={faq.question}
                className="rounded-2xl border border-white/10 bg-black/30 p-4"
              >
                <summary className="cursor-pointer list-none font-medium text-white">
                  {faq.question}
                </summary>
                <p className="mt-3 text-sm text-white/80">{faq.answer}</p>
              </details>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-3xl border border-white/15 bg-white/10 p-5 backdrop-blur-xl">
      <h3 className="text-lg font-semibold">{title}</h3>
      <ul className="mt-4 space-y-2 text-sm text-white/80">{children}</ul>
    </section>
  );
}
