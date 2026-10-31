import { expect, test } from "@playwright/test";
import { expectPageToRender } from "../test/pageSmoke";

test("AddQuote page renders", async ({ page }) => {
  await expectPageToRender(page, {
    path: "/shows/new",
    expectedText: "Add Quote",
  });
});

const scheduleItems = [
  { item_type: "load in", starts_at: "2027-09-14T18:00:00.000Z", ends_at: "2027-09-14T19:30:00.000Z", duration_minutes: 90, notes: "A2 setup" },
  { item_type: "show", starts_at: "2027-09-14T22:00:00.000Z", ends_at: "2027-09-15T02:00:00.000Z", duration_minutes: 240, notes: "Gala" },
  { item_type: "load out", starts_at: "2027-09-15T02:00:00.000Z", ends_at: "2027-09-15T03:00:00.000Z", duration_minutes: 60, notes: "Strike" },
];

test("queued AI schedule is reviewed, approved, and saved with every event", async ({ page }) => {
  await expectPageToRender(page, { path: "/shows/new", expectedText: "Add Quote" });
  const job = { id: "schedule-job", status: "queued", result: null };
  await page.route("**/api/shows/parse-quote", (route) => route.fulfill({ status: 202, json: { llm_job: job } }));
  await page.route("**/api/shows/parse-quote/jobs/schedule-job", (route) => route.fulfill({ json: {
    llm_job: { ...job, status: "completed", result: { quote: { title: "Gala", schedule_items: scheduleItems } } },
  } }));
  let saved: Record<string, unknown> | undefined;
  await page.route("**/api/shows", (route) => {
    saved = route.request().postDataJSON();
    return route.fulfill({ json: { show: { id: "show_test" } } });
  });
  await page.getByLabel("Paste a text, email, or show description").fill("Gala September 14, 2027: load in at 2pm for 90 minutes, show 6-10pm, load out at 10pm for 1 hour.");
  await page.getByRole("button", { name: "Parse with LLM" }).click();
  const schedule = page.getByRole("region", { name: "Parsed schedule" });
  await expect(schedule.getByRole("heading", { level: 3 })).toHaveText(["load in", "show", "load out"]);
  await expect(schedule).toContainText("1 hr 30 min");
  await expect(schedule).toContainText("4 hr");
  await expect(schedule).toContainText("2:00:00 PM ET");
  await expect(page.getByRole("button", { name: "Create Quote" })).toBeDisabled();
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.getByRole("region", { name: "Approved schedule" }).getByRole("listitem")).toHaveCount(3);
  await page.getByRole("button", { name: "Create Quote" }).click();
  await expect(page).toHaveURL(/\/shows\/show_test$/);
  expect(saved?.schedule_items).toEqual(scheduleItems.map(({ duration_minutes: _duration, ...item }) => ({
    ...item, id: null, labor_rate_id: null, selected_labor_bonus_ids: [],
  })));
});

test("removing every parsed event does not recreate the legacy event on approval", async ({ page }) => {
  await expectPageToRender(page, { path: "/shows/new", expectedText: "Add Quote" });
  await page.route("**/api/shows/parse-quote", (route) => route.fulfill({ json: { quote: {
    title: "Gala", starts_at: scheduleItems[0].starts_at, ends_at: scheduleItems[0].ends_at,
    schedule_items: [scheduleItems[0]],
  } } }));
  let saved: Record<string, unknown> | undefined;
  await page.route("**/api/shows", (route) => {
    saved = route.request().postDataJSON();
    return route.fulfill({ json: { show: { id: "show_test" } } });
  });
  await page.getByLabel("Paste a text, email, or show description").fill("Gala load in at 2pm");
  await page.getByRole("button", { name: "Parse with LLM" }).click();
  await page.getByRole("button", { name: "Remove parsed load in event" }).click();
  await expect(page.getByText("No scheduled events found.")).toBeVisible();
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await page.getByRole("button", { name: "Create Quote" }).click();
  await expect(page).toHaveURL(/\/shows\/show_test$/);
  expect(saved?.schedule_items).toEqual([]);
});

test("duration-only activities retain their duration in the saved notes", async ({ page }) => {
  await expectPageToRender(page, { path: "/shows/new", expectedText: "Add Quote" });
  await page.route("**/api/shows/parse-quote", (route) => route.fulfill({ json: { quote: {
    title: "Prep", schedule_items: [{ item_type: "prep", starts_at: null, ends_at: null, duration_minutes: 120, notes: "Date TBD" }],
  } } }));
  let saved: Record<string, unknown> | undefined;
  await page.route("**/api/shows", (route) => {
    saved = route.request().postDataJSON();
    return route.fulfill({ json: { show: { id: "show_test" } } });
  });
  await page.getByLabel("Paste a text, email, or show description").fill("Prep for 2 hours, date TBD");
  await page.getByRole("button", { name: "Parse with LLM" }).click();
  await expect(page.getByRole("region", { name: "Parsed schedule" })).toContainText("2 hr");
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await page.getByRole("button", { name: "Create Quote" }).click();
  await expect(page).toHaveURL(/\/shows\/show_test$/);
  expect(saved?.schedule_items).toMatchObject([{ item_type: "prep", starts_at: null, ends_at: null, notes: "Date TBD\nDuration: 2 hr" }]);
});

test("default ends follow labor minimums, fall back to ten hours, and preserve explicit times", async ({ page }) => {
  await expectPageToRender(page, { path: "/shows/new", expectedText: "Add Quote" });
  await page.route("**/api/labor-rates", (route) => route.fulfill({ json: { labor_rates: [
    { id: "a1", name: "A1", possible_minimum_hours: [4, "8"] },
  ] } }));
  await page.reload();
  await page.route("**/api/shows/parse-quote", (route) => route.fulfill({ json: { quote: {
    title: "Gala", schedule_items: [
      { ...scheduleItems[0], ends_at: null, duration_minutes: null },
      { ...scheduleItems[1], end_time_source: "explicit" },
    ],
  } } }));
  let saved: Record<string, unknown> | undefined;
  await page.route("**/api/shows", (route) => {
    saved = route.request().postDataJSON();
    return route.fulfill({ json: { show: { id: "show_test" } } });
  });
  await page.getByLabel("Paste a text, email, or show description").fill("Load in September 14 at 2pm; show 6-10pm");
  await page.getByRole("button", { name: "Parse with LLM" }).click();
  const schedule = page.getByRole("region", { name: "Parsed schedule" });
  await expect(schedule).toContainText("End defaulted to 10 hr");
  await page.getByLabel("Labor rate for load in").selectOption("a1");
  await expect(schedule).toContainText("End defaulted to 8 hr using the labor rate minimum.");
  await page.getByLabel("Labor rate for load in").selectOption("");
  await expect(schedule).toContainText("End defaulted to 10 hr");
  await page.getByLabel("Labor rate for load in").selectOption("a1");
  await page.getByLabel("Labor rate for show").selectOption("a1");
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await page.getByRole("button", { name: "Create Quote" }).click();
  await expect(page).toHaveURL(/\/shows\/show_test$/);
  expect(saved?.schedule_items).toMatchObject([
    { labor_rate_id: "a1", starts_at: scheduleItems[0].starts_at, ends_at: "2027-09-15T02:00:00.000Z" },
    { labor_rate_id: "a1", starts_at: scheduleItems[1].starts_at, ends_at: scheduleItems[1].ends_at },
  ]);
});
