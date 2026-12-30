import { useEffect, useState, type ReactNode } from "react";
import { Instagram, Loader2 } from "lucide-react";
import { Link } from "react-router-dom";
import InstagramUnpublishButton from "./InstagramUnpublishButton";

type Publication = { id?: string; social_post_id: string; status: "queued" | "preparing" | "processing" | "publishing" | "published" | "failed" | "unknown" | "cancelled"; error?: string | null; published_at?: string | null; scheduled_at?: string | null; deleted_at?: string | null; caption?: string; media_id?: string | null; deletion_error?: string | null };
const active = new Set(["queued", "preparing", "processing", "publishing"]);

export default function InstagramPublishButton({ showId, postId, busy, onSave, refreshKey = 0, onPublicationChanged, children }: {
  showId: string; postId: string; busy: boolean; onSave: () => Promise<boolean>; refreshKey?: number; onPublicationChanged?: () => void; children?: ReactNode;
}) {
  const [publication, setPublication] = useState<Publication | null>(null);
  const [deletionAvailable, setDeletionAvailable] = useState(false);
  const [checking, setChecking] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [scheduleTime, setScheduleTime] = useState("");

  useEffect(() => {
    let cancelled = false;
    let timer: number;
    async function check() {
      try {
        const response = await fetch(`/api/shows/${showId}/instagram-publications`, { credentials: "include" });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Could not check Instagram publishing status.");
        if (cancelled) return;
        const matching = (data.publications as Publication[]).filter((item) => item.social_post_id === postId);
        const current = matching.find((item) => !item.deleted_at) ?? matching[matching.length - 1] ?? null;
        setPublication(current);
        setDeletionAvailable(data.deletion_available === true);
        setStatusError(null);
        setChecking(false);
        if (!current || !active.has(current.status)) return;
      } catch (err) {
        if (cancelled) return;
        setStatusError(err instanceof Error ? err.message : "Could not check Instagram publishing status. Retrying…");
        // Keep checking after a dropped connection, including a lost publish response.
      }
      if (!cancelled) timer = window.setTimeout(() => void check(), 5000);
    }
    void check();
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [showId, postId, refresh, refreshKey]);

  async function publish() {
    if (busy || submitting || checking || (publication && !publication.deleted_at && !["failed", "cancelled"].includes(publication.status))) return;
    const scheduledAt = scheduleTime ? new Date(scheduleTime) : null;
    if (scheduledAt && (!Number.isFinite(scheduledAt.getTime()) || scheduledAt.getTime() <= Date.now())) {
      setError("Choose a future date and time."); return;
    }
    if (!window.confirm(scheduledAt ? `Schedule this post for ${scheduledAt.toLocaleString()}? This saves a snapshot of the caption and selected media.` : "Publish this post to Instagram now? This saves your current marketing edits and sends the selected approved social media to Instagram.")) return;
    setSubmitting(true);
    setError(null);
    try {
      if (!await onSave()) return;
      const response = await fetch(`/api/shows/${showId}/event-page/social-posts/${postId}/instagram`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ scheduled_at: scheduledAt?.toISOString() || null }) });
      const data = await response.json();
      if (!response.ok || !data.publication) throw new Error(data.error || "Could not start Instagram publishing.");
      setPublication(data.publication);
      onPublicationChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reach the server. Check the publishing status before trying again.");
    } finally {
      setSubmitting(false);
      setChecking(true);
      setRefresh((current) => current + 1);
    }
  }

  async function cancelSchedule() {
    if (!publication?.id || submitting) return;
    if (!window.confirm("Cancel this scheduled Instagram post?")) return;
    setSubmitting(true); setError(null);
    try {
      const response = await fetch(`/api/shows/${showId}/instagram-publications/${publication.id}/cancel`, { method: "POST", credentials: "include" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not cancel the scheduled post.");
      setPublication(data.publication); onPublicationChanged?.();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not cancel the scheduled post."); }
    finally { setSubmitting(false); setRefresh(current => current + 1); }
  }

  const scheduled = publication?.status === "queued" && Boolean(publication.scheduled_at);
  const inProgress = publication && active.has(publication.status);
  const published = publication?.status === "published";
  const deleted = Boolean(publication?.deleted_at);
  const unknown = publication?.status === "unknown";
  return (
    <div role="group" aria-label="Instagram publishing" className="mt-4 border-t border-white/10 pt-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-white/55">Saves your edits and publishes a photo post, carousel, or Reel. <Link to="/settings" className="underline">Connect Instagram in Settings</Link>.</p>
        {(!publication || publication.deleted_at || ["failed", "cancelled"].includes(publication.status)) && <label className="text-sm">Schedule Instagram post (local time; blank publishes now)
          <input type="datetime-local" aria-label="Instagram publish date and time" value={scheduleTime} onChange={event => setScheduleTime(event.target.value)} disabled={busy || submitting}
            className="ml-2 rounded-lg border border-white/20 bg-black/30 p-2" />
        </label>}
        <button type="button" onClick={() => void publish()} disabled={busy || checking || submitting || Boolean(inProgress) || (published && !deleted) || (unknown && !deleted)}
          className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-pink-300/30 bg-pink-500/15 px-3 py-2 text-sm text-pink-100 disabled:cursor-not-allowed disabled:opacity-50">
          {submitting || inProgress ? <Loader2 className="h-4 w-4 animate-spin" /> : <Instagram className="h-4 w-4" />}
          {scheduled ? "Scheduled for Instagram" : submitting || inProgress ? "Publishing to Instagram…" : deleted ? "Publish to Instagram again" : published ? "Published to Instagram" : unknown ? "Check Instagram account" : publication?.status === "failed" ? "Retry Instagram publishing" : scheduleTime ? "Schedule Instagram post" : "Publish to Instagram"}
        </button>
      </div>
      {children}
      {checking && <p role="status" className="mt-2 text-sm text-white/55">Checking Instagram publishing status…</p>}
      {inProgress && !scheduled && <p role="status" className="mt-2 text-sm">Instagram is processing this post. You can leave and return later.</p>}
      {scheduled && <div className="mt-2 text-sm"><p role="status">Scheduled for {new Date(publication!.scheduled_at!).toLocaleString()}. You can leave this page. Later edits do not change this scheduled snapshot.</p>
        <button type="button" disabled={submitting || busy} onClick={() => void cancelSchedule()} className="mt-2 rounded-lg border border-white/20 px-3 py-2">Cancel scheduled post</button></div>}
      {publication?.status === "cancelled" && <p role="status" className="mt-2 text-sm">Scheduled post cancelled. You can choose a new time or publish now.</p>}
      {published && !deleted && <p role="status" className="mt-2 text-sm text-green-100">Published to Instagram{publication.published_at ? ` on ${new Date(publication.published_at).toLocaleString()}` : ""}. Later draft edits do not update the live post.</p>}
      {published && !deleted && publication.id && <InstagramUnpublishButton showId={showId} publication={{ ...publication, id: publication.id }}
        available={deletionAvailable} disabled={busy || checking || submitting}
        onUnpublished={(deletedAt) => {
          setPublication((current) => current ? { ...current, deleted_at: deletedAt, deletion_error: null } : current);
          onPublicationChanged?.();
        }} />}
      {deleted && <p role="status" className="mt-2 text-sm text-white/60">This post was deleted from Instagram. You can publish this draft again as a new Instagram post.</p>}
      {publication?.error && <p role="alert" className="mt-2 text-sm text-red-200">{publication.error}</p>}
      {error && <p role="alert" className="mt-2 text-sm text-red-200">{error}</p>}
      {statusError && <p role="alert" className="mt-2 text-sm text-red-200">{statusError} Retrying automatically.</p>}
    </div>
  );
}
