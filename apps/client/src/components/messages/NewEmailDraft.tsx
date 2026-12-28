import { useEffect, useRef, useState } from 'react';
import DraftEditor from './DraftEditor';
import { aiJobRequest, jobActive, jobJson, type AiJob } from './aiJobs';

type Props = {
  recipient: string;
  subject: string;
  body: string;
  signature: string;
  generated: boolean;
  sending: boolean;
  onRecipientChange: (value: string) => void;
  onJobChange: (value: string | null) => void;
  onSubjectChange: (value: string) => void;
  onBodyChange: (value: string) => void;
  onGeneratedChange: (value: boolean) => void;
  onBusyChange: (value: boolean) => void;
};

export default function NewEmailDraft({ recipient, subject, body, signature, generated, sending,
  onRecipientChange, onJobChange, onSubjectChange, onBodyChange, onGeneratedChange, onBusyChange }: Props) {
  const [prompt, setPrompt] = useState('');
  const [missingInformation, setMissingInformation] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [job, setJob] = useState<AiJob | null>(null);
  const [restoring, setRestoring] = useState(true);
  const applied = useRef('');
  const editor = useRef({ prompt, recipient, subject, body });
  editor.current = { prompt, recipient, subject, body };
  const saveEnabled = useRef(false);
  const [saveError, setSaveError] = useState('');

  function apply(next: AiJob, restoreInput = false) {
    setJob(next); onJobChange(next.id);
    const active = jobActive(next);
    setBusy(active); onBusyChange(active);
    if (restoreInput) {
      setPrompt(next.input.prompt || '');
      onRecipientChange(next.input.to_email || '');
      onSubjectChange(next.input.subject || ''); onBodyChange(next.input.body || '');
    }
    if (next.status === 'failed') setError(next.error || 'Email drafting is unavailable. Your text is preserved.');
    if (next.status === 'completed' && applied.current !== next.id) {
      const result = next.result;
      if (!result || typeof result.subject !== 'string' || typeof result.body !== 'string' || !Array.isArray(result.missing_information)) {
        setError('The model did not return a complete email. Your text is preserved.'); return;
      }
      applied.current = next.id;
      onSubjectChange(result.subject); onBodyChange(result.body);
      setMissingInformation(result.missing_information.filter((item): item is string => typeof item === 'string'));
      onGeneratedChange(true); saveEnabled.current = true;
    }
  }
  // Restore server-owned work when the composer is reopened. Cleanup stops polling,
  // while the committed server job keeps running independently.
  useEffect(() => {
    let cancelled = false;
    void aiJobRequest('/latest?kind=compose').then(data => {
      if (!cancelled && data.job && !data.job.archived_at) apply(data.job, true);
    }).catch(err => { if (!cancelled) setError(err instanceof Error ? err.message : 'Could not restore AI work.'); })
      .finally(() => { if (!cancelled) setRestoring(false); });
    return () => { cancelled = true; onBusyChange(false); };
    // Parent callbacks are React state setters and remain stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!job || !jobActive(job)) return;
    let cancelled = false;
    const timer = window.setInterval(() => {
      void aiJobRequest(`/${job.id}`).then(data => {
        if (!cancelled && data.job) { setError(''); apply(data.job); }
      }).catch(err => { if (!cancelled) setError(err instanceof Error ? err.message : 'Could not check AI status. The saved task continues.'); });
    }, 1500);
    return () => { cancelled = true; window.clearInterval(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job]);
  useEffect(() => {
    if (!job || job.status !== 'completed' || !generated || !saveEnabled.current || !prompt.trim()) return;
    const persist = (keepalive = false) => {
      const value = editor.current;
      void aiJobRequest(`/${job.id}`, { ...jobJson('PATCH', { prompt: value.prompt, to_email: value.recipient, subject: value.subject, body: value.body }), keepalive })
        .then(() => setSaveError('')).catch(() => setSaveError('Could not save draft edits. Keep this page open and retry.'));
    };
    const timer = window.setTimeout(() => persist(), 600);
    return () => { window.clearTimeout(timer); persist(true); };
  }, [job, generated, prompt, recipient, subject, body]);

  async function generate(instruction = '') {
    if (busy || sending || restoring || !prompt.trim()) return;
    saveEnabled.current = false;
    setBusy(true); onBusyChange(true); setError('');
    try {
      const data = await aiJobRequest('', jobJson('POST', { kind: 'compose', input: { prompt, instruction, to_email: recipient, subject, body } }));
      if (!data.job) throw new Error('The task could not be saved. Your text is preserved.');
      apply(data.job);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Email drafting is unavailable. Your text is preserved.');
      setBusy(false); onBusyChange(false); saveEnabled.current = true;
    }
  }
  async function dismiss() {
    if (job) {
      try { await aiJobRequest(`/${job.id}/archive`, { method: 'POST' }); }
      catch { setError('Could not dismiss the saved draft. Try again.'); return; }
    }
    saveEnabled.current = false; setJob(null); onJobChange(null);
    onSubjectChange(''); onBodyChange(''); onGeneratedChange(false); setMissingInformation([]); setError(''); setSaveError('');
  }
  const disabled = busy || sending || restoring;
  return <section aria-label="New email draft" className="min-w-0 space-y-3 rounded-xl border border-violet-300/30 bg-violet-500/10 p-4">
    <details open={generated || undefined}>
      <summary className="cursor-pointer font-semibold">Draft email with AI</summary>
      <p className="mt-2 text-sm text-white/65">Describe the email, then review its subject and message before sending. Choose the recipient in To.</p>
      <label className="mt-3 block text-sm">Email prompt
        <textarea rows={3} maxLength={4000} value={prompt} onChange={event => setPrompt(event.target.value)} disabled={disabled}
          placeholder="Write a friendly introduction to our sound and lighting services and ask about the event date and venue."
          className="mt-2 w-full rounded-xl border border-white/20 bg-black/40 px-3 py-2 text-base" />
      </label>
      <button type="button" disabled={disabled || !prompt.trim()} onClick={() => void generate()}
        className="mt-3 rounded-xl border border-white/20 px-3 py-2 text-sm disabled:opacity-50">{busy ? 'Drafting…' : generated ? 'Regenerate draft' : 'Generate email draft'}</button>
    </details>
    {busy && <p role="status" className="text-sm">AI email drafting is running in the background. You can leave and reopen New in Messages to review it later.</p>}
    {saveError && <p role="alert" className="text-sm text-amber-200">{saveError}</p>}
    {error && <p role="alert" className="text-sm text-red-200">{error}</p>}
    <input aria-label="Subject" placeholder="Subject" maxLength={200} required={generated} value={subject} disabled={disabled} onChange={event => onSubjectChange(event.target.value)}
      className="w-full min-w-0 rounded-xl border border-white/20 bg-black/40 px-3 py-2 text-base" />
    <DraftEditor label="Message" value={body} onChange={onBodyChange} disabled={disabled} signature={signature} missingInformation={missingInformation}
      onRevise={generated && prompt.trim() ? instruction => void generate(instruction) : undefined} />
    {generated && <button type="button" disabled={disabled} onClick={() => void dismiss()}
      className="rounded-xl border border-white/20 px-3 py-2 text-sm disabled:opacity-50">Dismiss draft</button>}
    <p className="text-xs text-white/60">{generated ? 'AI email draft · unsent. Review the recipient, subject, message and signature before approving.' : 'You can write manually or generate a draft. Only Send delivers the email.'}</p>
  </section>;
}
