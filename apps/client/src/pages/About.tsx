import ManagedSitePage, { type SitePage } from "../components/ManagedSitePage";
const fallback: SitePage = {
  path: "/about",
  kind: "about",
  title: "About Waddell Sound & Lights",
  description:
    "Meet Ryan Waddell: owner-operated live sound, lighting and event production across DC, Maryland and Northern Virginia.",
  intro:
    "I’m Ryan Waddell. I work directly with event organizers to plan and operate live sound, lighting and audiovisual production across DC, Maryland and Northern Virginia.",
  sections: [
    {
      heading: "One point of contact, from planning to showtime",
      body: "Work directly with the person advancing your event and operating your production. We coordinate the schedule, venue requirements and performer needs before load-in, then handle setup, sound checks, show operation and strike.",
    },
    {
      heading: "Production built around your event",
      body: "Clear speech for a presentation, balanced sound for a band and lighting that supports the room. We build the plan around your audience, venue and goals.",
    },
    {
      heading: "DC, Maryland and Northern Virginia",
      body: "Based near Frederick, Maryland. Serving Washington, DC, Gaithersburg, Bethesda and Northern Virginia. Travel is available by arrangement.",
    },
  ],
  faqs: [],
  testimonials: [],
  media: [],
  featured_event_ids: [],
  related_paths: ["/services/live-sound", "/packages"],
  is_published: true,
};
export default function About() {
  return <ManagedSitePage path="/about" fallback={fallback} />;
}
