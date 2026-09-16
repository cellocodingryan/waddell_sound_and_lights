import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, ArrowUpRight, X } from "lucide-react";
import { PACKAGES } from "../data/packages";
import Contact from "../components/Contact";
import SEO from "../components/SEO";
import StructuredData from "../components/StructuredData";
import { SERVICES } from "../data/services";
import { LEARN_MORE_ARTICLES } from "../data/learnMore";
import { CONTACT_EMAIL, OWNER_NAME, SITE_URL } from "../config/site";
// Replace with your own hosted hero image
const HERO_IMG = "/images/site/hero.webp";

import { ROLES, WORK_ITEMS } from "../data/past_work";

const SERVICE_LOCATIONS = ["Washington, DC", "Frederick, MD", "Maryland", "Northern Virginia"];

const Hero = () => {
  const [locationIndex, setLocationIndex] = useState(0);
  const activeLocation = SERVICE_LOCATIONS[locationIndex];

  useEffect(() => {
    const interval = window.setInterval(() => {
      setLocationIndex((current) => (current + 1) % SERVICE_LOCATIONS.length);
    }, 2400);

    return () => window.clearInterval(interval);
  }, []);

  return (
    <section
      id="top"
      className="relative flex items-center overflow-hidden"
      style={{
        minHeight: 'calc(100vh + var(--site-nav-height, 4rem))',
        paddingTop: 'var(--site-nav-height, 4rem)',
      }}
    >
      <img src={HERO_IMG} alt="Live event crowd with stage lighting and concert sound production" className="absolute inset-0 h-full w-full object-cover" />
      <div className="absolute inset-0 bg-gradient-to-br from-black/70 via-black/50 to-transparent" />

      <div className="relative z-10 mx-auto flex w-full max-w-7xl justify-start px-4 md:px-6">
        <div className="mt-24 max-w-xl rounded-3xl border border-white/15 bg-white/10 p-6 shadow-2xl backdrop-blur-xl sm:p-8">
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
            className="mb-4 inline-flex min-h-10 items-center rounded-full border border-white/20 bg-black/45 px-3 text-sm font-medium text-white/90"
            aria-live="polite"
          >
            Serving&nbsp;
            <span className="relative inline-flex min-w-32 overflow-hidden align-bottom">
              <AnimatePresence mode="wait">
                <motion.span
                  key={activeLocation}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -12 }}
                  transition={{ duration: 0.28 }}
                  className="inline-block"
                >
                  {activeLocation}
                </motion.span>
              </AnimatePresence>
            </span>
          </motion.div>
          <motion.h1
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6 }}
            className="text-left text-4xl font-semibold tracking-tight text-white sm:text-5xl md:text-6xl"
          >
            Sound company support for events that need to feel controlled, clear, and ready.
          </motion.h1>
          <motion.p
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.05 }}
            className="mt-4 max-w-prose text-left text-base text-white/90 sm:text-lg"
          >
            I’m {OWNER_NAME}, a live sound engineer and sound tech providing audio visual support for concerts, corporate events, showcases, private events, and select weddings across Frederick and the DC/MD/VA region.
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
            <a href="#about" className="rounded-2xl border border-white/20 bg-white/10 px-6 py-3 text-center font-medium text-white backdrop-blur-lg hover:bg-white/20">
              Meet the engineer
            </a>
          </motion.div>
        </div>
      </div>
    </section>
  );
};

