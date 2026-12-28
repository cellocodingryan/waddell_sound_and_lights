import { useEffect, useState } from 'react';

type EmailSettings = { email_signature: string; email_enabled: boolean; sender: { address: string } | null };

export default function EmailSignatureSettings() {
  const [settings, setSettings] = useState<EmailSettings | null>(null);
  const [signature, setSignature] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setLoading(true); setError('');
    void (async () => {
      try {
        const res = await fetch('/api/settings/email', { credentials: 'include' });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not load your email signature.');
        if (!cancelled) { setSettings(data); setSignature(data.email_signature || ''); }
      } catch (error) { if (!cancelled) setError(error instanceof Error ? error.message : 'Could not load your email signature.'); }
      finally { if (!cancelled) setLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [attempt]);
  async function save() {
    setSaving(true); setError(''); setMessage('');
    try {
      const res = await fetch('/api/settings/email', { method: 'PUT', credentials: 'include',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email_signature: signature }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save your email signature.');
      setSettings(data); setSignature(data.email_signature); setMessage('Email signature saved.');
    } catch (error) { setError(error instanceof Error ? error.message : 'Could not save your email signature.'); }
    finally { setSaving(false); }
  }
  return <section aria-label="Email signature settings" className="space-y-4 rounded-2xl border border-white/15 bg-white/10 p-4 md:p-6">
    <h2 className="text-lg font-semibold">Email signature</h2>
    <p className="text-sm text-white/65">Your personal plain-text signature is added once to outgoing emails. Leave it empty to disable it.</p>
    {settings && <p className="break-words text-sm text-white/65">{settings.email_enabled
      ? `Sending email from ${settings.sender?.address}.`
      : 'Your account sends messages on the platform. Your signature is saved for your account and is not added to platform messages.'}</p>}
    {loading && <p role="status">Loading your signature…</p>}
    {error && <p role="alert" className="text-sm text-red-200">{error}</p>}
    {!loading && !settings && <button type="button" onClick={() => setAttempt(value => value + 1)} className="rounded-xl border border-white/20 px-3 py-2">Try again</button>}
    {settings && <>
      <label className="block text-sm">Signature
        <textarea value={signature} onChange={event => { setSignature(event.target.value); setMessage(''); }} rows={7} maxLength={4000}
          disabled={loading || saving} className="mt-2 w-full rounded-xl border border-white/20 bg-black/40 px-3 py-2 text-base" />
      </label>
      <div className="rounded-xl border border-white/15 bg-black/25 p-3">
        <p className="mb-2 text-sm font-medium">Preview</p>
        <pre className="whitespace-pre-wrap break-words font-sans text-sm text-white/75">{signature.trim() || 'No signature'}</pre>
      </div>
      <button type="button" onClick={() => void save()} disabled={loading || saving || signature === settings.email_signature}
        className="rounded-xl bg-white px-4 py-2 text-sm font-medium text-black disabled:opacity-50">{saving ? 'Saving…' : 'Save signature'}</button>
    </>}
    {message && <p role="status" className="text-sm text-emerald-200">{message}</p>}
  </section>;
}
