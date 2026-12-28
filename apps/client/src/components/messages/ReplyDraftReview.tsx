import { useCallback, useEffect, useRef, useState } from 'react';
import DraftEditor from './DraftEditor';
import { aiJobRequest, jobActive, jobJson, type AiJob } from './aiJobs';
type Draft = { id: string; channel: string; conversation_key: string; incoming_id: string; recipient: string; revision: number; status: string; body: string; missing_information: string[]; error?: string };
const button = 'rounded-xl border border-white/20 px-3 py-2 text-sm disabled:opacity-50';
async function request(path: string, options: RequestInit = {}) {
  const res = await fetch(`/api/reply-drafts${path}`, { credentials: 'include', ...options });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Drafting is unavailable. Use manual reply.');
  return data;
}
export default function ReplyDraftReview({ channel, sourceId, onSent, emailSignature }: { channel: 'email' | 'instagram'; sourceId: string; onSent: () => void; emailSignature?: string }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [job, setJob] = useState<AiJob | null>(null);
  const [loading, setLoading] = useState(true);
  const edited = useRef(false);
  const key = useRef('');
  const failures = useRef(0);
  const [available, setAvailable] = useState(true);
  const requestVersion = useRef(0);
  const load = useCallback(async () => {
    const version = requestVersion.current;
    try {
      const query = new URLSearchParams({ channel, ...(channel !== 'email' && key.current ? { conversation_key: key.current } : { source_id: sourceId }) });
      const data = await request(`/conversation?${query}`);
      if (version !== requestVersion.current) return;
      setAvailable(data.available !== false);
      failures.current = data.available === false ? 4 : 0;
      key.current = data.conversation_key || key.current;
      const next = data.draft as Draft | null;
      setDraft(next);
      if (!edited.current) setText(next?.body || '');
      if (data.available === false) { setError(data.error); return; }
      const task = await aiJobRequest(`/latest?kind=reply&source_id=${encodeURIComponent(sourceId)}`);
      if (version !== requestVersion.current) return;
      if (task.job) {
        setJob(task.job);
        if (task.job.status === 'failed') setError(task.job.error || 'AI drafting failed. Your text is preserved.');
      }
      if (!edited.current) setText(next?.body || '');
      if (task.job?.status !== 'failed') setError('');
    } catch (err) { failures.current += 1; if (version === requestVersion.current) setError(err instanceof Error ? err.message : 'Drafting is unavailable. Use manual reply.'); }
    finally { if (version === requestVersion.current) setLoading(false); }
  }, [channel, sourceId]);
  useEffect(() => {
    requestVersion.current += 1; key.current = ''; edited.current = false; setDraft(null); setText(''); setJob(null); setLoading(true);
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
      if (['/draft', '/regenerate', '/revise'].includes(suffix)) {
        const data = await aiJobRequest('', jobJson('POST', { kind: 'reply', input: {
          ...payload, action: suffix.slice(1), ...(draft ? { draft_id: draft.id } : {}), channel, source_id: sourceId,
        } }));
        if (!data.job) throw new Error('The AI task could not be saved. Your text is preserved.');
        setJob(data.job);
        if (data.job.status === 'completed' && data.job.result) {
          const next = data.job.result as Draft; setDraft(next); setText(next.body); edited.current = false;
        }
        return;
      }
      const data = await request(`${draft ? `/${draft.id}` : ''}${suffix}`, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      const next = data.draft as Draft;
      setDraft(next); setText(next.body); edited.current = false;
      if (next.status === 'sent') onSent();
    } catch (err) { setError(err instanceof Error ? err.message : 'The result is unconfirmed. Refresh status before retrying.'); }
    finally { setBusy(false); }
  }
  useEffect(() => {
    if (!job || !jobActive(job)) return;
    let cancelled = false;
    const timer = window.setInterval(() => {
      void aiJobRequest(`/${job.id}`).then(data => {
        if (cancelled || !data.job) return;
        setJob(data.job);
        if (data.job.status === 'completed' && data.job.result) {
          const next = data.job.result as Draft; setDraft(next); setText(next.body); edited.current = false; setError('');
        } else if (data.job.status === 'failed') setError(data.job.error || 'AI drafting failed. Your text is preserved.');
      }).catch(() => { if (!cancelled) setError('Could not check AI status. The saved task continues; refresh to check it.'); });
    }, 1500);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [job]);
  const generating = Boolean(job && jobActive(job)) || draft?.status === 'generating';
  const blocked = busy || generating || !available;
  const dirty = Boolean(draft && text !== draft.body);
  const editable = Boolean(draft && ['pending','failed'].includes(draft.status));
  const tooLong = new TextEncoder().encode(text).byteLength > (channel === 'instagram' ? 1000 : 12000);
  return <section aria-label="Automatic reply draft" className="mt-4 space-y-3 rounded-xl border border-violet-300/30 bg-violet-500/10 p-4">
    <h4 className="font-semibold">Automatic reply draft · {draft?.status === 'sent' ? 'sent after approval' : ['unknown','sending'].includes(draft?.status || '') ? 'delivery unconfirmed' : 'unsent'}</h4>
    {generating && <p role="status">AI reply drafting is running in the background. You can leave and return to this conversation later.</p>}
    {loading && <p role="status">Checking reply drafts…</p>}
    {!loading && !draft && !error && <p className="text-sm text-white/70">No draft exists for this conversation yet.</p>}
    {!loading && !draft && <button type="button" className={button} disabled={blocked} onClick={() => void action('/draft', { channel, source_id: sourceId })}>Draft reply with AI</button>}
    {draft && <>
      <p className="break-all text-xs text-white/70">{draft.channel} → {draft.recipient}<br />Conversation: {draft.conversation_key}<br />Answers incoming message: {draft.incoming_id}</p>
      <a className="block text-xs underline" href={channel === 'email' ? `/messages?message=${encodeURIComponent(draft.incoming_id)}` : `#instagram-message-${encodeURIComponent(draft.incoming_id)}`}>View incoming message</a>
      <p role="status" className="text-sm">Draft status: {draft.status}{draft.status === 'sent' ? ' · sent after approval' : ''}</p>
      <DraftEditor label="Automatic draft reply" value={text} onChange={value => { edited.current = true; setText(value); }} disabled={blocked || !editable}
        channel={channel} signature={emailSignature} missingInformation={draft.missing_information}
        onRevise={editable ? instruction => { if (!dirty || window.confirm('Discard your unsaved edits and ask the model to revise the saved draft?')) void action('/revise', { revision: draft.revision, instruction }); } : undefined} />
      {draft.error && <p role="alert" className="text-sm text-amber-100">{draft.error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={button} disabled={blocked || !editable || !dirty || !text.trim() || tooLong} onClick={() => void action('', { revision: draft.revision, body: text }, 'PATCH')}>Save draft edits</button>
        <button type="button" className={button} disabled={blocked || ['sending','sent','unknown'].includes(draft.status)} onClick={() => {
          if (!dirty || window.confirm('Discard your unsaved edits and regenerate this draft?')) void action('/regenerate', { revision: draft.revision });
        }}>Regenerate draft</button>
        <button type="button" className={button} disabled={blocked || ['sending','sent','unknown'].includes(draft.status)} onClick={() => void action('/dismiss', { revision: draft.revision })}>Dismiss draft</button>
        <button type="button" className={`${button} bg-white text-black`} disabled={blocked || draft.status !== 'pending' || dirty || !text.trim() || tooLong} onClick={() => {
          const signature = channel === 'email' && emailSignature?.trim() && !draft.body.trimEnd().endsWith(emailSignature.trim()) ? `\n\n-- \n${emailSignature.trim()}` : '';
          if (window.confirm(`Approve and send this exact ${draft.channel} reply to ${draft.recipient}?\n\n${draft.body}${signature}`)) void action('/approve-and-send', { ...draft, confirm: true });
        }}>Approve and send draft</button>
      </div>
      {dirty && <p className="text-sm text-white/70">Save edits, then review the saved text before approving.</p>}
    </>}
    {error && <p role="alert" className="text-sm text-red-200">{error}</p>}
    <p className="text-xs text-white/60">Only explicit approval sends this draft. The manual reply form remains available below.</p>
  </section>;
}
