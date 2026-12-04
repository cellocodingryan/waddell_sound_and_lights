import { expect, type Locator, type Page } from "@playwright/test";
import { mockPageApi } from "./pageSmoke";

export type Bonus = { id: string; name: string; amount_cents: number; is_applied?: boolean };
export const defaultRate = {
  id: "a1", name: "A1", rate_cents: 5000,
  pays_before_scheduled_time: false, charges_by_hour: false, flat_minimum_hours: false,
  hourly_rounding_threshold_minutes: 15, possible_minimum_hours: [] as number[],
  effective_rate_changes: [] as { effective_date: string; rate_cents: number }[],
  overtime_days: [] as string[], overtime_time_ranges: [] as { start: string; end: string }[],
  overtime_after_hours: 8, double_time_after_hours: 12,
  two_point_five_time_after_hours: null, triple_time_after_hours: null,
  bonuses: [{ id: "on-time", name: "On time", amount_cents: 2500 }] as Bonus[],
};
export type LaborRate = typeof defaultRate;
export type ScheduledEvent = {
  id: string | null; item_type: string; starts_at: string | null; ends_at: string | null;
  labor_rate_id: string; selected_labor_bonus_ids: string[]; notes: string;
};
export type ActualWork = {
  id: string | null; schedule_item_id: string | null; person_user_id: string | null;
  rate_id: string | null; clock_in_at: string | null; clock_out_at: string | null;
  selected_labor_bonus_ids: string[];
};
export const defaultEvent: ScheduledEvent = {
  id: "schedule-1", item_type: "show", starts_at: "2027-09-14T12:00:00.000Z",
  ends_at: "2027-09-14T16:00:00.000Z", labor_rate_id: "a1",
  selected_labor_bonus_ids: ["on-time"], notes: "Main stage",
};

// Stateful API doubles exercise browser workflows across navigation and reloads.
// Pricing stays entirely in the application; these routes only store submitted data.
export async function mockLaborWorkflow(page: Page, rates: LaborRate[] = [structuredClone(defaultRate)]) {
  await mockPageApi(page);
  const state = {
    rates,
    show: {
      id: "show_test", title: "Test Show", status: "QUOTE", location_text: "Test Venue", venue_id: null,
      client_user_ids: [], parameters: [], show_equipment_items: [], labor_rates: rates,
      schedule_items: [] as ScheduledEvent[], labor_entries: [] as ActualWork[],
    },
    writes: [] as { method: string; path: string; body: Record<string, unknown> | null }[],
    failNext: null as { method: string; path: string; error: string } | null,
  };
  let nextId = 1;
  await page.route(/\/api\/(labor-rates(?:\/[^/?]+)?|shows(?:\/show_test)?)$/, async (route) => {
    const method = route.request().method();
    const path = new URL(route.request().url()).pathname;
    if (method !== "GET") {
      state.writes.push({ method, path, body: route.request().postDataJSON() });
      if (state.failNext?.method === method && state.failNext.path === path) {
        const { error } = state.failNext;
        state.failNext = null;
        return route.fulfill({ status: 500, json: { error } });
      }
    }
    if (path === "/api/labor-rates" && method === "GET") {
      return route.fulfill({ json: { labor_rates: state.rates } });
    }
    if (path.startsWith("/api/labor-rates")) {
      const id = path.split("/")[3];
      if (method === "DELETE") {
        state.rates = state.rates.filter((rate) => rate.id !== id);
        return route.fulfill({ json: { ok: true } });
      }
      if (method === "POST" || method === "PATCH") {
        const data = route.request().postDataJSON() as LaborRate;
        const rate = {
          ...data, id: id ?? `rate-${nextId++}`,
          bonuses: data.bonuses.map((bonus) => ({ ...bonus, id: bonus.id ?? `bonus-${nextId++}` })),
        };
        state.rates = [...state.rates.filter((item) => item.id !== rate.id), rate];
        return route.fulfill({ status: method === "POST" ? 201 : 200, json: { labor_rate: rate } });
      }
    }
    if (path === "/api/shows" && method === "GET") {
      return route.fulfill({ json: { shows: [state.show] } });
    }
    if ((path === "/api/shows" && method === "POST") || (path === "/api/shows/show_test" && method === "PATCH")) {
      const data = route.request().postDataJSON() as Partial<typeof state.show>;
      state.show = {
        ...state.show, ...data,
        // PATCH accepts a parameter-value map; GET returns parameter definitions.
        parameters: state.show.parameters,
        schedule_items: (data.schedule_items ?? state.show.schedule_items).map((item) => ({ ...item, id: item.id ?? `schedule-${nextId++}` })),
        labor_entries: (data.labor_entries ?? state.show.labor_entries).map((entry) => ({ ...entry, id: entry.id ?? `actual-${nextId++}` })),
      };
      state.show.labor_rates = state.rates;
      return route.fulfill({ status: method === "POST" ? 201 : 200, json: { show: state.show } });
    }
    if (path === "/api/shows/show_test" && method === "GET") {
      return route.fulfill({ json: { show: { ...state.show, labor_rates: state.rates } } });
    }
    return route.fulfill({ status: 405, json: { error: "unexpected_workflow_request" } });
  });
  return state;
}

export async function openLaborRates(page: Page) {
  await page.goto("/settings");
  await page.getByRole("button", { name: "Labor Rates", exact: true }).click();
  await expect(page.getByRole("button", { name: "Add rate", exact: true })).toBeVisible();
}

export async function openScheduledEvents(page: Page) {
  await page.goto("/shows/show_test");
  await page.getByRole("button", { name: /Scheduled Events/ }).click();
}

export function eventCard(page: Page, index = 0): Locator {
  return page.getByRole("button", { name: /^Remove .* scheduled event$/ }).nth(index).locator("../../..");
}

export async function fillEvent(card: Locator, { type = "show", start = "08:00", end = "12:00", rate = "a1", date = "09/14" } = {}) {
  await card.getByRole("combobox", { name: "Type", exact: true }).selectOption(type);
  await card.getByLabel("Year", { exact: true }).first().fill("2027");
  await card.getByLabel("Start date", { exact: true }).fill(date);
  await card.getByLabel("Start time", { exact: true }).fill(start);
  await card.getByRole("combobox", { name: "Labor rate", exact: true }).selectOption(rate);
  await card.getByLabel("End time", { exact: true }).fill(end);
}

export async function applyChanges(page: Page) {
  await page.getByRole("button", { name: "Apply Changes", exact: true }).click();
  await expect(page.getByText("Show saved.", { exact: true })).toBeVisible();
}
