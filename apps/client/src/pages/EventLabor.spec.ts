import { expect, test } from "@playwright/test";
import {
  applyChanges, defaultEvent, defaultRate, eventCard, fillEvent,
  mockLaborWorkflow, openLaborRates, openScheduledEvents, type LaborRate,
} from "../test/laborWorkflow";

test.use({ timezoneId: "America/New_York" });

test("create a quote, add scheduled work, edit it, and remove it across reloads", async ({ page }) => {
  const api = await mockLaborWorkflow(page);
  await page.goto("/shows/new");
  await page.getByLabel("Title", { exact: true }).fill("Community concert");
  await page.getByLabel("Location", { exact: true }).fill("Town park");
  await page.getByRole("button", { name: "Create Quote", exact: true }).click();
  await expect(page).toHaveURL(/\/shows\/show_test$/);
  await expect(page.getByRole("heading", { name: "Community concert", exact: true })).toBeVisible();
  expect(api.writes[0]).toMatchObject({ method: "POST", path: "/api/shows", body: {
    title: "Community concert", location_text: "Town park", status: "QUOTE", schedule_items: [],
  } });
  await page.getByRole("button", { name: /Scheduled Events/ }).click();
  await page.getByRole("button", { name: "Add event", exact: true }).click();
  const card = eventCard(page);
  await fillEvent(card, { type: "load in" });
  await card.getByRole("checkbox", { name: /On time/ }).check();
  await card.getByRole("textbox", { name: "Notes", exact: true }).fill("Unload at the side gate");
  await expect(page.getByRole("button", { name: /Scheduled Events/ })).toContainText("$225.00");
  await applyChanges(page);
  expect(api.writes.at(-1)?.body?.schedule_items).toEqual([{
    id: null, item_type: "load in", starts_at: "2027-09-14T12:00:00.000Z", ends_at: "2027-09-14T16:00:00.000Z",
    labor_rate_id: "a1", selected_labor_bonus_ids: ["on-time"], notes: "Unload at the side gate",
  }]);
  const scheduleId = api.show.schedule_items[0].id;

  await openScheduledEvents(page);
  await expect(card.getByLabel("Start date", { exact: true })).toHaveValue("09/14");
  await expect(card.getByLabel("Start time", { exact: true })).toHaveValue("08:00");
  await expect(card.getByLabel("End time", { exact: true })).toHaveValue("12:00");
  await expect(card.getByRole("checkbox", { name: /On time/ })).toBeChecked();
  await expect(card.getByRole("textbox", { name: "Notes", exact: true })).toHaveValue("Unload at the side gate");
  await card.getByRole("combobox", { name: "Type", exact: true }).selectOption("show");
  await card.getByLabel("Start time", { exact: true }).fill("10:00");
  await card.getByLabel("End time", { exact: true }).fill("20:00");
  await card.getByRole("textbox", { name: "Notes", exact: true }).fill("Revised concert call");
  await page.getByRole("combobox", { name: "Status", exact: true }).selectOption("CONFIRMED");
  // Eight regular hours + two at time-and-a-half + the flat bonus.
  await expect(page.getByRole("button", { name: /Scheduled Events/ })).toContainText("$575.00");
  await applyChanges(page);
  expect(api.writes.at(-1)?.body).toMatchObject({ status: "CONFIRMED", schedule_items: [{
    id: scheduleId, item_type: "show", starts_at: "2027-09-14T14:00:00.000Z", ends_at: "2027-09-15T00:00:00.000Z",
    selected_labor_bonus_ids: ["on-time"], notes: "Revised concert call",
  }] });
  await openScheduledEvents(page);
  await expect(page.getByRole("combobox", { name: "Status", exact: true })).toHaveValue("CONFIRMED");
  await expect(card.getByLabel("End time", { exact: true })).toHaveValue("20:00");
  await card.getByRole("button", { name: "Remove show scheduled event", exact: true }).click();
  await expect(page.getByRole("button", { name: /Scheduled Events/ })).toContainText("No scheduled events yet.");
  await expect(page.getByRole("button", { name: /^Remove .* scheduled event$/ })).toHaveCount(0);
  await applyChanges(page);
  expect(api.writes.at(-1)?.body?.schedule_items).toEqual([]);
  await openScheduledEvents(page);
  await expect(page.getByRole("button", { name: /Scheduled Events/ })).toContainText("No scheduled events yet.");
  await expect(page.getByRole("button", { name: /^Remove .* scheduled event$/ })).toHaveCount(0);
});

