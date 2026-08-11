// src/pages/Messages.tsx
import { useEffect, useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Loader2, Mail, MailOpen, Pencil, Reply, Send } from "lucide-react";
import { useAuth } from "../AuthContext";

type Message = {
  id: string | number;
  from_email: string;
  to_email?: string;
  first_name: string | null;
  last_name: string | null;
  subject: string | null;
  body: string;
  created_at: string;
  direction?: "sent" | "received";
  handled?: boolean;
  is_filtered?: boolean;
  filter_reasons?: string[];
  email_message_id?: string | null;
};

const API_BASE = "/api/email/messages";

function senderName(message: Message) {
  const name = [message.first_name, message.last_name].filter(Boolean).join(" ").trim();
  return name ? `${name} (${message.from_email})` : message.from_email;
}

function recipientLabel(message: Message) {
  return message.to_email || "Unknown recipient";
}

export default function MessagesPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user, loading: authLoading } = useAuth();

  const [messages, setMessages] = useState<Message[]>([]);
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
  const [replyBody, setReplyBody] = useState("");
  const [sending, setSending] = useState(false);
  const [replying, setReplying] = useState(false);

  useEffect(() => {
    if (!authLoading && !user) {
      navigate("/login", { replace: true });
    }
  }, [user, authLoading, navigate]);

  async function loadMessages(cancelled?: () => boolean) {
    setMessagesLoading(true);
    setError(null);
    try {
      const url = new URL(API_BASE, window.location.origin);
      if (showFiltered) {
        url.searchParams.set("includeFiltered", "true");
      }

      const res = await fetch(url.toString(), { credentials: "include" });
      if (!res.ok) {
        setError("Failed to load messages.");
        return;
      }

      const data = await res.json();
      if (cancelled?.()) return;

      const list: Message[] = data.messages ?? data;
      setMessages(list);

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
  }

  useEffect(() => {
    if (!user || authLoading) return;
    let cancelled = false;
    loadMessages(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [user, authLoading, showFiltered, searchParams]);

  const selected = messages.find((m) => m.id === selectedId) ?? null;

  async function handleSendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSending(true);
    setError(null);

    try {
      const res = await fetch(API_BASE, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to_email: toEmail, subject, body }),
      });

      if (!res.ok) {
        setError("Failed to send message.");
        return;
      }

      setToEmail("");
      setSubject("");
      setBody("");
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
      const res = await fetch(`${API_BASE}/${selected.id}/reply`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: replyBody }),
      });

      if (!res.ok) {
        setError("Failed to send reply.");
        return;
      }

      setReplyBody("");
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
    <div className="min-h-screen bg-black text-white">
      <header className="sticky top-[var(--site-nav-height,0px)] z-40 border-b border-white/10 bg-black/30 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 md:px-6">
          <a href="/" className="text-sm text-gray-200 hover:text-white">
            ← Home
          </a>
          <h1 className="text-lg font-semibold">Messages</h1>
          <div className="w-16" />
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 md:px-6">
        <section className="rounded-3xl border border-white/15 bg-white/10 p-4 backdrop-blur-xl md:p-6">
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

          <div className="mb-4 flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => setComposeOpen((current) => !current)}
              className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-black/30 px-3 py-1.5 text-xs text-white/80 transition hover:border-white/50 hover:bg-black/50"
            >
              <Pencil className="h-3.5 w-3.5" />
              {composeOpen ? "Close" : "New"}
            </button>
            <button
              type="button"
              onClick={handleReclassifyMessages}
              disabled={reclassifying || messagesLoading}
              className="rounded-full border border-white/20 bg-black/30 px-3 py-1.5 text-xs text-white/80 transition hover:border-white/50 hover:bg-black/50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {reclassifying ? "Re-filtering..." : "Re-filter"}
            </button>
            <button
              type="button"
              onClick={() => setShowFiltered((current) => !current)}
              className="rounded-full border border-white/20 bg-black/30 px-3 py-1.5 text-xs text-white/80 transition hover:border-white/50 hover:bg-black/50"
            >
              {showFiltered ? "Hide filtered" : "Show filtered"}
            </button>
          </div>

          {composeOpen && (
            <form onSubmit={handleSendMessage} className="mb-4 grid gap-3 rounded-2xl border border-white/15 bg-black/40 p-3">
              <input
                type="email"
                value={toEmail}
                onChange={(event) => setToEmail(event.target.value)}
                placeholder="To"
                required
                className="rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-sm text-white placeholder:text-white/40 focus:border-white/50 focus:outline-none"
              />
              <input
                value={subject}
                onChange={(event) => setSubject(event.target.value)}
                placeholder="Subject"
                className="rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-sm text-white placeholder:text-white/40 focus:border-white/50 focus:outline-none"
              />
              <textarea
                value={body}
                onChange={(event) => setBody(event.target.value)}
                placeholder="Message"
                required
                rows={5}
                className="rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-sm text-white placeholder:text-white/40 focus:border-white/50 focus:outline-none"
              />
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={sending}
                  className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white px-4 py-2 text-sm font-medium text-black transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                  Send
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

          {!messagesLoading && error && (
            <div className="rounded-2xl border border-red-500/60 bg-red-500/10 px-3 py-2 text-xs text-red-100">
              {error}
            </div>
          )}

          {!messagesLoading && !error && messages.length === 0 && (
            <p className="py-8 text-center text-sm text-white/70">No messages yet.</p>
          )}

          {!messagesLoading && !error && messages.length > 0 && (
            <div className="mt-4 grid gap-4 md:grid-cols-[minmax(0,0.45fr)_minmax(0,0.55fr)]">
              <div className="max-h-[32rem] space-y-2 overflow-y-auto pr-1">
                {messages.map((m) => {
                  const isActive = m.id === selectedId;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setSelectedId(m.id)}
                      className={`w-full rounded-2xl border px-3 py-3 text-left text-sm transition ${
                        isActive
                          ? "border-white/60 bg-white/20"
                          : "border-white/15 bg-black/40 hover:border-white/40 hover:bg-black/60"
                      }`}
                    >
                      <div className="mb-0.5 flex items-center justify-between gap-2">
                        <span className="truncate font-medium">{m.subject || "(No subject)"}</span>
                        <MailOpen className={`h-3.5 w-3.5 shrink-0 ${m.handled ? "text-emerald-300" : "text-white/40"}`} />
                      </div>
                      <div className="truncate text-xs text-white/60">
                        {m.direction === "sent" ? `To: ${recipientLabel(m)}` : `From: ${m.from_email}`}
                      </div>
                      {m.is_filtered && <div className="mt-1 text-[11px] text-amber-300">Filtered</div>}
                      <div className="mt-1 text-xs text-white/50">{new Date(m.created_at).toLocaleString()}</div>
                    </button>
                  );
                })}
              </div>

              <div className="rounded-2xl border border-white/15 bg-black/40 p-4 text-sm">
                {selected ? (
                  <>
                    <div className="mb-3 border-b border-white/10 pb-3">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-base font-semibold">{selected.subject || "(No subject)"}</h3>
                        <span className="rounded-full border border-white/15 bg-white/10 px-2 py-0.5 text-xs text-white/70">
                          {selected.direction === "sent" ? "Sent" : "Received"}
                        </span>
                      </div>
                      {selected.is_filtered && (
                        <div className="mt-2 inline-flex rounded-full border border-amber-300/40 bg-amber-300/10 px-2 py-0.5 text-xs text-amber-200">
                          Filtered by inbox rules
                        </div>
                      )}
                      <div className="mt-2 text-xs text-white/60">
                        From: <span className="font-mono">{senderName(selected)}</span>
                      </div>
                      <div className="mt-1 text-xs text-white/60">
                        To: <span className="font-mono">{recipientLabel(selected)}</span>
                      </div>
                      <div className="mt-1 text-xs text-white/50">{new Date(selected.created_at).toLocaleString()}</div>
                      {selected.is_filtered && selected.filter_reasons && selected.filter_reasons.length > 0 && (
                        <div className="mt-2 text-xs text-white/60">Filter reasons: {selected.filter_reasons.join(", ")}</div>
                      )}
                    </div>
                    <div className="whitespace-pre-wrap text-sm text-white/85">{selected.body}</div>
                    <form onSubmit={handleReply} className="mt-4 grid gap-3 border-t border-white/10 pt-4">
                      <textarea
                        value={replyBody}
                        onChange={(event) => setReplyBody(event.target.value)}
                        placeholder="Reply"
                        required
                        rows={4}
                        className="rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-sm text-white placeholder:text-white/40 focus:border-white/50 focus:outline-none"
                      />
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
              </div>
            </div>
          )}
        </section>
      </main>

      <footer className="mx-auto max-w-7xl px-4 py-10 text-center text-sm text-gray-400 md:px-6">
        © {new Date().getFullYear()} Waddell Sound & Lights
      </footer>
    </div>
  );
}
