// src/pages/RequestQuote.tsx
import { Phone, Mail, MapPin, CalendarDays } from 'lucide-react';
import { useState } from 'react';

type Form = {
  name: string;
  email: string;
  phone: string;
  date: string;
  location: string;
  service: 'sound' | 'lighting' | 'both';
  pkg: 'essentials' | 'lights-sound' | 'showcase' | 'custom';
  audience: string;
  notes: string;
};

const init: Form = {
  name: '',
  email: '',
  phone: '',
  date: '',
  location: '',
  service: 'both',
  pkg: 'essentials',
  audience: '',
  notes: '',
};

export default function RequestQuote() {
  const [form, setForm] = useState<Form>(init);
  const [sending, setSending] = useState(false);
  const [status, setStatus] = useState<null | 'ok' | 'err'>(null);

  const onChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>
  ) => setForm(f => ({ ...f, [e.target.name]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    setStatus(null);
    try {
      const r = await fetch('/api/quotes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      if (!r.ok) throw new Error();
      setStatus('ok');
      setForm(init);
    } catch {
      setStatus('err');
    } finally {
      setSending(false);
    }
  };

  return (
    <section className="mx-auto max-w-7xl mt-6 md:mt-10 px-4 md:px-6 py-8 md:py-12">
      <h1 className="mb-6 text-3xl font-semibold">Request a Quote</h1>

      <div className="grid gap-5 lg:grid-cols-[1.1fr,1fr]">
        {/* Left card: form */}
        <div className="rounded-2xl border border-white/10 bg-white/5 p-5">
          <h2 className="mb-4 text-xl font-medium">Tell me about your event</h2>

          {status === 'ok' && (
            <div className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-200">
              Thanks—your request was sent.
            </div>
          )}
          {status === 'err' && (
            <div className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-200">
              Could not send. Try again or email.
            </div>
          )}

          <form onSubmit={submit} className="grid gap-4">
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Name" required>
                <input className="input" name="name" value={form.name} onChange={onChange} />
              </Field>
              <Field label="Email" required>
                <input className="input" type="email" name="email" value={form.email} onChange={onChange} />
              </Field>
              <Field label="Phone">
                <input className="input" name="phone" value={form.phone} onChange={onChange} />
              </Field>
              <Field label="Event date" required>
                <div className="relative">
                  <CalendarDays className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
                  <input className="input pl-9" type="date" name="date" value={form.date} onChange={onChange} />
                </div>
              </Field>
              <Field label="Location / Venue" required className="md:col-span-2">
                <div className="relative">
                  <MapPin className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
                  <input
                    className="input pl-9"
                    name="location"
                    value={form.location}
                    onChange={onChange}
                    placeholder="City, venue, or address"
                  />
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
                <select className="input" name="pkg" value={form.pkg} onChange={onChange}>
                  <option value="essentials">Essentials</option>
                  <option value="lights-sound">Lights + Sound</option>
                  <option value="showcase">Showcase</option>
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

            <div className="flex gap-3 pt-2">
              <button
                type="submit"
                disabled={sending}
                className="rounded-2xl border border-white/10 bg-white/10 px-4 py-2 text-sm font-medium hover:bg-white/20 disabled:opacity-60"
              >
                {sending ? 'Sending…' : 'Send request'}
              </button>
              <a
                href="mailto:you@example.com"
                className="inline-flex items-center gap-2 rounded-2xl border border-white/10 bg-white/5 px-4 py-2 text-sm hover:bg-white/10"
              >
                <Mail className="h-4 w-4" /> Email instead
              </a>
              <a
                href="tel:+1-000-000-0000"
                className="inline-flex items-center gap-2 rounded-2xl border border-white/10 bg-white/5 px-4 py-2 text-sm hover:bg-white/10"
              >
                <Phone className="h-4 w-4" /> Call
              </a>
            </div>
          </form>
        </div>

        {/* Right card: “specs/what’s included” to mirror past-work side blocks */}
        <aside className="rounded-2xl border border-white/10 bg-white/5 p-5">
          <h2 className="mb-3 text-xl font-medium">What’s included</h2>
          <ul className="space-y-1 text-sm text-gray-200">
            <li>• 2 powered tops (subs optional)</li>
            <li>• Up to 8 microphones (1 wireless + SM58/SM57 mix)</li>
            <li>• Chamsys control + Art-Net node</li>
            <li>• Moving-head washes and truss options</li>
            <li>• Yamaha LS9-32 with scenes as needed</li>
            <li>• Load-in/out, cabling, and on-site operator</li>
          </ul>

          <h3 className="mt-6 mb-2 text-lg font-medium">Good to know</h3>
          <ul className="space-y-1 text-sm text-gray-300">
            <li>• Serving MD/DC/VA. Travel available.</li>
            <li>• COI available on request.</li>
            <li>• Power requirements provided in advance.</li>
          </ul>
        </aside>
      </div>
    </section>
  );
}

function Field({
  label,
  children,
  required,
  className = '',
}: {
  label: string;
  children: React.ReactNode;
  required?: boolean;
  className?: string;
}) {
  return (
    <label className={`grid gap-1 ${className}`}>
      <span className="text-sm text-gray-300">
        {label} {required ? <span className="text-red-400">*</span> : null}
      </span>
      {children}
      {/* Tailwind utility class shortcut */}
      <style>{`
        .input {
          @apply w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-gray-100 outline-none
                 placeholder:text-gray-400 focus:ring-2 focus:ring-white/20;
        }
      `}</style>
    </label>
  );
}
