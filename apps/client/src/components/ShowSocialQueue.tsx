import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { SocialSchedule } from './SocialScheduleSettings';

type Publication = { id: string; status: string; scheduled_at: string; caption: string; error?: string | null };
const active = new Set(['queued', 'preparing', 'processing', 'publishing']);

export default function ShowSocialQueue({ showId, busy, onSave, refreshKey, onChanged }: {
  showId: string; busy: boolean; onSave: () => Promise<boolean>; refreshKey: number; onChanged: () => void;
}) {
  const [publications, setPublications] = useState<Publication[]>([]);
  const [schedule, setSchedule] = useState<SocialSchedule | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [checking, setChecking] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const response = await fetch(`/api/shows/${showId}/instagram-auto-queue`, { credentials: 'include' });
        const data = await response.json();
        if (!response.ok || !data.schedule) throw new Error(data.error || 'Could not load the automatic queue.');
        if (cancelled) return;
        setPublications(data.publications || []); setSchedule(data.schedule); setCanManage(data.can_manage === true); setError(null);
      } catch (error) { if (!cancelled) setError(error instanceof Error ? error.message : 'Could not check the automatic queue.'); }
      finally { if (!cancelled) setChecking(false); }
    }
    void load();
    const timer = window.setInterval(() => void load(), 30_000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [showId, refreshKey, refresh]);

  async function update(ready: boolean) {
    if (submitting || busy || checking) return;
    if (!window.confirm(ready ? 'Add post to posting queue? Your edits will be saved, and this show’s saved Instagram drafts and approved media will be added to the posting queue.' : 'Remove post from posting queue? This removes this show’s waiting posts. Posts already processing will continue.')) return;
    setSubmitting(true); setActionError(null); setMessage(null);
    try {
      if (ready && !await onSave()) return;
      const response = await fetch(`/api/shows/${showId}/instagram-auto-queue`, { method: ready ? 'POST' : 'DELETE', credentials: 'include' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not update the automatic queue.');
      setMessage(ready ? 'Posts added to the posting queue. Posts already scheduled or published keep their existing status.' : 'Waiting posts removed from the posting queue.');
      onChanged();
    } catch (error) { setActionError(error instanceof Error ? error.message : 'Could not reach the server. Refresh the queue before retrying.'); }
    finally { setSubmitting(false); setRefresh(value => value + 1); }
  }

  const waiting = publications.filter(item => item.status === 'queued');
  return <section aria-label="Show automatic posting" className="my-4 rounded-xl border border-pink-300/20 bg-pink-500/5 p-4">
    <h3 className="font-semibold">Social media posting queue</h3>
    <p className="mt-2 text-sm text-white/60">Add this show’s saved Instagram posts to the posting queue at {schedule?.posts_per_week ?? 'the configured number of'} posts per week. Captions and selected media are saved as a snapshot. To use later edits, remove the waiting posts from the queue and add them again.</p>
    {schedule && !schedule.enabled && <p role="status" className="mt-2 text-sm text-amber-100">Automatic posting is paused. Queued posts will wait until it is enabled in <Link className="underline" to="/settings?tab=integrations">Settings</Link>.</p>}
    {checking && <p role="status" className="mt-2 text-sm">Checking automatic queue…</p>}
    {error && <p role="alert" className="mt-2 text-sm text-red-200">{error} <button type="button" className="underline" onClick={() => setRefresh(value => value + 1)}>Refresh automatic queue</button></p>}
    {actionError && <p role="alert" className="mt-2 text-sm text-red-200">{actionError}</p>}
    {message && <p role="status" className="mt-2 text-sm">{message}</p>}
    {canManage && <div className="mt-3 flex flex-wrap gap-3">
      {waiting.length > 0
        ? <button type="button" disabled={busy || submitting} onClick={() => void update(false)} className="rounded-lg border border-white/20 px-3 py-2 text-sm disabled:opacity-50">{submitting ? 'Updating queue…' : 'Remove post from posting queue'}</button>
        : <button type="button" disabled={busy || checking || submitting || Boolean(error) || publications.some(item => active.has(item.status))} onClick={() => void update(true)} className="rounded-lg border border-pink-300/30 bg-pink-500/15 px-3 py-2 text-sm disabled:opacity-50">{submitting ? 'Updating queue…' : 'Add post to posting queue'}</button>}
    </div>}
    {publications.length > 0 && <ul className="mt-3 space-y-2 text-sm">{publications.map(item => <li key={item.id}><span className="block whitespace-pre-wrap">{item.caption}</span><span className="text-white/60">{item.status === 'queued' ? `Queued${schedule?.enabled ? '' : ' (paused)'}: ${new Date(item.scheduled_at).toLocaleString()}` : item.status}{item.error ? ` — ${item.error}` : ''}</span></li>)}</ul>}
  </section>;
}