test("a rate created in Settings is available when scheduling an overnight event", async ({ page }) => {
  const api = await mockLaborWorkflow(page, []);
  await openLaborRates(page);
  await page.getByRole("button", { name: "Add rate", exact: true }).click();
  await page.getByLabel("Name", { exact: true }).fill("Overnight technician");
  await page.getByLabel("Base rate", { exact: true }).fill("80.50");
  await page.getByLabel("OT after hours", { exact: true }).fill("8");
  await page.getByRole("checkbox", { name: /^Charge by full hour/ }).uncheck();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Labor rate saved.", { exact: true })).toBeVisible();
  const rateId = api.rates[0].id;
  await openScheduledEvents(page);
  await page.getByRole("button", { name: "Add event", exact: true }).click();
  const card = eventCard(page);
  await fillEvent(card, { type: "load out", start: "22:00", end: "02:30", rate: rateId });
  await card.getByLabel("End date", { exact: true }).fill("09/15");
  await expect(page.getByRole("button", { name: /Scheduled Events/ })).toContainText("$362.25");
  await applyChanges(page);
  expect(api.writes.at(-1)?.body?.schedule_items).toMatchObject([{
    item_type: "load out", labor_rate_id: rateId,
    starts_at: "2027-09-15T02:00:00.000Z", ends_at: "2027-09-15T06:30:00.000Z",
  }]);
  await openScheduledEvents(page);
  await expect(card.getByLabel("Start date", { exact: true })).toHaveValue("09/14");
  await expect(card.getByLabel("End date", { exact: true })).toHaveValue("09/15");
  await expect(card.getByLabel("End time", { exact: true })).toHaveValue("02:30");
  await expect(card.getByRole("combobox", { name: "Labor rate", exact: true })).toHaveValue(rateId);
});

test("changing one event's rate clears its bonuses and preserves the other scheduled event", async ({ page }) => {
  const api = await mockLaborWorkflow(page, [structuredClone(defaultRate), { ...defaultRate, id: "a2", name: "A2", rate_cents: 3000, bonuses: [] }]);
  api.show.schedule_items = [structuredClone(defaultEvent), {
    ...defaultEvent, id: "schedule-2", item_type: "prep", starts_at: "2027-09-15T12:00:00.000Z",
    ends_at: "2027-09-15T16:00:00.000Z", notes: "Do not change",
  }];
  const untouched = structuredClone(api.show.schedule_items[1]);
  await openScheduledEvents(page);
  await eventCard(page).getByRole("combobox", { name: "Labor rate", exact: true }).selectOption("a2");
  await expect(eventCard(page).getByRole("checkbox")).toHaveCount(0);
  await expect(eventCard(page, 1).getByRole("checkbox", { name: /On time/ })).toBeChecked();
  await expect(page.getByRole("button", { name: /Scheduled Events/ })).toContainText("$345.00");
  await applyChanges(page);
  expect(api.show.schedule_items[0]).toMatchObject({ id: defaultEvent.id, labor_rate_id: "a2", selected_labor_bonus_ids: [] });
  expect(api.show.schedule_items[1]).toEqual(untouched);
  await openScheduledEvents(page);
  await expect(eventCard(page).getByRole("combobox", { name: "Labor rate", exact: true })).toHaveValue("a2");
  await eventCard(page).getByRole("button", { name: "Remove show scheduled event", exact: true }).click();
  await applyChanges(page);
  expect(api.show.schedule_items).toEqual([untouched]);
});

test("a failed event update retains edits and retries without duplicating scheduled work", async ({ page }) => {
  const api = await mockLaborWorkflow(page);
  api.show.schedule_items = [structuredClone(defaultEvent)];
  await openScheduledEvents(page);
  await eventCard(page).getByRole("textbox", { name: "Notes", exact: true }).fill("Updated call sheet");
  await eventCard(page).getByLabel("End time", { exact: true }).fill("17:00");
  api.failNext = { method: "PATCH", path: "/api/shows/show_test", error: "server_error" };
  await page.getByRole("button", { name: "Apply Changes", exact: true }).click();
  await expect(page.getByText("Failed to save show.", { exact: true })).toBeVisible();
  await expect(page.getByText("Show saved.", { exact: true })).toHaveCount(0);
  await expect(eventCard(page).getByRole("textbox", { name: "Notes", exact: true })).toHaveValue("Updated call sheet");
  expect(api.show.schedule_items[0]).toEqual(defaultEvent);
  await applyChanges(page);
  expect(api.writes[0]).toEqual(api.writes[1]);
  expect(api.show.schedule_items).toHaveLength(1);
  await openScheduledEvents(page);
  await expect(eventCard(page).getByLabel("End time", { exact: true })).toHaveValue("17:00");
  await expect(eventCard(page).getByRole("textbox", { name: "Notes", exact: true })).toHaveValue("Updated call sheet");
});

