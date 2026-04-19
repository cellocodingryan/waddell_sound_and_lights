export type LearnMoreArticle = {
  slug: string;
  title: string;
  eyebrow: string;
  seoTitle: string;
  description: string;
  intro: string;
  image: string;
  imageAlt: string;
  audience: string;
  comparisonTitle: string;
  comparison: string[];
  sections: {
    title: string;
    body: string;
  }[];
  signsTitle: string;
  signs: string[];
  takeaway: string;
};

export const LEARN_MORE_ARTICLES: LearnMoreArticle[] = [
  {
    slug: "concert-sound-clarity-fullness",
    title: "Why Concert Sound Needs Clarity and Fullness",
    eyebrow: "Concert sound",
    seoTitle: "Why Professional Concert Sound Beats a Small Store-Bought Speaker",
    description:
      "Learn why concerts need sound system clarity, fullness, coverage, and proper operation instead of a small speaker that only gets loud nearby.",
    intro:
      "A concert system is not just a louder speaker. The goal is to make the performance feel clear, full, and exciting across the whole audience area, without harsh highs, muddy vocals, or thin low end.",
    image: "/images/portfolio/festival-at-gaithersburg.webp",
    imageAlt: "Outdoor concert stage with professional sound and lighting support",
    audience: "Best for bands, showcases, festivals, school events, and community concerts.",
    comparisonTitle: "Why the $200 speaker usually falls short",
    comparison: [
      "It may sound loud up close, but it often loses detail and impact as soon as the crowd spreads out.",
      "Small boxes usually cannot reproduce kick drum, bass, tracks, and vocals with the same fullness at show volume.",
      "Basic systems rarely give the engineer enough control to fix feedback, balance instruments, or adapt to the room.",
    ],
    sections: [
      {
        title: "Clarity keeps the performance understandable",
        body:
          "When vocals, instruments, and playback all compete for the same space, volume alone does not solve the problem. A professional setup gives each source the right microphone, gain, EQ, and placement so the audience can hear the song instead of a wall of noise.",
      },
      {
        title: "Fullness creates the immersive feeling",
        body:
          "Concerts need body, not just volume. Subwoofers, properly sized tops, and thoughtful tuning help the mix feel wide and complete. That fullness is what makes drums hit, bass lines support the room, and recorded tracks feel connected to the live performance.",
      },
      {
        title: "Coverage matters more than peak loudness",
        body:
          "A small speaker can be painful for the first row while still sounding weak in the back. The better approach is coverage: placing and tuning the system so the front, middle, and back of the audience get a consistent experience.",
      },
      {
        title: "An operator protects the event",
        body:
          "Live sound changes moment by moment. Performers move, microphones get louder, crowds absorb sound, and outdoor conditions shift. Having someone mix and troubleshoot keeps the show controlled instead of leaving the system stuck on one setting.",
      },
    ],
    signsTitle: "Signs your event needs a real concert system",
    signs: [
      "There will be live vocals, drums, bass, DJs, tracks, or multiple performers.",
      "The audience is spread across a room, field, gym, cafeteria, or outdoor space.",
      "You want the show to feel exciting without becoming harsh or painful.",
      "You need microphones, monitors, DI boxes, stage patching, or quick changeovers.",
    ],
    takeaway:
      "For concerts, the upgrade is not only bigger gear. It is the combination of the right speakers, proper tuning, clean stage setup, and active mixing that makes the event feel immersive.",
  },
  {
    slug: "corporate-event-audio-clarity",
    title: "Why Corporate Events Depend on Clear Speech",
    eyebrow: "Corporate audio",
    seoTitle: "Why Clear Corporate Event Audio Needs More Than a Portable Speaker",
    description:
      "Learn why meetings, panels, ceremonies, and presentations need clear speech coverage, proper microphones, and reliable audio operation.",
    intro:
      "At a corporate event, audio is not background decoration. It is how people receive the message. If guests cannot understand the speaker, the room immediately feels less organized, less professional, and more tiring to sit through.",
    image: "/images/portfolio/howard-university-graduation.webp",
    imageAlt: "Corporate-style ceremony with professional audio support",
    audience: "Best for meetings, panels, awards, ceremonies, presentations, and campus events.",
    comparisonTitle: "Why a small portable speaker is risky",
    comparison: [
      "It may be fine for a tiny room, but speech gets uneven quickly when the audience grows or the room is reflective.",
      "Built-in microphones and basic inputs limit how well you can handle panels, walk-up speakers, playback, or remote audio.",
      "No one is actively managing gain, feedback, mute timing, or last-minute changes when the event is already moving.",
    ],
    sections: [
      {
        title: "Clear speech reduces listener fatigue",
        body:
          "People can tolerate imperfect music longer than unclear speech. When consonants blur or the system rings, the audience has to work to follow along. Proper microphones, EQ, and speaker placement make the message easier to understand.",
      },
      {
        title: "The microphone has to match the format",
        body:
          "A podium speech, handheld Q&A, seated panel, wireless presenter, and video playback all need different choices. The right microphone plan keeps transitions smooth and avoids forcing speakers to fight the equipment.",
      },
      {
        title: "Coverage keeps the whole room included",
        body:
          "Corporate rooms often have wide seating, hard walls, low ceilings, or awkward layouts. A professional system is placed and tuned so the back row can hear without blasting the front row.",
      },
      {
        title: "Reliability is part of professionalism",
        body:
          "Clean cabling, tested signal paths, spare options, and an operator watching the show all matter. The best audio is usually noticed because the meeting feels calm, clear, and easy to follow.",
      },
    ],
    signsTitle: "Signs your meeting needs professional audio",
    signs: [
      "More than one person will speak, present, moderate, or answer questions.",
      "The audience includes people seated far from the presenter.",
      "There is playback from a laptop, phone, livestream, or video source.",
      "The event has awards, cues, walk-up speakers, panels, or a tight schedule.",
    ],
    takeaway:
      "For corporate events, the value is clarity and control. A better audio system helps the message land, keeps transitions smooth, and makes the room feel professional.",
  },
];

export function getLearnMoreArticle(slug?: string) {
  return LEARN_MORE_ARTICLES.find((article) => article.slug === slug);
}
