import { test, expect, createRate, createShow, document, expectTotals } from "./fixtures";

test("flat bonuses are added once, independently of overtime and window premiums", async ({ api, page }) => {
  const rate = await createRate(api, { overtime_after_hours: 8, overtime_time_ranges: [{ start: "18:00", end: "22:00" }], bonuses: [
    { name: "Travel", amount_cents: 2500 }, { name: "Meals", amount_cents: 1500 },
  ] });
  const travel = rate.bonuses.find((bonus: { name: string }) => bonus.name === "Travel").id;
  const meals = rate.bonuses.find((bonus: { name: string }) => bonus.name === "Meals").id;
  const show = await createShow(api, rate.id, { schedule_items: [{
    item_type: "show", starts_at: "2027-09-14T12:00:00Z", ends_at: "2027-09-15T02:00:00Z",
    labor_rate_id: rate.id, selected_labor_bonus_ids: [travel],
  }] });
  // 8 regular hours + 6 overtime hours + 4 window-premium hours + one $25 bonus.
  const original = await expectTotals(api, show.id, 116500);
  expect(original.lines.filter((line: { kind: string }) => line.kind === "labor_bonus")).toHaveLength(1);
  await page.goto(`/shows/${show.id}`);
  await page.getByRole("button", { name: /Scheduled Events/ }).click();
  await expect(page.getByRole("checkbox", { name: /Travel/ })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: /Meals/ })).not.toBeChecked();
  await page.getByRole("checkbox", { name: /Travel/ }).uncheck();
  await page.getByRole("checkbox", { name: /Meals/ }).check();
  await page.getByRole("button", { name: "Apply Changes", exact: true }).click();
  await expect(page.getByText("Show saved.", { exact: true })).toBeVisible();
  await expectTotals(api, show.id, 115500);
  await page.reload();
  await page.getByRole("button", { name: /Scheduled Events/ }).click();
  await expect(page.getByRole("checkbox", { name: /Travel/ })).not.toBeChecked();
  await expect(page.getByRole("checkbox", { name: /Meals/ })).toBeChecked();
  const saved = (await (await api.get(`/api/shows/${show.id}`)).json()).show;
  expect(saved.schedule_items[0].selected_labor_bonus_ids).toEqual([meals]);
});

test("deleting a bonus definition preserves historical quote and invoice amounts and labels", async ({ api, page }) => {
  const rate = await createRate(api, { bonuses: [{ name: "Original allowance", amount_cents: 2500 }] });
  const bonusId = rate.bonuses[0].id;
  const show = await createShow(api, rate.id, { schedule_items: [{
    item_type: "show", starts_at: "2027-09-14T12:00:00Z", ends_at: "2027-09-14T16:00:00Z",
    labor_rate_id: rate.id, selected_labor_bonus_ids: [bonusId],
  }] });
  const schedule = show.schedule_items[0];
  expect((await api.patch(`/api/labor-rates/${rate.id}`, { data: { ...rate, bonuses: [] } })).ok()).toBeTruthy();
  const actual = await api.patch(`/api/shows/${show.id}`, { data: { status: "QUOTE", labor_entries: [{
    schedule_item_id: schedule.id, rate_id: rate.id, clock_in_at: schedule.starts_at, clock_out_at: schedule.ends_at,
  }] } });
  expect(actual.ok(), await actual.text()).toBeTruthy();
  for (const type of ["quote", "invoice"]) {
    const doc = await expectTotals(api, show.id, 26500, type);
    expect(doc.lines.find((line: { kind: string }) => line.kind === "labor_bonus")).toMatchObject({ total_cents: 2500, description: expect.stringContaining("Original allowance") });
  }
  await page.goto(`/shows/${show.id}`);
  await page.getByRole("button", { name: /Actual Work/ }).click();
  const bonus = page.getByRole("checkbox", { name: /Original allowance/ });
  await expect(bonus).toBeChecked();
  await bonus.uncheck();
  await page.getByRole("button", { name: "Apply Changes", exact: true }).click();
  await expect(page.getByText("Show saved.", { exact: true })).toBeVisible();
  await expectTotals(api, show.id, 24000, "invoice");
  expect((await document(api, show.id)).totals.total_cents).toBe(26500);
});

for (const paysEarly of [false, true]) {
  for (const [offsetMinutes, expectedWithoutEarly, expectedWithEarly] of [[-1, 24000, 24100], [0, 24000, 24000], [1, 23900, 23900]]) {
    test(`actual start offset ${offsetMinutes} minute, early pay ${paysEarly}`, async ({ api }) => {
      const rate = await createRate(api, { pays_before_scheduled_time: paysEarly });
      const show = await createShow(api, rate.id);
      const schedule = show.schedule_items[0];
      const response = await api.patch(`/api/shows/${show.id}`, { data: { status: "QUOTE", labor_entries: [{
        schedule_item_id: schedule.id, rate_id: rate.id,
        clock_in_at: new Date(+new Date(schedule.starts_at) + offsetMinutes * 60_000).toISOString(), clock_out_at: schedule.ends_at,
      }] } });
      expect(response.ok(), await response.text()).toBeTruthy();
      await expectTotals(api, show.id, paysEarly ? expectedWithEarly : expectedWithoutEarly, "invoice");
      expect((await document(api, show.id)).totals.total_cents).toBe(24000);
    });
  }
}

for (const [gap, cents] of [[0, 66000], [1, 71900]]) {
  test(`scheduled and actual work share minimums and overtime only with a ${gap}-minute gap`, async ({ api, page }) => {
    const rate = await createRate(api, { possible_minimum_hours: [4], overtime_after_hours: 8 });
    const show = await createShow(api, rate.id, { schedule_items: [
      { item_type: "load in", starts_at: "2027-09-14T12:00:00Z", ends_at: "2027-09-14T14:00:00Z", labor_rate_id: rate.id },
      { item_type: "show", starts_at: `2027-09-14T14:0${gap}:00Z`, ends_at: "2027-09-14T22:00:00Z", labor_rate_id: rate.id },
    ] });
    await expectTotals(api, show.id, cents);
    const response = await api.patch(`/api/shows/${show.id}`, { data: { status: "QUOTE", labor_entries: show.schedule_items.map((item: { id: string; starts_at: string; ends_at: string }) => ({
      schedule_item_id: item.id, rate_id: rate.id, clock_in_at: item.starts_at, clock_out_at: item.ends_at,
    })) } });
    expect(response.ok(), await response.text()).toBeTruthy();
    await expectTotals(api, show.id, cents, "invoice");
    await page.goto(`/shows/${show.id}`);
    await expect(page.getByRole("button", { name: /Actual Work/ })).toContainText(`$${(cents / 100).toFixed(2)}`);
  });
}

for (const [name, start, end, cents] of [
  ["spring daylight saving transition", "2027-03-14T00:00:00-05:00", "2027-03-14T04:00:00-04:00", 27000],
  ["fall daylight saving transition", "2027-11-07T00:00:00-04:00", "2027-11-07T04:00:00-05:00", 45000],
] as const) {
  test(`overnight overtime windows bill elapsed hours across the ${name}`, async ({ api, page }) => {
    const rate = await createRate(api, { overtime_time_ranges: [{ start: "22:00", end: "06:00" }] });
    const show = await createShow(api, rate.id, { schedule_items: [{ item_type: "show", starts_at: start, ends_at: end, labor_rate_id: rate.id }] });
    await expectTotals(api, show.id, cents);
    await page.goto(`/shows/${show.id}`);
    await expect(page.getByRole("button", { name: /Scheduled Events/ })).toContainText(`$${(cents / 100).toFixed(2)}`);
  });
}
