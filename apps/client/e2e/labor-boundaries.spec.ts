import { test, expect, createRate, createShow, document, expectTotals, rateDefaults } from "./fixtures";

type BillingCase = { name: string; minutes: number; cents: number; rate?: Record<string, unknown>; start?: string };
const cases: BillingCase[] = [
  ...[
    [0, 0], [239, 24000], [240, 24000], [241, 48000], [479, 48000], [480, 48000], [481, 48100],
  ].map(([minutes, cents]) => ({ name: `minimum tiers at ${minutes} minutes`, minutes, cents, rate: { possible_minimum_hours: [4, 8] } })),
  ...[
    [120, 12000], [239, 23900], [240, 24000], [241, 24000], [479, 24000], [480, 48000], [481, 48000],
  ].map(([minutes, cents]) => ({ name: `flat minimum at ${minutes} minutes`, minutes, cents, rate: { possible_minimum_hours: [4, 8], flat_minimum_hours: true } })),
  ...[
    [60, 6000], [74, 6000], [75, 12000], [76, 12000], [120, 12000],
  ].map(([minutes, cents]) => ({ name: `15-minute hourly rounding at ${minutes} minutes`, minutes, cents, rate: { charges_by_hour: true } })),
  { name: "zero rounding threshold at an exact hour", minutes: 60, cents: 6000, rate: { charges_by_hour: true, hourly_rounding_threshold_minutes: 0 } },
  { name: "zero rounding threshold one minute after the hour", minutes: 61, cents: 12000, rate: { charges_by_hour: true, hourly_rounding_threshold_minutes: 0 } },
  { name: "59-minute threshold immediately below", minutes: 118, cents: 6000, rate: { charges_by_hour: true, hourly_rounding_threshold_minutes: 59 } },
  { name: "59-minute threshold exactly reached", minutes: 119, cents: 12000, rate: { charges_by_hour: true, hourly_rounding_threshold_minutes: 59 } },
  { name: "exact-minute billing ignores hourly rounding", minutes: 61, cents: 6100 },
  { name: "fractional 90-minute minimum just below", minutes: 89, cents: 9000, rate: { possible_minimum_hours: [1.5] } },
  { name: "fractional 90-minute minimum just above", minutes: 91, cents: 9100, rate: { possible_minimum_hours: [1.5] } },
  ...[
    [479, 47900], [480, 48000], [481, 48150], [719, 83850], [720, 84000], [721, 84200],
    [960, 132000], [961, 132250], [1200, 192000], [1201, 192300],
  ].map(([minutes, cents]) => ({ name: `overtime tiers at ${minutes} minutes`, minutes, cents, rate: {
    overtime_after_hours: 8, double_time_after_hours: 12, two_point_five_time_after_hours: 16, triple_time_after_hours: 20,
  } })),
  { name: "one minute ending at the overtime window start", start: "2027-09-14T17:59:00-04:00", minutes: 1, cents: 100 },
  { name: "one minute starting at the overtime window start", start: "2027-09-14T18:00:00-04:00", minutes: 1, cents: 150 },
  { name: "one minute ending at the overtime window end", start: "2027-09-14T21:59:00-04:00", minutes: 1, cents: 150 },
  { name: "one minute starting at the overtime window end", start: "2027-09-14T22:00:00-04:00", minutes: 1, cents: 100 },
  { name: "straddling the overtime window start", start: "2027-09-14T17:59:00-04:00", minutes: 2, cents: 250 },
  { name: "straddling the overnight window start", start: "2027-09-14T21:59:00-04:00", minutes: 2, cents: 250, rate: { overtime_time_ranges: [{ start: "22:00", end: "06:00" }] } },
  { name: "straddling the overnight window end", start: "2027-09-15T05:59:00-04:00", minutes: 2, cents: 250, rate: { overtime_time_ranges: [{ start: "22:00", end: "06:00" }] } },
  { name: "entire overnight window", start: "2027-09-14T22:00:00-04:00", minutes: 480, cents: 72000, rate: { overtime_time_ranges: [{ start: "22:00", end: "06:00" }] } },
  { name: "overlapping windows charge their union once", start: "2027-09-14T18:00:00-04:00", minutes: 240, cents: 36000, rate: { overtime_time_ranges: [{ start: "18:00", end: "21:00" }, { start: "20:00", end: "22:00" }] } },
  { name: "one minute before an effective date", start: "2027-09-13T23:59:00-04:00", minutes: 1, cents: 100, rate: { effective_rate_changes: [{ effective_date: "2027-09-14", rate_cents: 12000 }] } },
  { name: "exactly on an effective date", start: "2027-09-14T00:00:00-04:00", minutes: 1, cents: 200, rate: { effective_rate_changes: [{ effective_date: "2027-09-14", rate_cents: 12000 }] } },
  { name: "effective-date minimum override", minutes: 241, cents: 48000, rate: { possible_minimum_hours: [4], effective_rate_changes: [{ effective_date: "2027-09-14", possible_minimum_hours: [8] }] } },
  { name: "overtime date uses the local calendar date", start: "2027-09-14T23:30:00-04:00", minutes: 30, cents: 4500, rate: { overtime_days: ["2027-09-14"] } },
  { name: "next local date is outside the overtime date", start: "2027-09-15T00:00:00-04:00", minutes: 30, cents: 3000, rate: { overtime_days: ["2027-09-14"] } },
];

