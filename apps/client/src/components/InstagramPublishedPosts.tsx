import { useEffect, useState } from "react";
import InstagramUnpublishButton from "./InstagramUnpublishButton";

type Publication = {
  id: string;
  status: string;
  media_id?: string | null;
  caption: string;
  published_at?: string | null;
  scheduled_at?: string | null;
  deleted_at?: string | null;
  deletion_error?: string | null;
};
const active = new Set(["queued", "preparing", "processing", "publishing"]);

export default function InstagramPublishedPosts({ showId, refreshKey, onDeleted }: {
  showId: string; refreshKey: number; onDeleted: () => void;
}) {
  const [publications, setPublications] = useState<Publication[]>([]);
  const [deletionAvailable, setDeletionAvailable] = useState(false);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let timer: number;
    async function load() {
      try {
        const response = await fetch(`/api/shows/${showId}/instagram-publications`, { credentials: "include" });
        const data = await response.json();
        if (!response.ok || !Array.isArray(data.publications)) throw new Error("Could not load this show's published Instagram posts.");
        if (cancelled) return;
        const rows = data.publications as Publication[];
        setPublications(rows);
        setDeletionAvailable(data.deletion_available === true);
        setLoadError(null);
        if (!rows.some((row) => active.has(row.status))) return;
      } catch {
        if (cancelled) return;
        setLoadError("Could not load published Instagram posts. Retrying automatically.");
      }
      if (!cancelled) timer = window.setTimeout(() => void load(), 5000);
    }
    void load();
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [showId, refreshKey]);

  async function cancel(row: Publication) {
    if (!window.confirm("Cancel this scheduled Instagram post?")) return;
    setCancelling(row.id);
    try {
      const response = await fetch(`/api/shows/${showId}/instagram-publications/${row.id}/cancel`, { method: "POST", credentials: "include" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not cancel the scheduled post.");
      setPublications(current => current.map(item => item.id === row.id ? data.publication : item)); onDeleted();
    } catch (error) { setLoadError(error instanceof Error ? error.message : "Could not cancel the scheduled post."); }
    finally { setCancelling(null); }
  }
  const published = publications.filter((row) => row.status === "published" || (row.status === "queued" && row.scheduled_at));
  if (!published.length) return loadError ? <p role="alert" className="mt-4 text-sm text-red-200">{loadError}</p> : null;
  return (
    <section aria-label="Published Instagram posts" className="mt-5 border-t border-white/15 pt-5">
      <h3 className="font-semibold">Scheduled and published Instagram posts</h3>
      <p className="mt-1 text-sm text-white/55">These are the posts scheduled or sent from this show, including posts whose drafts were later edited or removed.</p>
      {!deletionAvailable && published.some((row) => row.status === "published" && !row.deleted_at) && <p className="mt-2 text-sm text-amber-100">The server could not verify Instagram deletion permission. Reconnect Instagram in Settings and approve the required permissions, then refresh this page.</p>}
      {loadError && <p role="alert" className="mt-2 text-sm text-red-200">{loadError}</p>}
      <ul className="mt-3 space-y-3">
        {published.map((row) => (
          <li key={row.id} className="rounded-xl border border-white/15 bg-black/20 p-3">
            <p className="whitespace-pre-wrap text-sm">{row.caption || "Post without a caption"}</p>
            {row.published_at && <p className="mt-2 text-xs text-white/55">Published {new Date(row.published_at).toLocaleString()}</p>}
            {row.status === "queued" && row.scheduled_at ? <div><p className="mt-2 text-sm">Scheduled for {new Date(row.scheduled_at).toLocaleString()}. The saved caption and media will be used.</p>
              <button type="button" disabled={cancelling !== null} onClick={() => void cancel(row)} className="mt-2 rounded-lg border border-white/20 px-3 py-2">Cancel scheduled post</button></div> : row.deleted_at ? <p role="status" className="mt-3 text-sm text-green-100">Deleted from Instagram. The show's draft and media are saved.</p>
              : <InstagramUnpublishButton showId={showId} publication={row} available={deletionAvailable} showUnavailableHint={false}
                  onUnpublished={(deletedAt) => {
                    setPublications((current) => current.map((item) => item.id === row.id ? { ...item, deleted_at: deletedAt, deletion_error: null } : item));
                    onDeleted();
                  }} />}
          </li>
        ))}
      </ul>
    </section>
  );
}
