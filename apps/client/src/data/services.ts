export type Service = {
  slug: string;
  name: string;
  seoTitle: string;
  description: string;
  intro: string;
  idealFor: string[];
  deliverables: string[];
  areas: string[];
};

export const SERVICES: Service[] = [
  {
    slug: "wedding-audio",
    name: "Wedding Audio",
    seoTitle: "Wedding Audio Services in Frederick, MD",
    description:
      "Ceremony, cocktail hour, and reception audio support with clean setup, reliable microphones, and smooth coordination.",
    intro:
      "Wedding audio needs to be dependable, discreet, and easy for the couple and planner to work with. I handle coverage, microphones, music playback, and timing so the sound supports the day instead of distracting from it.",
    idealFor: [
      "Ceremonies with officiant and reader microphones",
      "Cocktail hour and reception playback",
      "Couples who want one operator handling setup through strike",
    ],
    deliverables: [
      "Speaker coverage sized to the event",
      "Wireless and wired microphone options",
      "Advance planning for schedule, room flow, and cue moments",
    ],
    areas: ["Frederick", "Gaithersburg", "Bethesda", "Washington, DC", "Northern Virginia"],
  },
  {
    slug: "corporate-event-av",
    name: "Corporate Event AV",
    seoTitle: "Corporate Event AV and Sound in Frederick, MD",
    description:
      "Professional audio support for meetings, presentations, campus events, and corporate gatherings across Frederick and the DC/MD/VA region.",
    intro:
      "Corporate events need clear speech, organized cabling, and a crew that communicates well with venue staff and producers. I provide audio and event support that keeps meetings, presentations, and ceremonies running on time.",
    idealFor: [
      "Meetings, panels, and presentations",
      "Campus and organizational ceremonies",
      "Clients who need clean setup and responsive communication",
    ],
    deliverables: [
      "Microphones and playback for speech-focused events",
      "Advance coordination for venue access and show flow",
      "On-site operation and troubleshooting during the event",
    ],
    areas: ["Frederick", "Rockville", "Washington, DC", "College Park", "Baltimore metro"],
  },
  {
    slug: "live-sound",
    name: "Live Sound",
    seoTitle: "Live Sound and Audio Engineering in Frederick, MD",
    description:
      "Live sound support for showcases, concerts, festivals, and community events with professional setup, mixing, and strike.",
    intro:
      "Live sound work needs efficient load-in, solid gain structure, and calm operation under pressure. I support showcases, community events, and concert-style productions with practical systems and straightforward communication.",
    idealFor: [
      "Bands, showcases, and community concerts",
      "Festival and outdoor event support",
      "Clients who need a working audio engineer, not just gear drop-off",
    ],
    deliverables: [
      "FOH setup and operation",
      "Patching, microphones, DI support, and playback",
      "Coordination for stage flow, changeovers, and strike",
    ],
    areas: ["Frederick", "Gaithersburg", "Washington, DC", "Northern Virginia", "regional travel"],
  },
  {
    slug: "event-lighting",
    name: "Event Lighting",
    seoTitle: "Event Lighting Services in Frederick, MD",
    description:
      "Event lighting for weddings, showcases, and live events with practical design, clean rigging, and polished show looks.",
    intro:
      "Lighting should make the room feel intentional without slowing down the event. I provide practical event lighting for weddings, showcases, and live productions, from simple looks to busked show operation.",
    idealFor: [
      "Wedding reception lighting and room enhancement",
      "Showcases, performances, and stage looks",
      "Clients who need one point of contact for setup and operation",
    ],
    deliverables: [
      "Lighting design matched to room size and event format",
      "Programming and on-site operation",
      "Clean rigging, cabling, and strike support",
    ],
    areas: ["Frederick", "DC/MD/VA", "regional venue travel"],
  },
];

export function getServiceBySlug(slug?: string) {
  return SERVICES.find((service) => service.slug === slug);
}
