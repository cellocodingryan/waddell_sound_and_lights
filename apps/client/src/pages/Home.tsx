import { motion } from "framer-motion";
import { ArrowRight, Phone, Mail, Instagram, Facebook } from "lucide-react";
// Replace with your own hosted hero image
const HERO_IMG = "./photos/hero.jpg";

const PAST_WORK = [
  { title: "Nationals Park Pre‑game", img: "./photos/work1.jpg" },
  { title: "University Concert", img: "./photos/work2.jpg" },
  { title: "Corporate Keynote", img: "./photos/work3.jpg" },
  { title: "Outdoor Festival", img: "./photos/work4.jpg" },
  { title: "Wedding Reception", img: "./photos/work5.jpg" },
  { title: "Theater Showcase", img: "./photos/work6.jpg" },
];

const PACKAGES = [
  {
    name: "Labor Only",
    startingAt: "$499+",
    features: [
      "Setup and teardown",
      "FOH or monitor mixing",
      "Your PA and lighting"
    ]
  },
  {
    name: "Essentials",
    startingAt: "$699+",
    features: [
      "2 powered 15'' speakers",
      "4 moving head lights on stands",
      "Wired mic + music playback",
      "Delivery and setup"
    ]
  },
  {
    name: "Signature",
    startingAt: "$1,199+",
    featured: true,
    features: [
      "2 powered 15'' speakers",
      "Up to 6 moving head lights + optional haze",
      "Wireless and wired mics with DI",
      "Digital mixing console with engineer"
    ]
  }
];


const Hero = () => (
  <section id="top" className="relative flex min-h-screen items-center overflow-hidden">
    <img src={HERO_IMG} alt="Concert audience with lighting" className="absolute inset-0 h-full w-full object-cover" />
    <div className="absolute inset-0 bg-gradient-to-br from-black/70 via-black/50 to-transparent" />

    <div className="relative z-10 mx-auto flex w-full max-w-7xl justify-start px-4 md:px-6">
      <div className="mt-24 max-w-xl rounded-3xl border border-white/15 bg-white/10 p-6 shadow-2xl backdrop-blur-xl sm:p-8">
        <motion.h1
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6 }}
          className="text-left text-4xl font-semibold tracking-tight text-white sm:text-5xl md:text-6xl"
        >
          Clean sound. Bold light. One operator.
        </motion.h1>
        <motion.p
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.05 }}
          className="mt-4 max-w-prose text-left text-base text-white/90 sm:text-lg"
        >
          Weddings, corporate, and live shows across DC/MD/VA. Full‑service audio and lighting by XXXXX.
        </motion.p>
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.1 }}
          className="mt-6 flex flex-col items-stretch gap-3 sm:flex-row"
        >
          <a href="#contact" className="rounded-2xl border border-white/20 bg-white px-6 py-3 text-center font-medium text-black shadow-lg">
            Get a fast quote
          </a>
          <a href="#work" className="rounded-2xl border border-white/20 bg-white/10 px-6 py-3 text-center font-medium text-white backdrop-blur-lg hover:bg-white/20">
            See past work
          </a>
        </motion.div>
      </div>
    </div>
  </section>
);

const WorkGrid = () => (
  <section id="work" className="bg-black py-16 text-white">
    <div className="mx-auto max-w-7xl px-4 md:px-6">
      <div className="mb-8 flex items-end justify-between">
        <h2 className="text-2xl font-semibold sm:text-3xl">Recent work</h2>
        <a href="/packages" className="hidden items-center gap-2 text-sm text-gray-300 hover:text-white sm:flex">
          See More <ArrowRight className="h-4 w-4" />
        </a>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {PAST_WORK.map((item) => (
          <figure key={item.title} className="group relative overflow-hidden rounded-2xl border border-white/10 bg-white/5 p-1 backdrop-blur-lg">
            <img src={item.img} alt={item.title} className="h-64 w-full rounded-xl object-cover transition-transform duration-300 group-hover:scale-105" />
            <figcaption className="absolute inset-0 rounded-xl bg-gradient-to-t from-black/70 to-transparent p-4 text-sm flex items-end">
              <span className="drop-shadow">{item.title}</span>
            </figcaption>
          </figure>
        ))}
      </div>
    </div>
  </section>
);

const Packages = () => (
  <section id="packages" className="bg-neutral-950 py-16 text-white">
    <div className="mx-auto max-w-7xl px-4 md:px-6">
      <h2 className="text-2xl font-semibold sm:text-3xl">Packages</h2>
      <p className="mt-2 max-w-2xl text-sm text-gray-300">Transparent pricing for common scenarios. Custom quotes available for anything bigger.</p>

      <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-3">
        {PACKAGES.map((p) => (
          <div
            key={p.name}
            className={`relative rounded-3xl border border-white/15 p-6 shadow-2xl backdrop-blur-xl ${
              p.featured ? "bg-white/20" : "bg-white/10"
            }`}
          >
            {p.featured && (
              <span className="absolute right-4 top-4 rounded-full border border-white/20 bg-black/60 px-3 py-1 text-xs font-medium text-white backdrop-blur">Most popular</span>
            )}
            <h3 className="text-xl font-semibold text-white">{p.name}</h3>
            <p className="mt-2 text-lg font-medium text-gray-200">Starting at {p.startingAt}</p>
            <ul className="mt-4 space-y-2 text-sm">
              {p.features.map((f) => (
                <li key={f} className="flex items-start gap-2">
                  <span className="mt-1 h-2 w-2 rounded-full bg-white/90" />
                  <span className="text-gray-200">{f}</span>
                </li>
              ))}
            </ul>
            <a
              href="/RequestQuote"
              className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-sm font-medium text-white backdrop-blur hover:bg-white/20"
            >
              Get a Quote <ArrowRight className="h-4 w-4" />
            </a>
          </div>
        ))}
      </div>
    </div>
  </section>
);

