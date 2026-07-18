// src/pages/Messages.tsx
import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Mail, MailOpen, Loader2 } from "lucide-react";
import { useAuth } from "../AuthContext";

type Message = {
  id: string | number;
  from_email: string;
  first_name: string;
  last_name: string;
  subject: string;
  body: string;
  created_at: string;
  handled?: boolean;
  is_filtered?: boolean;
  filter_reasons?: string[];
};

const API_BASE = "/api/email/messages"; // adjust to your backend route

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

  // redirect to login only after auth has finished checking
  useEffect(() => {
    if (!authLoading && !user) {
      navigate("/login", { replace: true });
    }
  }, [user, authLoading, navigate]);

  // load messages once we know the user is logged in
  useEffect(() => {
    if (!user || authLoading) return;

    let cancelled = false;

    async function loadMessages() {
      setMessagesLoading(true);
      setError(null);
      try {
        const url = new URL(API_BASE, window.location.origin);
        if (showFiltered) {
          url.searchParams.set("includeFiltered", "true");
        }

        const res = await fetch(url.toString(), {
          credentials: "include",
        });
        if (!res.ok) {
          setError("Failed to load messages.");
          return;
        }
        const data = await res.json();
        if (cancelled) return;

        const list: Message[] = data.messages ?? data;
        setMessages(list);

        const requestedMessageId = searchParams.get("message");
        const matchingMessage = requestedMessageId
          ? list.find((message) => String(message.id) === requestedMessageId)
          : null;

        if (matchingMessage) {
          setSelectedId(matchingMessage.id);
        } else if (list.length > 0) {
          setSelectedId(list[0].id);
        } else {
          setSelectedId(null);
        }
      } catch {
        if (!cancelled) setError("Unable to reach the server.");
      } finally {
        if (!cancelled) setMessagesLoading(false);
      }
    }

    loadMessages();

    return () => {
      cancelled = true;
    };
  }, [user, authLoading, showFiltered, searchParams]);

  const selected = messages.find((m) => m.id === selectedId) ?? null;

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

      const url = new URL(API_BASE, window.location.origin);
      if (showFiltered) {
        url.searchParams.set("includeFiltered", "true");
      }

      const refreshed = await fetch(url.toString(), {
        credentials: "include",
      });

      if (!refreshed.ok) {
        setError("Messages were re-filtered, but the inbox did not refresh.");
        return;
      }

      const refreshedData = await refreshed.json();
      const list: Message[] = refreshedData.messages ?? refreshedData;
      setMessages(list);
      setSelectedId((current) => (
        list.some((message) => message.id === current) ? current : (list[0]?.id ?? null)
      ));
    } catch {
      setError("Unable to re-filter messages right now.");
    } finally {
      setReclassifying(false);
    }
  }

  return (
    <div className="min-h-screen bg-black text-white">
      {/* Header */}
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
              <h2 className="text-xl font-semibold flex items-center gap-2">
                <Mail className="h-5 w-5" />
                <span>Inbox</span>
              </h2>
              <p className="mt-1 text-sm text-white/80">
                Messages submitted from your site (contact/quote forms).
              </p>
            </div>
            <span className="text-xs text-white/60">
              {messages.length} message{messages.length === 1 ? "" : "s"}
            </span>
          </div>

          <div className="mb-4 flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={handleReclassifyMessages}
              disabled={reclassifying || messagesLoading}
              className="rounded-full border border-white/20 bg-black/30 px-3 py-1.5 text-xs text-white/80 transition hover:border-white/50 hover:bg-black/50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {reclassifying ? "Re-filtering…" : "Re-filter email based on new rules"}
            </button>
            <button
              type="button"
              onClick={() => setShowFiltered((current) => !current)}
              className="rounded-full border border-white/20 bg-black/30 px-3 py-1.5 text-xs text-white/80 transition hover:border-white/50 hover:bg-black/50"
            >
              {showFiltered ? "Hide filtered messages" : "Show filtered messages"}
            </button>
          </div>

          {reclassifyMessage && (
            <div className="mb-4 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-100">
              {reclassifyMessage}
            </div>
          )}

          {messagesLoading && (
            <div className="flex items-center justify-center py-10">
              <div className="inline-flex items-center gap-2 rounded-2xl border border-white/15 bg-black/40 px-4 py-2 text-sm text-white/80">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Loading messages…</span>
              </div>
            </div>
          )}

          {!messagesLoading && error && (
            <div className="rounded-2xl border border-red-500/60 bg-red-500/10 px-3 py-2 text-xs text-red-100">
              {error}
            </div>
          )}

          {!messagesLoading && !error && messages.length === 0 && (
            <p className="py-8 text-center text-sm text-white/70">
              No messages yet.
            </p>
          )}

          {!messagesLoading && !error && messages.length > 0 && (
            <div className="mt-4 grid gap-4 md:grid-cols-[minmax(0,0.45fr)_minmax(0,0.55fr)]">
              {/* List */}
              <div className="space-y-2 max-h-[32rem] overflow-y-auto pr-1">
                {messages.map((m) => {
                  const isActive = m.id === selectedId;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setSelectedId(m.id)}
                      className={`w-full rounded-2xl border px-3 py-3 text-left text-sm transition
                      ${
                        isActive
                          ? "border-white/60 bg-white/20"
                          : "border-white/15 bg-black/40 hover:border-white/40 hover:bg-black/60"
                      }`}
                    >
                      <div className="mb-0.5 flex items-center justify-between gap-2">
                        <span className="font-medium truncate">
                          {m.subject || "(No subject)"}
                        </span>
                        <MailOpen
                          className={`h-3.5 w-3.5 shrink-0 ${
                            m.handled ? "text-emerald-300" : "text-white/40"
                          }`}
                        />
                      </div>
                      <div className="text-xs text-white/60 truncate">
                        {m.from_email}
                      </div>
                      {m.is_filtered && (
                        <div className="mt-1 text-[11px] text-amber-300">
                          Filtered
                        </div>
                      )}
                      <div className="mt-1 text-xs text-white/50 truncate">
                        {new Date(m.created_at).toLocaleString()}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Detail */}
              <div className="rounded-2xl border border-white/15 bg-black/40 p-4 text-sm">
                {selected ? (
                  <>
                    <div className="mb-3 border-b border-white/10 pb-3">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-base font-semibold">
                          {selected.subject || "(No subject)"}
                        </h3>
                        {selected.handled && (
                          <span className="rounded-full border border-emerald-300/40 bg-emerald-300/10 px-2 py-0.5 text-xs text-emerald-200">
                            Handled
                          </span>
                        )}
                      </div>
                      {selected.is_filtered && (
                        <div className="mt-2 inline-flex rounded-full border border-amber-300/40 bg-amber-300/10 px-2 py-0.5 text-xs text-amber-200">
                          Filtered by inbox rules
                        </div>
                      )}
                      <div className="mt-1 text-xs text-white/60">
                        From:{" "}
                        <span className="font-mono">{selected.first_name} {selected.last_name} ({selected.from_email})</span>
                      </div>
                      <div className="mt-1 text-xs text-white/50">
                        {new Date(selected.created_at).toLocaleString()}
                      </div>
                      {selected.is_filtered && selected.filter_reasons && selected.filter_reasons.length > 0 && (
                        <div className="mt-2 text-xs text-white/60">
                          Filter reasons: {selected.filter_reasons.join(", ")}
                        </div>
                      )}
                    </div>
                    <div className="whitespace-pre-wrap text-sm text-white/85">
                      {selected.body}
                    </div>
                  </>
                ) : (
                  <p className="text-sm text-white/70">
                    Select a message from the list to view its details.
                  </p>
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
