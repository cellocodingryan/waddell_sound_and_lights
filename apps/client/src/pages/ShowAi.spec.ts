import { expect, test, type Page } from "@playwright/test";
import { expectPageToRender } from "../test/pageSmoke";

test.use({ timezoneId: "America/New_York" });

async function setup(page: Page, update: Record<string, unknown>, failFirst = false) {
  await expectPageToRender(page, { path: "/shows/show_test", expectedText: "Test Show" });
  const original = {
    id: "show_test", title: "Test Show", status: "CONFIRMED", venue_id: "old_venue", location_text: "Old location",
    venues: [{ id: "old_venue", name: "Old venue" }, { id: "new_venue", name: "Community Hall" }],
    parameters: [{ id: 1, key: "notes", label: "Notes", data_type: "text", value: "Original show note", options: [] }],
    schedule_items: [{ id: "event", item_type: "show", starts_at: "2026-12-28T13:00:00Z", ends_at: "2026-12-28T23:00:00Z", notes: "Original event note", labor_bonuses: [] }],
    labor_entries: [],
  };
  let saved: Record<string, unknown> | undefined;
  let parseRequest: Record<string, unknown> | undefined;
  let attempts = 0;
  await page.route("**/api/shows/show_test", (route) => {
    if (route.request().method() === "PATCH") saved = route.request().postDataJSON();
    return route.fulfill({ json: { show: original } });
  });
  await page.route("**/api/shows/parse-update", (route) => {
    parseRequest = route.request().postDataJSON();
    attempts += 1;
    return route.fulfill(failFirst && attempts === 1
      ? { status: 502, json: { error: "llm_unavailable" } }
      : { json: { update } });
  });
  await page.reload();
  await page.getByRole("button", { name: "LLM", exact: false }).click();
  return { saved: () => saved, parseRequest: () => parseRequest };
}

async function parse(page: Page, description: string) {
  await page.getByLabel("Paste a text, email, or show description").fill(description);
  await page.getByRole("button", { name: "Parse with LLM", exact: true }).click();
  await expect(page.getByRole("button", { name: "Approve", exact: true })).toBeVisible();
}

test("AI edits preview dates, venue and notes, then save only after approval", async ({ page }) => {
  const state = await setup(page, {
    schedule_action: "update", target_schedule_index: 1,
    starts_at: "2027-03-15T12:00:00Z", ends_at: "2027-03-15T22:00:00Z",
    venue_id: "new_venue", venue_name: "Community Hall", location_text: "Community Hall",
    notes: "Bring extra cable", show_notes: "Client needs a wireless mic",
  });
  await parse(page, "Move the event to next Monday at Community Hall and note that we need extra cable and a wireless mic");
  expect(state.saved()).toBeUndefined();
  expect(state.parseRequest()).toMatchObject({ venue_id: "old_venue", show_notes: "Original show note" });
  await expect(page.getByRole("combobox", { name: "Status", exact: true })).toHaveValue("CONFIRMED");
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.getByLabel("Start date", { exact: true })).toHaveValue("03/15");
  await expect(page.getByLabel("End date", { exact: true })).toHaveValue("03/15");
  await expect(page.getByLabel("Start time", { exact: true })).toHaveValue("08:00");
  await expect(page.getByLabel("End time", { exact: true })).toHaveValue("18:00");
  await expect(page.getByRole("textbox", { name: "Notes", exact: true }).last()).toHaveValue("Client needs a wireless mic");
  expect(state.saved()).toBeUndefined();
  await page.getByRole("button", { name: "Apply Changes", exact: true }).click();
  await expect(page.getByText("Show saved.", { exact: true })).toBeVisible();
  expect(state.saved()).toMatchObject({
    status: "CONFIRMED", venue_id: "new_venue", parameters: { notes: "Client needs a wireless mic" },
    schedule_items: [{ id: "event", starts_at: "2027-03-15T12:00:00.000Z", ends_at: "2027-03-15T22:00:00.000Z", notes: "Bring extra cable" }],
  });
});

test("a new free-text location clears the old selected venue without changing the schedule", async ({ page }) => {
  const state = await setup(page, { schedule_action: "none", location_text: "New outdoor pavilion", show_notes: "Bring rain covers" });
  await parse(page, "Move the venue to New outdoor pavilion and note to bring rain covers");
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await page.getByRole("button", { name: "Apply Changes", exact: true }).click();
  await expect(page.getByText("Show saved.", { exact: true })).toBeVisible();
  expect(state.saved()).toMatchObject({
    venue_id: "", location_text: "New outdoor pavilion", status: "CONFIRMED",
    parameters: { notes: "Bring rain covers" },
    schedule_items: [{ starts_at: "2026-12-28T13:00:00.000Z", ends_at: "2026-12-28T23:00:00.000Z", notes: "Original event note" }],
  });
});

test("AI failures retain the description and allow retry and rejection", async ({ page }) => {
  const state = await setup(page, { schedule_action: "update", target_schedule_index: 1, notes: "Bring extra cable" }, true);
  const description = "Add a note to the event to bring extra cable";
  await page.getByLabel("Paste a text, email, or show description").fill(description);
  await page.getByRole("button", { name: "Parse with LLM", exact: true }).click();
  await expect(page.getByText("Could not parse description: llm_unavailable", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Paste a text, email, or show description")).toHaveValue(description);
  await page.getByRole("button", { name: "Parse with LLM", exact: true }).click();
  await page.getByRole("button", { name: "Reject", exact: true }).click();
  await expect(page.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Scheduled Events", exact: false }).click();
  await expect(page.getByLabel("Start date", { exact: true })).toHaveValue("12/28");
  await expect(page.getByRole("textbox", { name: "Notes", exact: true })).toHaveValue("Original event note");
  expect(state.saved()).toBeUndefined();
});
