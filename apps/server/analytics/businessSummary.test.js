import test from "node:test";
import assert from "node:assert/strict";
import { buildBusinessSummary, normalizeOverhead } from "./businessSummary.js";

const show = (id, date, revenue, extra = {}) => ({ id, event_date: date, revenue_total_cents: revenue, status: "CONFIRMED", ...extra });
const data = {
  today: "2026-06-15", year: "2026",
  shows: [
    show("one", "2026-03-01", 10000, { paid_amount_cents: 5000 }),
    show("two", "2026-06-15", 4000, { paid_in_full: true }),
    show("future", "2026-08-01", 7000),
    show("quote", "2026-03-01", 9000, { status: "QUOTE" }),
    show("cancelled", "2026-03-01", 99999, { status: "CANCELLED" }),
    show("deleted", "2026-03-01", 99999, { deleted_at: "2026-03-02" }),
    show("undated", null, 99999),
    show("prior", "2025-12-31", 8000),
  ],
  clients: ["one", "two", "future", "quote"].map((show_id) => ({ show_id, id: "client-a", company_name: "Client A" })),
  expenses: [
    { show_id: "one", name: "Travel", amount_cents: "1000", is_reimbursable: true },
    { show_id: "one", name: "Crew", amount_cents: "1500", is_reimbursable: false },
    { show_id: "future", name: "Deposit", amount_cents: 20000 },
  ],
  overhead: [
    { id: "oh", name: "Storage", incurred_on: "2026-03-05", amount_cents: "2000" },
    { id: "old", incurred_on: "2025-01-01", amount_cents: 100 },
    { id: "future", incurred_on: "2026-08-01", amount_cents: 99999 },
  ],
};

test("revenue excludes quotes, future, cancelled, deleted, undated and other-year shows", () => {
  const result = buildBusinessSummary(data);
  assert.deepEqual(result.totals, {
    revenue_cents: 14000, show_count: 2, collected_cents: 9000, outstanding_cents: 6000,
    reimbursement_cents: 1000, expense_cents: 2500, overhead_cents: 2000, remaining_cents: 10500,
    upcoming_cents: 7000, quote_cents: 9000, average_show_cents: 7000, repeat_client_count: 1,
    top_client_share: 100, unassigned_show_count: 0, shows_without_expenses: 1, undated_show_count: 1,
  });
  assert.equal(result.clients.length, 1);
  assert.equal(result.clients[0].revenue_cents, 14000);
  assert.equal(result.clients[0].upcoming_cents, 7000);
  assert.equal(result.clients[0].quote_cents, 9000);
  assert.equal(result.clients[0].remaining_cents, 12500);
  assert.deepEqual(result.monthly.map((month) => [month.month, month.revenue_cents, month.expense_cents, month.overhead_cents]), [["2026-03", 10000, 2500, 2000], ["2026-06", 4000, 0, 0]]);
  assert.equal(result.overhead.length, 1);
  assert.deepEqual(result.years, [2026, 2025]);
});

test("all-time preserves unassigned revenue, losses, and overpayments without negative receivables", () => {
  const result = buildBusinessSummary({ ...data, year: "all", shows: [...data.shows, show("loss", new Date(2026, 0, 1), 100, { paid_amount_cents: 500 })], expenses: [...data.expenses, { show_id: "loss", name: "Crew", amount_cents: 1000 }] });
  assert.equal(result.totals.revenue_cents, 22100);
  assert.equal(result.totals.overhead_cents, 2100);
  assert.equal(result.totals.unassigned_show_count, 2);
  const loss = result.shows.find((row) => row.id === "loss");
  assert.equal(loss.outstanding_cents, 0);
  assert.equal(loss.collected_cents, 500);
  assert.equal(loss.remaining_cents, -900);
  assert.equal(loss.date, "2026-01-01");
  assert.equal(result.clients.reduce((sum, row) => sum + row.revenue_cents, 0), result.totals.revenue_cents);
});

test("an empty period retains overhead-only months and does not divide by zero", () => {
  const result = buildBusinessSummary({ ...data, shows: [], clients: [] });
  assert.equal(result.totals.revenue_cents, 0);
  assert.equal(result.totals.remaining_cents, -2000);
  assert.equal(result.totals.average_show_cents, 0);
  assert.equal(result.totals.top_client_share, 0);
  assert.equal(result.monthly[0].month, "2026-03");
});

test("overhead validates integer cents, real dates, categories and names", () => {
  const valid = { name: "  Storage ", category: "storage", amount_cents: 12500, incurred_on: "2026-01-01" };
  assert.deepEqual(normalizeOverhead(valid), { ...valid, name: "Storage" });
  for (const change of [
    { name: " " }, { name: "x".repeat(201) }, { category: "unknown" }, { amount_cents: -1 },
    { amount_cents: 0 }, { amount_cents: 1.5 }, { amount_cents: "100" }, { amount_cents: 2147483648 },
    { incurred_on: "2026-02-30" }, { incurred_on: "2026-13-01" }, { incurred_on: "2026-2-01" },
  ]) assert.equal(normalizeOverhead({ ...valid, ...change }), null);
  assert.equal(normalizeOverhead(), null);
});
