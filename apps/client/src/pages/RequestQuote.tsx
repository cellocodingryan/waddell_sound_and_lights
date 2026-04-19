// src/pages/RequestQuote.tsx
import { useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Mail, MapPin, Info, Loader2, ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import { PACKAGES } from "../data/packages";
import SEO from "../components/SEO";

type Form = {
  name: string;
  email: string;
  phone: string;
  date: string;
  location: string;
  service: "sound" | "lighting" | "both";
  pkg: "essentials" | "lights-sound" | "showcase" | "custom";
  audience: string;
  notes: string;
  company?: string; // honeypot
};

const init: Form = {
  name: "",
  email: "",
  phone: "",
  date: "",
  location: "",
  service: "both",
  pkg: "essentials",
  audience: "",
  notes: "",
  company: "",
};

export default function RequestQuote() {
  const [form, setForm] = useState<Form>(init);
  const [status, setStatus] = useState<
    | { state: "idle" }
    | { state: "submitting" }
    | { state: "success"; msg: string }
    | { state: "error"; msg: string }
  >({ state: "idle" });

  const disabled = useMemo(() => {
    const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim());
    return (
      !form.name.trim() ||
      !emailOk ||
      !form.date.trim() ||
      !form.location.trim() ||
      status.state === "submitting"
    );
  }, [form, status.state]);

  const onChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>
  ) => setForm((f) => ({ ...f, [e.target.name]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (form.company) return; // honeypot
    setStatus({ state: "submitting" });

    const url = new URL("/api/quotes/quotes", window.location.origin);
    url.searchParams.set("source", "quote_page");
    const qs = new URLSearchParams(window.location.search);
    qs.forEach((v, k) => url.searchParams.set(k, v));

    try {
      const r = await fetch(url.toString(), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });

      if (r.ok || r.status === 204) {
        setStatus({ state: "success", msg: "Thanks—your request was sent." });
        setForm(init);
      } else {
        setStatus({ state: "error", msg: "Could not send. Try again or email." });
      }
    } catch {
      setStatus({ state: "error", msg: "Network error. Try again later." });
    }
  }

  return (
    <div className="min-h-screen bg-black text-white">
      <SEO
        title="Request a Quote | Wedding Audio & Event Sound in Frederick, MD"
        description="Request a quote for wedding audio, live sound, corporate AV, and event lighting in Frederick, MD and the DC/MD/VA area."
        path="/request-quote"
      />
      <header className="sticky top-0 z-40 border-b border-white/10 bg-black/30 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 md:px-6">
          <a href="/" className="text-sm text-gray-200 hover:text-white">← Home</a>
          <h1 className="text-lg font-semibold">Request a Quote</h1>
          <div className="w-16" />
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 md:px-6">
        <section className="rounded-3xl border border-white/15 bg-white/10 p-5 backdrop-blur-xl md:p-6">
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
              <h2 className="text-xl font-semibold">Tell me about your event</h2>
              <p className="mt-1 text-sm text-white/80">
                Share the basics and I’ll reply with an estimate and any follow-up questions.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <a
                href="mailto:ryan@waddellsoundlights.com"
                className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-sm hover:bg-white/20"
              >
                <Mail className="h-4 w-4" /> ryan@waddellsoundlights.com
              </a>
              <a
                href="tel:+13013378307"
                className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-sm hover:bg-white/20"
              >
                {/* <Phone className="h-4 w-4" /> (301) 337-8307 */}
              </a>
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-[1.1fr,1fr]">
            {/* Form */}
            <form onSubmit={submit} noValidate className="rounded-2xl border border-white/15 bg-black/30 p-5 backdrop-blur grid gap-4">
              <input name="company" value={form.company} onChange={onChange} className="hidden" tabIndex={-1} />

              <div className="grid gap-4 md:grid-cols-2">
                <Field label="Name" required>
                  <input className="input" name="name" value={form.name} onChange={onChange} required placeholder="Your name" />
                </Field>
                <Field label="Email" required>
                  <input className="input" type="email" name="email" value={form.email} onChange={onChange} required placeholder="you@example.com" />
                </Field>
                <Field label="Phone">
                  <input className="input" name="phone" value={form.phone} onChange={onChange} placeholder="Optional" />
                </Field>

                {/* Event Date with right icon */}
                <Field label="Event date" required>
                  <div className="relative">
                    <input
                      className="input pr-9"
                      type="date"
                      name="date"
                      value={form.date}
                      onChange={onChange}
                      required
                    />
                    {/* <CalendarDays className="pointer-events-none absolute right-3 top-2.5 h-4 w-4 text-white/60" /> */}
                  </div>
                </Field>

                {/* Location with right icon */}
                <Field label="Location / Venue" required className="md:col-span-2">
                  <div className="relative">
                    <input
                      className="input pr-9"
                      name="location"
                      value={form.location}
                      onChange={onChange}
                      placeholder="City, venue, or address"
                      required
                    />
                    <MapPin className="pointer-events-none absolute right-3 top-2.5 h-4 w-4 text-white/60" />
                  </div>
                </Field>
              </div>

              <div className="grid gap-4 md:grid-cols-3">
                <Field label="Service">
                  <select className="input" name="service" value={form.service} onChange={onChange}>
                    <option value="sound">Sound</option>
                    <option value="lighting">Lighting</option>
                    <option value="both">Both</option>
                  </select>
                </Field>
                <Field label="Package">
                  <select
                    className="input"
                    name="pkg"
                    value={form.pkg}
                    onChange={onChange}
                  >
                    {PACKAGES.map((pkg) => (
                      <option key={pkg.id} value={pkg.id}>
                        {pkg.name}
                      </option>
                    ))}
                    <option value="custom">Custom</option>
                  </select>
                </Field>

                <Field label="Audience size">
                  <input className="input" name="audience" value={form.audience} onChange={onChange} placeholder="e.g., 50–100" />
                </Field>
              </div>

              <Field label="Notes">
                <textarea
                  className="input min-h-[120px]"
                  name="notes"
                  value={form.notes}
                  onChange={onChange}
                  placeholder="Schedule, load-in limits, stage size, mic count, etc."
                />
              </Field>

              <div className="flex flex-wrap items-center gap-3 pt-2">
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
                      Send request <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>
              </div>
            </form>

            {/* Info side */}
            <aside className="space-y-4">
              <InfoCard title="Good to know">
                <ul className="space-y-1 text-sm text-white/80">
                  <li>• Serving MD/DC/VA. Travel available (~100 miles).</li>
                  {/* <li>• COI available on request.</li> */}
                  <li>• I will confirm power requirements in advance.</li>
                </ul>
              </InfoCard>

              <InfoCard title="Looking for packages?">
                <p className="mb-2 text-sm text-white/80">
                  See examples of gear bundles that cover most small to mid-size events.
                </p>
                <Link
                  to="/packages"
                  className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-sm text-white hover:bg-white/20"
                >
                  View packages <ArrowRight className="h-4 w-4" />
                </Link>
              </InfoCard>
            </aside>
          </div>
        </section>
      </main>

      <footer className="mx-auto max-w-7xl px-4 py-10 text-center text-sm text-gray-400 md:px-6">
        © {new Date().getFullYear()} Waddell Sound & Lights
      </footer>

      <style>{`
        .input {
          border-radius: 0.75rem;
          border: 1px solid rgba(255,255,255,0.15);
          background: rgba(0,0,0,0.30);
          color: white;
          padding: 0.5rem 0.75rem;
          font-size: 0.875rem;
          backdrop-filter: blur(8px);
          width: 100%;
        }
        .input::placeholder { color: rgba(255,255,255,0.60); }
        .input:focus {
          outline: none !important;
          box-shadow: 0 0 0 2px rgba(255,255,255,0.40) !important;
          border-color: #ffffff !important;
        }
        .input:invalid,
        .input:user-invalid,
        .input:-moz-ui-invalid {
          outline: none !important;
          box-shadow: none !important;
          border-color: rgba(255,255,255,0.15) !important;
        }
        .input:focus:invalid {
          box-shadow: 0 0 0 2px rgba(255,255,255,0.40) !important;
          border-color: #ffffff !important;
        }
      `}</style>
    </div>
  );
}

function Field({
  label,
  children,
  required,
  className = "",
}: {
  label: string;
  children: React.ReactNode;
  required?: boolean;
  className?: string;
}) {
  return (
    <label className={`grid gap-1 ${className}`}>
      <span className="text-sm text-white/80">
        {label} {required ? <span className="text-rose-300">*</span> : null}
      </span>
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
