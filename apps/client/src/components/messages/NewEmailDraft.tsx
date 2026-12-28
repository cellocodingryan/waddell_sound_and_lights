import { useEffect, useRef, useState } from 'react';
import DraftEditor from './DraftEditor';

type Props = {
  recipient: string;
  subject: string;
  body: string;
  signature: string;
  generated: boolean;
  sending: boolean;
  onSubjectChange: (value: string) => void;
  onBodyChange: (value: string) => void;
  onGeneratedChange: (value: boolean) => void;
  onBusyChange: (value: boolean) => void;
};

export default function NewEmailDraft({ recipient, subject, body, signature, generated, sending,
  onSubjectChange, onBodyChange, onGeneratedChange, onBusyChange }: Props) {
  const [prompt, setPrompt] = useState('');
  const [missingInformation, setMissingInformation] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => { controller.current?.abort(); onBusyChange(false); }, [onBusyChange]);
  async function generate(instruction = '') {
    if (busy || sending || !prompt.trim()) return;
    const request = new AbortController();
    controller.current = request;
    setBusy(true); onBusyChange(true); setError('');
    try {
      const res = await fetch('/api/reply-drafts/compose', { method: 'POST', credentials: 'include', signal: request.signal,
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt, instruction, to_email: recipient, subject, body }) });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'Email drafting is unavailable. Your text is preserved.');
      const next = data?.draft;
      if (!next || typeof next.subject !== 'string' || !next.subject.trim() || typeof next.body !== 'string' || !next.body.trim()
        || !Array.isArray(next.missing_information) || !next.missing_information.every((item: unknown) => typeof item === 'string')) {
        throw new Error('The model did not return a complete email. Your text is preserved.');
      }
      if (request.signal.aborted) return;
      onSubjectChange(next.subject); onBodyChange(next.body); setMissingInformation(next.missing_information); onGeneratedChange(true);
    } catch (error) { if (!request.signal.aborted) setError(error instanceof Error ? error.message : 'Email drafting is unavailable. Your text is preserved.'); }
    finally { if (!request.signal.aborted) { setBusy(false); onBusyChange(false); } }
  }
  const disabled = busy || sending;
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
    {error && <p role="alert" className="text-sm text-red-200">{error}</p>}
    <input aria-label="Subject" placeholder="Subject" maxLength={200} required={generated} value={subject} disabled={disabled} onChange={event => onSubjectChange(event.target.value)}
      className="w-full min-w-0 rounded-xl border border-white/20 bg-black/40 px-3 py-2 text-base" />
    <DraftEditor label="Message" value={body} onChange={onBodyChange} disabled={disabled} signature={signature} missingInformation={missingInformation}
      onRevise={generated && prompt.trim() ? instruction => void generate(instruction) : undefined} />
    {generated && <button type="button" disabled={disabled} onClick={() => { onSubjectChange(''); onBodyChange(''); onGeneratedChange(false); setMissingInformation([]); setError(''); }}
      className="rounded-xl border border-white/20 px-3 py-2 text-sm disabled:opacity-50">Dismiss draft</button>}
    <p className="text-xs text-white/60">{generated ? 'AI email draft · unsent. Review the recipient, subject, message and signature before approving.' : 'You can write manually or generate a draft. Only Send delivers the email.'}</p>
  </section>;
}
