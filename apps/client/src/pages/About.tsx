import SEO from "../components/SEO";
import { OWNER_NAME } from "../config/site";

export default function About() {
  return (
    <div className="min-h-screen bg-black text-white">
      <SEO
        title="About Waddell Sound & Lights | Audio Engineer in Frederick, MD"
        description={`Learn about ${OWNER_NAME}, a Frederick, MD-based audio engineer serving live shows, corporate events, private events, and select weddings.`}
        path="/about"
      />
      <main className="mx-auto max-w-7xl px-4 py-6 md:px-6">
        <section className="rounded-3xl border border-white/15 bg-white/10 p-5 backdrop-blur-xl md:p-6 mt-10">
          <div className="grid items-start gap-6 md:grid-cols-[1fr,1.2fr]">
            {/* Photo */}
            <div className="overflow-hidden rounded-2xl border border-white/10 bg-white/5">
              <div className="aspect-[4/3]">
                <img
                  src="/images/site/about.webp"
                  alt={`${OWNER_NAME} operating front-of-house audio for a live event`}
                  className="h-full w-full object-cover"
                  loading="lazy"
                />
              </div>
            </div>

            {/* Copy */}
            <div>
              <h1 className="mb-2 text-3xl font-semibold">About Waddell Sound & Lights</h1>
              <p className="mb-5 text-white/80">
                I’m {OWNER_NAME}. I provide live sound engineering and practical event lighting for
                Washington, DC, Frederick, MD, and the wider MD/DC/VA region. I handle design,
                load-in, mixing, show operation, and strike for concerts, corporate events, showcases,
                private events, and select weddings.
              </p>

              <div className="grid gap-4 md:grid-cols-2 mb-6">
                <div className="rounded-2xl border border-white/15 bg-black/30 p-4 backdrop-blur">
                  <h2 className="mb-2 text-sm font-medium text-white/90">Highlights</h2>
                  <ul className="space-y-1 text-sm text-white/80">
                    <li>• Yamaha LS9-32 FOH</li>
                    <li>• Chamsys console + Art-Net node</li>
                    <li>• Moving-head RGBW washes</li>
                    <li>• 2 powered tops (subs on request)</li>
                    <li>• Up to 8 mics incl. 1 wireless</li>
                  </ul>
                </div>
                <div className="rounded-2xl border border-white/15 bg-black/30 p-4 backdrop-blur">
                  <h2 className="mb-2 text-sm font-medium text-white/90">What I do</h2>
                  <ul className="space-y-1 text-sm text-white/80">
                    <li>• PA + stage patch, RF coordination</li>
                    <li>• Lighting design, programming, busking</li>
                    <li>• Load-in/out, power + cabling cleanups</li>
                    <li>• Advance + show files for fast turn</li>
                  </ul>
                </div>
              </div>

              <div className="mb-6 text-sm text-white/60">
                Based near Frederick, MD and regularly serving Washington, DC, Gaithersburg, Bethesda, and the broader MD/DC/VA region. Travel available.
              </div>

              <div className="flex flex-wrap gap-3">
                <a
                  href="/pastwork"
                  className="inline-flex items-center gap-2 rounded-2xl border border-white/15 bg-white/10 px-4 py-2 text-sm font-medium text-white hover:bg-white/20"
                >
                  See past work
                </a>
                <a
                  href="/request-quote"
                  className="inline-flex items-center gap-2 rounded-2xl border border-white/15 bg-black/60 px-4 py-2 text-sm font-medium text-white hover:bg-black/70"
                >
                  Get a quote
                </a>
              </div>
            </div>
          </div>
        </section>

        {/* Optional stats strip for visual rhythm */}
        <section className="mt-6 rounded-3xl border border-white/10 bg-white/5 p-4">
          <div className="grid grid-cols-2 gap-4 text-center sm:grid-cols-4">
            <Stat k="10+" v="Years in events" />
            <Stat k="100+" v="Shows supported" />
            <Stat k="DC / MD / VA" v="Primary region" />
            <Stat k="Mobile" v="On-site capable" />
          </div>
        </section>
      </main>
    </div>
  );
}

function Stat({ k, v }: { k: string; v: string }) {
  return (
    <div className="rounded-xl border border-white/10 bg-black/30 p-3 backdrop-blur">
      <div className="text-xs text-white/60">{k}</div>
      <div className="text-sm font-medium text-white/90">{v}</div>
    </div>
  );
}