const About = () => (
  <section id="about" className="bg-black py-16 text-white">
    <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-10 px-4 md:grid-cols-2 md:px-6">
      <div className="rounded-3xl border border-white/15 bg-white/10 p-6 backdrop-blur-xl">
        <h2 className="text-2xl font-semibold sm:text-3xl">About</h2>
        <p className="mt-3 text-gray-200">
          I’m XXXXX, a one‑man production company. I design, deliver, and operate sound and light
          for weddings, corporate events, and concerts across DC/MD/VA. You get responsive communication,
          tidy cabling, and reliable execution.
        </p>
        <div className="mt-6 grid grid-cols-2 gap-4 text-sm text-gray-200">
          <div className="rounded-2xl border border-white/15 bg-white/10 p-4">
            <div className="text-2xl font-semibold text-white">150+ </div>
            <div>shows delivered</div>
          </div>
          <div className="rounded-2xl border border-white/15 bg-white/10 p-4">
            <div className="text-2xl font-semibold text-white">DC/MD/VA</div>
            <div>local coverage</div>
          </div>
        </div>
      </div>
      <div className="relative overflow-hidden rounded-2xl border border-white/15 bg-white/5 p-1 backdrop-blur">
        <img src="./assets/photos/about.jpg" alt="Audio console and stage lights" className="h-80 w-full rounded-xl object-cover" />
      </div>
    </div>
  </section>
);

const Contact = () => (
  <section id="contact" className="bg-neutral-950 py-16 text-white">
    <div className="mx-auto max-w-7xl px-4 md:px-6">
      <div className="grid grid-cols-1 gap-8 md:grid-cols-2">
        <div className="rounded-3xl border border-white/15 bg-white/10 p-6 backdrop-blur-xl">
          <h2 className="text-2xl font-semibold sm:text-3xl">Check your date</h2>
          <p className="mt-2 max-w-prose text-sm text-gray-200">
            Send your event info for a fast quote. Include date, venue, audience size, and any must‑have gear.
          </p>
          <div className="mt-6 space-y-3 text-sm">
            <a href="tel:+12403809555" className="flex items-center gap-3 text-gray-200 hover:text-white">
              <Phone className="h-4 w-4" /> (240) 380‑9555
            </a>
            <a href="mailto:ryan@waddellsoundlights.com" className="flex items-center gap-3 text-gray-200 hover:text-white">
              <Mail className="h-4 w-4" /> ryan@waddellsoundlights.com
            </a>
            <div className="flex items-center gap-3 text-gray-200">
              <Instagram className="h-4 w-4" /> @waddellsoundlights
            </div>
            <div className="flex items-center gap-3 text-gray-200">
              <Facebook className="h-4 w-4" /> /waddellsoundlights
            </div>
          </div>
        </div>
        <form onSubmit={(e) => e.preventDefault()} className="rounded-3xl border border-white/15 bg-white/10 p-6 text-white shadow backdrop-blur-xl" aria-label="Contact form">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-1">
              <label className="mb-1 block text-sm font-medium">Name</label>
              <input className="w-full rounded-xl border border-white/20 bg-white/80 px-3 py-2 text-black outline-none focus:ring-2 focus:ring-white" placeholder="Your name" />
            </div>
            <div className="sm:col-span-1">
              <label className="mb-1 block text-sm font-medium">Email</label>
              <input type="email" className="w-full rounded-xl border border-white/20 bg-white/80 px-3 py-2 text-black outline-none focus:ring-2 focus:ring-white" placeholder="you@example.com" />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-sm font-medium">Event details</label>
              <textarea className="min-h-[120px] w-full rounded-xl border border-white/20 bg-white/80 px-3 py-2 text-black outline-none focus:ring-2 focus:ring-white" placeholder="Date, venue, audience size, services needed" />
            </div>
            <button className="sm:col-span-2 inline-flex items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-white backdrop-blur hover:bg-white/20" type="submit">
              Send request <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </form>
      </div>
    </div>
  </section>
);

const Footer = () => (
  <footer className="bg-black/90 py-10 text-sm text-gray-300">
    <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 px-4 md:flex-row md:px-6">
      <div>© {new Date().getFullYear()} Waddell Sound & Lights</div>
      <a href="#top" className="rounded-xl border border-white/10 bg-white/5 px-3 py-1 text-gray-200 backdrop-blur hover:bg-white/10">Back to top</a>
    </div>
  </footer>
);

export default function Home() {
  return (
    <div className="bg-black text-white">
      <main>
        <Hero />
        <WorkGrid />
        <Packages />
        <About />
        <Contact />
      </main>
      <Footer />
    </div>
  );
}
