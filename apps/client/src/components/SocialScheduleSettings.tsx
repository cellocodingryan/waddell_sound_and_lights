import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

export type SocialSchedule = { enabled: boolean; posts_per_week: number };
type QueueItem = { id: string; show_id: string; title: string; scheduled_at: string };

export default function SocialScheduleSettings() {
  const [schedule, setSchedule] = useState<SocialSchedule | null>(null);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void fetch('/api/settings/social-schedule', { credentials: 'include' }).then(async response => {
      const data = await response.json();
      if (!response.ok || !data.schedule) throw new Error(data.error || 'Could not load the automatic posting schedule.');
      if (cancelled) return;
      setSchedule(data.schedule); setQueue(data.queue || []); setCanManage(data.can_manage === true); setError(null);
    }).catch(error => { if (!cancelled) setError(error.message); });
    return () => { cancelled = true; };
  }, [refresh]);

  async function save() {
    if (!schedule || busy) return;
    setBusy(true); setError(null); setMessage(null);
    try {
      const response = await fetch('/api/settings/social-schedule', { method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(schedule) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not save the posting schedule.');
      setMessage(data.schedule.enabled ? 'Automatic posting enabled. Queued posts follow the saved schedule.' : 'Automatic posting paused. Posts already processing can finish.');
      setRefresh(value => value + 1);
    } catch (error) { setError(error instanceof Error ? error.message : 'Could not save the posting schedule.'); }
    finally { setBusy(false); }
  }

  return <section aria-label="Automatic Instagram posting" className="border-b border-white/10 p-4 md:p-6">
    <h3 className="text-xl font-semibold">Automatic Instagram posting</h3>
    <p className="mt-2 text-sm text-white/60">Set a weekly posting rate, then choose Add post to posting queue in a show’s Media &amp; Marketing page. Saved Instagram posts are spaced evenly across the week. Other social platforms use their existing manual workflow.</p>
    {error && <p role="alert" className="mt-3 text-sm text-red-200">{error} <button type="button" className="underline" onClick={() => setRefresh(value => value + 1)}>Reload posting schedule</button></p>}
    {message && <p role="status" className="mt-3 text-sm text-green-100">{message}</p>}
    {schedule && <>
      <div className="mt-4 flex flex-wrap items-end gap-4">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={schedule.enabled} disabled={!canManage || busy} onChange={event => setSchedule({ ...schedule, enabled: event.target.checked })} />Enable automatic posting</label>
        <label className="text-sm">Posts per week<input type="number" min="1" max="21" step="1" value={schedule.posts_per_week} disabled={!canManage || busy}
          onChange={event => setSchedule({ ...schedule, posts_per_week: Number(event.target.value) })} className="ml-2 w-20 rounded-lg border border-white/20 bg-black/30 p-2" /></label>
        {canManage && <button type="button" onClick={() => void save()} disabled={busy || !Number.isInteger(schedule.posts_per_week) || schedule.posts_per_week < 1 || schedule.posts_per_week > 21}
          className="rounded-lg border border-white/20 bg-white/10 px-4 py-2 text-sm disabled:opacity-50">{busy ? 'Saving…' : 'Save posting schedule'}</button>}
      </div>
      <p className="mt-3 text-xs text-white/55">Changing the rate or resuming posting assigns fresh future times to waiting posts. Manually scheduled posts keep their times. {canManage ? '' : 'The business administrator manages this schedule.'}</p>
      <h4 className="mt-5 font-medium">Waiting posts{schedule.enabled ? '' : ' (paused)'}</h4>
      {queue.length ? <ol className="mt-2 space-y-2 text-sm">{queue.map(item => <li key={item.id}><Link className="underline" to={`/media-marketing/shows/${item.show_id}`}>{item.title || 'Untitled show'}</Link> · {new Date(item.scheduled_at).toLocaleString()}</li>)}</ol> : <p className="mt-2 text-sm text-white/55">No shows are waiting to post.</p>}
    </>}
  </section>;
}
