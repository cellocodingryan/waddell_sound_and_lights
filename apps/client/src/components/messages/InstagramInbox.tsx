import { useEffect, useRef, useState, type FormEvent } from "react";
import ReplyDraftReview from "./ReplyDraftReview";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowLeft, Instagram, Loader2, RefreshCw, Send } from "lucide-react";

type Conversation = { id: string; participant: { id: string; username: string } | null; updated_at?: string };
type InstagramMessage = { id: string; text: string; created_at: string; direction: "sent" | "received"; attachments: { id: string; url: string }[] };
type Inbox = { conversations: Conversation[]; next_cursor: string | null; username: string | null };
type Thread = { conversation: Conversation; messages: InstagramMessage[] };
const base = "/api/instagram/conversations";
const button = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-white/20 px-3 py-2 text-sm hover:bg-white/10 disabled:opacity-50";
class ApiError extends Error {}

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const sending = options.method === "POST";
  const deliveryNote = sending ? " Delivery is unconfirmed. Refresh the conversation and check Instagram before sending again. Your draft has been kept." : " Refresh the page and try again.";
  const expiredSession = sending ? "Your sign-in expired. Copy your draft before signing in again." : "Your sign-in expired. Sign in again, then refresh.";
  let response: Response;
  try {
    response = await fetch(url, { credentials: "include", ...options });
  } catch {
    throw new ApiError(`Could not reach this website's messaging server.${deliveryNote}`);
  }
  if (response.status === 401) throw new ApiError(expiredSession);
  let data;
  try {
    data = await response.json();
  } catch {
    // A proxy, login redirect, or missing route may return HTML. Never expose
    // the response body or turn a failed JSON parse into a Meta delivery error.
    throw new ApiError(`This website's messaging server returned an unreadable response (HTTP ${response.status}).${deliveryNote}`);
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new ApiError(`This website's messaging server returned an unexpected response (HTTP ${response.status}).${deliveryNote}`);
  }
  if (!response.ok) {
    const knownErrors: Record<string, string> = {
      api_not_found: "This server does not have the Instagram messaging endpoint. Update and restart the backend, then refresh.",
      unauthorized: expiredSession,
      server_error: `This website's messaging server failed (HTTP ${response.status}).${deliveryNote}`,
    };
    const message = typeof data.error === "string" ? knownErrors[data.error] || data.error : `The messaging request failed (HTTP ${response.status}).${deliveryNote}`;
    throw new ApiError(message);
  }
  return data;
}

function attachmentUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : undefined;
  } catch { return undefined; }
}

