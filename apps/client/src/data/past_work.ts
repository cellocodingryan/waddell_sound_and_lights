// Image assets live under /public/images/portfolio
// Example filenames shown below; adjust to your actual set
export type WorkItem = {
  title: string;
  img: string;
  tags: ("wedding" | "corporate" | "concert" | "festival" | "theater")[];
  year: number;
  role?: RoleKey;  // now constrained to valid keys  
  roleDescription?: string;
  location?: string;
};

export const WORK_ITEMS: WorkItem[] = [
  {
    title: "Festival At Gaithersburg",
    role: "A1",
    roleDescription:
      "Mixed front-of-house audio for the festival stage, balancing vocals, playback, and live sources so the crowd had clear, full coverage throughout the event.",
    img: "/images/portfolio/festival-at-gaithersburg.webp",
    tags: ["concert", "festival"],
    year: 2025,
    location: "Gaithersburg, MD",
  },
  {
    title: "Howard University Graduation",
    role: "L1",
    roleDescription:
      "Operated and executed lighting looks for a large ceremony environment, keeping the stage, speakers, and key moments clean and visible for the audience.",
    img: "/images/portfolio/howard-university-graduation.webp",
    tags: [],
    year: 2024,
    location: "Capital One Arena",
  },
  {
    title: "Howard University Step-Show",
    role: "L2",
    roleDescription:
      "Supported the lighting system as a tech, helping with fixture setup, wiring, addressing, and show readiness so the performance lighting worked reliably.",
    img: "/images/portfolio/howard-university-step-show.webp",
    tags: [],
    year: 2024,
    location: "Howard University",
  },
  {
    title: "Pre-Game Concert",
    role: "A1",
    roleDescription:
      "Handled front-of-house audio for a concert setting, managing the mix and system feel so the performance stayed clear, energetic, and controlled in a high-traffic venue.",
    img: "/images/portfolio/pre-game-concert.webp",
    tags: ["concert"],
    year: 2025,
    location: "Nationals Field",
  },

];

export const TAGS: { key: WorkItem["tags"][number] | "all"; label: string }[] = [
  { key: "all", label: "All" },
  { key: "corporate", label: "Corporate" },
  { key: "concert", label: "Concerts" },
  { key: "festival", label: "Festivals" },
];

export const ROLES = {
  A1: {
    label: "A1",
    description: "Front-of-house audio engineer responsible for system and mix"
  },
  A2: {
    label: "A2",
    description: "Stage audio tech handling patch, RF, and stage ops"
  },
  L1: {
    label: "L1",
    description: "Lighting programmer/operator responsible for cues and show execution"
  },
  L2: {
    label: "L2",
    description: "Lighting tech responsible for hang, focus, addressing, and wiring"
  },
  VideoWall: {
    label: "Video Wall Tech",
    description: "Assembly, cabling, processing, configuration, and alignment of LED video wall systems"
  },
  Setup: {
    label: "Setup Tech",
    description: "Technical setup support for audio and lighting systems, ensuring all equipment is prepared and ready."
  }
};

export type RoleKey = keyof typeof ROLES; // "A1" | "A2" | "L1" | "L2" | "Setup"
