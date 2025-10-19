import { Check, Lightbulb, Mic, Speaker, SlidersHorizontal, Network } from 'lucide-react';

export default function Packages() {
  return (
    <section className="mx-auto max-w-7xl px-0 py-8 md:py-12 mt-10">
      <h1 className="mb-6 text-3xl font-semibold">Packages</h1>

      {/* Gear showcase */}
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        <GearCard
          imgSrc="/img/ls9-32.jpg"
          icon={<SlidersHorizontal className="h-6 w-6" />}
          title="Yamaha LS9-32 Mixing Console"
          points={['32 faders, scene recall', 'Built-in FX/dynamics', 'Fast changeovers']}
        />
        <GearCard
          imgSrc="/img/truss.jpg"
          icon={<Lightbulb className="h-6 w-6" />}
          title="Compact Lighting Truss"
          points={['Quick setup', 'Safe load rating', 'Clean cabling']}
        />
        <GearCard
          imgSrc="/img/chamsys.jpg"
          icon={<Network className="h-6 w-6" />}
          title="Chamsys Console + Art-Net Node"
          points={['Reliable Art-Net', 'Prebuilt show files', 'Busking layouts']}
        />
        <GearCard
          imgSrc="/img/movers.jpg"
          icon={<Lightbulb className="h-6 w-6" />}
          title="Moving-Head Lights"
          points={['19×15W RGBW wash', 'Tight beam options', 'Quiet modes']}
        />
        <GearCard
          imgSrc="/img/speakers.jpg"
          icon={<Speaker className="h-6 w-6" />}
          title="Powered Speakers"
          points={['2 tops included', 'Tuned EQ + limiters', 'Subs optional']}
        />
        <GearCard
          imgSrc="/img/mics.jpg"
          icon={<Mic className="h-6 w-6" />}
          title="Microphones"
          points={['Up to 8 total', '1 wireless handheld', 'SM58/SM57 wired mix']}
        />
      </div>

      {/* Bundles */}
      <h2 className="mt-10 mb-4 text-2xl font-semibold">Popular Bundles</h2>
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        <PkgCard
          name="Essentials"
          desc="Talks and small events."
          items={['2 powered speakers', 'Compact mixer', '4 wired mics (SM58/SM57)']}
        />
        <PkgCard
          name="Lights + Sound"
          desc="Add movement and color."
          items={[
            '2 powered speakers',
            '6 moving-head washes',
            'Compact truss + controller',
            '4 wired mics + 1 wireless',
          ]}
        />
        <PkgCard
          name="Showcase"
          desc="Small concerts and showcases."
          items={[
            '2 powered speakers (subs optional)',
            '8 moving-head lights (wash/beam mix)',
            'Chamsys console + Art-Net node',
            'LS9-32 with scenes',
            'Up to 8 mics incl. 1 wireless',
          ]}
        />
      </div>

      <p className="mt-6 text-sm text-gray-500 dark:text-gray-400">
        Custom configurations available on request.
      </p>
    </section>
  );
}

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
    <div className="overflow-hidden rounded-2xl border border-black/10 bg-white/60
                    dark:border-white/10 dark:bg-white/5">
      {/* Image */}
      <div className="relative aspect-video bg-black/5 dark:bg-white/5">
        {imgSrc ? (
          <img
            src={imgSrc}
            alt={title}
            className="h-full w-full object-cover"
            loading="lazy"
          />
        ) : (
          <div className="grid h-full w-full place-items-center text-sm text-gray-500 dark:text-gray-400">
            Image coming soon
          </div>
        )}
        <div className="absolute left-3 top-3 grid h-9 w-9 place-items-center rounded-xl
                        border border-black/10 bg-white/90
                        dark:border-white/10 dark:bg-black/40">
          {icon}
        </div>
      </div>

      {/* Body */}
      <div className="p-4">
        <h3 className="mb-2 text-lg font-medium">{title}</h3>
        <ul className="space-y-1 text-sm text-gray-700 dark:text-gray-200">
          {points.map(p => (
            <li key={p} className="flex items-start gap-2">
              <Check className="mt-0.5 h-4 w-4 shrink-0" /> <span>{p}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function PkgCard({
  name,
  desc,
  items,
}: {
  name: string;
  desc: string;
  items: string[];
}) {
  return (
    <div className="rounded-2xl border border-black/10 bg-white/60 p-5
                    dark:border-white/10 dark:bg-white/5">
      <h3 className="text-xl font-semibold">{name}</h3>
      <p className="mb-3 text-sm text-gray-700 dark:text-gray-300">{desc}</p>
      <ul className="space-y-1 text-sm">
        {items.map(i => (
          <li key={i} className="flex items-start gap-2">
            <Check className="mt-0.5 h-4 w-4" /> <span>{i}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
