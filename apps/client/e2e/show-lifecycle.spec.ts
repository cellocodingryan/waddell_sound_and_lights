import { randomUUID } from "node:crypto";
import { test, expect, createRate, createShow, expectTotals } from "./fixtures";
import { applyChanges, eventCard, fillEvent } from "../src/test/laborWorkflow";

test("add a show from Upcoming, edit its schedule, delete, restore, and delete forever", async ({ api, page }) => {
  const rate = await createRate(api);
  const title = `Lifecycle ${randomUUID()}`;
  await page.goto("/upcoming-shows");
  await page.getByRole("link", { name: "Add Quote", exact: true }).click();
  await page.getByRole("textbox", { name: "Title", exact: true }).fill(title);
  await page.getByRole("combobox", { name: "Status", exact: true }).selectOption("CONFIRMED");
  await page.getByRole("button", { name: "Create Quote", exact: true }).click();
  await expect(page).toHaveURL(/\/shows\/[0-9a-f-]+$/);
  const id = page.url().split("/").at(-1)!;
  await page.getByRole("button", { name: /Scheduled Events/ }).click();
  await page.getByRole("button", { name: "Add event", exact: true }).click();
  await fillEvent(eventCard(page), { rate: rate.id });
  await page.getByRole("button", { name: "Save Show", exact: true }).click();
  await expect(page).toHaveURL(/\/upcoming-shows$/);
  const row = page.locator("article").filter({ has: page.getByRole("heading", { name: title, exact: true }) });
  await expect(row).toBeVisible();
  await row.getByRole("link", { name: "Edit show", exact: true }).click();
  await page.getByRole("button", { name: /Scheduled Events/ }).click();
  await expect(eventCard(page).getByLabel("End time", { exact: true })).toHaveValue("12:00");
  await eventCard(page).getByLabel("End time", { exact: true }).fill("13:00");
  await page.getByRole("button", { name: "Save Show", exact: true }).click();
  await expect(page).toHaveURL(/\/upcoming-shows$/);
  const beforeDelete = (await (await api.get(`/api/shows/${id}`)).json()).show;
  await row.getByRole("button", { name: "Delete show", exact: true }).click();
  await expect(page.getByText("Show moved to deleted.", { exact: true })).toBeVisible();
  await expect(row).toHaveCount(0);
  await page.reload();
  await expect(row).toHaveCount(0);
  await page.getByRole("link", { name: "Deleted", exact: true }).click();
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "Restore show", exact: true }).click();
  await expect(page.getByText("Show restored.", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Upcoming", exact: true }).click();
  await expect(row).toBeVisible();
  const restored = (await (await api.get(`/api/shows/${id}`)).json()).show;
  expect(restored.schedule_items).toEqual(beforeDelete.schedule_items);
  expect(restored.labor_rates.find((entry: { id: string }) => entry.id === rate.id)).toEqual(
    beforeDelete.labor_rates.find((entry: { id: string }) => entry.id === rate.id)
  );
  await row.getByRole("button", { name: "Delete show", exact: true }).click();
  await expect(row).toHaveCount(0);
  await page.getByRole("link", { name: "Deleted", exact: true }).click();
  // Cancelling the confirmation must not delete data.
  page.once("dialog", (dialog) => dialog.dismiss());
  await row.getByRole("button", { name: "Delete forever", exact: true }).click();
  await expect(row).toBeVisible();
  expect((await api.get(`/api/shows/${id}`)).status()).toBe(200);
  page.once("dialog", (dialog) => dialog.accept());
  await row.getByRole("button", { name: "Delete forever", exact: true }).click();
  await expect(page.getByText("Show permanently deleted.", { exact: true })).toBeVisible();
  await page.reload();
  await expect(row).toHaveCount(0);
  expect((await api.get(`/api/shows/${id}`)).status()).toBe(404);
});

test("permanent deletion is refused for an active show and deleting one show leaves another intact", async ({ api }) => {
  const rate = await createRate(api, { bonuses: [{ name: "Travel", amount_cents: 2500 }] });
  const first = await createShow(api, rate.id);
  const second = await createShow(api, rate.id);
  expect((await api.delete(`/api/shows/${first.id}/permanent`)).status()).toBe(404);
  expect((await api.get(`/api/shows/${first.id}`)).status()).toBe(200);
  expect((await api.delete(`/api/shows/${first.id}`)).ok()).toBeTruthy();
  expect((await api.delete(`/api/shows/${first.id}/permanent`)).ok()).toBeTruthy();
  expect((await api.patch(`/api/shows/${first.id}/restore`)).status()).toBe(404);
  const unchanged = (await (await api.get(`/api/shows/${second.id}`)).json()).show;
  expect(unchanged.schedule_items).toEqual(second.schedule_items);
  await expectTotals(api, second.id, 24000);
  const catalog = await api.get("/api/labor-rates");
  expect((await catalog.json()).labor_rates.find((entry: { id: string }) => entry.id === rate.id)).toEqual(rate);
});