const WorkGrid = () => {
  const recentWork = WORK_ITEMS.slice(0, 6);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const activeWork = activeIndex === null ? null : recentWork[activeIndex];

  return (
    <section id="work" className="bg-black py-16 text-white">
      <div className="mx-auto max-w-7xl px-4 md:px-6">
        <div className="mb-8 flex items-end justify-between">
          <h2 className="text-2xl font-semibold sm:text-3xl">Recent work</h2>
          <a
            href="/pastwork"
            className="hidden items-center gap-2 text-sm text-gray-300 hover:text-white sm:flex"
          >
            See More <ArrowRight className="h-4 w-4" />
          </a>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {recentWork.map((item, idx) => {
            const resolvedRole = item.role || "Setup";
            const roleData = ROLES[resolvedRole] || {};
            const label = roleData.label || resolvedRole;

            return (
              <figure
                key={item.title}
                className="group overflow-hidden rounded-2xl border border-white/10 bg-white/5 p-1 backdrop-blur-lg transition hover:border-white/30 hover:bg-white/10"
              >
                <button
                  type="button"
                  onClick={() => setActiveIndex(idx)}
                  className="relative block w-full text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                  aria-label={`View details for ${item.title}`}
                >
                  <img
                    src={item.img}
                    alt={`${item.title}${item.location ? ` in ${item.location}` : ""} live event setup`}
                    className="h-64 w-full rounded-xl object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                  <div className="absolute inset-x-0 top-0 h-24 rounded-t-xl bg-gradient-to-b from-black/75 via-black/30 to-transparent" />
                  <div className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-lg border border-white/25 bg-black/75 px-2.5 py-1 text-xs font-medium text-white shadow-lg shadow-black/50 backdrop-blur-md">
                    View details <ArrowUpRight className="h-3.5 w-3.5" />
                  </div>
                  <figcaption className="absolute inset-x-0 bottom-0 rounded-xl bg-gradient-to-t from-black/85 via-black/55 to-transparent p-4 text-sm">
                    <span className="block font-medium drop-shadow">{item.title}</span>
                    <span className="mt-1 block text-xs font-semibold text-white/80 drop-shadow">{label}</span>
                    {item.location && (
                      <span className="mt-1 block text-xs text-white/75 drop-shadow">{item.location}</span>
                    )}
                  </figcaption>
                </button>
              </figure>
            );
          })}
        </div>
      </div>

      <AnimatePresence>
        {activeWork && (
          <motion.div
            className="fixed inset-0 z-[70] grid place-items-center bg-black/80 p-4"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setActiveIndex(null)}
          >
            <motion.div
              className="relative max-h-[90vh] w-full max-w-5xl overflow-y-auto rounded-2xl border border-white/15 bg-neutral-950 shadow-2xl"
              initial={{ scale: 0.98, y: 12 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.98, y: 12 }}
              onClick={(event) => event.stopPropagation()}
              role="dialog"
              aria-modal="true"
              aria-labelledby="home-work-title"
            >
              <button
                type="button"
                onClick={() => setActiveIndex(null)}
                className="absolute right-3 top-3 z-10 rounded-lg border border-white/20 bg-black/70 p-2 text-white backdrop-blur transition hover:bg-black"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
              <img
                src={activeWork.img}
                alt={`${activeWork.title}${activeWork.location ? ` in ${activeWork.location}` : ""} event production photo`}
                className="h-72 w-full object-cover sm:h-96"
              />
              <div className="p-5 md:p-6">
                <div className="flex flex-wrap items-center gap-2 text-xs text-white/65">
                  <span className="rounded-full border border-white/15 bg-white/10 px-2.5 py-1">{activeWork.year}</span>
                  {activeWork.location && (
                    <span className="rounded-full border border-white/15 bg-white/10 px-2.5 py-1">{activeWork.location}</span>
                  )}
                  <span className="rounded-full border border-white/15 bg-white/10 px-2.5 py-1">
                    {ROLES[activeWork.role || "Setup"].label}
                  </span>
                </div>
                <h3 id="home-work-title" className="mt-4 text-2xl font-semibold sm:text-3xl">
                  {activeWork.title}
                </h3>
                <section className="mt-5 rounded-lg border border-white/10 bg-white/10 p-4">
                  <h4 className="text-lg font-semibold">What I did</h4>
                  <p className="mt-2 text-base leading-7 text-white/88">
                    {activeWork.roleDescription || ROLES[activeWork.role || "Setup"].description}
                  </p>
                </section>
                <div className="mt-5 flex justify-end">
                  <a
                    href="/pastwork"
                    className="inline-flex items-center gap-2 rounded-lg border border-white/20 bg-white/10 px-4 py-2 text-sm font-medium text-white hover:bg-white/20"
                  >
                    See all past work <ArrowRight className="h-4 w-4" />
                  </a>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
};

const Services = () => (
  <section id="services" className="bg-neutral-950 py-16 text-white">
    <div className="mx-auto max-w-7xl px-4 md:px-6">
      <div className="mb-8">
        <h2 className="text-2xl font-semibold sm:text-3xl">Services</h2>
        <p className="mt-2 max-w-2xl text-sm text-gray-300">
          Local sound company support for live productions, corporate events, showcases, private events, and select wedding work across Frederick, Washington, DC, Maryland, and Northern Virginia.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-4">
        {SERVICES.map((service) => (
          <a
            key={service.slug}
            href={`/services/${service.slug}`}
            className="rounded-3xl border border-white/15 bg-white/10 p-6 backdrop-blur-xl transition hover:bg-white/15"
          >
            <h3 className="text-xl font-semibold text-white">{service.name}</h3>
            <p className="mt-3 text-sm text-gray-200">{service.description}</p>
            <span className="mt-5 inline-flex items-center gap-2 text-sm text-white/90">
              Learn more <ArrowRight className="h-4 w-4" />
            </span>
          </a>
        ))}
      </div>
    </div>
  </section>
);



const Packages = () => (
  <section id="packages" className="bg-neutral-950 py-16 text-white">
    <div className="mx-auto max-w-7xl px-4 md:px-6">
      <div className="mb-8 flex items-end justify-between">
        <h2 className="text-2xl font-semibold sm:text-3xl">Gear and labor</h2>
        <a href="/packages" className="hidden items-center gap-2 text-sm text-gray-300 hover:text-white sm:flex">
          See More <ArrowRight className="h-4 w-4" />
        </a>
      </div>
      
      <p className="mt-2 max-w-2xl text-sm text-gray-300">Useful gear comes after the engineering plan: the system, setup, and operator are matched to the room, schedule, and show flow.</p>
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
            {/* <p className="mt-2 text-lg font-medium text-gray-200">Starting at {p.startingAt}</p> */}
            <ul className="mt-4 space-y-2 text-sm">
              {p.items.map((f) => (
                <li key={f} className="flex items-start gap-2">
                  <span className="mt-1 h-2 w-2 rounded-full bg-white/90" />
                  <span className="text-gray-200">{f}</span>
                </li>
              ))}
            </ul>
            <a
              href="/request-quote"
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

const LearnMore = () => (
  <section id="learn" className="bg-black py-16 text-white">
    <div className="mx-auto max-w-7xl px-4 md:px-6">
      <div className="mb-8 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-2xl font-semibold sm:text-3xl">Why professional sound matters</h2>
          <p className="mt-2 max-w-2xl text-sm text-gray-300">
            A better system is not just louder. It gives your guests clarity, fullness, coverage, and a calmer event.
          </p>
        </div>
        <a href="/learn" className="inline-flex items-center gap-2 text-sm text-gray-300 hover:text-white">
          View guides <ArrowRight className="h-4 w-4" />
        </a>
      </div>

      <div className="grid gap-5 md:grid-cols-2">
        {LEARN_MORE_ARTICLES.map((article) => (
          <a
            key={article.slug}
            href={`/learn/${article.slug}`}
            className="group overflow-hidden rounded-lg border border-white/15 bg-white/10 backdrop-blur-xl transition hover:bg-white/15"
          >
            <img
              src={article.image}
              alt={article.imageAlt}
              className="h-56 w-full object-cover transition group-hover:scale-[1.02]"
              loading="lazy"
            />
            <div className="p-5">
              <p className="text-xs uppercase tracking-[0.2em] text-white/55">{article.eyebrow}</p>
              <h3 className="mt-2 text-xl font-semibold">{article.title}</h3>
              <p className="mt-3 text-sm leading-6 text-white/78">{article.description}</p>
              <span className="mt-5 inline-flex items-center gap-2 text-sm text-white">
                Learn more <ArrowRight className="h-4 w-4" />
              </span>
            </div>
          </a>
        ))}
      </div>
    </div>
  </section>
);

const About = () => (
  <section id="about" className="bg-black py-16 text-white">
    <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-10 px-4 md:grid-cols-2 md:px-6">
      <div className="rounded-3xl border border-white/15 bg-white/10 p-6 backdrop-blur-xl">
        <h2 className="text-2xl font-semibold sm:text-3xl">Experience first</h2>
        <p className="mt-3 text-gray-200">
          I’m {OWNER_NAME}, a working sound engineer who designs, delivers, and operates event audio and lighting.
          My job is to make the system make sense before showtime: clear patching, stable gain, practical coverage,
          tidy cabling, fast problem solving, and calm operation once people are in the room.
        </p>
        <div className="mt-6 grid grid-cols-2 gap-4 text-sm text-gray-200">
          <div className="rounded-2xl border border-white/15 bg-white/10 p-4">
            <div className="text-2xl font-semibold text-white">150+ </div>
            <div>shows delivered</div>
          </div>
          <div className="rounded-2xl border border-white/15 bg-white/10 p-4">
            <div className="text-2xl font-semibold text-white">DC / MD / VA</div>
            <div>local coverage</div>
          </div>
        </div>
      </div>
      <div className="relative overflow-hidden rounded-2xl border border-white/15 bg-white/5 p-1 backdrop-blur">
        <img src="/images/site/about-zoomed-out.webp" alt="Audio console and stage lighting setup for a live event" style={{ objectFit: "cover", objectPosition: "center 10%" }} className="h-80 w-full rounded-xl object-cover" />
      </div>
    </div>
  </section>
);

const Footer = () => (
  <footer className="bg-black/90 py-10 text-sm text-gray-300">
    <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 px-4 md:flex-row md:px-6">
      <div>© {new Date().getFullYear()} Waddell Sound & Lights</div>
      <div className="flex items-center gap-4">
        <a
          href="/login"
          className="text-xs text-gray-400 underline underline-offset-4 transition-colors hover:text-gray-200"
        >
          Login
        </a>
        <a href="#top" className="rounded-xl border border-white/10 bg-white/5 px-3 py-1 text-gray-200 backdrop-blur hover:bg-white/10">Back to top</a>
      </div>
    </div>
  </footer>
);

export default function Home() {
  const localBusinessSchema = {
    "@context": "https://schema.org",
    "@type": "ProfessionalService",
    name: "Waddell Sound & Lights",
    url: SITE_URL,
    // telephone: "+1-301-337-8307",
    email: CONTACT_EMAIL,
    areaServed: [
      "Frederick, MD",
      "Maryland",
      "Washington, DC",
      "Northern Virginia",
    ],
    serviceType: [
      "Sound company",
      "Sound tech",
      "Sound technician",
      "Live sound",
      "Corporate event AV",
      "Event lighting",
      "Wedding audio",
    ],
  };

  return (
    <div className="bg-black text-white" style={{ marginTop: 'calc(var(--site-nav-height, 4rem) * -1)' }}>
      <SEO
        title="Sound Company and Sound Tech in Frederick, MD | Waddell Sound & Lights"
        description="Sound company support, live sound tech labor, corporate AV, event lighting, and select wedding audio in Frederick, MD, Washington, DC, Maryland, and Northern Virginia."
        path="/"
      />
      <StructuredData id="home-local-business" data={localBusinessSchema} />
      <main>
        <Hero />
        <About />
        <Packages />
        <WorkGrid />
        <Services />
        <LearnMore />
        <Contact />
      </main>
      <Footer />
    </div>
  );
}
