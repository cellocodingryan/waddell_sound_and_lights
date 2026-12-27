import { useCallback, useEffect, useRef, useState } from 'react';
type Draft = { id: string; channel: string; conversation_key: string; incoming_id: string; recipient: string; revision: number; status: string; body: string; missing_information: string[]; error?: string };
const button = 'rounded-xl border border-white/20 px-3 py-2 text-sm disabled:opacity-50';
async function request(path: string, options: RequestInit = {}) {
  const res = await fetch(`/api/reply-drafts${path}`, { credentials: 'include', ...options });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Drafting is unavailable. Use manual reply.');
  return data;
}
export default function ReplyDraftReview({ channel, sourceId, onSent }: { channel: 'email' | 'instagram'; sourceId: string; onSent: () => void }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [text, setText] = useState('');
  const [instruction, setInstruction] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const edited = useRef(false);
  const key = useRef('');
  const failures = useRef(0);
  const [available, setAvailable] = useState(true);
  const requestVersion = useRef(0);
  const load = useCallback(async () => {
    const version = requestVersion.current;
    try {
      const query = new URLSearchParams({ channel, ...(key.current ? { conversation_key: key.current } : { source_id: sourceId }) });
      const data = await request(`/conversation?${query}`);
      if (version !== requestVersion.current) return;
      setAvailable(data.available !== false);
      failures.current = data.available === false ? 4 : 0;
      key.current = data.conversation_key || key.current;
      const next = data.draft as Draft | null;
      setDraft(next);
      if (!edited.current) setText(next?.body || '');
      setError(data.available === false ? data.error : '');
    } catch (err) { failures.current += 1; if (version === requestVersion.current) setError(err instanceof Error ? err.message : 'Drafting is unavailable. Use manual reply.'); }
    finally { if (version === requestVersion.current) setLoading(false); }
  }, [channel, sourceId]);
  useEffect(() => {
    requestVersion.current += 1; key.current = ''; edited.current = false; setDraft(null); setText(''); setLoading(true);
    failures.current = 0; setAvailable(true);
    let cancelled = false;
    let timer: number;
    const poll = async () => {
      await load();
      if (!cancelled) timer = window.setTimeout(() => void poll(), Math.min(60000, 5000 * 2 ** failures.current));
    };
    void poll();
    return () => { cancelled = true; requestVersion.current += 1; window.clearTimeout(timer); };
  }, [load]);
  async function action(suffix: string, payload: object, method = 'POST') {
    if (busy) return;
    setBusy(true); setError('');
    try {
      const data = await request(`${draft ? `/${draft.id}` : ''}${suffix}`, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      const next = data.draft as Draft;
      setDraft(next); setText(next.body); edited.current = false;
      if (next.status === 'sent') onSent();
    } catch (err) { setError(err instanceof Error ? err.message : 'The result is unconfirmed. Refresh status before retrying.'); }
    finally { setBusy(false); }
  }
  const dirty = Boolean(draft && text !== draft.body);
  const editable = Boolean(draft && ['pending','failed'].includes(draft.status));
  const tooLong = new TextEncoder().encode(text).byteLength > (channel === 'instagram' ? 1000 : 12000);
  return <section aria-label="Automatic reply draft" className="mt-4 space-y-3 rounded-xl border border-violet-300/30 bg-violet-500/10 p-4">
    <h4 className="font-semibold">Automatic reply draft · {draft?.status === 'sent' ? 'sent after approval' : ['unknown','sending'].includes(draft?.status || '') ? 'delivery unconfirmed' : 'unsent'}</h4>
    {loading && <p role="status">Checking reply drafts…</p>}
    {!loading && !draft && !error && <p className="text-sm text-white/70">No draft exists for this conversation yet.</p>}
    {!loading && !draft && <button type="button" className={button} disabled={busy || !available} onClick={() => void action('/draft', { channel, source_id: sourceId })}>Draft reply with AI</button>}
    {draft && <>
      <p className="break-all text-xs text-white/70">{draft.channel} → {draft.recipient}<br />Conversation: {draft.conversation_key}<br />Answers incoming message: {draft.incoming_id}</p>
      <a className="block text-xs underline" href={channel === 'email' ? `/messages?message=${encodeURIComponent(draft.incoming_id)}` : `#instagram-message-${encodeURIComponent(draft.incoming_id)}`}>View incoming message</a>
      <p role="status" className="text-sm">Draft status: {draft.status}{draft.status === 'sent' ? ' · sent after approval' : ''}</p>
      <textarea aria-label="Automatic draft reply" rows={5} value={text} disabled={busy || !editable} onChange={event => { edited.current = true; setText(event.target.value); }}
        className="w-full rounded-xl border border-white/20 bg-black/40 px-3 py-2 text-base disabled:opacity-60" />
      {draft.missing_information.length > 0 && <div className="text-sm text-amber-100"><p>Review before sending:</p><ul className="list-disc pl-5">{draft.missing_information.map((item, i) => <li key={i}>{item}</li>)}</ul></div>}
      {draft.error && <p role="alert" className="text-sm text-amber-100">{draft.error}</p>}
      {editable && <div className="space-y-2"><label className="block text-sm" htmlFor="draft-revision-instruction">Ask the model to revise this draft</label>
        <div className="flex flex-wrap gap-2"><input id="draft-revision-instruction" value={instruction} onChange={event => setInstruction(event.target.value)} maxLength={2000} placeholder="Make it warmer, shorter, or ask about the event date" className="min-w-64 flex-1 rounded-xl border border-white/20 bg-black/40 px-3 py-2 text-base" />
          <button type="button" className={button} disabled={busy || !instruction.trim()} onClick={() => { if (!dirty || window.confirm('Discard your unsaved edits and ask the model to revise the saved draft?')) void action('/revise', { revision: draft.revision, instruction: instruction.trim() }); }}>Revise draft</button></div></div>}
      {tooLong && <p role="alert">Shorten the reply to this channel’s size limit.</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={button} disabled={busy || !editable || !dirty || !text.trim() || tooLong} onClick={() => void action('', { revision: draft.revision, body: text }, 'PATCH')}>Save draft edits</button>
        <button type="button" className={button} disabled={busy || ['sending','sent','unknown'].includes(draft.status)} onClick={() => {
          if (!dirty || window.confirm('Discard your unsaved edits and regenerate this draft?')) void action('/regenerate', { revision: draft.revision });
        }}>Regenerate draft</button>
        <button type="button" className={button} disabled={busy || ['sending','sent','unknown'].includes(draft.status)} onClick={() => void action('/dismiss', { revision: draft.revision })}>Dismiss draft</button>
        <button type="button" className={`${button} bg-white text-black`} disabled={busy || draft.status !== 'pending' || dirty || !text.trim() || tooLong} onClick={() => {
          if (window.confirm(`Approve and send this exact ${draft.channel} reply to ${draft.recipient}?\n\n${draft.body}`)) void action('/approve-and-send', { ...draft, confirm: true });
        }}>Approve and send draft</button>
      </div>
      {dirty && <p className="text-sm text-white/70">Save edits, then review the saved text before approving.</p>}
    </>}
    {error && <p role="alert" className="text-sm text-red-200">{error}</p>}
    <p className="text-xs text-white/60">Only explicit approval sends this draft. The manual reply form remains available below.</p>
  </section>;
}