test("failed quote creation keeps entered details and navigates only after a successful retry", async ({ page }) => {
  const api = await mockLaborWorkflow(page);
  await page.goto("/shows/new");
  await page.getByLabel("Title", { exact: true }).fill("Fundraiser");
  await page.getByLabel("Location", { exact: true }).fill("School auditorium");
  api.failNext = { method: "POST", path: "/api/shows", error: "server_error" };
  await page.getByRole("button", { name: "Create Quote", exact: true }).click();
  await expect(page.getByText("Could not create quote.", { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/shows\/new$/);
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Fundraiser");
  await expect(page.getByLabel("Location", { exact: true })).toHaveValue("School auditorium");
  await page.getByRole("button", { name: "Create Quote", exact: true }).click();
  await expect(page).toHaveURL(/\/shows\/show_test$/);
  expect(api.writes[0]).toEqual(api.writes[1]);
});

for (const { status, message } of [
  { status: 404, message: "Show not found." },
  { status: 500, message: "Failed to load show." },
]) {
  test(`an event that fails to load with ${status} does not expose an empty edit form`, async ({ page }) => {
    await mockLaborWorkflow(page);
    await page.route("**/api/shows/show_test", (route) => route.fulfill({ status, json: { error: "load_error" } }));
    await page.goto("/shows/show_test");
    await expect(page.getByText(message, { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Apply Changes", exact: true })).toHaveCount(0);
    await expect(page.getByRole("textbox", { name: "Title", exact: true })).toHaveCount(0);
  });
}

test("actual work inherits scheduled details, uses actual hours, and can be edited and removed", async ({ page }) => {
  const api = await mockLaborWorkflow(page);
  api.show.schedule_items = [structuredClone(defaultEvent)];
  await openScheduledEvents(page);
  await page.getByRole("button", { name: /Actual Work/ }).click();
  await page.getByRole("button", { name: "Add actual time", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Scheduled event", exact: true })).toHaveValue("schedule-1");
  await expect(page.getByLabel("Actual in", { exact: true })).toHaveValue("2027-09-14T07:45");
  await expect(page.getByLabel("Actual out", { exact: true })).toHaveValue("2027-09-14T12:00");
  const actualBonuses = page.getByText("Actual bonuses", { exact: true }).locator("..");
  await expect(actualBonuses.getByRole("checkbox", { name: /On time/ })).toBeChecked();
  await page.getByLabel("Actual in", { exact: true }).fill("2027-09-14T07:00");
  await page.getByLabel("Actual out", { exact: true }).fill("2027-09-14T17:00");
  await actualBonuses.getByRole("checkbox", { name: /On time/ }).uncheck();
  // Early time is unpaid; 08:00–17:00 is eight regular hours plus one overtime hour.
  await expect(page.getByRole("button", { name: /Actual Work/ })).toContainText("$475.00");
  await expect(page.getByRole("button", { name: /Scheduled Events/ })).toContainText("$225.00");
  await page.getByRole("button", { name: /^Costs/ }).click();
  await expect(page.getByText("Actual: $475.00. Estimate: $225.00.", { exact: true })).toBeVisible();
  await applyChanges(page);
  expect(api.writes.at(-1)?.body?.labor_entries).toMatchObject([{
    id: null, schedule_item_id: "schedule-1", rate_id: "a1", person_user_id: "user_test",
    clock_in_at: "2027-09-14T11:00:00.000Z", clock_out_at: "2027-09-14T21:00:00.000Z", selected_labor_bonus_ids: [],
  }]);
  const entryId = api.show.labor_entries[0].id;
  await page.reload();
  await page.getByRole("button", { name: /Actual Work/ }).click();
  await expect(page.getByLabel("Actual in", { exact: true })).toHaveValue("2027-09-14T07:00");
  await expect(actualBonuses.getByRole("checkbox", { name: /On time/ })).not.toBeChecked();
  await page.getByLabel("Actual out", { exact: true }).fill("2027-09-14T18:00");
  await applyChanges(page);
  expect(api.show.labor_entries[0]).toMatchObject({ id: entryId, clock_out_at: "2027-09-14T22:00:00.000Z" });
  await page.getByRole("button", { name: "Remove actual work entry", exact: true }).click();
  await applyChanges(page);
  expect(api.show.labor_entries).toEqual([]);
  expect(api.show.schedule_items).toEqual([defaultEvent]);
  await page.reload();
  await page.getByRole("button", { name: /Actual Work/ }).click();
  await expect(page.getByText("No actual work logged yet.", { exact: true })).toBeVisible();
});

test("relinking actual work adopts the selected event's rate, times, and bonuses", async ({ page }) => {
  const api = await mockLaborWorkflow(page, [structuredClone(defaultRate), {
    ...defaultRate, id: "a2", name: "A2", rate_cents: 3000,
    bonuses: [{ id: "travel", name: "Travel", amount_cents: 1000 }],
  }]);
  api.show.schedule_items = [structuredClone(defaultEvent), {
    ...defaultEvent, id: "schedule-2", item_type: "load out", labor_rate_id: "a2",
    starts_at: "2027-09-15T12:00:00.000Z", ends_at: "2027-09-15T16:00:00.000Z",
    selected_labor_bonus_ids: ["travel"],
  }];
  await page.goto("/shows/show_test");
  await page.getByRole("button", { name: /Actual Work/ }).click();
  await page.getByRole("button", { name: "Add actual time", exact: true }).click();
  await page.getByRole("combobox", { name: "Scheduled event", exact: true }).selectOption("schedule-2");
  await expect(page.getByRole("combobox", { name: "Labor rate", exact: true })).toHaveValue("a2");
  await expect(page.getByLabel("Actual in", { exact: true })).toHaveValue("2027-09-15T07:45");
  await expect(page.getByLabel("Actual out", { exact: true })).toHaveValue("2027-09-15T12:00");
  await expect(page.getByRole("checkbox", { name: /Travel/ })).toBeChecked();
  await expect(page.getByRole("button", { name: /Actual Work/ })).toContainText("$130.00");
  await applyChanges(page);
  expect(api.show.labor_entries[0]).toMatchObject({ schedule_item_id: "schedule-2", rate_id: "a2", selected_labor_bonus_ids: ["travel"] });
  await page.reload();
  await page.getByRole("button", { name: /Actual Work/ }).click();
  await expect(page.getByRole("checkbox", { name: /Travel/ })).toBeChecked();
  await page.getByRole("combobox", { name: "Labor rate", exact: true }).selectOption("a1");
  await expect(page.getByRole("checkbox", { name: /On time/ })).not.toBeChecked();
  await applyChanges(page);
  expect(api.show.labor_entries[0]).toMatchObject({ schedule_item_id: "schedule-2", rate_id: "a1", selected_labor_bonus_ids: [] });
  expect(api.show.schedule_items[1].selected_labor_bonus_ids).toEqual(["travel"]);
});

test("clock in and out send the scheduled rate and survive reloads, including a failed clock-in retry", async ({ page }) => {
  const api = await mockLaborWorkflow(page);
  api.show.schedule_items = [structuredClone(defaultEvent)];
  const clockRequests: Record<string, unknown>[] = [];
  await page.route("**/api/shows/show_test/labor-clock", async (route) => {
    expect(route.request().method()).toBe("POST");
    const data = route.request().postDataJSON();
    clockRequests.push(data);
    if (clockRequests.length === 1) return route.fulfill({ status: 500, json: { error: "server_error" } });
    api.show.labor_entries = [{
      id: "clocked-1", schedule_item_id: "schedule-1", person_user_id: "user_test", rate_id: "a1",
      selected_labor_bonus_ids: ["on-time"], clock_in_at: "2027-09-14T12:00:00.000Z",
      clock_out_at: data.action === "clock_out" ? "2027-09-14T16:00:00.000Z" : null,
    }];
    return route.fulfill({ json: { show: api.show } });
  });
  await page.goto("/shows/show_test");
  await page.getByRole("button", { name: /Actual Work/ }).click();
  const clockIn = page.getByRole("button", { name: "Clock in", exact: true });
  await clockIn.click();
  await expect(page.getByText("Could not update actual work: server_error", { exact: true })).toBeVisible();
  await expect(clockIn).toBeEnabled();
  await expect(page.getByText("No actual work logged yet.", { exact: true })).toBeVisible();
  await clockIn.click();
  await expect(page.getByText("Clocked in.", { exact: true })).toBeVisible();
  await expect(clockIn).toBeDisabled();
  expect(clockRequests.slice(0, 2)).toEqual([
    { action: "clock_in", schedule_item_id: "schedule-1", rate_id: "a1" },
    { action: "clock_in", schedule_item_id: "schedule-1", rate_id: "a1" },
  ]);
  await page.reload();
  await page.getByRole("button", { name: /Actual Work/ }).click();
  await expect(clockIn).toBeDisabled();
  await expect(page.getByLabel("Actual out", { exact: true })).toHaveValue("");
  await expect(page.getByRole("checkbox", { name: /On time/ })).toBeChecked();
  await page.getByRole("button", { name: "Clock out", exact: true }).click();
  await expect(page.getByText("Clocked out. You can edit the actual times below.", { exact: true })).toBeVisible();
  expect(clockRequests.at(-1)).toEqual({ action: "clock_out", labor_entry_id: "clocked-1" });
  await expect(clockIn).toBeEnabled();
  await expect(page.getByRole("button", { name: /Actual Work/ })).toContainText("$225.00");
  await page.reload();
  await page.getByRole("button", { name: /Actual Work/ }).click();
  await expect(page.getByLabel("Actual out", { exact: true })).toHaveValue("2027-09-14T12:00");
  await expect(page.getByRole("button", { name: "Remove actual work entry", exact: true })).toHaveCount(1);
});

const billingCases: { name: string; rate: Partial<LaborRate>; end: string; total: string }[] = [
  { name: "minimum hours", rate: { possible_minimum_hours: [4, 8] }, end: "10:00", total: "$200.00" },
  { name: "the next minimum tier", rate: { possible_minimum_hours: [4, 8] }, end: "13:00", total: "$400.00" },
  { name: "flat minimum hours", rate: { possible_minimum_hours: [4, 8], flat_minimum_hours: true }, end: "14:00", total: "$200.00" },
  { name: "minutes below the rounding threshold", rate: { charges_by_hour: true }, end: "10:14", total: "$100.00" },
  { name: "minutes at the rounding threshold", rate: { charges_by_hour: true }, end: "10:15", total: "$150.00" },
  { name: "overtime and double time", rate: {}, end: "22:00", total: "$900.00" },
  { name: "an overtime date", rate: { overtime_days: ["2027-09-14"] }, end: "12:00", total: "$300.00" },
  { name: "an overtime time window", rate: { overtime_time_ranges: [{ start: "10:00", end: "12:00" }] }, end: "12:00", total: "$250.00" },
  { name: "a rate change effective on the event date", rate: { effective_rate_changes: [{ effective_date: "2027-09-14", rate_cents: 7500 }] }, end: "12:00", total: "$300.00" },
  { name: "a future rate change", rate: { effective_rate_changes: [{ effective_date: "2027-09-15", rate_cents: 7500 }] }, end: "12:00", total: "$200.00" },
];

for (const { name, rate, end, total } of billingCases) {
  test(`scheduled labor applies ${name} when an event is saved and reopened`, async ({ page }) => {
    await mockLaborWorkflow(page, [{ ...structuredClone(defaultRate), ...rate }]);
    await openScheduledEvents(page);
    await page.getByRole("button", { name: "Add event", exact: true }).click();
    await fillEvent(eventCard(page), { end });
    await expect(page.getByRole("button", { name: /Scheduled Events/ })).toContainText(total);
    await applyChanges(page);
    await openScheduledEvents(page);
    await expect(eventCard(page).getByLabel("End time", { exact: true })).toHaveValue(end);
    await expect(page.getByRole("button", { name: /Scheduled Events/ })).toContainText(total);
  });
}

test("back-to-back events share the minimum and overtime chain until a gap is introduced", async ({ page }) => {
  const api = await mockLaborWorkflow(page, [{ ...structuredClone(defaultRate), possible_minimum_hours: [4] }]);
  await openScheduledEvents(page);
  for (const [index, { type, start, end }] of [
    { type: "load in", start: "08:00", end: "10:00" },
    { type: "show", start: "10:00", end: "18:00" },
  ].entries()) {
    await page.getByRole("button", { name: "Add event", exact: true }).click();
    await fillEvent(eventCard(page, index), { type, start, end });
  }
  await expect(page.getByRole("button", { name: /Scheduled Events/ })).toContainText("$550.00");
  await applyChanges(page);
  await openScheduledEvents(page);
  await expect(page.getByRole("button", { name: /Scheduled Events/ })).toContainText("$550.00");
  await eventCard(page, 1).getByLabel("Start time", { exact: true }).fill("11:00");
  // The gap starts a new chain: four-hour minimum + seven regular hours.
  await expect(page.getByRole("button", { name: /Scheduled Events/ })).toContainText("$550.00");
  await eventCard(page, 1).getByLabel("End time", { exact: true }).fill("19:00");
  await expect(page.getByRole("button", { name: /Scheduled Events/ })).toContainText("$600.00");
  await applyChanges(page);
  expect(api.show.schedule_items).toHaveLength(2);
  await openScheduledEvents(page);
  await expect(page.getByRole("button", { name: /Scheduled Events/ })).toContainText("$600.00");
});
