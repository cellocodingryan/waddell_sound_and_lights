import { useEffect, useState } from "react";
type Generation = {
  status: string | null;
  prompt: string;
  error: string | null;
  result: unknown;
};
export default function QuoteGenerationStatus({ id }: { id: string }) {
  const [generation, setGeneration] = useState<Generation | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const response = await fetch(`/api/shows/${id}/generation`, {
          credentials: "include",
          signal: abort.signal,
        });
        if (!response.ok) return;
        const data = await response.json();
        setGeneration(data.generation);
        if (["queued", "running"].includes(data.generation?.status))
          timer = setTimeout(refresh, 2000);
      } catch {
        /* The saved draft remains available after a network interruption. */
      }
    }
    void refresh();
    return () => {
      abort.abort();
      clearTimeout(timer);
    };
  }, [id]);
  if (!generation?.status) return null;
  return (
    <section
      className="mb-4 rounded-xl border border-white/20 p-4"
      aria-live="polite"
    >
      <h2>AI quote: {generation.status.replaceAll("_", " ")}</h2>
      {["queued", "running"].includes(generation.status) && (
        <p>
          Your draft and original prompt are saved. You can leave this page.
        </p>
      )}
      {generation.status === "completed" && (
        <p>
          Generation is saved.{" "}
          <a className="underline" href={`/shows/${id}`}>
            Load saved quote
          </a>{" "}
          to review it.
        </p>
      )}
      {generation.status === "review_required" && (
        <p>
          You changed the draft during generation. Your edits are preserved;
          compare the generated result below.
        </p>
      )}
      {generation.error && <p role="alert">{generation.error}</p>}
      <details>
        <summary>Original prompt</summary>
        <p className="whitespace-pre-wrap">{generation.prompt}</p>
      </details>
      {generation.result != null && (
        <details>
          <summary>Generated fields</summary>
          <pre className="overflow-auto whitespace-pre-wrap">
            {JSON.stringify(generation.result, null, 2)}
          </pre>
        </details>
      )}
    </section>
  );
}
