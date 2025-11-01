// Image assets: place files under ./assets/photos/
// Example filenames shown below; adjust to your actual set
export type WorkItem = {
  title: string;
  img: string;
  tags: ("wedding" | "corporate" | "concert" | "festival" | "theater")[];
  year: number;
  location?: string;
};

export const WORK_ITEMS: WorkItem[] = [
  { title: "Nationals Park Pre‑game", img: "./assets/photos/work1.jpg", tags: ["concert", "festival"], year: 2025, location: "Washington, DC" },
  { title: "University Concert", img: "./assets/photos/work2.jpg", tags: ["concert"], year: 2024, location: "College Park, MD" },
  { title: "Corporate Keynote", img: "./assets/photos/work3.jpg", tags: ["corporate"], year: 2025, location: "Tysons, VA" },
  { title: "Outdoor Festival", img: "./assets/photos/work4.jpg", tags: ["festival"], year: 2024, location: "Gaithersburg, MD" },
  { title: "Wedding Reception", img: "./assets/photos/work5.jpg", tags: ["wedding"], year: 2025, location: "Frederick, MD" },
  { title: "Theater Showcase", img: "./assets/photos/work6.jpg", tags: ["theater"], year: 2023, location: "Baltimore, MD" },
  // Duplicate entries as placeholders so the grid looks full; replace with real gigs
  { title: "Corporate Summit", img: "./assets/photos/work3.jpg", tags: ["corporate"], year: 2023 },
  { title: "Campus Spring Fest", img: "./assets/photos/work2.jpg", tags: ["concert", "festival"], year: 2024 },
  { title: "Black‑Tie Wedding", img: "./assets/photos/work5.jpg", tags: ["wedding"], year: 2025 },
];

export const TAGS: { key: WorkItem["tags"][number] | "all"; label: string }[] = [
  { key: "all", label: "All" },
  { key: "wedding", label: "Weddings" },
  { key: "corporate", label: "Corporate" },
  { key: "concert", label: "Concerts" },
  { key: "festival", label: "Festivals" },
  { key: "theater", label: "Theater" },
];