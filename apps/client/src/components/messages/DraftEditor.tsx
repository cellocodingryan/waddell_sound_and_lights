import { useId, useState } from 'react';
import EmailSignaturePreview from './EmailSignaturePreview';

type Props = {
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  label: string;
  channel?: 'email' | 'instagram';
  signature?: string;
  missingInformation?: string[];
  onRevise?: (instruction: string) => void;
};

export default function DraftEditor({ value, onChange, disabled, label, channel = 'email', signature, missingInformation = [], onRevise }: Props) {
  const revisionId = useId();
  const [instruction, setInstruction] = useState('');
  const tooLong = new TextEncoder().encode(value).byteLength > (channel === 'instagram' ? 1000 : 12000);
  return <>
    <textarea aria-label={label} rows={5} value={value} disabled={disabled} onChange={event => onChange(event.target.value)}
      className="w-full min-w-0 rounded-xl border border-white/20 bg-black/40 px-3 py-2 text-base disabled:opacity-60" />
    {channel === 'email' && <EmailSignaturePreview signature={signature} body={value} />}
    {missingInformation.length > 0 && <div className="text-sm text-amber-100"><p>Review before sending:</p><ul className="list-disc pl-5">{missingInformation.map((item, i) => <li key={i}>{item}</li>)}</ul></div>}
    {onRevise && <div className="space-y-2"><label className="block text-sm" htmlFor={revisionId}>Ask the model to revise this draft</label>
      <div className="flex flex-wrap gap-2"><input id={revisionId} value={instruction} onChange={event => setInstruction(event.target.value)} maxLength={2000}
        onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); if (!disabled && instruction.trim()) onRevise(instruction.trim()); } }}
        placeholder="Make it warmer, shorter, or add a detail" disabled={disabled} className="min-w-0 flex-1 rounded-xl border border-white/20 bg-black/40 px-3 py-2 text-base" />
        <button type="button" className="rounded-xl border border-white/20 px-3 py-2 text-sm disabled:opacity-50" disabled={disabled || !instruction.trim()}
          onClick={() => onRevise(instruction.trim())}>Revise draft</button></div></div>}
    {tooLong && <p role="alert">Shorten the {label === 'Message' ? 'email' : 'reply'} to this channel’s size limit.</p>}
  </>;
}
