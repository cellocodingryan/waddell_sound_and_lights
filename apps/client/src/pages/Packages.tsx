// File: src/pages/Packages.tsx
import { Check, Lightbulb, Mic, Speaker, SlidersHorizontal, Network, Info } from "lucide-react";
import { Link } from "react-router-dom";
import { PACKAGES } from "../data/packages";
import SEO from "../components/SEO";
export default function PackagesPage() {
  return (
    <div className="min-h-screen bg-black text-white">
      <SEO
        title="Sound & Lighting Packages in Frederick, MD | Waddell Sound & Lights"
        description="Browse event sound and lighting packages for weddings, corporate events, and live shows in Frederick, MD and the DC/MD/VA area."
        path="/packages"
      />
      {/* Header to match ContactPage */}
      <header className="sticky top-0 z-40 border-b border-white/10 bg-black/30 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 md:px-6">
          <a href="/" className="text-sm text-gray-200 hover:text-white">← Home</a>
          <h1 className="text-lg font-semibold">Packages</h1>
          <div className="w-16" />
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 md:px-6">
        {/* Glass panel wrapper like ContactPage */}
        <section className="rounded-3xl border border-white/15 bg-white/10 p-5 backdrop-blur-xl md:p-6">
          {/* Title row */}
          <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-xl font-semibold">Gear & Bundles</h2>
              <p className="mt-1 text-sm text-white/80">
                Curated rigs for small shows, showcases, and corporate events. Custom builds on request.
              </p>
            </div>
            <Link
              to="/request-quote"
              className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-sm text-white hover:bg-white/20"
            >
              Request a quote
            </Link>
          </div>

          {/* Gear showcase */}
          <h3 className="mb-3 text-lg font-medium text-white/90">Featured Gear</h3>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            <GearCard
              imgSrc="/images/equipment/yamaha-ls9-32-console.webp"
              icon={<SlidersHorizontal className="h-6 w-6" />}
              title="Yamaha LS9-32 Mixing Console"
              points={["32 faders, scene recall", "Built-in FX/dynamics", "Fast changeovers"]}
            />
            <GearCard
              imgSrc="/images/equipment/compact-lighting-truss.webp"
              icon={<Lightbulb className="h-6 w-6" />}
              title="Compact Lighting Truss"
              points={["Quick setup", "Safe load rating", "Clean cabling"]}
            />
            <GearCard
              imgSrc="/images/equipment/chamsys-art-net-node.webp"
              icon={<Network className="h-6 w-6" />}
              title="Chamsys Console + Art-Net Node"
              points={["Reliable Art-Net", "Prebuilt show files", "Busking layouts"]}
            />
            <GearCard
              imgSrc="/images/equipment/moving-head-wash-light.webp"
              icon={<Lightbulb className="h-6 w-6" />}
              title="Moving-Head Lights"
              points={["19×15W RGBW wash", "Tight beam options", "Quiet modes"]}
            />
            <GearCard
              imgSrc="/images/equipment/qsc-powered-speaker.webp"
              icon={<Speaker className="h-6 w-6" />}
              title="Powered Speakers"
              points={["2 tops included", "Tuned EQ + limiters", "Subs optional"]}
            />
            <GearCard
              imgSrc="/images/equipment/shure-sm58-microphone.webp"
              icon={<Mic className="h-6 w-6" />}
              title="Microphones"
              points={["Up to 8 total", "1 wireless handheld", "SM58/SM57 wired mix"]}
            />
          </div>

          {/* Bundles */}
          <div className="mt-8 mb-3 flex items-center justify-between">
            <h3 className="text-lg font-medium text-white/90">Popular Bundles</h3>
            <span className="text-xs text-white/60">Need something else? Ask for a custom kit.</span>
          </div>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {PACKAGES.map((pkg) => (
              <PkgCard
                key={pkg.id}
                name={pkg.name}
                desc={pkg.desc}
                items={pkg.items}
              />
            ))}
          </div>

          <aside className="mt-6 grid gap-4 md:grid-cols-3">
            <InfoCard title="Power needs">
              <p className="text-sm text-white/80">
                Typical shows require two separate 20A circuits near the stage. I can advise on safe power splits.
              </p>
            </InfoCard>
            <InfoCard title="Load-in / Load-out">
              <p className="text-sm text-white/80">
                Most bundles load in under 45–90 minutes depending on venue access and crew size.
              </p>
            </InfoCard>
            <InfoCard title="Coverage">
              <p className="text-sm text-white/80">
                Serving the DMV. Travel up to ~100 miles available; additional mileage applies.
              </p>
            </InfoCard>
          </aside>

          <p className="mt-6 text-sm text-white/70">Custom configurations available on request.</p>
        </section>
      </main>

      <footer className="mx-auto max-w-7xl px-4 py-10 text-center text-sm text-gray-400 md:px-6">
        © {new Date().getFullYear()} Waddell Sound & Lights
      </footer>
    </div>
  );
}

/* Components styled to match the glassmorphic look from ContactPage */
function GearCard({
  imgSrc,
  icon,
  title,
  points,
}: {
  imgSrc?: string;
  icon: React.ReactNode;
  title: string;
  points: string[];
}) {
  return (
    <div className="overflow-hidden rounded-2xl border border-white/15 bg-black/30 backdrop-blur transition hover:bg-black/40">
      {/* Image */}
      <div className="relative aspect-video bg-white/5">
        {imgSrc ? (
          <img src={imgSrc} alt={`${title} used in event sound and lighting packages`} className="h-full w-full object-cover" loading="lazy" />
        ) : (
          <div className="grid h-full w-full place-items-center text-sm text-white/70">Image coming soon</div>
        )}
        <div className="absolute left-3 top-3 grid h-9 w-9 place-items-center rounded-xl border border-white/20 bg-white/10 backdrop-blur">
          {icon}
        </div>
      </div>

      {/* Body */}
      <div className="p-4">
        <h3 className="mb-2 text-lg font-medium">{title}</h3>
        <ul className="space-y-1 text-sm text-white/85">
          {points.map((p) => (
            <li key={p} className="flex items-start gap-2">
              <Check className="mt-0.5 h-4 w-4 shrink-0" /> <span>{p}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function PkgCard({ name, desc, items }: { name: string; desc: string; items: string[] }) {
  return (
    <div className="rounded-2xl border border-white/15 bg-black/30 p-5 backdrop-blur transition hover:bg-black/40">
      <h3 className="text-xl font-semibold">{name}</h3>
      <p className="mb-3 text-sm text-white/80">{desc}</p>
      <ul className="space-y-1 text-sm">
        {items.map((i) => (
          <li key={i} className="flex items-start gap-2">
            <Check className="mt-0.5 h-4 w-4" /> <span>{i}</span>
          </li>
        ))}
      </ul>
    </div>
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
