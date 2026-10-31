// src/pages/RequestQuote.tsx
import { useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Mail, MapPin, Info, Loader2, ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import SEO from "../components/SEO";

type QuoteParameterOption = {
  id: number | string;
  key: string;
  value: string;
  label: string;
  sort_order: number;
};

type QuoteParameter = {
  id: number | string;
  key: string;
  label: string;
  description: string | null;
  data_type: "text" | "date" | "int" | "bool" | "json" | "select" | "multi_select";
  is_required: boolean;
  sort_order: number;
  options: QuoteParameterOption[];
};

type Form = Record<string, string>;

const fallbackParameters: QuoteParameter[] = [
  { id: "name", key: "name", label: "Name", description: null, data_type: "text", is_required: true, sort_order: 10, options: [] },
  { id: "email", key: "email", label: "Email", description: null, data_type: "text", is_required: true, sort_order: 20, options: [] },
  { id: "phone", key: "phone", label: "Phone", description: null, data_type: "text", is_required: false, sort_order: 30, options: [] },
  { id: "date", key: "date", label: "Event date", description: null, data_type: "date", is_required: true, sort_order: 40, options: [] },
  { id: "location", key: "location", label: "Location / Venue", description: null, data_type: "text", is_required: true, sort_order: 50, options: [] },
  {
    id: "service",
    key: "service",
    label: "Service",
    description: null,
    data_type: "select",
    is_required: false,
    sort_order: 60,
    options: [
      { id: "sound", key: "service:sound", value: "sound", label: "Sound", sort_order: 10 },
      { id: "lighting", key: "service:lighting", value: "lighting", label: "Lighting", sort_order: 20 },
      { id: "both", key: "service:both", value: "both", label: "Both", sort_order: 30 },
    ],
  },
  {
    id: "pkg",
    key: "pkg",
    label: "Package",
    description: null,
    data_type: "select",
    is_required: false,
    sort_order: 70,
    options: [
      { id: "essentials", key: "pkg:essentials", value: "essentials", label: "Essentials", sort_order: 10 },
      { id: "lights-sound", key: "pkg:lights-sound", value: "lights-sound", label: "Lights + Sound", sort_order: 20 },
      { id: "showcase", key: "pkg:showcase", value: "showcase", label: "Showcase", sort_order: 30 },
      { id: "custom", key: "pkg:custom", value: "custom", label: "Custom", sort_order: 40 },
    ],
  },
  { id: "audience", key: "audience", label: "Audience size", description: null, data_type: "text", is_required: false, sort_order: 80, options: [] },
  { id: "notes", key: "notes", label: "Notes", description: null, data_type: "text", is_required: false, sort_order: 90, options: [] },
];

function trackQuoteEvent(eventName: string, metadata: Record<string, string | number | null> = {}) {
  window.dispatchEvent(new CustomEvent("wsl:analytics", {
    detail: {
      event_name: eventName,
      element_selector: "form#quote-request-form",
      metadata,
    },
  }));
}

function formDefaults(parameters: QuoteParameter[]) {
  return Object.fromEntries(
    parameters.map((parameter) => [
      parameter.key,
      parameter.data_type === "select" ? parameter.options[0]?.value ?? "" : "",
    ])
  );
}

export default function RequestQuote() {
  const [parameters, setParameters] = useState<QuoteParameter[]>(fallbackParameters);
  const [parametersLoading, setParametersLoading] = useState(true);
  const [form, setForm] = useState<Form>(() => formDefaults(fallbackParameters));
  const [company, setCompany] = useState("");
  const [status, setStatus] = useState<
    | { state: "idle" }
    | { state: "submitting" }
    | { state: "success"; msg: string }
    | { state: "error"; msg: string }
  >({ state: "idle" });
  const quoteStartedRef = useRef(false);
  const quoteSubmittedRef = useRef(false);
  const lastProgressCountRef = useRef(0);

  useEffect(() => {
    let cancelled = false;

    async function loadParameters() {
      setParametersLoading(true);

      try {
        const res = await fetch("/api/quotes/parameters");
        const data = await res.json();
        const nextParameters = data.parameters?.length ? data.parameters : fallbackParameters;

        if (!cancelled) {
          setParameters(nextParameters);
          setForm((current) => ({
            ...formDefaults(nextParameters),
            ...Object.fromEntries(
              Object.entries(current).filter(([key]) => nextParameters.some((parameter: QuoteParameter) => parameter.key === key))
            ),
          }));
        }
      } catch {
        if (!cancelled) setParameters(fallbackParameters);
      } finally {
        if (!cancelled) setParametersLoading(false);
      }
    }

    loadParameters();

    return () => {
      cancelled = true;
    };
  }, []);

  const disabled = useMemo(() => {
    const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(form.email ?? "").trim());
    const missingRequired = parameters.some((parameter) => (
      parameter.is_required && !String(form[parameter.key] ?? "").trim()
    ));

    return !String(form.name ?? "").trim() || !emailOk || missingRequired || status.state === "submitting" || parametersLoading;
  }, [form, parameters, parametersLoading, status.state]);

  const filledFields = useMemo(
    () => Object.entries(form).filter(([, value]) => String(value ?? "").trim()).map(([key]) => key),
    [form]
  );

  useEffect(() => {
    const handlePageHide = () => {
      if (!quoteStartedRef.current || quoteSubmittedRef.current) return;

      trackQuoteEvent("quote_form_abandoned", {
        filled_fields: filledFields.length,
        field_names: filledFields.join(","),
      });
    };

    window.addEventListener("pagehide", handlePageHide);
    return () => window.removeEventListener("pagehide", handlePageHide);
  }, [filledFields]);

  const onChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>
  ) => {
    const { name, value } = e.target;
    setForm((f) => {
      const next = { ...f, [name]: value };
      const nextFilledFields = Object.entries(next)
        .filter(([, fieldValue]) => String(fieldValue ?? "").trim())
        .map(([key]) => key);

      if (!quoteStartedRef.current && nextFilledFields.length > 0) {
        quoteStartedRef.current = true;
        trackQuoteEvent("quote_form_started", {
          field_name: name,
          filled_fields: nextFilledFields.length,
        });
      }

      if (nextFilledFields.length >= lastProgressCountRef.current + 2) {
        lastProgressCountRef.current = nextFilledFields.length;
        trackQuoteEvent("quote_form_progress", {
          field_name: name,
          filled_fields: nextFilledFields.length,
          field_names: nextFilledFields.join(","),
        });
      }

      return next;
    });
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (company) return; // honeypot
    trackQuoteEvent("quote_form_submit_attempt", {
      filled_fields: filledFields.length,
      field_names: filledFields.join(","),
    });
    setStatus({ state: "submitting" });

    const url = new URL("/api/quotes", window.location.origin);
    url.searchParams.set("source", "quote_page");
    const qs = new URLSearchParams(window.location.search);
    qs.forEach((v, k) => url.searchParams.set(k, v));

    try {
      const r = await fetch(url.toString(), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ parameters: form, company }),
      });

      if (r.ok || r.status === 204) {
        quoteSubmittedRef.current = true;
        trackQuoteEvent("quote_form_submitted", {
          filled_fields: filledFields.length,
          field_names: filledFields.join(","),
        });
        setStatus({ state: "success", msg: "Thanks—your request was sent." });
        setForm(formDefaults(parameters));
        setCompany("");
      } else {
        trackQuoteEvent("quote_form_submit_failed", { status: r.status });
        setStatus({ state: "error", msg: "Could not send. Try again or email." });
      }
    } catch {
      trackQuoteEvent("quote_form_submit_failed", { status: "network_error" });
      setStatus({ state: "error", msg: "Network error. Try again later." });
    }
  }

  function renderParameter(parameter: QuoteParameter) {
    const value = form[parameter.key] ?? "";
    const commonProps = {
      name: parameter.key,
      value,
      onChange,
      required: parameter.is_required,
    };
    const wide = parameter.key === "location" || parameter.key === "notes" || parameter.data_type === "json" || parameter.data_type === "multi_select";

    if (parameter.data_type === "select") {
      return (
        <Field key={parameter.key} label={parameter.label} required={parameter.is_required}>
          <select className="input" {...commonProps}>
            {!parameter.is_required && <option value="">Select one</option>}
            {parameter.options.map((option) => (
              <option key={option.id} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          {parameter.description && <p className="text-xs text-white/55">{parameter.description}</p>}
        </Field>
      );
    }

    if (parameter.data_type === "multi_select") {
      const selectedValues = value.split(",").map((item) => item.trim()).filter(Boolean);

      return (
        <Field key={parameter.key} label={parameter.label} required={parameter.is_required} className={wide ? "md:col-span-2" : ""}>
          <select
            className="input min-h-28"
            name={parameter.key}
            multiple
            value={selectedValues}
            required={parameter.is_required}
            onChange={(event) => {
              const nextValue = Array.from(event.target.selectedOptions)
                .map((option) => option.value)
                .join(",");
              setForm((current) => ({ ...current, [parameter.key]: nextValue }));
            }}
          >
            {parameter.options.map((option) => (
              <option key={option.id} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          {parameter.description && <p className="text-xs text-white/55">{parameter.description}</p>}
        </Field>
      );
    }

    if (parameter.data_type === "bool") {
      return (
        <label key={parameter.key} className="flex items-center justify-between gap-4 rounded-xl border border-white/15 bg-black/30 px-3 py-3 text-sm text-white/80">
          <span>
            <span className="block">{parameter.label}</span>
            {parameter.description && <span className="mt-1 block text-xs text-white/55">{parameter.description}</span>}
          </span>
          <input
            type="checkbox"
            name={parameter.key}
            checked={value === "true"}
            onChange={(event) => setForm((current) => ({ ...current, [parameter.key]: event.target.checked ? "true" : "" }))}
            className="h-4 w-4 shrink-0 accent-white"
          />
        </label>
      );
    }

    if (parameter.data_type === "json" || parameter.key === "notes") {
      return (
        <Field key={parameter.key} label={parameter.label} required={parameter.is_required} className="md:col-span-2">
          <textarea
            className="input min-h-[120px]"
            {...commonProps}
            placeholder={parameter.description ?? undefined}
          />
        </Field>
      );
    }

    return (
      <Field key={parameter.key} label={parameter.label} required={parameter.is_required} className={wide ? "md:col-span-2" : ""}>
        <div className="relative">
          <input
            className={`input ${parameter.key === "location" ? "pr-9" : ""}`}
            type={parameter.data_type === "date" ? "date" : parameter.data_type === "int" ? "number" : parameter.key === "email" ? "email" : "text"}
            {...commonProps}
            placeholder={parameter.description ?? undefined}
          />
          {parameter.key === "location" && (
            <MapPin className="pointer-events-none absolute right-3 top-2.5 h-4 w-4 text-white/60" />
          )}
        </div>
      </Field>
    );
  }

  return (
    <div className="min-h-screen bg-black text-white">
      <SEO
        title="Request a Quote | Live Sound Engineer in Frederick, MD and Washington, DC"
        description="Request a quote for live sound engineering, corporate AV, event lighting, and select wedding audio in Frederick, MD and the DC/MD/VA area."
        path="/request-quote"
      />
      <main className="mx-auto max-w-7xl px-4 py-6 md:px-6">
        <section className="rounded-3xl border border-white/15 bg-white/10 p-5 backdrop-blur-xl md:p-6">
          <div className="mb-5">
            <p className="text-sm uppercase tracking-[0.2em] text-white/55">Request a quote</p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">Tell me what the event needs.</h1>
            <Link to="/ballpark-quote" className="mt-3 inline-flex items-center gap-2 text-sm text-white/70 underline hover:text-white">
              Want a quick budget first? Build a ballpark quote <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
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
            <form id="quote-request-form" onSubmit={submit} noValidate className="rounded-2xl border border-white/15 bg-black/30 p-5 backdrop-blur grid gap-4">
              <input name="company" value={company} onChange={(event) => setCompany(event.target.value)} className="hidden" tabIndex={-1} />

              {parametersLoading ? (
                <div className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-black/25 px-3 py-2 text-sm text-white/65">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading quote fields
                </div>
              ) : (
                <div className="grid gap-4 md:grid-cols-2">
                  {parameters.map((parameter) => renderParameter(parameter))}
                </div>
              )}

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
