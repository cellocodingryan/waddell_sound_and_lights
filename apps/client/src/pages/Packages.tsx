// File: src/pages/Packages.tsx
import { useState } from "react";
import { Check, Info, Lightbulb, Mic, Network, Speaker, SlidersHorizontal, X } from "lucide-react";
import { Link } from "react-router-dom";
import { PACKAGES } from "../data/packages";
import SEO from "../components/SEO";

type FocusItem = {
  title: string;
  eyebrow: string;
  desc?: string;
  imgSrc?: string;
  points: string[];
  learnMore: string;
};

export default function PackagesPage() {
  const [focusItem, setFocusItem] = useState<FocusItem | null>(null);

  return (
    <div className="min-h-screen bg-black text-white">
      <SEO
        title="Sound & Lighting Packages in Frederick, MD | Waddell Sound & Lights"
        description="Browse sound engineering labor and event gear packages for live shows, corporate events, private events, and select weddings in Frederick, MD and the DC/MD/VA area."
        path="/packages"
      />
      <header className="sticky top-[var(--site-nav-height,0px)] z-40 border-b border-white/10 bg-black/30 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 text-sm md:px-6">
          <a href="/" className="text-sm text-gray-200 hover:text-white">← Home</a>
          <span className="text-white/55">Gear and labor</span>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 md:px-6">
        <section className="rounded-3xl border border-white/15 bg-white/10 p-5 backdrop-blur-xl md:p-6">
          <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm uppercase tracking-[0.2em] text-white/55">Packages</p>
              <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-5xl">Gear and labor that fit the room.</h1>
              <p className="mt-3 max-w-3xl text-sm leading-6 text-white/80 sm:text-base">
                Curated rigs for small shows, showcases, and corporate events, with the engineering plan coming first. Custom builds available when the room or schedule needs something different.
              </p>
            </div>
            <Link
              to="/request-quote"
              className="inline-flex items-center justify-center gap-2 rounded-2xl border border-white/20 bg-white/10 px-4 py-2 text-sm font-medium text-white hover:bg-white/20"
            >
              Request a quote
            </Link>
          </div>

          <h2 className="mb-3 text-lg font-medium text-white/90">Featured gear</h2>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            <GearCard
              imgSrc="/images/equipment/yamaha-ls9-32-console.webp"
              icon={<SlidersHorizontal className="h-6 w-6" />}
              title="Yamaha LS9-32 Mixing Console"
              points={["32 faders, scene recall", "Built-in FX/dynamics", "Fast changeovers"]}
              learnMore="A real digital console gives me cleaner control over every microphone, instrument, and playback source. That means I can reduce feedback, make speech easier to understand, save scenes for faster transitions, and fix problems without stopping the event."
              onLearnMore={setFocusItem}
            />
            <GearCard
              imgSrc="/images/equipment/compact-lighting-truss.webp"
              icon={<Lightbulb className="h-6 w-6" />}
              title="Compact Lighting Truss"
              points={["Quick setup", "Safe load rating", "Clean cabling"]}
              learnMore="Good truss and stands keep the setup organized, safer, and better looking. Instead of lights scattered around the room, I can place fixtures where they work properly and run clean cable paths that do not distract from the event."
              onLearnMore={setFocusItem}
            />
            <GearCard
              imgSrc="/images/equipment/chamsys-art-net-node.webp"
              icon={<Network className="h-6 w-6" />}
              title="Chamsys Console + Art-Net Node"
              points={["Reliable Art-Net", "Prebuilt show files", "Busking layouts"]}
              learnMore="A dedicated lighting controller lets me respond to the room in real time. I can build looks for speeches, dancing, band moments, and walk-ons instead of leaving every light in one generic automatic mode."
              onLearnMore={setFocusItem}
            />
            <GearCard
              imgSrc="/images/equipment/moving-head-wash-light.webp"
              icon={<Lightbulb className="h-6 w-6" />}
              title="Moving-Head Lights"
              points={["19×15W RGBW wash", "Tight beam options", "Quiet modes"]}
              learnMore="Better lights give the event shape and energy without needing a huge rig. Moving heads let me aim, color, and change the room throughout the event, which makes performances and receptions feel intentional instead of flat."
              onLearnMore={setFocusItem}
            />
            <GearCard
              imgSrc="/images/equipment/qsc-powered-speaker.webp"
              icon={<Speaker className="h-6 w-6" />}
              title="Powered Speakers"
              points={["2 tops included", "Tuned EQ + limiters", "Subs optional"]}
              learnMore="Quality speakers stay clearer when the room gets loud. They give me more headroom, better coverage, and cleaner tuning, so guests hear the message or music without harshness, distortion, or one corner of the room being blasted."
              onLearnMore={setFocusItem}
            />
            <GearCard
              imgSrc="/images/equipment/shure-sm58-microphone.webp"
              icon={<Mic className="h-6 w-6" />}
              title="Microphones"
              points={["Up to 8 total", "1 wireless handheld", "SM58/SM57 wired mix"]}
              learnMore="Good microphones make the source easier to control before it ever reaches the speakers. That helps speech sound natural, keeps vocals present in the mix, and reduces the feedback risk that often comes from cheap or poorly matched microphones."
              onLearnMore={setFocusItem}
            />
          </div>

          {/* Bundles */}
          <div className="mt-8 mb-3 flex items-center justify-between">
            <h2 className="text-lg font-medium text-white/90">Popular bundles</h2>
            <span className="text-xs text-white/60">Need something else? Ask for a custom kit.</span>
          </div>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {PACKAGES.map((pkg) => (
              <PkgCard
                key={pkg.id}
                name={pkg.name}
                desc={pkg.desc}
                items={pkg.items}
                learnMore={packageLearnMore[pkg.id] ?? packageLearnMore.default}
                onLearnMore={setFocusItem}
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

          <section className="mt-6 rounded-lg border border-white/15 bg-black/30 p-5 backdrop-blur">
            <h3 className="text-lg font-medium text-white/90">Not sure why the bigger system matters?</h3>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-white/80">
              Professional audio is about clarity, fullness, coverage, and someone actively keeping the event under control. These guides explain the difference between a small speaker and a system built for the room.
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              <Link
                to="/learn/concert-sound-clarity-fullness"
                className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-white/10 px-3 py-2 text-sm hover:bg-white/20"
              >
                Concert sound guide
              </Link>
              <Link
                to="/learn/corporate-event-audio-clarity"
                className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-white/10 px-3 py-2 text-sm hover:bg-white/20"
              >
                Corporate clarity guide
              </Link>
            </div>
          </section>

          <p className="mt-6 text-sm text-white/70">Custom configurations available on request.</p>
        </section>
      </main>

      <footer className="mx-auto max-w-7xl px-4 py-10 text-center text-sm text-gray-400 md:px-6">
        © {new Date().getFullYear()} Waddell Sound & Lights
      </footer>

      {focusItem && (
        <LearnMoreModal item={focusItem} onClose={() => setFocusItem(null)} />
      )}
    </div>
  );
}

/* Components styled to match the glassmorphic look from ContactPage */
function GearCard({
  imgSrc,
  icon,
  title,
  points,
  learnMore,
  onLearnMore,
}: {
  imgSrc?: string;
  icon: React.ReactNode;
  title: string;
  points: string[];
  learnMore: string;
  onLearnMore: (item: FocusItem) => void;
}) {
  const focusItem = {
    title,
    eyebrow: "Featured gear",
    imgSrc,
    points,
    learnMore,
  };

  return (
    <div className="overflow-hidden rounded-2xl border border-white/15 bg-black/30 backdrop-blur transition hover:bg-black/40">
      {/* Image */}
      <div className="relative aspect-video bg-white/5">
        {imgSrc ? (
          <img src={imgSrc} alt={`${title} used in event sound and lighting packages`} className="h-full w-full object-cover" loading="lazy" />
        ) : (
          <div className="grid h-full w-full place-items-center text-sm text-white/70">Image coming soon</div>
        )}
        <div className="absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/75 via-black/35 to-transparent" />
        <div className="absolute left-3 top-3 grid h-10 w-10 place-items-center rounded-lg border border-white/25 bg-black/75 text-white shadow-lg shadow-black/50 backdrop-blur-md">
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
        <button
          type="button"
          onClick={() => onLearnMore(focusItem)}
          className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg border border-white/20 bg-white/10 px-3 py-2 text-sm font-medium text-white transition hover:bg-white/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
        >
          Learn why this matters
        </button>
      </div>
    </div>
  );
}

const packageLearnMore: Record<string, string> = {
  "labor-only":
    "Even when you already have gear, experienced setup and operation can make it perform better. I can organize signal flow, place speakers and lights more effectively, manage cues, and catch problems before guests notice them.",
  essentials:
    "This package keeps the system compact while still using real event tools: quality speakers, microphones, control, and lighting. That gives small events a cleaner, more polished feel than a single consumer speaker or plug-and-play light kit.",
  signature:
    "The larger package gives me more control over coverage, stage inputs, lighting looks, and changeovers. That extra control is what helps a concert, showcase, or larger room feel full, clear, and professionally run from start to finish.",
  default:
    "The value is not only the amount of gear. Better equipment gives me more control, cleaner sound, smoother transitions, and more ways to solve problems during the event.",
};

function PkgCard({
  name,
  desc,
  items,
  learnMore,
  onLearnMore,
}: {
  name: string;
  desc: string;
  items: string[];
  learnMore: string;
  onLearnMore: (item: FocusItem) => void;
}) {
  const focusItem = {
    title: name,
    eyebrow: "Package",
    desc,
    points: items,
    learnMore,
  };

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
      <button
        type="button"
        onClick={() => onLearnMore(focusItem)}
        className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg border border-white/20 bg-white/10 px-3 py-2 text-sm font-medium text-white transition hover:bg-white/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
      >
        Learn why this package helps
      </button>
    </div>
  );
}

function LearnMoreModal({ item, onClose }: { item: FocusItem; onClose: () => void }) {
  return (
    <div
      className="fixed inset-0 z-[70] grid place-items-center bg-black/80 px-4 py-6 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="package-focus-title"
      onClick={onClose}
    >
      <div
        className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-lg border border-white/20 bg-neutral-950 text-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-white/10 p-5">
          <div>
            <p className="text-xs uppercase tracking-[0.2em] text-white/55">{item.eyebrow}</p>
            <h2 id="package-focus-title" className="mt-2 text-2xl font-semibold sm:text-3xl">
              {item.title}
            </h2>
            {item.desc && <p className="mt-2 text-sm leading-6 text-white/75">{item.desc}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-white/15 bg-white/10 text-white transition hover:bg-white/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {item.imgSrc && (
          <img
            src={item.imgSrc}
            alt={`${item.title} used in event production`}
            className="h-56 w-full object-cover"
          />
        )}

        <div className="grid gap-5 p-5 md:grid-cols-[0.85fr,1.15fr]">
          <section className="rounded-lg border border-white/10 bg-white/10 p-4">
            <h3 className="text-lg font-semibold">What this includes</h3>
            <ul className="mt-3 space-y-2 text-sm leading-6 text-white/85">
              {item.points.map((point) => (
                <li key={point} className="flex gap-2">
                  <Check className="mt-1 h-4 w-4 shrink-0" />
                  <span>{point}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="rounded-lg border border-white/10 bg-white/10 p-4">
            <h3 className="text-lg font-semibold">Why it improves the service</h3>
            <p className="mt-3 text-base leading-7 text-white/88">{item.learnMore}</p>
          </section>
        </div>

        <div className="flex flex-wrap justify-end gap-3 border-t border-white/10 p-5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-white/15 bg-white/10 px-4 py-2 text-sm font-medium text-white hover:bg-white/20"
          >
            Keep browsing
          </button>
          <Link
            to="/request-quote"
            className="rounded-lg border border-white/20 bg-white px-4 py-2 text-sm font-medium text-black hover:bg-white/90"
          >
            Request a quote
          </Link>
        </div>
      </div>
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
