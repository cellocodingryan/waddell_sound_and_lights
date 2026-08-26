export type Service = {
  slug: string;
  name: string;
  seoTitle: string;
  description: string;
  intro: string;
  idealFor: string[];
  deliverables: string[];
  areas: string[];
  faqs: { question: string; answer: string }[];
};

export const SERVICES: Service[] = [
  {
    slug: "sound-company-frederick-md",
    name: "Sound Company Frederick MD",
    seoTitle: "Sound Company in Frederick, MD for Events and Live Audio",
    description:
      "Local sound company support in Frederick, MD for live events, corporate AV, weddings, showcases, audio rentals, setup, mixing, and event lighting.",
    intro:
      "Waddell Sound & Lights is a small, operator-led sound company serving Frederick, MD and the surrounding DC/MD/VA area. I provide the practical pieces people are usually searching for: a sound technician who can run the show, audio gear sized to the room, clean setup, clear speech, dependable music playback, and event lighting when the room needs to look finished.",
    idealFor: [
      "Event planners comparing local sound companies near Frederick",
      "Corporate events, meetings, ceremonies, showcases, and private events",
      "Clients who need audio visual support without a large production-company footprint",
    ],
    deliverables: [
      "Sound system planning, speaker placement, microphones, mixers, playback, and cabling",
      "On-site sound tech support for load-in, sound check, live operation, and strike",
      "Optional event lighting and coordination with venues, planners, and production crews",
    ],
    areas: ["Frederick", "New Market", "Linganore-Bartonsville", "Gaithersburg", "Washington, DC", "Maryland", "Northern Virginia"],
    faqs: [
      {
        question: "Are you a sound company or a freelance sound tech?",
        answer:
          "Both descriptions can fit depending on the event. Waddell Sound & Lights provides local sound company support with an operator-led approach, and I can also work as a freelance sound tech on another crew's system.",
      },
      {
        question: "Do you provide sound equipment rentals in Frederick, MD?",
        answer:
          "I provide practical audio equipment as part of an event setup and operation package. The focus is not bare gear rental; it is making sure the system is planned, installed, operated, and struck correctly.",
      },
      {
        question: "What kinds of events do you support?",
        answer:
          "I support live music, showcases, corporate events, ceremonies, meetings, private events, select weddings, and production calls that need audio, lighting, or technical labor.",
      },
    ],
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
    faqs: [
      {
        question: "Do you handle live mixing as well as setup?",
        answer:
          "Yes. Live sound support includes setup, system organization, and FOH operation rather than simple gear drop-off.",
      },
      {
        question: "Can you support showcases and smaller concerts?",
        answer:
          "Yes. The setup can be scaled for showcases, community events, and other small to mid-size live productions.",
      },
      {
        question: "Do you work outdoor events or festivals?",
        answer:
          "Yes. Outdoor events and festival-style support are available when power, schedule, and coverage needs are planned in advance.",
      },
    ],
  },
  {
    slug: "sound-technician",
    name: "Sound Technician",
    seoTitle: "Sound Technician and Audio Tech in Frederick, MD",
    description:
      "Freelance sound tech and live audio technician support for concerts, corporate events, showcases, weddings, and private events in Frederick, MD and the DC/MD/VA region.",
    intro:
      "If you are searching for a sound tech or audio technician, I provide hands-on live sound support from load-in through show operation and strike. I can step in as a practical A1, A2, FOH operator, or stage audio tech for event crews that need calm, reliable help on site.",
    idealFor: [
      "Production companies that need a freelance sound technician",
      "Bands, showcases, and venues that need a live sound tech",
      "Corporate, wedding, and private events that need audio handled cleanly",
    ],
    deliverables: [
      "FOH mixing, stage patch, microphones, DI, RF, and playback support",
      "Load-in, cable management, sound check, show operation, and strike",
      "Coordination with producers, planners, venue staff, and touring crews",
    ],
    areas: ["Frederick", "Gaithersburg", "Washington, DC", "Maryland", "Northern Virginia"],
    faqs: [
      {
        question: "Can I hire you as a freelance sound tech?",
        answer:
          "Yes. I can support events as a freelance sound technician, audio tech, A1, A2, FOH operator, or stage audio tech depending on the show needs.",
      },
      {
        question: "Do you bring equipment or work with an existing system?",
        answer:
          "Both are possible. I can provide practical audio equipment for smaller events or work on an existing production system supplied by a venue or production company.",
      },
      {
        question: "Where do you work as a sound technician?",
        answer:
          "I am based near Frederick, MD and regularly work across Maryland, Washington, DC, and Northern Virginia, with regional travel available.",
      },
    ],
  },
  {
    slug: "corporate-event-av",
    name: "Corporate Event AV",
    seoTitle: "Corporate Event AV and Sound in Frederick, MD",
    description:
      "Professional audio engineering for meetings, presentations, campus events, and corporate gatherings across Frederick and the DC/MD/VA region.",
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
    faqs: [
      {
        question: "Do you support speech-focused corporate events?",
        answer:
          "Yes. Corporate event support is built around clear speech, organized playback, and dependable operation for presentations, meetings, and ceremonies.",
      },
      {
        question: "Can you work with venue staff or producers?",
        answer:
          "Yes. Coordination with venue staff, event producers, and organizers is part of the normal workflow to avoid confusion on-site.",
      },
      {
        question: "Do you travel outside Frederick for corporate events?",
        answer:
          "Yes. The primary service area is Frederick and the DC/MD/VA region, with additional travel available depending on the event.",
      },
    ],
  },
  {
    slug: "event-lighting",
    name: "Event Lighting",
    seoTitle: "Event Lighting Services in Frederick, MD",
    description:
      "Event lighting for showcases, corporate events, live events, and private rooms with practical design, clean rigging, and polished show looks.",
    intro:
      "Lighting should make the room feel intentional without slowing down the event. I provide practical event lighting for showcases, corporate rooms, private events, and live productions, from simple looks to busked show operation.",
    idealFor: [
      "Showcases, performances, and stage looks",
      "Corporate and private event room enhancement",
      "Clients who need one point of contact for setup and operation",
    ],
    deliverables: [
      "Lighting design matched to room size and event format",
      "Programming and on-site operation",
      "Clean rigging, cabling, and strike support",
    ],
    areas: ["Frederick", "DC/MD/VA", "regional venue travel"],
    faqs: [
      {
        question: "Do you provide lighting for private events and receptions?",
        answer:
          "Yes. Event lighting can be configured for receptions, showcases, corporate events, and live-event looks depending on the room and desired feel.",
      },
      {
        question: "Can you run the lighting during the event?",
        answer:
          "Yes. Lighting service can include programming and live operation, not just setup.",
      },
      {
        question: "How much space or rigging is needed?",
        answer:
          "That depends on the room, access, and event format. Requirements are reviewed before the event so the setup matches the venue practically.",
      },
    ],
  },
  {
    slug: "wedding-audio",
    name: "Wedding Audio",
    seoTitle: "Wedding Audio Services in Frederick, MD",
    description:
      "Ceremony, cocktail hour, and reception audio support for couples who want dependable sound handled by an engineer.",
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
    faqs: [
      {
        question: "Can you cover both the ceremony and reception?",
        answer:
          "Yes. Wedding audio can be planned around ceremony coverage, cocktail hour playback, and reception sound so the transitions stay smooth.",
      },
      {
        question: "Do you provide microphones for officiants and speeches?",
        answer:
          "Yes. Wireless and wired microphone options can be built into the setup depending on the format, room, and number of speakers.",
      },
      {
        question: "Do you coordinate with planners and venues?",
        answer:
          "Yes. Advance communication with planners, venues, and timelines is part of keeping wedding audio organized and low-stress on event day.",
      },
    ],
  },
];

export function getServiceBySlug(slug?: string) {
  return SERVICES.find((service) => service.slug === slug);
}
