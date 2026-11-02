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
    name: "Event Sound & Lighting",
    seoTitle: "Event Sound & Lighting",
    description:
      "Sound systems, lighting, and on-site operation for live music, corporate events, and private events.",
    intro:
      "I provide sound and lighting equipment and handle setup, mixing, and operation during your event. I work with you and your venue to plan the equipment, schedule, and technical details before the day arrives.",
    idealFor: [
      "Event planners who need equipment and an operator",
      "Corporate events, meetings, ceremonies, showcases, and private events",
      "Clients who want one point of contact for sound and lighting",
    ],
    deliverables: [
      "Sound system planning, speaker placement, microphones, mixers, playback, and cabling",
      "On-site sound tech support for load-in, sound check, live operation, and strike",
      "Optional event lighting and coordination with venues, planners, and production crews",
    ],
    areas: ["Frederick", "New Market", "Linganore-Bartonsville", "Gaithersburg", "Washington, DC", "Maryland", "Northern Virginia"],
    faqs: [
      {
        question: "Can I book equipment and an operator together?",
        answer:
          "Yes. I can provide equipment with setup and operation, or join your crew as a freelance technician using an existing system.",
      },
      {
        question: "Can I rent equipment without an operator?",
        answer:
          "Equipment is provided with setup and operation. I handle installation, the sound during your event, and load-out afterward.",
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
    seoTitle: "Live Sound and Audio Engineering",
    description:
      "Sound system setup and live mixing for bands, concerts, showcases, and community events.",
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
    seoTitle: "Freelance Sound Technician",
    description:
      "Freelance audio support for production crews and venues, from load-in and sound check through show operation and load-out.",
    intro:
      "I work with production crews and venues as an A1, A2, front-of-house engineer, or stage audio technician. I can handle patching, sound check, live mixing, and load-out using your existing system.",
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
    name: "Corporate Event Audio",
    seoTitle: "Corporate Event Audio",
    description:
      "Microphones, music playback, and on-site audio support for meetings, panels, presentations, and ceremonies.",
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
        question: "Where do you support corporate events?",
        answer:
          "I work across Maryland, Washington, DC, and Northern Virginia. Additional travel is available depending on the event.",
      },
    ],
  },
  {
    slug: "event-lighting",
    name: "Event Lighting",
    seoTitle: "Event Lighting",
    description:
      "Stage and room lighting for performances, receptions, and private events, including setup, programming, and operation.",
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
    seoTitle: "Wedding Audio",
    description:
      "Microphones and music playback for ceremonies, cocktail hours, and receptions, with an engineer handling the sound.",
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
