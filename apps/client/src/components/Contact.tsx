// File: src/components/Contact.tsx
import { useState } from "react";
import { Mail, ArrowRight, Loader2 } from "lucide-react";
// import { Phone, Mail, Instagram, Facebook, ArrowRight, Loader2 } from "lucide-react";

const Contact = () => {
  const [form, setForm] = useState({ name: "", email: "", message: "", company: "" });
  const [status, setStatus] = useState<"idle" | "submitting" | "success" | "error">("idle");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (form.company) return; // honeypot
    if (status === "submitting") return;
    setStatus("submitting");

    // Build endpoint and forward any UTM params
    const url = new URL("/api/contact/quick", window.location.origin);
    url.searchParams.set("source", "home_page");
    const qs = new URLSearchParams(window.location.search);
    qs.forEach((v, k) => url.searchParams.set(k, v));

    const payload = {
      name: form.name.trim(),
      email: form.email.trim(),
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
        setStatus("success");
        setForm({ name: "", email: "", message: "", company: "" });
        return;
      }

      let msg = "Server error. Please try again.";
      try {
        const data = await res.json();
        if (data?.error === "invalid_input") msg = "Please check your inputs and try again.";
      } catch {}

      console.error("Contact form error:", msg);
      setStatus("error");
    } catch (err) {
      console.error("Network error:", err);
      setStatus("error");
    }
  }


  return (
    <section id="contact" className="bg-neutral-950 py-16 text-white">
      <div className="mx-auto max-w-7xl px-4 md:px-6">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-2">
          <div className="rounded-3xl border border-white/15 bg-white/10 p-6 backdrop-blur-xl">
            <h2 className="text-2xl font-semibold sm:text-3xl">
              Have a question or need a quote?
            </h2>
            <p className="mt-2 max-w-prose text-sm text-gray-200">
              Fill out the quick form or{" "}
              <a
                href="/request-quote"
                className="underline underline-offset-4 hover:text-white"
              >
                get a detailed quote
              </a>
              . Include your event date, venue, and audience size for the fastest reply.
            </p>
            <div className="mt-6 space-y-3 text-sm">
              <a
                href="tel:+13013378307"
                className="flex items-center gap-3 text-gray-200 hover:text-white"
              >
                {/* <Phone className="h-4 w-4" /> (301) 337-8307 */}
              </a>
              <a
                href="mailto:ryan@waddellsoundlights.com"
                className="flex items-center gap-3 text-gray-200 hover:text-white"
              >
                <Mail className="h-4 w-4" /> ryan@waddellsoundlights.com
              </a>
              {/* <div className="flex items-center gap-3 text-gray-200">
                <Instagram className="h-4 w-4" /> @waddellsoundlights
              </div>
              <div className="flex items-center gap-3 text-gray-200">
                <Facebook className="h-4 w-4" /> /waddellsoundlights
              </div> */}
            </div>
          </div>

          <form
            onSubmit={handleSubmit}
            className="rounded-3xl border border-white/15 bg-white/10 p-6 text-white shadow backdrop-blur-xl"
            aria-label="Contact form"
          >
            <h3 className="text-xl font-semibold mb-4">Ask a quick question</h3>

            {status === "success" && (
              <div className="mb-4 rounded-xl border border-emerald-400/30 bg-emerald-600/20 px-3 py-2 text-sm text-emerald-200">
                Sent! I’ll reply shortly.
              </div>
            )}
            {status === "error" && (
              <div className="mb-4 rounded-xl border border-red-400/30 bg-red-600/20 px-3 py-2 text-sm text-red-200">
                Error sending. Try again or email{" "}
                <a
                  href="mailto:ryan@waddellsoundlights.com"
                  className="underline underline-offset-4"
                >
                  ryan@waddellsoundlights.com
                </a>
                .
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-1">
                <label className="mb-1 block text-sm font-medium">Name</label>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="w-full rounded-xl border border-white/20 bg-white/80 px-3 py-2 text-black outline-none focus:ring-2 focus:ring-white"
                  placeholder="Your name"
                />
              </div>
              <div className="sm:col-span-1">
                <label className="mb-1 block text-sm font-medium">Email</label>
                <input
                  type="email"
                  required
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  className="w-full rounded-xl border border-white/20 bg-white/80 px-3 py-2 text-black outline-none focus:ring-2 focus:ring-white"
                  placeholder="you@waddellsoundandlights.com"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-sm font-medium">Event details</label>
                <textarea
                  required
                  value={form.message}
                  onChange={(e) => setForm({ ...form, message: e.target.value })}
                  className="min-h-[120px] w-full rounded-xl border border-white/20 bg-white/80 px-3 py-2 text-black outline-none focus:ring-2 focus:ring-white"
                  placeholder="Date, venue, audience size, services needed"
                />
              </div>

              <input
                type="text"
                value={form.company}
                onChange={(e) => setForm({ ...form, company: e.target.value })}
                tabIndex={-1}
                autoComplete="off"
                aria-hidden="true"
                className="hidden"
              />

              <div className="sm:col-span-2 flex flex-col items-center gap-3">
                <button
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-white backdrop-blur hover:bg-white/20 disabled:opacity-60"
                  type="submit"
                  disabled={status === "submitting"}
                >
                  {status === "submitting" ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" /> Sending…
                    </>
                  ) : (
                    <>
                      Send question <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>
                <a
                  href="/request-quote"
                  className="text-sm text-gray-300 underline underline-offset-4 hover:text-white"
                >
                  Need a full quote? Click here.
                </a>
              </div>
            </div>
          </form>
        </div>
      </div>
    </section>
  );
};

export default Contact;
