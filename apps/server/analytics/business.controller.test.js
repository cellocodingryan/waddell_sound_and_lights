import test from "node:test";
import assert from "node:assert/strict";
import { pool } from "../db/pool.js";
import { requireAuth } from "../auth/requireAuth.js";

const previousToken = process.env.MAILTRAP_TOKEN;
process.env.MAILTRAP_TOKEN ||= "test-only-placeholder";
const { loadPricedShows, listShows } = await import("../quote/quotes.controller.js");
const { createOverheadExpense, deleteOverheadExpense, getBusinessSummary } = await import("./business.controller.js");
const { analyticsRouter } = await import("./analytics.routes.js");
if (previousToken === undefined) delete process.env.MAILTRAP_TOKEN;

function response() {
  return { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
}

test("business report shares show pricing, including labor, defaults, overrides and discounts", async (t) => {
  const shows = [
    { id: "one", status: "CONFIRMED", title: "Show", event_date: "2026-01-01", discount_percent: "10", paid_amount_cents: 5000 },
    { id: "two", status: "CONFIRMED", event_date: "2026-01-02", subtotal_override_cents: 12345, discount_percent: "5", paid_in_full: true },
  ];
  t.mock.method(pool, "query", async (sql) => {
    if (sql.includes("with params as")) {
      assert.match(sql, /s\.deleted_at is null and s\.status in \('QUOTE', 'CONFIRMED'\)/);
      return { rows: shows };
    }
    if (sql.includes("from show_schedule_items\n")) return { rows: [{ id: "sched", show_id: "one", starts_at: "2026-01-01T10:00:00Z", ends_at: "2026-01-01T12:00:00Z", labor_rate_id: "rate" }] };
    if (sql.includes("from show_labor_entries\n")) return { rows: [] };
    if (sql.includes("from labor_rates lr")) return { rows: [{ id: "rate", rate_cents: 9000, charges_by_hour: true, overtime_after_hours: 8 }] };
    if (sql.includes("from show_labor_rates")) return { rows: [{ show_id: "one", labor_rate_id: "rate", rate: { rate_cents: 5000 } }] };
    if (sql.includes("from show_equipment_items sei")) return { rows: [{ show_id: "one", quantity: 2, equipment_default_rental_price_cents: 1000 }] };
    if (sql.includes("select distinct on (s.id)")) return { rows: [{ show_id: "one", id: "client", company_name: "Acme" }] };
    if (sql.includes("from show_expenses")) return { rows: [{ show_id: "one", name: "Travel", amount_cents: 1000, is_reimbursable: true }] };
    if (sql.includes("from overhead_expenses")) return { rows: [] };
    if (sql.includes("current_date::text")) return { rows: [{ today: "2026-06-15" }] };
    throw new Error(`Unexpected query: ${sql}`);
  });
  const priced = await loadPricedShows("analytics");
  assert.equal(priced[0].revenue_total_cents, 10800);
  assert.equal(priced[1].revenue_total_cents, 11728);
  const res = response();
  await getBusinessSummary({ query: { year: "2026" } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.totals.revenue_cents, 22528);
  assert.equal(res.body.shows[0].billed_cents, 11800);
  assert.equal(res.body.totals.outstanding_cents, 6800);
  assert.equal(res.body.clients.length, 2);
  const invalidView = response();
  await listShows({ query: { view: "analytics" } }, invalidView);
  assert.equal(invalidView.statusCode, 400);
});

test("report rejects malformed years before querying", async (t) => {
  t.mock.method(pool, "query", () => { throw new Error("Unexpected query"); });
  for (const year of ["2026 OR true", "0", "2026-01-01"]) {
    const res = response();
    await getBusinessSummary({ query: { year } }, res);
    assert.equal(res.statusCode, 400);
  }
});

test("overhead writes validated fields using parameters, and deletes report missing records", async (t) => {
  const id = "11111111-1111-4111-8111-111111111111";
  let calls = 0;
  t.mock.method(pool, "query", async (sql, values) => {
    calls++;
    if (sql.includes("insert into")) {
      assert.deepEqual(values, ["Storage", "storage", 12000, "2025-01-01"]);
      return { rows: [{ id }] };
    }
    assert.deepEqual(values, [id]);
    return { rows: calls === 2 ? [{ id }] : [] };
  });
  const res = response();
  await createOverheadExpense({ body: { name: "Storage", category: "storage", amount_cents: 12000, incurred_on: "2025-01-01" } }, res);
  assert.equal(res.statusCode, 201);
  assert.equal(res.body.expense.id, id);
  const removed = response();
  await deleteOverheadExpense({ params: { id } }, removed);
  assert.equal(removed.body.ok, true);
  const missing = response();
  await deleteOverheadExpense({ params: { id } }, missing);
  assert.equal(missing.statusCode, 404);
  const invalid = response();
  await deleteOverheadExpense({ params: { id: "bad" } }, invalid);
  assert.equal(invalid.statusCode, 400);
  await createOverheadExpense({ body: { name: "Bad" } }, response());
  const future = response();
  await createOverheadExpense({ body: { name: "Future", category: "storage", amount_cents: 1, incurred_on: "9999-01-01" } }, future);
  assert.equal(future.statusCode, 400);
  assert.equal(calls, 3);
});

test("every business endpoint requires a logged-in session", () => {
  for (const path of ["/business", "/overhead", "/overhead/:id"]) {
    const route = analyticsRouter.stack.find((layer) => layer.route?.path === path).route;
    assert.equal(route.stack[0].handle, requireAuth);
    const res = response();
    route.stack[0].handle({ session: {} }, res, () => assert.fail("unauthenticated request passed"));
    assert.equal(res.statusCode, 401);
  }
});
