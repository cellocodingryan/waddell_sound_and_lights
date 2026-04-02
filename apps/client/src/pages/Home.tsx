import { motion } from "framer-motion";
import { ArrowRight} from "lucide-react";
import { PACKAGES } from "../data/packages";
import Contact from "../components/Contact";
import SEO from "../components/SEO";
import StructuredData from "../components/StructuredData";
import { SERVICES } from "../data/services";
// Replace with your own hosted hero image
const HERO_IMG = "/images/site/hero.webp";

import { ROLES, WORK_ITEMS } from "../data/past_work";

const Hero = () => (
  <section id="top" className="relative flex min-h-screen items-center overflow-hidden">
    <img src={HERO_IMG} alt="Live event crowd with stage lighting and concert sound production" className="absolute inset-0 h-full w-full object-cover" />
    <div className="absolute inset-0 bg-gradient-to-br from-black/70 via-black/50 to-transparent" />

    <div className="relative z-10 mx-auto flex w-full max-w-7xl justify-start px-4 md:px-6">
      <div className="mt-24 max-w-xl rounded-3xl border border-white/15 bg-white/10 p-6 shadow-2xl backdrop-blur-xl sm:p-8">
        <motion.h1
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6 }}
          className="text-left text-4xl font-semibold tracking-tight text-white sm:text-5xl md:text-6xl"
        >
          Live Sound, Audio, and Event Lighting in Frederick, MD
        </motion.h1>
        <motion.p
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.05 }}
          className="mt-4 max-w-prose text-left text-base text-white/90 sm:text-lg"
        >
          Reliable production for weddings, corporate events, and live shows, with clear communication, clean setup, and smooth execution across Frederick, DC, Maryland, and Virginia.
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
        <a
          href="/pastwork"
          className="hidden items-center gap-2 text-sm text-gray-300 hover:text-white sm:flex"
        >
          See More <ArrowRight className="h-4 w-4" />
        </a>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {WORK_ITEMS.slice(0, 6).map((item) => {
          // Default role = "Setup"
          const resolvedRole = item.role || "Setup";

          const roleData = ROLES[resolvedRole] || {};
          const label = roleData.label || resolvedRole;
          const description = item.roleDescription || roleData.description;

          return (
            <figure
              key={item.title}
              className="group relative overflow-hidden rounded-2xl border border-white/10 bg-white/5 p-1 backdrop-blur-lg"
            >
              <img
                src={item.img}
                alt={`${item.title}${item.location ? ` in ${item.location}` : ""} live event setup`}
                className="h-64 w-full rounded-xl object-cover transition-transform duration-300 group-hover:scale-105"
              />

              <figcaption className="absolute inset-0 rounded-xl bg-gradient-to-t from-black/70 to-transparent p-4 text-sm flex flex-col justify-end">
                <span className="drop-shadow font-medium">{item.title}</span>

                <div
                  className="
                    mt-1 transform transition-all duration-300 text-[10px] leading-tight
                    text-gray-400
                    group-hover:text-gray-200
                  "
                >
                  <span className="drop-shadow font-semibold block">
                    {label}
                  </span>

                  {description && (
                    <span className="drop-shadow block">
                      {description}
                    </span>
                  )}
                </div>
              </figcaption>

            </figure>
          );
        })}
      </div>
    </div>
  </section>
);

const Services = () => (
  <section id="services" className="bg-neutral-950 py-16 text-white">
    <div className="mx-auto max-w-7xl px-4 md:px-6">
      <div className="mb-8">
        <h2 className="text-2xl font-semibold sm:text-3xl">Services</h2>
        <p className="mt-2 max-w-2xl text-sm text-gray-300">
          Coverage for weddings, corporate events, showcases, and live productions across Frederick and the broader DC/MD/VA region.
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
        <h2 className="text-2xl font-semibold sm:text-3xl">Packages</h2>
        <a href="/packages" className="hidden items-center gap-2 text-sm text-gray-300 hover:text-white sm:flex">
          See More <ArrowRight className="h-4 w-4" />
        </a>
      </div>
      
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
        <img src="/images/site/about-zoomed-out.webp" alt="Audio console and stage lighting setup for a live event" style={{ objectFit: "cover", objectPosition: "center 10%" }} className="h-80 w-full rounded-xl object-cover" />
      </div>
    </div>
  </section>
);

<Contact />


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
    url: "https://waddellsoundandlights.com",
    telephone: "+1-301-337-8307",
    email: "hello@waddellsoundandlights.com",
    areaServed: [
      "Frederick, MD",
      "Maryland",
      "Washington, DC",
      "Northern Virginia",
    ],
    serviceType: [
      "Wedding audio",
      "Corporate event AV",
      "Live sound",
      "Event lighting",
    ],
  };

  return (
    <div className="bg-black text-white">
      <SEO
        title="Wedding Audio, Live Sound & Event Lighting in Frederick, MD | Waddell Sound & Lights"
        description="Wedding audio, corporate AV, live sound, and event lighting in Frederick, MD and across DC, Maryland, and Virginia."
        path="/"
      />
      <StructuredData id="home-local-business" data={localBusinessSchema} />
      <main>
        <Hero />
        <Services />
        <WorkGrid />
        <Packages />
        <About />
        <Contact />
      </main>
      <Footer />
    </div>
  );
}
