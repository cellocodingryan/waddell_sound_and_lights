import { Link, useParams } from "react-router-dom";
import { ArrowRight, CheckCircle2, Headphones, MessageSquareText } from "lucide-react";
import SEO from "../components/SEO";
import StructuredData from "../components/StructuredData";
import { LEARN_MORE_ARTICLES, getLearnMoreArticle } from "../data/learnMore";
import NotFound from "./404";

const SITE_URL = "https://waddellsoundandlights.com";

export default function LearnMorePage() {
  const { slug } = useParams();
  const article = getLearnMoreArticle(slug);

  if (!slug) {
    return <LearnMoreIndex />;
  }

  if (!article) {
    return <NotFound />;
  }

  const path = `/learn/${article.slug}`;

  return (
    <div className="min-h-screen bg-black text-white">
      <SEO title={`${article.seoTitle} | Waddell Sound & Lights`} description={article.description} path={path} />
      <StructuredData
        id={`learn-${article.slug}`}
        data={{
          "@context": "https://schema.org",
          "@type": "Article",
          headline: article.seoTitle,
          description: article.description,
          image: `${SITE_URL}${article.image}`,
          author: {
            "@type": "Organization",
            name: "Waddell Sound & Lights",
          },
          publisher: {
            "@type": "Organization",
            name: "Waddell Sound & Lights",
          },
          mainEntityOfPage: `${SITE_URL}${path}`,
        }}
      />

      <header className="sticky top-0 z-40 border-b border-white/10 bg-black/30 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 md:px-6">
          <Link to="/learn" className="text-sm text-gray-200 hover:text-white">← Learn</Link>
          <h1 className="text-lg font-semibold">Learn More</h1>
          <div className="w-16" />
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 md:px-6">
        <section className="grid gap-6 lg:grid-cols-[1.45fr,0.55fr]">
          <div className="rounded-lg border border-white/15 bg-white/12 p-6 backdrop-blur-xl md:p-8">
            <p className="text-sm uppercase tracking-[0.2em] text-white/60">{article.eyebrow}</p>
            <h2 className="mt-3 text-3xl font-semibold tracking-tight sm:text-5xl">{article.title}</h2>
            <p className="mt-5 text-lg leading-8 text-white/90">{article.intro}</p>
            <p className="mt-4 text-base leading-7 text-white/75">{article.audience}</p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link
                to="/request-quote"
                className="inline-flex items-center gap-2 rounded-lg border border-white/20 bg-white px-4 py-2 text-sm font-medium text-black hover:bg-white/90"
              >
                Request a quote <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                to="/contact"
                className="inline-flex items-center gap-2 rounded-lg border border-white/20 bg-white/10 px-4 py-2 text-sm font-medium text-white hover:bg-white/20"
              >
                Ask a question
              </Link>
            </div>
          </div>

          <figure className="overflow-hidden rounded-lg border border-white/15 bg-white/5 lg:self-start">
            <img src={article.image} alt={article.imageAlt} className="h-56 w-full object-cover sm:h-64 lg:h-72" />
          </figure>
        </section>

        <section className="mt-6 grid gap-6 lg:grid-cols-[0.72fr,1.28fr]">
          <aside className="rounded-lg border border-white/15 bg-white/12 p-5 backdrop-blur-xl">
            <h3 className="text-xl font-semibold">{article.comparisonTitle}</h3>
            <ul className="mt-4 space-y-3 text-base leading-7 text-white/88">
              {article.comparison.map((item) => (
                <li key={item} className="flex gap-3">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </aside>

          <div className="grid gap-4">
            {article.sections.map((section) => (
              <section key={section.title} className="rounded-lg border border-white/15 bg-white/10 p-5 md:p-6">
                <h3 className="text-xl font-semibold">{section.title}</h3>
                <p className="mt-3 text-base leading-7 text-white/88">{section.body}</p>
              </section>
            ))}
          </div>
        </section>

        <section className="mt-6 rounded-lg border border-white/15 bg-white/12 p-5 backdrop-blur-xl md:p-6">
          <h3 className="text-xl font-semibold">{article.signsTitle}</h3>
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            {article.signs.map((sign) => (
              <div key={sign} className="rounded-lg border border-white/10 bg-black/25 p-4 text-base leading-7 text-white/88">
                {sign}
              </div>
            ))}
          </div>
          <p className="mt-5 rounded-lg border border-white/15 bg-white/12 p-4 text-base leading-7 text-white/90">
            {article.takeaway}
          </p>
        </section>
      </main>
    </div>
  );
}

function LearnMoreIndex() {
  return (
    <div className="min-h-screen bg-black text-white">
      <SEO
        title="Learn About Event Sound Systems | Waddell Sound & Lights"
        description="Client education guides about professional event sound, concert audio, corporate AV clarity, and choosing the right system for your event."
        path="/learn"
      />
      <header className="sticky top-0 z-40 border-b border-white/10 bg-black/30 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 md:px-6">
          <Link to="/" className="text-sm text-gray-200 hover:text-white">← Home</Link>
          <h1 className="text-lg font-semibold">Learn More</h1>
          <div className="w-16" />
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 md:px-6">
        <section className="rounded-lg border border-white/15 bg-white/10 p-6 backdrop-blur-xl">
          <p className="text-sm uppercase tracking-[0.2em] text-white/60">Client guides</p>
          <h2 className="mt-3 text-3xl font-semibold sm:text-5xl">Choose sound that fits the moment.</h2>
          <p className="mt-4 max-w-3xl text-white/80">
            These short guides explain why professional audio is different from simply buying a speaker, and how the right system protects the experience for your guests.
          </p>
        </section>

        <section className="mt-6 grid gap-5 md:grid-cols-2">
          {LEARN_MORE_ARTICLES.map((article) => (
            <Link
              key={article.slug}
              to={`/learn/${article.slug}`}
              className="group overflow-hidden rounded-lg border border-white/15 bg-white/10 backdrop-blur-xl transition hover:bg-white/15"
            >
              <img src={article.image} alt={article.imageAlt} className="h-56 w-full object-cover transition group-hover:scale-[1.02]" />
              <div className="p-5">
                <div className="mb-3 inline-flex items-center gap-2 rounded-lg border border-white/15 bg-black/35 px-3 py-1 text-xs text-white/70">
                  {article.slug.includes("corporate") ? (
                    <MessageSquareText className="h-4 w-4" />
                  ) : (
                    <Headphones className="h-4 w-4" />
                  )}
                  {article.eyebrow}
                </div>
                <h3 className="text-xl font-semibold">{article.title}</h3>
                <p className="mt-3 text-sm leading-6 text-white/78">{article.description}</p>
                <span className="mt-5 inline-flex items-center gap-2 text-sm text-white">
                  Read guide <ArrowRight className="h-4 w-4" />
                </span>
              </div>
            </Link>
          ))}
        </section>
      </main>
    </div>
  );
}
