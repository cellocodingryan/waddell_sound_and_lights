// src/pages/Messages.tsx
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, Loader2, Mail, MailOpen, Pencil, Reply, Send } from "lucide-react";
import { useAuth } from "../AuthContext";

import EmailConversation from "../components/messages/EmailConversation";
import ClientEmailInput from "../components/messages/ClientEmailInput";
import { decodeEmailHeader } from "../components/messages/emailDisplay";
import type { EmailThread, Message } from "../components/messages/messageTypes";
import ReplyDraftControls from "../components/messages/ReplyDraftControls";
import ReplyDraftReview from "../components/messages/ReplyDraftReview";
import InstagramInbox from "../components/messages/InstagramInbox";
import EmailSignaturePreview from '../components/messages/EmailSignaturePreview';
import NewEmailDraft from '../components/messages/NewEmailDraft';
import { aiJobRequest } from '../components/messages/aiJobs';

const API_BASE = "/api/email/messages";

export default function MessagesPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const channel = searchParams.get("channel") === "instagram" ? "instagram" : "email";
  const { user, loading: authLoading } = useAuth();

  const [messages, setMessages] = useState<Message[]>([]);
  const [threads, setThreads] = useState<EmailThread[]>([]);
  const [sender, setSender] = useState<{ address: string; name: string } | null>(null);
  const [emailEnabled, setEmailEnabled] = useState(true);
  const [signature, setSignature] = useState('');
  const [selectedId, setSelectedId] = useState<string | number | null>(null);
  const [messagesLoading, setMessagesLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showFiltered, setShowFiltered] = useState(searchParams.get("showFiltered") === "true");
  const [reclassifying, setReclassifying] = useState(false);
  const [reclassifyMessage, setReclassifyMessage] = useState<string | null>(null);
  const [composeOpen, setComposeOpen] = useState(false);
  const [toEmail, setToEmail] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [savedComposeStatus, setSavedComposeStatus] = useState<string | null>(null);
  const [composeJobId, setComposeJobId] = useState<string | null>(null);
  const [composeGenerated, setComposeGenerated] = useState(false);
  const [composeBusy, setComposeBusy] = useState(false);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [viewingMessage, setViewingMessage] = useState(Boolean(searchParams.get("message")));
  const detailsRef = useRef<HTMLElement>(null);
  const listRef = useRef<HTMLElement>(null);
  const [sending, setSending] = useState(false);
  const [replying, setReplying] = useState(false);

  useEffect(() => {
    if (!authLoading && !user) {
      navigate("/login", { replace: true });
    }
  }, [user, authLoading, navigate]);

  useEffect(() => {
    if (!user || !emailEnabled || composeOpen) return;
    let cancelled = false;
    const check = () => { void aiJobRequest('/latest?kind=compose').then(data => {
      if (!cancelled) setSavedComposeStatus(data.job && !data.job.archived_at ? data.job.status : null);
    }).catch(() => {}); };
    check(); const timer = window.setInterval(check, 5000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [user, emailEnabled, composeOpen]);

  const loadMessages = useCallback(async (cancelled?: () => boolean) => {
    setMessagesLoading(true);
    setError(null);
    try {
      const url = new URL(API_BASE, window.location.origin);
      if (showFiltered) {
        url.searchParams.set("includeFiltered", "true");
      }

      const res = await fetch(url.toString(), { credentials: "include" });
      if (!res.ok) {
        if (!cancelled?.()) setError("Failed to load messages.");
        return;
      }

      const data = await res.json();
      if (cancelled?.()) return;

      const list: Message[] = Array.isArray(data.messages) ? data.messages : Array.isArray(data) ? data : [];
      setMessages(list);
      setSender(data.sender || null);
      setEmailEnabled(data.email_enabled !== false);
      setSignature(data.email_signature || '');
      setThreads(data.conversations || list.map(message => ({ key: String(message.id), messages: [message],
        latest_incoming_id: message.direction === 'sent' ? null : message.id,
        needs_reply: message.direction !== 'sent', history_incomplete: true })));

      const requestedMessageId = searchParams.get("message");
      const matchingMessage = requestedMessageId
        ? list.find((message) => String(message.id) === requestedMessageId)
        : null;

      setSelectedId((current) => {
        if (matchingMessage) return matchingMessage.id;
        if (list.some((message) => message.id === current)) return current;
        return list[0]?.id ?? null;
      });
    } catch {
      if (!cancelled?.()) setError("Unable to reach the server.");
    } finally {
      if (!cancelled?.()) setMessagesLoading(false);
    }
  }, [showFiltered, searchParams]);

  useEffect(() => {
    if (!user || authLoading) return;
    let cancelled = false;
    loadMessages(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [user, authLoading, loadMessages]);

  useEffect(() => {
    if (!emailEnabled && channel === 'instagram') setSearchParams(current => { current.set('channel', 'email'); return current; }, { replace: true });
  }, [emailEnabled, channel, setSearchParams]);

  const selected = messages.find((m) => m.id === selectedId) ?? null;
  const thread = threads.find(item => item.messages.some(message => message.id === selectedId) || item.message_ids?.includes(selectedId!));
  const replyKey = thread?.key || String(selectedId);
  const replyParentId = thread?.latest_incoming_id || selectedId;
  const replyDraft = replyDrafts[replyKey] || "";
  const replyParent = thread?.messages.find(message => message.id === replyParentId) || selected;
  const replyByEmail = emailEnabled && replyParent?.delivery_channel !== 'platform';
  const canDraftReply = replyByEmail && !selected?.is_filtered && !replyParent?.is_filtered
    && Boolean(thread?.needs_reply && thread.latest_incoming_id && thread.messages.at(-1)?.direction !== 'sent')
    && thread?.can_draft_reply !== false;

  function showMessage(id: string | number) {
    setSelectedId(id);
    setSearchParams(current => { current.set("message", String(id)); return current; }, { replace: true });
    setViewingMessage(true);
    if (window.matchMedia("(max-width: 767px)").matches) {
      requestAnimationFrame(() => {
        detailsRef.current?.focus({ preventScroll: true });
        detailsRef.current?.scrollIntoView({ block: "start" });
      });
    }
  }

  function backToInbox() {
    setViewingMessage(false);
    requestAnimationFrame(() => {
      listRef.current?.focus({ preventScroll: true });
      listRef.current?.scrollIntoView({ block: "start" });
    });
  }

  async function sendError(res: Response, fallback: string) {
    const data = await res.json().catch(() => null);
    return data?.message || fallback;
  }

  async function handleSendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending || composeBusy || !body.trim()) return;
    const aiEmail = emailEnabled && composeGenerated;
    const footer = signature.trim() && !body.trimEnd().endsWith(signature.trim()) ? `\n\n-- \n${signature.trim()}` : '';
    if (aiEmail && !window.confirm(`Approve and send this email to ${toEmail}?\n\nSubject: ${subject}\n\n${body}${footer}`)) return;
    setSending(true);
    setError(null);

    try {
      const res = await fetch(API_BASE, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to_email: toEmail, subject, body, ...(composeJobId ? { ai_job_id: composeJobId } : {}), ...(aiEmail ? { expected_email_signature: signature, expected_from_address: sender?.address } : {}) }),
      });

      if (!res.ok) {
        setError(await sendError(res, "Failed to send message."));
        return;
      }

      setToEmail("");
      setSubject("");
      setBody("");
      setComposeGenerated(false);
      setComposeJobId(null);
      setComposeOpen(false);
      await loadMessages();
    } catch {
      setError("Unable to send the message right now.");
    } finally {
      setSending(false);
    }
  }

  async function handleReply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    setReplying(true);
    setError(null);

    try {
      const res = await fetch(`${API_BASE}/${replyParentId}/reply`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: replyDraft }),
      });

      if (!res.ok) {
        setError(await sendError(res, "Failed to send reply."));
        return;
      }

      setReplyDrafts((current) => ({ ...current, [replyKey]: "" }));
      await loadMessages();
    } catch {
      setError("Unable to send the reply right now.");
    } finally {
      setReplying(false);
    }
  }

  async function handleReclassifyMessages() {
    setReclassifying(true);
    setReclassifyMessage(null);
    setError(null);

    try {
      const res = await fetch("/api/email/messages/reclassify", {
        method: "POST",
        credentials: "include",
      });

      const data = await res.json();

      if (!res.ok) {
        setError("Failed to re-filter messages.");
        return;
      }

      setReclassifyMessage(
        `Re-filtered ${data.total} messages using the latest rules. ${data.filtered} marked as filtered.`
      );
      await loadMessages();
    } catch {
      setError("Unable to re-filter messages right now.");
    } finally {
      setReclassifying(false);
    }
  }

  return (
    <div className="min-h-screen min-w-0 bg-black text-white">
      <header className="sticky top-[var(--site-nav-height,0px)] z-40 border-b border-white/10 bg-black/30 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 md:px-6">
          <a href="/" className="text-sm text-gray-200 hover:text-white">
            ← Home
          </a>
          <h1 className="text-lg font-semibold">Messages</h1>
          <div className="w-16" />
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-2 py-4 sm:px-4 md:px-6">
        <nav aria-label="Message channels" className="mb-4 flex gap-2">
          {((emailEnabled ? ["email", "instagram"] : ["email"]) as ('email' | 'instagram')[]).map((value) => <button key={value} type="button" aria-pressed={channel === value}
            onClick={() => setSearchParams((current) => { current.set("channel", value); return current; })}
            className={`min-h-11 rounded-full border px-5 py-2 text-sm ${channel === value ? "border-white/60 bg-white text-black" : "border-white/20 bg-white/5 text-white/80 hover:bg-white/10"}`}>
            {value === "email" ? emailEnabled ? "Email" : "Messages" : "Instagram"}
          </button>)}
        </nav>
        {user && !authLoading && emailEnabled && <ReplyDraftControls />}
        {user && !authLoading && emailEnabled && <InstagramInbox active={channel === "instagram"} />}
        {channel === "email" && <section className="rounded-3xl border border-white/15 bg-white/10 p-3 backdrop-blur-xl sm:p-4 md:p-6">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-xl font-semibold">
                <Mail className="h-5 w-5" />
                <span>Inbox</span>
              </h2>
            </div>
            <span className="text-xs text-white/60">
              {messages.length} message{messages.length === 1 ? "" : "s"}
            </span>
          </div>

          {!emailEnabled && <p className="mb-4 text-sm text-white/70">Messages are delivered here on the platform to registered users.</p>}
          <div className="mb-4 flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => setComposeOpen((current) => !current)}
              aria-expanded={composeOpen}
              className="inline-flex items-center gap-2 min-h-11 rounded-full border border-white/20 bg-black/30 px-3 py-2 text-xs text-white/80 transition hover:border-white/50 hover:bg-black/50"
            >
              <Pencil className="h-3.5 w-3.5" />
              {composeOpen ? "Close" : "New"}
            </button>
            <button type="button" disabled={messagesLoading} onClick={() => void loadMessages()}
              className="min-h-11 rounded-full border border-white/20 px-3 text-xs disabled:opacity-50">{emailEnabled ? 'Refresh email' : 'Refresh messages'}</button>
            {emailEnabled && <button
              type="button"
              onClick={handleReclassifyMessages}
              disabled={reclassifying || messagesLoading}
              className="min-h-11 rounded-full border border-white/20 bg-black/30 px-3 py-2 text-xs text-white/80 transition hover:border-white/50 hover:bg-black/50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {reclassifying ? "Re-filtering..." : "Re-filter"}
            </button>}
            {emailEnabled && <button
              type="button"
              onClick={() => setShowFiltered((current) => !current)}
              className="min-h-11 rounded-full border border-white/20 bg-black/30 px-3 py-2 text-xs text-white/80 transition hover:border-white/50 hover:bg-black/50"
            >
              {showFiltered ? "Hide filtered" : "Show filtered"}
            </button>}
          </div>

          {!composeOpen && savedComposeStatus && emailEnabled && <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-violet-300/30 p-3 text-sm">
            <p role="status">Saved AI email draft · {savedComposeStatus}</p><button type="button" className="rounded-xl border border-white/20 px-3 py-2" onClick={() => setComposeOpen(true)}>Resume AI email draft</button>
          </div>}
          {composeOpen && (
            <form onSubmit={handleSendMessage} className="mb-4 grid gap-3 rounded-2xl border border-white/15 bg-black/40 p-3">
              <p className="break-all text-xs text-white/70">From: {sender?.address || user?.email}</p>
              {emailEnabled ? <ClientEmailInput value={toEmail} onChange={setToEmail} disabled={sending || composeBusy} />
                : <label className="text-sm">To (platform user’s email)<input type="email" aria-label="To" required value={toEmail} onChange={event => setToEmail(event.target.value)} disabled={sending}
                    className="mt-2 w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-base" /></label>}
              {emailEnabled ? <NewEmailDraft recipient={toEmail} subject={subject} body={body} signature={signature} generated={composeGenerated} sending={sending}
                onRecipientChange={setToEmail} onJobChange={setComposeJobId} onSubjectChange={setSubject} onBodyChange={setBody} onGeneratedChange={setComposeGenerated} onBusyChange={setComposeBusy} /> : <><input
                value={subject}
                onChange={(event) => setSubject(event.target.value)}
                aria-label="Subject"
                placeholder="Subject"
                className="min-w-0 rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-base md:text-sm text-white placeholder:text-white/40 focus:border-white/50 focus:outline-none"
              />
              <textarea
                value={body}
                onChange={(event) => setBody(event.target.value)}
                aria-label="Message"
                placeholder="Message"
                required
                disabled={sending}
                rows={5}
                className="min-w-0 rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-base md:text-sm text-white placeholder:text-white/40 focus:border-white/50 focus:outline-none"
              /></>}
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={sending || composeBusy || !body.trim() || emailEnabled && (new TextEncoder().encode(body).byteLength > 12000 || composeGenerated && !subject.trim())}
                  className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white px-4 py-2 text-sm font-medium text-black transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                  {emailEnabled && composeGenerated ? 'Approve and send email' : 'Send'}
                </button>
              </div>
            </form>
          )}

          {reclassifyMessage && (
            <div className="mb-4 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-100">
              {reclassifyMessage}
            </div>
          )}

          {messagesLoading && (
            <div className="flex items-center justify-center py-10">
              <div className="inline-flex items-center gap-2 rounded-2xl border border-white/15 bg-black/40 px-4 py-2 text-sm text-white/80">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Loading messages...</span>
              </div>
            </div>
          )}

          {error && (
            <div role="alert" className="mb-4 rounded-2xl border border-red-500/60 bg-red-500/10 px-3 py-2 text-xs text-red-100">
              {error}
            </div>
          )}

          {!messagesLoading && !error && messages.length === 0 && (
            <p className="py-8 text-center text-sm text-white/70">No messages yet.</p>
          )}

          {!messagesLoading && messages.length > 0 && (
            <div className="mt-4 grid gap-4 md:grid-cols-[minmax(0,0.45fr)_minmax(0,0.55fr)]">
              <nav ref={listRef} tabIndex={-1} aria-label="Message list" className={`${viewingMessage ? "hidden md:block" : "block"} min-w-0 scroll-mt-[calc(var(--site-nav-height,0px)+4rem)] space-y-2 md:max-h-[70dvh] md:overflow-y-auto md:pr-1`}>
                {threads.map((conversation) => {
                  const m = conversation.messages.at(-1)!;
                  const isActive = conversation.key === thread?.key;
                  return (
                    <button
                      key={conversation.key}
                      type="button"
                      onClick={() => showMessage(m.id)}
                      aria-pressed={isActive}
                      className={`w-full rounded-2xl border px-3 py-3 text-left text-sm transition ${
                        isActive
                          ? "border-white/60 bg-white/20"
                          : "border-white/15 bg-black/40 hover:border-white/40 hover:bg-black/60"
                      }`}
                    >
                      <div className="mb-0.5 flex items-center justify-between gap-2">
                        <span className="truncate font-medium">{decodeEmailHeader(m.subject) || "(No subject)"}</span>
                        <MailOpen className={`h-3.5 w-3.5 shrink-0 ${m.handled ? "text-emerald-300" : "text-white/40"}`} />
                      </div>
                      <div className="truncate text-xs text-white/60">
                        {m.direction === "sent" ? `To: ${m.to_email || "Unknown recipient"}` : `From: ${m.from_email}`}
                      </div>
                      <div className="mt-1 text-xs text-white/70">{conversation.messages.length} message{conversation.messages.length === 1 ? '' : 's'} · {conversation.needs_reply ? 'Needs reply' : 'Replied / sent'}</div>
                      {m.is_filtered && <div className="mt-1 text-[11px] text-amber-300">Filtered</div>}
                      <div className="mt-1 text-xs text-white/50">{new Date(m.created_at).toLocaleString()}</div>
                    </button>
                  );
                })}
              </nav>

              <article ref={detailsRef} tabIndex={-1} aria-label="Message details" className={`${viewingMessage ? "block" : "hidden md:block"} min-w-0 scroll-mt-[calc(var(--site-nav-height,0px)+4rem)] rounded-2xl border border-white/15 bg-black/40 p-3 text-sm sm:p-4 [overflow-wrap:anywhere]`}>
                <button type="button" onClick={backToInbox} className="mb-3 inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/20 px-3 text-sm md:hidden">
                  <ArrowLeft className="h-4 w-4" />Back to inbox
                </button>
                {selected ? (
                  <>
                    <h3 className="mb-3 text-base font-semibold">{decodeEmailHeader(selected.subject) || "(No subject)"}</h3>
                    {thread && <EmailConversation thread={thread} selectedId={selectedId} />}
                    {canDraftReply && <ReplyDraftReview key={thread?.key || String(selected.id)} channel="email" sourceId={String(replyParentId)} emailSignature={signature} onSent={() => { void loadMessages(); }} />}
                    <form onSubmit={handleReply} className="mt-4 grid gap-3 border-t border-white/10 pt-4">
                      <p className="break-all text-xs text-white/70">{replyByEmail ? `From: ${sender?.address || user?.email}` : `Delivered on the platform as ${user?.email}`}</p>
                      <textarea
                        value={replyDraft}
                        onChange={(event) => setReplyDrafts((current) => ({ ...current, [replyKey]: event.target.value }))}
                        aria-label="Reply"
                        placeholder="Reply"
                        required
                        disabled={replying}
                        rows={4}
                        className="min-w-0 rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-base md:text-sm text-white placeholder:text-white/40 focus:border-white/50 focus:outline-none"
                      />
                      {replyByEmail && <EmailSignaturePreview signature={signature} body={replyDraft} />}
                      <div className="flex justify-end">
                        <button
                          type="submit"
                          disabled={replying}
                          className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white px-4 py-2 text-sm font-medium text-black transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {replying ? <Loader2 className="h-4 w-4 animate-spin" /> : <Reply className="h-4 w-4" />}
                          Reply
                        </button>
                      </div>
                    </form>
                  </>
                ) : (
                  <p className="text-sm text-white/70">Select a message from the list to view its details.</p>
                )}
              </article>
            </div>
          )}
        </section>}
      </main>

      <footer className="mx-auto max-w-7xl px-4 py-10 text-center text-sm text-gray-400 md:px-6">
        © {new Date().getFullYear()} Waddell Sound & Lights
      </footer>
    </div>
  );
}
