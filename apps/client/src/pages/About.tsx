export default function About() {
  return (
    <section className="mx-auto max-w-7xl mt-6 md:mt-10 px-4 md:px-6 py-8 md:py-12">
      <div className="grid gap-8 md:grid-cols-[1fr,1.2fr] items-start">
        {/* Photo */}
        <div className="overflow-hidden rounded-2xl border border-black/10 bg-white/60 dark:border-white/10 dark:bg-white/5">
          <div className="aspect-[4/3] bg-black/5 dark:bg-white/5">
            {/* Replace src with your image in /public/img/about.jpg */}
            <img src="/img/about.jpg" alt="Ryan at FOH" className="h-full w-full object-cover" loading="lazy" />
          </div>
        </div>

        {/* Copy */}
        <div>
          <h1 className="text-3xl font-semibold mb-3">About Waddell Sound & Lights</h1>
          <p className="text-gray-700 dark:text-gray-300 mb-4">
            I’m XXXXX, a live sound and lighting engineer serving MD/DC/VA. I run
            Waddell Sound & Lights, bringing clear audio and clean lighting to weddings,
            showcases, and corporate events. I handle design, setup, mixing, and strike.
          </p>

          <div className="grid gap-4 md:grid-cols-2 mb-6">
            <div className="rounded-2xl border border-black/10 p-4 dark:border-white/10">
              <h2 className="font-medium mb-2">Highlights</h2>
              <ul className="text-sm space-y-1">
                <li>• Yamaha LS9-32 FOH</li>
                <li>• Chamsys console + Art-Net node</li>
                <li>• Moving-head RGBW washes</li>
                <li>• 2 powered tops (subs on request)</li>
                <li>• Up to 8 mics incl. 1 wireless</li>
              </ul>
            </div>
            <div className="rounded-2xl border border-black/10 p-4 dark:border-white/10">
              <h2 className="font-medium mb-2">What I do</h2>
              <ul className="text-sm space-y-1">
                <li>• PA + stage patch, RF coordination</li>
                <li>• Lighting design, programming, busking</li>
                <li>• Load-in/out, power + cabling cleanups</li>
                <li>• Advance + show files for quick turn</li>
              </ul>
            </div>
          </div>

          <div className="text-sm text-gray-600 dark:text-gray-400 mb-6">
            Based near Frederick, MD. Regularly in DC/MD/VA. Travel available.
          </div>

          <div className="flex gap-3">
            <a
              href="/pastwork"
              className="rounded-2xl border border-white/15 bg-white/10 px-4 py-2 text-sm font-medium text-gray-900 dark:text-white hover:bg-white/20"
            >
              See past work
            </a>
            <a
              href="/#contact"
              className="rounded-2xl border border-black/10 bg-black text-white px-4 py-2 text-sm font-medium hover:bg-black/90 dark:border-white/10"
            >
              Request a quote
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