test("editing a rate in Settings preserves existing scheduled and actual show pricing", async ({ api, page }) => {
  const rate = await createRate(api, { possible_minimum_hours: [4], overtime_after_hours: 8, bonuses: [{ name: "On time", amount_cents: 2500 }] });
  const bonusId = rate.bonuses[0].id;
  const schedule = { item_type: "show", starts_at: "2027-09-14T12:00:00Z", ends_at: "2027-09-14T16:00:00Z", labor_rate_id: rate.id, selected_labor_bonus_ids: [bonusId] };
  const scheduled = await createShow(api, rate.id, { schedule_items: [schedule] });
  const actual = await createShow(api, rate.id, { schedule_items: [schedule] });
  const response = await api.patch(`/api/shows/${actual.id}`, { data: { status: "QUOTE", labor_entries: [{
    schedule_item_id: actual.schedule_items[0].id, rate_id: rate.id,
    clock_in_at: schedule.starts_at, clock_out_at: "2027-09-14T22:00:00Z",
  }] } });
  expect(response.ok(), await response.text()).toBeTruthy();
  const originalQuote = await expectTotals(api, scheduled.id, 26500);
  const originalInvoice = await expectTotals(api, actual.id, 68500, "invoice");

  await page.goto("/settings");
  await page.getByRole("button", { name: "Labor Rates", exact: true }).click();
  await page.getByText(rate.name, { exact: true }).locator("../../..").getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Base rate", { exact: true }).fill("120.00");
  await page.getByLabel("Minimum-hour options", { exact: true }).fill("8");
  await page.getByLabel("OT after hours", { exact: true }).fill("6");
  await page.getByLabel("Amount", { exact: true }).fill("99.99");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Labor rate saved.", { exact: true })).toBeVisible();
  const catalog = (await (await api.get("/api/labor-rates")).json()).labor_rates.find((entry: { id: string }) => entry.id === rate.id);
  expect(catalog).toMatchObject({ rate_cents: 12000, possible_minimum_hours: [8], overtime_after_hours: "6.00" });
  expect(catalog.bonuses[0].amount_cents).toBe(9999);
  const savedQuote = await expectTotals(api, scheduled.id, 26500);
  const savedInvoice = await expectTotals(api, actual.id, 68500, "invoice");
  expect(savedQuote.lines).toEqual(originalQuote.lines);
  expect(savedInvoice.lines).toEqual(originalInvoice.lines);
  for (const [show, section, total] of [[scheduled, /Scheduled Events/, "$265.00"], [actual, /Actual Work/, "$685.00"]] as const) {
    await page.goto(`/shows/${show.id}`);
    await expect(page.getByRole("button", { name: section })).toContainText(total);
    await applyChanges(page);
    await page.reload();
    await expect(page.getByRole("button", { name: section })).toContainText(total);
  }
  // Future uses of the catalog get the revised rate; older shows keep their terms.
  const fresh = await createShow(api, rate.id, { schedule_items: [schedule] });
  await expectTotals(api, fresh.id, 117999);
});

test("renaming a rate and changing every billing policy preserves existing show terms", async ({ api }) => {
  const rate = await createRate(api);
  const show = await createShow(api, rate.id);
  const updated = await api.patch(`/api/labor-rates/${rate.id}`, { data: {
    ...rate, name: "Changed catalog name", rate_cents: 12000, pays_before_scheduled_time: true,
    charges_by_hour: true, flat_minimum_hours: true, hourly_rounding_threshold_minutes: 59,
    possible_minimum_hours: [8, 12], overtime_days: ["2027-09-14"],
    overtime_time_ranges: [{ start: "00:00", end: "23:59" }], overtime_after_hours: 2,
    double_time_after_hours: 4, two_point_five_time_after_hours: 6, triple_time_after_hours: 8,
    effective_rate_changes: [{ effective_date: "2027-01-01", rate_cents: 30000 }],
  } });
  expect(updated.ok(), await updated.text()).toBeTruthy();
  const saved = (await (await api.get(`/api/shows/${show.id}`)).json()).show;
  const retained = saved.labor_rates.find((entry: { id: string }) => entry.id === rate.id);
  const originalTerms = { ...rate, overtime_after_hours: Number(rate.overtime_after_hours) };
  delete originalTerms.created_at;
  delete originalTerms.updated_at;
  expect(retained).toMatchObject(originalTerms);
  expect(saved.schedule_items).toEqual(show.schedule_items);
  await expectTotals(api, show.id, 24000);
});
