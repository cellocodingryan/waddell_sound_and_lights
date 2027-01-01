import { useState } from "react";
import { useAuth } from "../AuthContext";
import SitePageManager from "./SitePageManager";
export default function ArticleManager() {
  const { user } = useAuth();
  const [topic, setTopic] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  if (!user?.is_master) return null;
  async function generate() {
    setBusy(true);
    try {
      const response = await fetch(
        "/api/site-content/admin/articles/generate",
        {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ topic }),
        },
      );
      const data = await response.json();
      if (!response.ok) throw Error(data.error);
      setMessage(
        "Article draft saved. Open it below to check generation, review the text and publish when ready.",
      );
      setVersion((value) => value + 1);
    } catch (error) {
      setMessage(String(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="my-8 rounded-2xl border border-white/20 p-5">
      <h2 className="text-2xl">Resource articles</h2>
      <p>
        Plan one or two useful articles each month. Every AI draft needs your
        review and explicit publication.
      </p>
      <label>
        Article brief
        <textarea
          className="my-2 block w-full rounded-lg border border-white/20 bg-black/60 p-3"
          value={topic}
          onChange={(event) => setTopic(event.target.value)}
        />
      </label>
      <button
        className="rounded-lg border border-white/30 p-2"
        disabled={busy || topic.trim().length < 10}
        onClick={() => void generate()}
      >
        {busy ? "Saving draft…" : "Generate an article draft"}
      </button>
      <p role="status">{message}</p>
      <SitePageManager key={version} kinds={["article"]} allowCreate />
    </section>
  );
}
