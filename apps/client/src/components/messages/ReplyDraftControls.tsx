import { useEffect, useState } from 'react';
type Summary = { id: string; channel: string; incoming_id: string; source_id: string; recipient: string; status: string };
export default function ReplyDraftControls() {
  const [state, setState] = useState<{ pending_count: number; enabled: boolean; drafts?: Summary[] } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let cancelled = false;
    let failures = 0;
    let timer: number;
    const load = async () => {
      try {
        const res = await fetch('/api/reply-drafts', { credentials: 'include' });
        const data = await res.json();
        if (!res.ok || typeof data.pending_count !== 'number' || typeof data.enabled !== 'boolean') throw new Error(data.error || 'Reply drafting unavailable.');
        if (!cancelled) { setState(data.available === false ? null : data); setError(data.available === false ? data.error : ''); }
        failures = data.available === false ? 3 : 0;
      } catch (err) { failures += 1; if (!cancelled) setError(err instanceof Error ? err.message : 'Reply drafting unavailable.'); }
      finally { if (!cancelled) timer = window.setTimeout(() => void load(), Math.min(60000, 10000 * 2 ** failures)); }
    };
    void load();
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, []);
  async function toggle() {
    if (!state) return;
    setBusy(true);
    try {
      const res = await fetch('/api/reply-drafts/settings', { method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: !state.enabled }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update drafting.');
      setState({ ...state, enabled: data.enabled }); setError('');
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not update drafting.'); }
    finally { setBusy(false); }
  }
  return <section aria-label="Reply drafting controls" className="my-4 rounded-xl border border-white/15 p-4 text-sm">
    <h3 className="font-semibold">Automatic reply drafting</h3>
    {state && <div className="mt-2 flex flex-wrap items-center gap-3"><p role="status">{state.pending_count} pending reply drafts · {state.enabled ? 'Enabled' : 'Disabled'}</p>
      <button type="button" className="rounded-xl border border-white/20 px-3 py-2 disabled:opacity-50" disabled={busy} onClick={() => void toggle()}>{state.enabled ? 'Disable automatic drafting' : 'Enable automatic drafting'}</button></div>}
    {state?.drafts?.some(draft => ['pending','failed','generating','unknown','sending'].includes(draft.status)) && <ul className="mt-3 space-y-1">
      {state.drafts.filter(draft => ['pending','failed','generating','unknown','sending'].includes(draft.status)).slice(0, 5).map(draft => <li key={draft.id}>
        <a className="break-all underline" href={draft.channel === 'email' ? `/messages?message=${encodeURIComponent(draft.incoming_id)}` : `/messages?channel=instagram&conversation=${encodeURIComponent(draft.source_id)}`}>
          {draft.channel} → {draft.recipient} · {draft.status}
        </a></li>)}
    </ul>}
    <p className="mt-2 text-white/60">Uses the configured local language-model service. Drafts stay unsent until reviewed and approved. Manual replies work independently.</p>
    {error && <p role="alert" className="mt-2 text-red-200">{error}</p>}
  </section>;
}
