// src/data/packages.ts
export const PACKAGES = [
  {
    id: "labor-only",
    name: "Labor Only",
    desc: "For clients providing their own gear.",
    startingAt: '$499+',
    featured: false,
    items: [
      "On-site setup and strike",
      "Operation and programming support",
      "Flexible hourly or daily rates",
    ],
  },
  {
    id: "essentials",
    name: "Essentials",
    desc: "Compact sound and lighting for small events.",
    startingAt: '$799+',
    featured: true,

    items: [
      "2 powered speakers",
      "4 moving-head lights",
      "Wired microphones (up to 4)",
      "Compact analog mixer",
      "Basic truss or stands",
    ],
  },
  {
    id: "signature",
    name: "Signature",
    desc: "Full setup for bands, showcases, and larger events.",
    startingAt: '$1199+',
    featured: false,

    items: [
      "2 powered speakers (subs optional)",
      "6 moving-head lights (wash/beam mix)",
      "Wireless + wired microphones",
      "DI boxes for instruments",
      "Digital console with saved scenes",
      "Lighting controller and truss",
    ],
  },
];
