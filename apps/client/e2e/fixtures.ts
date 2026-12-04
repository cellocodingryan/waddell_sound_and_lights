import { randomUUID } from "node:crypto";
import { test as base, expect, type APIRequestContext } from "@playwright/test";

let nextBrowser = 1;
export const test = base.extend<object, { api: APIRequestContext }>({
  api: [async ({ playwright }, provide) => {
    const api = await playwright.request.newContext({ baseURL: "http://127.0.0.1:3137" });
    const response = await api.post("/api/auth/register", { data: { email: `${randomUUID()}@example.test`, password: "e2e-test-password" } });
    expect(response.status()).toBe(201);
    await provide(api);
    await api.dispose();
  }, { scope: "worker" }],
  storageState: async ({ api }, provide) => provide(await api.storageState()),
  // Each browser represents a separate client; repeated /auth/me reads must not
  // exhaust the shared login limiter simply because all tests run on localhost.
  extraHTTPHeaders: async ({ baseURL }, provide, info) => {
    expect(baseURL).toBe("http://127.0.0.1:5174");
    await provide({ "X-Forwarded-For": `10.1.${info.parallelIndex + 1}.${nextBrowser++}` });
  },
});
export { expect };

export const rateDefaults = {
  name: "Technician", rate_cents: 6000, charges_by_hour: false,
  possible_minimum_hours: [] as number[], flat_minimum_hours: false,
  pays_before_scheduled_time: false, hourly_rounding_threshold_minutes: 15,
  overtime_after_hours: 100, double_time_after_hours: null,
  two_point_five_time_after_hours: null, triple_time_after_hours: null,
  overtime_days: [] as string[], overtime_time_ranges: [] as { start: string; end: string }[],
  effective_rate_changes: [] as Record<string, unknown>[],
  bonuses: [] as { id?: string; name: string; amount_cents: number }[],
};
export async function createRate(api: APIRequestContext, patch: Record<string, unknown> = {}) {
  const response = await api.post("/api/labor-rates", { data: { ...rateDefaults, name: `Technician ${randomUUID()}`, ...patch } });
  expect(response.status(), await response.text()).toBe(201);
  return (await response.json()).labor_rate;
}

export async function createShow(api: APIRequestContext, rateId: string, patch: Record<string, unknown> = {}) {
  const response = await api.post("/api/shows", { data: {
    title: `Show ${randomUUID()}`, status: "QUOTE",
    schedule_items: [{ item_type: "show", starts_at: "2027-09-14T12:00:00.000Z", ends_at: "2027-09-14T16:00:00.000Z", labor_rate_id: rateId }],
    ...patch,
  } });
  expect(response.status(), await response.text()).toBe(201);
  return (await response.json()).show;
}

export async function document(api: APIRequestContext, id: string, type = "quote") {
  const response = await api.get(`/api/shows/${id}/document?type=${type}`);
  expect(response.ok(), await response.text()).toBeTruthy();
  return (await response.json()).document;
}

export async function expectTotals(api: APIRequestContext, id: string, cents: number, type = "quote") {
  const doc = await document(api, id, type);
  expect(doc.totals.calculated_subtotal_cents).toBe(cents);
  expect(doc.totals.total_cents).toBe(cents);
  const listed = await api.get("/api/shows?view=quotes");
  expect(listed.ok(), await listed.text()).toBeTruthy();
  expect((await listed.json()).shows.find((show: { id: string }) => show.id === id)?.total_cents).toBe(cents);
  return doc;
}