for (const item of cases) {
  test(item.name, async ({ api, page }) => {
    const rate = await createRate(api, {
      ...(item.start && item.name.includes("overtime window") ? { overtime_time_ranges: [{ start: "18:00", end: "22:00" }] } : {}),
      ...item.rate,
    });
    const start = new Date(item.start ?? "2027-09-14T08:00:00-04:00");
    const show = await createShow(api, rate.id, { schedule_items: [{
      item_type: "show", starts_at: start.toISOString(), ends_at: new Date(+start + item.minutes * 60_000).toISOString(), labor_rate_id: rate.id,
    }] });
    await expectTotals(api, show.id, item.cents);
    const invoice = await document(api, show.id, "invoice");
    expect(invoice.totals.total_cents).toBe(item.cents);
    expect(invoice.lines.reduce((sum: number, line: { total_cents: number }) => sum + line.total_cents, 0)).toBe(item.cents);
    // Verify the browser's separate calculator agrees with the real API and SQL.
    await page.goto(`/shows/${show.id}`);
    await expect(page.getByRole("button", { name: /Scheduled Events/ })).toContainText(
      new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(item.cents / 100)
    );
  });
}

const invalidRates = [
  { name: "negative price", patch: { rate_cents: -1 }, error: "invalid_labor_rate" },
  { name: "fractional cent", patch: { rate_cents: 0.5 }, error: "invalid_labor_rate" },
  { name: "blank name", patch: { name: " " }, error: "invalid_labor_rate" },
  { name: "negative minimum", patch: { possible_minimum_hours: [-1] }, error: "invalid_minimum_hours" },
  { name: "null minimum element", patch: { possible_minimum_hours: [null] }, error: "invalid_minimum_hours" },
  { name: "non-array minimums", patch: { possible_minimum_hours: "4, 8" }, error: "invalid_minimum_hours" },
  { name: "negative rounding", patch: { hourly_rounding_threshold_minutes: -1 }, error: "invalid_hourly_rounding_threshold_minutes" },
  { name: "60-minute rounding", patch: { hourly_rounding_threshold_minutes: 60 }, error: "invalid_hourly_rounding_threshold_minutes" },
  { name: "fractional rounding", patch: { hourly_rounding_threshold_minutes: 1.5 }, error: "invalid_hourly_rounding_threshold_minutes" },
  { name: "negative overtime threshold", patch: { overtime_after_hours: -1 }, error: "invalid_overtime_after_hours" },
  { name: "empty time window", patch: { overtime_time_ranges: [{ start: "18:00", end: "18:00" }] }, error: "invalid_overtime_time_ranges" },
  { name: "invalid time window", patch: { overtime_time_ranges: [{ start: "25:00", end: "06:00" }] }, error: "invalid_overtime_time_ranges" },
  { name: "invalid overtime leap day", patch: { overtime_days: ["2027-02-29"] }, error: "invalid_overtime_days" },
  { name: "invalid effective leap day", patch: { effective_rate_changes: [{ effective_date: "2027-02-29", rate_cents: 7000 }] }, error: "invalid_effective_rate_changes" },
  { name: "invalid effective rounding", patch: { effective_rate_changes: [{ effective_date: "2027-09-14", hourly_rounding_threshold_minutes: 60 }] }, error: "invalid_effective_rate_changes" },
  { name: "negative bonus", patch: { bonuses: [{ name: "Travel", amount_cents: -1 }] }, error: "invalid_labor_rate_bonus_amount" },
  { name: "fractional bonus cent", patch: { bonuses: [{ name: "Travel", amount_cents: 0.5 }] }, error: "invalid_labor_rate_bonus_amount" },
];
for (const { name, patch, error } of invalidRates) {
  test(`invalid rate ${name} is rejected on create and edit without changing an existing show`, async ({ api }) => {
    const rate = await createRate(api);
    const show = await createShow(api, rate.id);
    for (const [method, url] of [["POST", "/api/labor-rates"], ["PATCH", `/api/labor-rates/${rate.id}`]]) {
      const response = await api.fetch(url, { method, data: { ...rateDefaults, ...rate, ...patch } });
      expect(response.status(), await response.text()).toBe(400);
      expect(await response.json()).toEqual({ error });
    }
    const catalog = await api.get("/api/labor-rates");
    expect((await catalog.json()).labor_rates.find((entry: { id: string }) => entry.id === rate.id)).toEqual(rate);
    await expectTotals(api, show.id, 24000);
  });
}

test("zero hourly price and zero-value bonuses remain valid", async ({ api }) => {
  const rate = await createRate(api, { rate_cents: 0, bonuses: [{ name: "Included", amount_cents: 0 }] });
  const show = await createShow(api, rate.id, { schedule_items: [{
    item_type: "show", starts_at: "2027-09-14T12:00:00Z", ends_at: "2027-09-14T16:00:00Z",
    labor_rate_id: rate.id, selected_labor_bonus_ids: [rate.bonuses[0].id],
  }] });
  const doc = await expectTotals(api, show.id, 0);
  expect(doc.lines.filter((line: { kind: string }) => line.kind === "labor_bonus")).toHaveLength(1);
});
