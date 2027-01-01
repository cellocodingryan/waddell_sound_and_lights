import { Link } from "react-router-dom";
const services = [
  ["live-sound", "Live sound"],
  ["event-lighting", "Event lighting"],
  ["corporate-event-av", "Corporate audiovisual"],
  ["led-video-wall-rental", "LED video wall rental"],
  ["sound-technician", "Freelance technical support"],
  ["wedding-audio", "Wedding audio"],
];
const events = [
  ["concerts-festivals", "Concerts and festivals"],
  ["municipal-community-events", "Municipal and community"],
  ["corporate-events", "Corporate events"],
  ["wedding-band-production", "Wedding band production"],
  ["graduation-ceremonies", "Graduations"],
  ["private-events", "Private events"],
];
export default function ServicesNavigation({
  onSelect,
}: {
  onSelect: () => void;
}) {
  return (
    <details className="relative">
      <summary className="cursor-pointer rounded-lg px-2 py-2 text-gray-200">
        Services
      </summary>
      <div className="z-50 grid max-h-[70vh] gap-5 overflow-auto rounded-xl border border-white/20 bg-zinc-950 p-5 shadow-xl md:absolute md:right-0 md:w-[32rem] md:grid-cols-2">
        <section>
          <h2 className="mb-2 font-semibold">By service</h2>
          {services.map(([slug, label]) => (
            <Link
              className="block rounded-lg px-2 py-2 text-white/80 hover:bg-white/10"
              key={slug}
              to={`/services/${slug}`}
              onClick={(event) => {
                event.currentTarget.closest("details")?.removeAttribute("open");
                onSelect();
              }}
            >
              {label}
            </Link>
          ))}
        </section>
        <section>
          <h2 className="mb-2 font-semibold">By event type</h2>
          {events.map(([slug, label]) => (
            <Link
              className="block rounded-lg px-2 py-2 text-white/80 hover:bg-white/10"
              key={slug}
              to={`/event-types/${slug}`}
              onClick={(event) => {
                event.currentTarget.closest("details")?.removeAttribute("open");
                onSelect();
              }}
            >
              {label}
            </Link>
          ))}
        </section>
      </div>
    </details>
  );
}
