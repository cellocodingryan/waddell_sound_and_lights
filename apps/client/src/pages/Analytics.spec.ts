import { expect, test, type Page } from "@playwright/test";
import { expectPageToRender } from "../test/pageSmoke";

function fixture() {
  return {
    year: "2026", years: [2026, 2025], today: "2026-06-15",
    totals: {
      revenue_cents: 140000, show_count: 2, collected_cents: 90000, outstanding_cents: 60000,
      reimbursement_cents: 10000, expense_cents: 25000, overhead_cents: 20000, remaining_cents: 105000,
      upcoming_cents: 70000, quote_cents: 90000, average_show_cents: 70000, repeat_client_count: 1,
      top_client_share: 100, unassigned_show_count: 0, shows_without_expenses: 1, undated_show_count: 1,
    },
    clients: [{ id: "client-a", name: "Acme Events", show_count: 2, revenue_cents: 140000, collected_cents: 90000, outstanding_cents: 60000, expense_cents: 25000, remaining_cents: 125000, upcoming_cents: 70000, quote_cents: 90000 }],
    shows: [
      { id: "show-one", title: "Spring Concert", date: "2026-03-01", stage: "performed", client_id: "client-a", client_name: "Acme Events", revenue_cents: 100000, reimbursement_cents: 10000, billed_cents: 110000, collected_cents: 50000, outstanding_cents: 60000, expense_cents: 25000, remaining_cents: 85000, expenses: [{ name: "Crew", amount_cents: 15000, is_reimbursable: false }, { name: "Travel", amount_cents: 10000, is_reimbursable: true }] },
      { id: "show-two", title: "Summer Show", date: "2026-08-01", stage: "upcoming", client_id: "client-a", client_name: "Acme Events", revenue_cents: 70000, reimbursement_cents: 0, billed_cents: 70000, collected_cents: 0, outstanding_cents: 70000, expense_cents: 0, remaining_cents: 70000, expenses: [] },
    ],
    monthly: [{ month: "2026-03", revenue_cents: 100000 }, { month: "2026-06", revenue_cents: 40000 }],
    overhead: [{ id: "11111111-1111-4111-8111-111111111111", name: "Storage", category: "storage", amount_cents: 20000, incurred_on: "2026-03-05" }],
  };
}

async function mockAuth(page: Page, authenticated = true) {
  await page.route("**/api/**", (route) => {
    if (new URL(route.request().url()).pathname === "/api/auth/me") return route.fulfill({ json: { user: authenticated ? { id: "admin", email: "admin@example.test" } : null }, status: authenticated ? 200 : 401 });
    return route.fulfill({ json: { ok: true } });
  });
}