export default function InstagramInbox({ active }: { active: boolean }) {
  const [searchParams] = useSearchParams();
  const [inbox, setInbox] = useState<Inbox | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(searchParams.get("conversation"));
  const [thread, setThread] = useState<Thread | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [threadError, setThreadError] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [sending, setSending] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [viewingThread, setViewingThread] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [threadRefresh, setThreadRefresh] = useState(0);
  const [loadedRefresh, setLoadedRefresh] = useState(-1);
  const detailsRef = useRef<HTMLElement>(null);
  const listRef = useRef<HTMLElement>(null);
  const currentThread = thread?.conversation.id === selectedId ? thread : null;
  const draft = selectedId ? drafts[selectedId] || "" : "";
  const draftBytes = new TextEncoder().encode(draft.trim()).byteLength;
  const draftTooLong = draftBytes > 1000;
  const loading = refresh !== loadedRefresh;

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    request<Inbox>(base, { signal: controller.signal }).then((data) => {
      setInbox(data);
      setSelectedId((current) => data.conversations.some((item) => item.id === current) ? current : searchParams.get("conversation") || data.conversations[0]?.id || null);
      setError(null);
    }).catch((err: Error) => { if (!controller.signal.aborted) setError(err.message); })
      .finally(() => { if (!controller.signal.aborted) setLoadedRefresh(refresh); });
    return () => controller.abort();
  }, [active, refresh, searchParams]);

  useEffect(() => {
    if (!active || !selectedId) return;
    const controller = new AbortController();
    request<Thread>(`${base}/${encodeURIComponent(selectedId)}/messages`, { signal: controller.signal }).then((data) => {
      setThread(data);
      setThreadError(null);
    }).catch((err: Error) => { if (!controller.signal.aborted) { setThread(null); setThreadError(err.message); } });
    return () => controller.abort();
  }, [active, selectedId, refresh, threadRefresh]);

  async function loadMore() {
    if (!inbox?.next_cursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const data = await request<Inbox>(`${base}?after=${encodeURIComponent(inbox.next_cursor)}`);
      setInbox((current) => current ? { ...data, conversations: [...new Map([...current.conversations, ...data.conversations].map((item) => [item.id, item])).values()] } : data);
      setError(null);
    } catch (err) { setError(err instanceof Error ? err.message : "Could not load more conversations."); }
    finally { setLoadingMore(false); }
  }

  function selectConversation(id: string) {
    setSelectedId(id);
    setThreadError(null);
    setSendError(null);
    setSent(false);
    setViewingThread(true);
    if (window.matchMedia("(max-width: 767px)").matches) requestAnimationFrame(() => detailsRef.current?.focus());
  }

  async function reply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedId || !currentThread || sending || !draftBytes || draftTooLong) return;
    const id = selectedId;
    setSending(true);
    setSendError(null);
    setSent(false);
    try {
      const result = await request<{ sent?: boolean; message_id?: string }>(`${base}/${encodeURIComponent(id)}/reply`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: draft }),
      });
      if (result.sent !== true || typeof result.message_id !== "string" || !result.message_id) {
        throw new ApiError("The messaging server did not confirm that the reply was accepted. Refresh the conversation and check Instagram before sending again. Your draft has been kept.");
      }
      setDrafts((current) => ({ ...current, [id]: "" }));
      setSent(true);
      setThreadRefresh((value) => value + 1);
    } catch (err) {
      setSendError(err instanceof ApiError ? err.message
        : "Instagram did not confirm delivery. Refresh the conversation and check Instagram before sending again.");
    } finally { setSending(false); }
  }

  return <section hidden={!active} aria-label="Instagram inbox" className="min-w-0 rounded-3xl border border-white/15 bg-white/10 p-3 sm:p-4 md:p-6">
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <h2 className="flex items-center gap-2 text-xl font-semibold"><Instagram className="h-5 w-5" />Instagram inbox</h2>
      <button type="button" className={button} disabled={loading || sending || loadingMore} onClick={() => setRefresh((value) => value + 1)}>
        <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />Refresh
      </button>
    </div>
    {inbox?.username && <p className="mb-3 text-sm text-white/60">@{inbox.username}</p>}
    <p className="mb-4 text-sm text-white/60">Reply to existing Instagram conversations. Refresh to check for new messages.</p>
    {loading && <p role="status" className="mb-3 flex items-center gap-2 text-sm"><Loader2 className="h-4 w-4 animate-spin" />Loading Instagram conversations...</p>}
    {error && <div role="alert" className="mb-4 rounded-xl border border-red-400/40 bg-red-500/10 p-3 text-sm text-red-100">
      <p>{error}</p><Link to="/settings" className="mt-2 inline-block underline">Instagram settings</Link>
    </div>}
    {!loading && !error && inbox?.conversations.length === 0 && <p className="py-8 text-center text-sm text-white/70">No Instagram conversations yet.</p>}
    {Boolean(inbox?.conversations.length) && <div className="grid min-w-0 gap-4 md:grid-cols-[minmax(0,0.4fr)_minmax(0,0.6fr)]">
      <nav ref={listRef} tabIndex={-1} aria-label="Instagram conversations" className={`${viewingThread ? "hidden md:block" : "block"} min-w-0 space-y-2 md:max-h-[70dvh] md:overflow-y-auto`}>
        {inbox?.conversations.map((item) => <button key={item.id} type="button" disabled={sending} aria-pressed={selectedId === item.id}
          onClick={() => selectConversation(item.id)} className={`block min-h-14 w-full rounded-2xl border p-3 text-left ${selectedId === item.id ? "border-white/60 bg-white/20" : "border-white/15 bg-black/40 hover:bg-white/10"} disabled:opacity-50`}>
          <span className="block truncate text-sm font-medium">@{item.participant?.username || "Instagram user"}</span>
          {item.updated_at && <time className="mt-1 block text-xs text-white/50">{new Date(item.updated_at).toLocaleString()}</time>}
        </button>)}
        {inbox?.next_cursor && <button type="button" className={`${button} w-full`} disabled={loadingMore || loading || sending} onClick={loadMore}>{loadingMore ? "Loading..." : "Load more conversations"}</button>}
      </nav>
      <article ref={detailsRef} tabIndex={-1} aria-label="Instagram conversation" className={`${viewingThread ? "block" : "hidden md:block"} min-w-0 rounded-2xl border border-white/15 bg-black/40 p-3 sm:p-4 [overflow-wrap:anywhere]`}>
        <button type="button" className={`${button} mb-3 md:hidden`} onClick={() => { setViewingThread(false); requestAnimationFrame(() => listRef.current?.focus()); }}><ArrowLeft className="h-4 w-4" />Back to Instagram inbox</button>
        {threadError && <p role="alert" className="mb-3 text-sm text-red-200">{threadError}</p>}
        {!currentThread && !threadError && <p role="status" className="text-sm text-white/70">Loading conversation...</p>}
        {currentThread && <>
          <h3 className="mb-3 font-semibold">@{currentThread.conversation.participant?.username}</h3>
          <p className="mb-3 text-xs text-white/50">Showing up to 20 recent messages.</p>
          <div className="max-h-[55dvh] space-y-3 overflow-y-auto" aria-label="Instagram message history">
            {currentThread.messages.length === 0 && <p className="text-sm text-white/60">No messages available in this conversation.</p>}
            {currentThread.messages.map((message) => <div id={`instagram-message-${encodeURIComponent(message.id)}`} key={message.id} className={`max-w-[95%] rounded-2xl p-3 text-sm ${message.direction === "sent" ? "ml-auto bg-white/15" : "mr-auto bg-white/5"}`}>
              <span className="mb-1 block text-xs text-white/50">{message.direction === "sent" ? (inbox?.username ? `@${inbox.username} (your business)` : "Your business") : `@${currentThread.conversation.participant?.username}`}</span>
              <p className="whitespace-pre-wrap">{message.text || (message.attachments.length ? "Attachment" : "View this message in Instagram.")}</p>
              {message.attachments.map((attachment, index) => attachmentUrl(attachment.url) && <a key={attachment.id || index} href={attachmentUrl(attachment.url)} target="_blank" rel="noopener noreferrer" className="mt-2 block underline">Open attachment {index + 1}</a>)}
              <time className="mt-2 block text-xs text-white/40">{new Date(message.created_at).toLocaleString()}</time>
            </div>)}
          </div>
          {currentThread.messages.at(-1)?.direction === 'received' && <ReplyDraftReview key={selectedId!} channel="instagram" sourceId={selectedId!} onSent={() => setThreadRefresh(value => value + 1)} />}
          <form onSubmit={reply} className="mt-4 space-y-3 border-t border-white/10 pt-4">
            <textarea aria-label="Instagram reply" aria-invalid={draftTooLong} aria-describedby="instagram-reply-size" placeholder="Reply on Instagram" rows={4} required disabled={sending}
              value={draft} onChange={(event) => setDrafts((current) => ({ ...current, [selectedId!]: event.target.value }))}
              className="w-full min-w-0 rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-base focus:border-white/50 focus:outline-none disabled:opacity-50 md:text-sm" />
            <div className="flex flex-wrap items-center justify-between gap-2"><span id="instagram-reply-size" className={`text-xs ${draftTooLong ? "text-red-200" : "text-white/50"}`}>{draftBytes.toLocaleString()}/1,000 bytes</span>
              <button type="submit" className={`${button} bg-white text-black hover:bg-white/90`} disabled={sending || !draftBytes || draftTooLong}>
                {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} {sending ? "Sending..." : "Send Instagram reply"}
              </button>
            </div>
            {draftTooLong && <p className="text-sm text-red-200">Shorten this reply to 1,000 UTF-8 bytes or fewer. Emoji and accented characters can use multiple bytes.</p>}
            {sendError && <p role="alert" className="text-sm text-red-200">{sendError}</p>}
            {sent && <p role="status" className="text-sm text-emerald-200">Reply sent.</p>}
          </form>
        </>}
      </article>
    </div>}
  </section>;
}
