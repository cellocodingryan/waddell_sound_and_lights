import EmailBody from './EmailBody';
import type { EmailThread, Message } from './messageTypes';

function Entry({ message, latest }: { message: Message; latest: boolean }) {
  return <section aria-label={`${message.direction === 'sent' ? 'Sent' : 'Received'} message`} id={`email-message-${message.id}`}
    className={`min-w-0 rounded-xl border p-3 ${message.direction === 'sent' ? 'border-sky-300/30 bg-sky-500/10 md:ml-5' : 'border-white/20 bg-white/5 md:mr-5'}`}>
    <div className="mb-3 space-y-1 border-b border-white/10 pb-2 text-xs text-white/70">
      <p className="font-semibold text-white">{message.direction === 'sent' ? 'Sent reply' : 'Received'}{latest ? ' · Latest incoming message' : ''}</p>
      {message.delivery_channel === 'platform' && <p>Delivered on the platform</p>}
      {message.is_filtered && <p className="text-amber-200">Filtered by inbox rules{message.filter_reasons?.length ? ` · ${message.filter_reasons.join(', ')}` : ''}</p>}
      <p>From: {message.from_email}</p><p>To: {message.email_to_header || message.to_email || 'Unknown recipient'}</p>
      {message.email_cc_header && <p>Cc: {message.email_cc_header}</p>}
      <time dateTime={message.sent_at || message.created_at}>{new Date(message.sent_at || message.created_at).toLocaleString()}</time>
    </div>
    {message.delivery_channel === 'platform' ? <p className="whitespace-pre-wrap break-words">{message.body}</p>
      : <EmailBody message={message.has_quoted_history ? { ...message, body: message.display_body ?? message.new_text ?? '(Quoted history only; open the original below.)' } : message} />}
    {Boolean(message.quoted_messages?.length) && <section aria-label="Earlier messages quoted in this email" className="mt-4 space-y-2 border-t border-white/15 pt-3">
      <h4 className="text-sm font-semibold">Earlier messages in this email</h4>
      <p className="text-xs text-white/60">Recovered from quoted history. These are not separate delivery records.</p>
      {message.quoted_messages?.map(quote => <details key={quote.id} className="rounded-xl border border-white/15 p-3">
        <summary className="cursor-pointer text-xs">Quoted email · {quote.from_email || 'Sender not included'}{quote.date_label ? ` · ${quote.date_label}` : ''}</summary>
        <section aria-label="Quoted email message" className="mt-3 space-y-2">
          <p className="text-xs">From: {quote.from_email || quote.from_label || 'Not included'}</p>
          {quote.to_email && <p className="text-xs">To: {quote.to_email}</p>}
          {quote.subject && <p className="text-xs">Subject: {quote.subject}</p>}
          <EmailBody message={{ ...message, body: quote.body }} />
        </section>
      </details>)}
    </section>}
    {message.has_quoted_history && <details className="mt-3 rounded-lg border border-white/15 p-3">
      <summary className="cursor-pointer">Show full original and quoted history</summary><div className="mt-3"><EmailBody message={message} /></div>
    </details>}
    {message.has_raw_email && <a href={`/api/email/messages/${encodeURIComponent(String(message.id))}/original`} className="mt-3 block text-xs underline">Download original email with attachments (.eml)</a>}
  </section>;
}
export default function EmailConversation({ thread, selectedId }: { thread: EmailThread; selectedId: string | number | null }) {
  return <section aria-label="Email conversation history" className="space-y-3">
    <p role="status" className="rounded-lg border border-white/15 p-3 text-sm">{thread.latest_incoming_id
      ? thread.needs_reply ? 'Latest incoming message needs a reply.' : 'A sent reply follows the latest incoming message.'
      : 'This conversation contains sent messages only.'}</p>
    {thread.history_incomplete && <p className="text-xs text-amber-200">Some earlier history or email headers are missing. Only available messages are shown and used for AI drafts.</p>}
    {thread.messages.map((message, index) => index < thread.messages.length - 3 && message.id !== selectedId && message.id !== thread.latest_incoming_id
      ? <details key={message.id} className="rounded-xl border border-white/15 p-3">
        <summary className="cursor-pointer text-xs">{message.direction === 'sent' ? 'Sent reply' : 'Received'} · {message.from_email} · {new Date(message.sent_at || message.created_at).toLocaleString()}</summary>
        <div className="mt-3"><Entry message={message} latest={message.id === thread.latest_incoming_id} /></div>
      </details>
      : <Entry key={message.id} message={message} latest={message.id === thread.latest_incoming_id} />)}
  </section>;
}
