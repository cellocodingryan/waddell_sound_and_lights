import { expect, type Page, type Route } from "@playwright/test";

type PageSmokeOptions = {
  path: string;
  expectedText: string | RegExp;
  authenticated?: boolean;
};

const testUser = {
  is_master: true,
  id: "user_test",
  email: "tests@example.com",
};

const eventPage = {
  id: "event_test",
  slug: "test-event",
  title: "Test Event Production",
  event_type: "Concert",
  city: "Frederick",
  state: "MD",
  venue_name: "Test Venue",
  services_provided: ["Sound", "Lighting"],
  equipment_used: "Test PA and lighting package.",
  summary: "A Playwright fixture event page.",
  quote_cta: "Request a quote",
  media: [],
};

const show = {
  id: "show_test",
  title: "Test Show",
  status: "QUOTE",
  location_text: "Test Venue",
  venue_id: null,
  client_user_ids: [],
  subtotal_override_cents: null,
  discount_percent: 0,
  paid_amount_cents: 0,
  paid_in_full: false,
  parameters: [],
  schedule_items: [],
  labor_entries: [],
  show_equipment_items: [],
  media: [],
};

export const documentFixture = {
  type: "contract",
  title: "Contract",
  number: "CON-TEST",
  issue_date: "2026-09-16",
  expiration_date: "2026-10-16",
  due_date: null,
  company: {
    name: "Waddell Sound & Lights",
    tagline: "Sound and lighting for events",
    signature_image_data_url: null,
  },
  client: {
    name: "Test Client",
    email: "client@example.com",
    phone: null,
    additional_names: [],
  },
  show: {
    job: "Test Show",
    event_date: "2026-09-16",
    venue: "Test Venue",
  },
  recipients: [{ name: "Test Client", email: "client@example.com" }],
  lines: [],
  scheduled_labor: [],
  actual_labor: [],
  payment_methods: [],
  document_sends: [],
  totals: {
    calculated_subtotal_cents: 0,
    fixed_price_cents: null,
    fixed_price_savings_cents: 0,
    fixed_price_discount_percent: 0,
    discount_cents: 0,
    discount_percent: 0,
    total_cents: 0,
  },
  terms: "Payment is due according to the agreed event terms.",
};

const analyticsSummary = {
  days: 30,
  overview: {
    page_views: 0,
    visitors: 0,
    sessions: 0,
    actions: 0,
    known_visitors: 0,
    returning_visitors: 0,
    return_visits: 0,
  },
  quote_funnel: {
    starts: 0,
    submissions: 0,
    abandons: 0,
    started_visitors: 0,
    submitted_visitors: 0,
    abandoned_visitors: 0,
  },
  bot_overview: { bot_events: 0, bot_sources: 0 },
  top_bots: [],
  bot_reasons: [],
  garbage_ips: [],
  daily_visitors: [],
  top_pages: [],
  top_referrers: [],
  top_actions: [],
  recent_events: [],
  visitor_journeys: [],
  fingerprint_journeys: [],
};

function json(route: Route, body: unknown, status = 200) {
  return route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify(body),
  });
}

async function handleApiRoute(route: Route, authenticated: boolean) {
  const request = route.request();
  const url = new URL(request.url());
  const path = url.pathname;
  if (path === "/api/reply-drafts") return json(route, { pending_count: 0, enabled: false, drafts: [] });
  if (path === "/api/reply-drafts/conversation") return json(route, { draft: null });

  if (request.method() !== "GET" && path !== "/api/auth/logout") {
    return json(route, { ok: true });
  }

  if (path === "/api/auth/me") {
    return authenticated ? json(route, { user: testUser }) : json(route, { user: null }, 401);
  }

  if (path === "/api/auth/logout") return json(route, { ok: true });
  if (path === "/api/event-pages") return json(route, { event_pages: [eventPage] });
  if (path === "/api/event-pages/test-event") return json(route, { event_page: eventPage });
  if (path === "/api/quotes/parameters") return json(route, { parameters: [] });
  if (path === "/api/shows") return json(route, { shows: [] });
  if (path === "/api/shows/show_test") return json(route, { show });
  if (path === "/api/shows/show_test/document") return json(route, { document: documentFixture });
  if (path === "/api/shows/show_test/event-page") return json(route, { event_page: null });
  if (path === "/api/shows/show_test/event-page/llm-jobs/latest") return json(route, { llm_job: null });
  if (path === "/api/shows/show_test/media") return json(route, { media: [] });
  if (path === "/api/analytics/summary") return json(route, analyticsSummary);
  if (path === "/api/site-content/admin/pages") return json(route,{pages:[]});
  if (path === "/api/site-content/public/pages") return json(route,{pages:[]});
  if (path === "/api/site-content/public") {
    const pagePath = new URL(route.request().url()).searchParams.get("path") || "/about";
    return json(route,{page:{id:"site_page",path:pagePath,kind:pagePath==="/about"?"about":"service",title:pagePath==="/about"?"About Waddell Sound & Lights":"Live Sound and Audio Engineering",description:"Event production",intro:"Production planned around your event.",sections:[],faqs:[],testimonials:[],media:[],featured_event_ids:[],featured_events:[],related_paths:[],is_published:true}});
  }
  if (path === "/api/settings") return json(route, { settings: {} });
  if (path === "/api/settings/llm/models") return json(route, { models: [] });
  if (path === "/api/google-calendar/status") return json(route, { configured: false, connected: false });
  if (path === "/api/instagram/status") return json(route, { configured: false, connected: false });
  if (path === '/api/settings/social-schedule') return json(route, { schedule: { enabled: false, posts_per_week: 3 }, queue: [], can_manage: true });
  if (/^\/api\/shows\/[^/]+\/instagram-auto-queue$/.test(path)) return json(route, { schedule: { enabled: false, posts_per_week: 3 }, publications: [], can_manage: true });
  if (/^\/api\/shows\/[^/]+\/instagram-publications$/.test(path)) return json(route, { publications: [] });
  if (path === "/api/show-parameters") return json(route, { parameters: [] });
  if (path === "/api/clients") return json(route, { clients: [] });
  if (path === "/api/venues") return json(route, { venues: [] });
  if (path === "/api/packages") return json(route, { packages: [] });
  if (path === "/api/inventory-items") return json(route, { inventory_items: [] });
  if (path === "/api/labor-rates") return json(route, { labor_rates: [] });
  if (path === "/api/email/messages") return json(route, { messages: [] });

  return json(route, {});
}

export async function expectPageToRender(page: Page, options: PageSmokeOptions) {
  const { path, expectedText, authenticated = true } = options;

  await page.route("**/api/**", (route) => handleApiRoute(route, authenticated));
  await page.goto(path);

  await expect(page.locator("body")).toBeVisible();
  await expect(page.getByText(expectedText).first()).toBeVisible();
}
