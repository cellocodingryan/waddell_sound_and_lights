import { useEffect, useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import ManagedSitePage from "../components/ManagedSitePage";
import ArticleManager from "../components/ArticleManager";
import SEO from "../components/SEO";
const legacy: Record<string, string> = {
  "concert-sound-clarity-fullness": "pa-system-size-for-events",
  "corporate-event-audio-clarity": "professional-event-production",
};
export default function LearnMorePage() {
  const { slug } = useParams();
  const [articles, setArticles] = useState<
    { id: string; path: string; title: string; description: string }[]
  >([]);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/site-content/public/pages", { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw Error();
        const data = await response.json();
        setArticles(
          (data.pages || []).filter(
            (page: { kind: string }) => page.kind === "article",
          ),
        );
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, []);
  if (slug && legacy[slug])
    return <Navigate replace to={`/learn/${legacy[slug]}`} />;
  if (slug) return <ManagedSitePage path={`/learn/${slug}`} />;
  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-10 text-white">
      <SEO
        title="Event Production Resource Center | Waddell Sound & Lights"
        description="Practical planning guides for people hiring event sound, lighting and audiovisual production."
        path="/learn"
      />
      <h1 className="text-4xl">Event production resource center</h1>
      <p className="max-w-3xl text-lg text-white/75">
        Plan your next event with clear answers about sound, lighting, power and
        production. Start with the guide that matches your question, then tell
        us about your event.
      </p>
      {error && (
        <p role="alert">
          Articles are temporarily unavailable. Please try again.
        </p>
      )}
      <div className="grid gap-5 md:grid-cols-2">
        {articles.map((article) => (
          <article
            key={article.id}
            className="rounded-2xl border border-white/20 p-6"
          >
            <h2 className="mb-3 text-2xl">
              <Link to={article.path}>{article.title}</Link>
            </h2>
            <p>{article.description}</p>
            <Link className="mt-4 inline-block underline" to={article.path}>
              Read the guide
            </Link>
          </article>
        ))}
      </div>
      <Link
        className="inline-block rounded-xl bg-white px-5 py-3 text-black"
        to="/request-quote"
      >
        Request an event quote
      </Link>
      <ArticleManager />
    </main>
  );
}