test("business analytics shows client revenue, expense details and client drill-down", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await mockAuth(page);
  await page.route("**/api/analytics/business?*", (route) => route.fulfill({ json: fixture() }));
  await page.goto("/analytics");
  await expect(page.getByRole("heading", { name: "Revenue & growth" })).toBeVisible();
  const totals = page.getByRole("region", { name: "Business totals" });
  await expect(totals.getByText("$1,400.00", { exact: true })).toBeVisible();
  await expect(totals.getByText("$1,050.00", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Spring Concert" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Summer Show" })).toHaveCount(0);
  await page.locator("summary").filter({ hasText: "2 costs" }).click();
  await expect(page.getByText("Crew: $150.00", { exact: true })).toBeVisible();
  await expect(page.getByText("Travel: $100.00 (reimbursable)", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Acme Events" }).click();
  await expect(page.getByRole("combobox", { name: "Client", exact: true })).toHaveValue("client-a");
  await expect(page.getByRole("link", { name: "Summer Show" })).toBeVisible();
  await page.getByLabel("Show status").selectOption("upcoming");
  await expect(page.getByRole("link", { name: "Spring Concert" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Summer Show" })).toHaveAttribute("href", "/shows/show-two");
  expect(errors).toEqual([]);
  await page.screenshot({ path: "/tmp/business-analytics-desktop.png", fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("heading", { name: "Revenue & growth" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: "/tmp/business-analytics-mobile.png", fullPage: true });
});

test("period changes request new data and empty periods show an empty state", async ({ page }) => {
  await mockAuth(page);
  await page.route("**/api/analytics/business?*", (route) => {
    const data = fixture();
    if (new URL(route.request().url()).searchParams.get("year") === "2025") {
      data.clients = []; data.shows = []; data.monthly = []; data.overhead = [];
      for (const key of Object.keys(data.totals) as Array<keyof typeof data.totals>) data.totals[key] = 0;
    }
    return route.fulfill({ json: data });
  });
  await page.goto("/analytics");
  await expect(page.getByRole("link", { name: "Spring Concert" })).toBeVisible();
  await page.getByLabel("Reporting period").selectOption("2025");
  await expect(page.getByText("No dated shows in this period.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Spring Concert" })).toHaveCount(0);
  await page.getByLabel("Reporting period").selectOption("all");
  await expect(page.getByRole("link", { name: "Spring Concert" })).toBeVisible();
});

test("overhead saves exact cents and refreshes totals, with confirmed removal", async ({ page }) => {
  await mockAuth(page);
  const data = fixture();
  await page.route("**/api/analytics/business?*", (route) => route.fulfill({ json: data }));
  await page.route("**/api/analytics/overhead", async (route) => {
    expect(route.request().postDataJSON()).toEqual({ name: "Insurance", category: "insurance", amount_cents: 12345, incurred_on: "2026-04-02" });
    data.overhead.push({ id: "22222222-2222-4222-8222-222222222222", name: "Insurance", category: "insurance", amount_cents: 12345, incurred_on: "2026-04-02" });
    data.totals.overhead_cents += 12345; data.totals.remaining_cents -= 12345;
    return route.fulfill({ status: 201, json: { expense: data.overhead.at(-1) } });
  });
  await page.route("**/api/analytics/overhead/*", (route) => {
    expect(route.request().method()).toBe("DELETE");
    data.overhead.pop(); data.totals.overhead_cents -= 12345; data.totals.remaining_cents += 12345;
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto("/analytics");
  await page.getByLabel("Expense name").fill("Insurance");
  await page.getByRole("combobox", { name: "Category", exact: true }).selectOption("insurance");
  await page.getByLabel("Amount ($)", { exact: true }).fill("123.45");
  await page.getByLabel("Date incurred").fill("2026-04-02");
  await page.getByRole("button", { name: "Add expense", exact: true }).click();
  await expect(page.getByText("Overhead expense saved.", { exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Business totals" }).getByText("$323.45", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Remove Insurance", exact: true }).click();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("button", { name: "Remove Insurance", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Remove Insurance", exact: true }).click();
  await page.getByRole("button", { name: "Confirm removal", exact: true }).click();
  await expect(page.getByText("Overhead expense removed.", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove Insurance", exact: true })).toHaveCount(0);
});

test("failed loads show a retry without displaying misleading zero totals", async ({ page }) => {
  await mockAuth(page);
  let failed = true;
  await page.route("**/api/analytics/business?*", (route) => failed ? route.fulfill({ status: 500, json: { error: "server_error" } }) : route.fulfill({ json: fixture() }));
  await page.goto("/analytics");
  await expect(page.getByRole("alert")).toContainText("Unable to load business analytics");
  await expect(page.getByRole("region", { name: "Business totals" })).toHaveCount(0);
  failed = false;
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(page.getByRole("region", { name: "Business totals" })).toBeVisible();
});

test("unauthenticated users are redirected before requesting business data", async ({ page }) => {
  await mockAuth(page, false);
  const businessRequests: string[] = [];
  page.on("request", (request) => { if (request.url().includes("/api/analytics/business")) businessRequests.push(request.url()); });
  await page.goto("/analytics");
  await expect(page).toHaveURL(/\/login$/);
  expect(businessRequests).toEqual([]);
});

test("existing site activity remains accessible from the analytics navigation", async ({ page }) => {
  await expectPageToRender(page, {
    path: "/analytics?view=site",
    expectedText: "Site activity",
  });
  await expect(page.getByRole("heading", { name: "Site activity", exact: true })).toBeVisible();
  await expect(page.getByText("Traffic by day", { exact: true })).toBeVisible();
  await page.route("**/api/analytics/business?*", (route) => route.fulfill({ json: fixture() }));
  await page.getByRole("button", { name: "Business", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Revenue & growth" })).toBeVisible();
});
