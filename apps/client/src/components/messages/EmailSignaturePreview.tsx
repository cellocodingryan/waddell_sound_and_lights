export default function EmailSignaturePreview({ signature, body = '' }: { signature?: string; body?: string }) {
  const footer = signature?.trim();
  if (!footer || body.trimEnd().endsWith(footer)) return null;
  return <section aria-label="Email signature added when sent" className="rounded-xl border border-white/15 bg-black/20 p-3">
    <p className="mb-2 text-xs text-white/60">Signature added when sent</p>
    <pre className="whitespace-pre-wrap break-words font-sans text-sm text-white/75">{footer}</pre>
  </section>;
}
