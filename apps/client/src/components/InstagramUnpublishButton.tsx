import { useState } from "react";
import { Loader2, Trash2 } from "lucide-react";

type Publication = {
  id: string;
  caption?: string;
  media_id?: string | null;
  deleted_at?: string | null;
  deletion_error?: string | null;
};

export default function InstagramUnpublishButton({ showId, publication, available, disabled = false, showUnavailableHint = true, onUnpublished }: {
  showId: string;
  publication: Publication;
  available: boolean;
  disabled?: boolean;
  showUnavailableHint?: boolean;
  onUnpublished: (deletedAt: string) => void;
}) {
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function unpublish() {
    if (removing || disabled || publication.deleted_at || !publication.media_id || !available) return;
    const caption = publication.caption ? `\n\n${publication.caption.slice(0, 180)}\n` : "";
    if (!window.confirm(`Unpublish this Instagram post by deleting it?${caption}\nThis permanently deletes the entire Instagram post, including all carousel items. The show's draft and uploaded media stay saved.`)) return;
    setRemoving(true);
    setError(null);
    try {
      const response = await fetch(`/api/shows/${showId}/instagram-publications/${publication.id}`, { method: "DELETE", credentials: "include" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.deleted || data.publication_id !== publication.id) throw new Error(data.error || "Could not confirm removal. Check the post in Instagram before retrying.");
      onUnpublished(typeof data.deleted_at === "string" ? data.deleted_at : new Date().toISOString());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not confirm removal. Check Instagram before retrying.");
    } finally { setRemoving(false); }
  }

  return (
    <div className="mt-3">
      <button type="button" onClick={() => void unpublish()} disabled={disabled || removing || !available || !publication.media_id || Boolean(publication.deleted_at)}
        className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-red-300/30 bg-red-500/10 px-3 py-2 text-sm text-red-100 disabled:cursor-not-allowed disabled:opacity-50">
        {removing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
        {removing ? "Unpublishing from Instagram…" : "Unpublish from Instagram"}
      </button>
      <p className="mt-2 text-xs text-white/55">Unpublishing deletes the live Instagram post. Your draft and uploaded media stay saved.</p>
      {showUnavailableHint && !available && <p className="mt-2 text-sm text-amber-100">The server could not verify Instagram deletion permission. Reconnect Instagram in Settings and approve the required permissions, then refresh this page.</p>}
      {!publication.media_id && <p className="mt-2 text-sm text-white/55">The Instagram post ID was not confirmed. Remove this post directly in Instagram.</p>}
      {(error || publication.deletion_error) && <p role="alert" className="mt-2 text-sm text-red-200">{error || publication.deletion_error}</p>}
    </div>
  );
}
