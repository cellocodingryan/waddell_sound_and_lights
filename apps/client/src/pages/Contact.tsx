// File: src/pages/ContactPage.tsx
import { useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Mail, Send, Loader2, Info, ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import SEO from "../components/SEO";
import StructuredData from "../components/StructuredData";

export default function ContactPage() {
  const [status, setStatus] = useState<
    | { state: "idle" }
    | { state: "submitting" }
    | { state: "success"; msg: string }
    | { state: "error"; msg: string }
  >({ state: "idle" });

  const [form, setForm] = useState({
    name: "",
    email: "",
    subject: "",
    message: "",
    company: "", // honeypot
  });

  const disabled = useMemo(() => {
    if (!form.name.trim()) return true;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) return true;
    if (!form.message.trim()) return true;
    return status.state === "submitting";
  }, [form, status.state]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (form.company) return; // honeypot
    setStatus({ state: "submitting" });

    // Build endpoint and forward any UTM params
    const url = new URL("/api/contact/quick", window.location.origin);
    url.searchParams.set("source", "contact_page");
    const qs = new URLSearchParams(window.location.search);
    qs.forEach((v, k) => url.searchParams.set(k, v));

    const payload = {
      name: form.name.trim(),
      email: form.email.trim(),
      subject: form.subject.trim() || undefined,
      message: form.message.trim(),
      company: form.company,
    };

    try {
      const res = await fetch(url.toString(), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (res.ok || res.status === 204) {
        setStatus({ state: "success", msg: "Message sent successfully." });
        setForm({ name: "", email: "", subject: "", message: "", company: "" });
        return;
      }

      let msg = "Server error. Please try again.";
      try {
        const data = await res.json();
        if (data?.error === "invalid_input") msg = "Please check your inputs and try again.";
      } catch {}
      setStatus({ state: "error", msg });
    } catch {
      setStatus({ state: "error", msg: "Network error. Try again later." });
    }
  }

  return (
    <div className="min-h-screen bg-black text-white">
      <SEO
        title="Contact Waddell Sound & Lights | Event Audio in Frederick, MD"
        description="Contact Waddell Sound & Lights for live sound engineering, corporate AV, event lighting, and select wedding audio in Frederick, MD, Washington, DC, Maryland, and Virginia."
        path="/contact"
      />
      <StructuredData
        id="contact-local-business"
        data={{
          "@context": "https://schema.org",
          "@type": "ProfessionalService",
          name: "Waddell Sound & Lights",
          url: "https://waddellsoundandlights.com/contact",
          // telephone: "+1-301-337-8307",
          email: "XXXXX",
          areaServed: ["Frederick, MD", "DC", "Maryland", "Virginia"],
        }}
      />
      <header className="sticky top-[var(--site-nav-height,0px)] z-40 border-b border-white/10 bg-black/30 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 text-sm md:px-6">
          <a href="/" className="text-sm text-gray-200 hover:text-white">← Home</a>
          <span className="text-white/55">Contact</span>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 md:px-6">
        <section className="rounded-3xl border border-white/15 bg-white/10 p-5 backdrop-blur-xl md:p-6">
          <div className="mb-5">
            <p className="text-sm uppercase tracking-[0.2em] text-white/55">Contact</p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">Let’s talk through the setup.</h1>
          </div>
          {/* STATUS BANNER AT THE TOP */}
          <AnimatePresence>
            {status.state === "success" && (
              <motion.div
                role="status"
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                className="mb-4 rounded-xl border border-emerald-400/30 bg-emerald-500/10 p-3 text-sm text-emerald-200"
              >
                {status.msg}
              </motion.div>
            )}
            {status.state === "error" && (
              <motion.div
                role="alert"
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                className="mb-4 rounded-xl border border-rose-400/30 bg-rose-500/10 p-3 text-sm text-rose-200"
              >
                {status.msg}
              </motion.div>
            )}
          </AnimatePresence>

          <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-xl font-semibold">Send me a message</h2>
              <p className="mt-1 text-sm text-white/80">Use this form to get in touch for questions, ideas, or collaborations.</p>
            </div>
            <a
              href="mailto:XXXXX"
              className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-black/50 px-3 py-1.5 text-sm hover:bg-white/10"
            >
              <Mail className="h-4 w-4" /> XXXXX
            </a>
          </div>

          <div className="grid items-stretch gap-6 md:grid-cols-3">
            {/* Form */}
            <form onSubmit={onSubmit} noValidate className="md:col-span-2 flex flex-col gap-4">
              {/* Honeypot */}
              <input
                name="company"
                autoComplete="organization"
                value={form.company}
                onChange={(e) => setForm((f) => ({ ...f, company: e.target.value }))}
                className="hidden"
                tabIndex={-1}
              />

              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Name" required>
                  <input
                    required
                    value={form.name}
                    onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                    placeholder="Your name"
                    className="field-input"
                  />
                </Field>
                <Field label="Email" required>
                  <input
                    required
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                    placeholder="you@example.com"
                    className="field-input"
                  />
                </Field>
              </div>

              <Field label="Subject (optional)">
                <input
                  value={form.subject}
                  onChange={(e) => setForm((f) => ({ ...f, subject: e.target.value }))}
                  placeholder="What's this about?"
                  className="field-input"
                />
              </Field>

              <Field label="Message" required>
                <textarea
                  required
                  value={form.message}
                  onChange={(e) => setForm((f) => ({ ...f, message: e.target.value }))}
                  placeholder="Type your message here."
                  className="field-input min-h-40 resize-y"
                />
              </Field>

              <div className="flex items-center justify-between gap-3">
                <p className="text-xs text-white/60">I typically respond within 24 hours.</p>
                <button
                  type="submit"
                  disabled={disabled}
                  className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-4 py-2 text-sm font-medium backdrop-blur transition disabled:cursor-not-allowed disabled:opacity-50 hover:bg-white/20"
                >
                  {status.state === "submitting" ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" /> Sending
                    </>
                  ) : (
                    <>
                      <Send className="h-4 w-4" /> Send message
                    </>
                  )}
                </button>
              </div>
            </form>

            {/* Sidebar */}
            <aside className="space-y-4">
              <InfoCard title="What to mention">
                <ul className="list-disc space-y-1 pl-5 text-sm text-white/80">
                  <li>Project or event type</li>
                  <li>Timeline or target date</li>
                  <li>Any specific questions</li>
                </ul>
              </InfoCard>

              <InfoCard title="Ready to get a quote?">
                <p className="mb-2 text-sm text-white/80">If you already know what you need, go ahead and request a quote.</p>
                <Link
                  to="/request-quote"
                  className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-sm text-white hover:bg-white/20"
                >
                  Get a quote <ArrowRight className="h-4 w-4" />
                </Link>
              </InfoCard>

              <InfoCard title="Privacy note">
                <p className="text-sm text-white/80">Your message is used only for responding to inquiries. No data is shared or stored externally.</p>
              </InfoCard>
            </aside>
          </div>
        </section>
      </main>

      <footer className="mx-auto max-w-7xl px-4 py-10 text-center text-sm text-gray-400 md:px-6">
        © {new Date().getFullYear()} Waddell Sound & Lights
      </footer>

      {/* Styles: force a WHITE focus box and suppress any red invalid UI */}
      <style>{`
        .field-input {
          /* base look */
          border-radius: 0.75rem;            /* rounded-xl */
          border: 1px solid rgba(255,255,255,0.15);
          background: rgba(0,0,0,0.30);
          color: white;
          padding: 0.5rem 0.75rem;           /* py-2 px-3 */
          font-size: 0.875rem;               /* text-sm */
          backdrop-filter: blur(8px);
          width: 100%;
        }

        .field-input::placeholder { color: rgba(255,255,255,0.60); }

        /* Custom white focus */
        .field-input:focus {
          outline: none !important;
          box-shadow: 0 0 0 2px rgba(255,255,255,0.40) !important;
          border-color: #ffffff !important;
        }

        /* Remove native red invalid look, keep our white focus */
        .field-input:invalid,
        .field-input:user-invalid,
        .field-input:-moz-ui-invalid {
          outline: none !important;
          box-shadow: none !important;
          border-color: rgba(255,255,255,0.15) !important;
        }
        .field-input:focus:invalid {
          box-shadow: 0 0 0 2px rgba(255,255,255,0.40) !important;
          border-color: #ffffff !important;
        }
      `}</style>
    </div>
  );
}

function Field({
  label,
  required,
  children,
  className = "",
}: {
  label: string;
  required?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <label className={`flex flex-col text-sm ${className}`}>
      <div className="mb-1 text-white/80">
        {label} {required ? <span className="text-rose-300">*</span> : null}
      </div>
      {children}
    </label>
  );
}

function InfoCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-white/15 bg-black/30 p-4 backdrop-blur">
      <div className="mb-2 flex items-center gap-2 text-sm font-medium text-white/90">
        <Info className="h-4 w-4" /> {title}
      </div>
      {children}
    </div>
  );
}
