// Image assets: place files under ./assets/photos/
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
  { title: "Nationals Park Pre‑game", role: "A1", img: "./photos/hero.jpg", tags: ["concert", "festival"], year: 2025, location: "Washington, DC" },
  { title: "Howard University Graduation", img: "./photos/20240510_140259.jpg", tags: [], year: 2024, location: "Capital One Arena" },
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
