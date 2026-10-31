import { expect, test, type Page } from "@playwright/test";
import { expectPageToRender } from "../test/pageSmoke";

const catalog = {
  items: [
    { id: "speaker", name: "Powered speaker", unit_price_cents: 7500, max_quantity: 2 },
    { id: "mic", name: "Microphone", unit_price_cents: 2500, max_quantity: 4 },
  ],
  day_rate_cents: 50000,
};
const result = { items: [
  { inventory_item_id: "speaker", name: "Powered speaker", quantity: 2, unit_price_cents: 7500, total_cents: 15000 },
  { inventory_item_id: "mic", name: "Microphone", quantity: 1, unit_price_cents: 2500, total_cents: 2500 },
], equipment_total_cents: 17500, day_rate_cents: 50000, total_cents: 67500, low_cents: 60750, high_cents: 74250 };

async function openCalculator(page: Page, data: { items: typeof catalog.items; day_rate_cents: number | null } = catalog) {
  await expectPageToRender(page, { path: "/ballpark-quote", expectedText: "Get a ballpark quote.", authenticated: false });
  await page.route("**/api/ballpark-quote", (route) => route.fulfill({ json: data }));
  await page.reload();
  await expect(page.getByRole("region", { name: "Rental catalog" })).toBeVisible();
}

test("anonymous visitors select rental quantities and get the range for gear plus one day rate", async ({ page }) => {
  await openCalculator(page);
  let request: unknown;
  await page.route("**/api/ballpark-quote", (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    request = route.request().postDataJSON();
    return route.fulfill({ json: { quote: result } });
  });
  await expect(page.getByRole("button", { name: "Get ballpark quote", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Add Powered speaker", exact: true }).click();
  await page.getByLabel("Quantity for Powered speaker").fill("2");
  await page.getByLabel("Search rental gear").fill("micro");
  await page.getByRole("button", { name: "Add Microphone", exact: true }).click();
  await page.getByRole("button", { name: "Get ballpark quote", exact: true }).click();
  await expect(page.getByRole("status", { name: "Ballpark result" })).toContainText("$607.50 – $742.50");
  expect(request).toEqual({ items: [{ inventory_item_id: "speaker", quantity: 2 }, { inventory_item_id: "mic", quantity: 1 }] });
  await expect(page.getByRole("complementary", { name: "Your estimate" })).toContainText("$175.00");
  await page.getByLabel("Quantity for Microphone").fill("2");
  await expect(page.getByRole("status", { name: "Ballpark result" })).toHaveCount(0);
  await page.getByRole("button", { name: "Remove Microphone", exact: true }).click();
  await expect(page.getByRole("complementary", { name: "Your estimate" })).not.toContainText("Microphone");
});

test("invalid quantities block calculation and failed requests can be retried", async ({ page }) => {
  await openCalculator(page);
  let requests = 0;
  await page.route("**/api/ballpark-quote", (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    requests++;
    return requests === 1 ? route.fulfill({ status: 400, json: { error: "invalid_quantity" } })
      : route.fulfill({ json: { quote: result } });
  });
  await page.getByRole("button", { name: "Add Powered speaker", exact: true }).click();
  for (const quantity of ["", "0", "3", "1.5"]) {
    await page.getByLabel("Quantity for Powered speaker").fill(quantity);
    await expect(page.getByRole("button", { name: "Get ballpark quote", exact: true })).toBeDisabled();
  }
  await expect(page.getByRole("alert")).toContainText("whole quantities");
  await page.getByLabel("Quantity for Powered speaker").fill("2");
  await page.getByRole("button", { name: "Get ballpark quote", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Could not calculate");
  await page.getByRole("button", { name: "Get ballpark quote", exact: true }).click();
  await expect(page.getByRole("status", { name: "Ballpark result" })).toBeVisible();
});

test("unconfigured day rate does not produce a misleading zero-labor estimate", async ({ page }) => {
  await openCalculator(page, { ...catalog, day_rate_cents: null });
  await page.getByRole("button", { name: "Add Powered speaker", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("calculator is being set up");
  await expect(page.getByRole("button", { name: "Get ballpark quote", exact: true })).toBeDisabled();
  await expect(page.getByRole("link", { name: "Request a confirmed quote" })).toHaveAttribute("href", "/request-quote");
});

test("empty catalog and mobile layout remain usable", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openCalculator(page, { items: [], day_rate_cents: 0 });
  await expect(page.getByText("No rental gear is listed yet.", { exact: false })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expect(page.getByRole("button", { name: "Get ballpark quote", exact: true })).toBeDisabled();
});

test("catalog load errors can be retried and gear controls fit a phone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await expectPageToRender(page, { path: "/ballpark-quote", expectedText: "Get a ballpark quote.", authenticated: false });
  let failed = true;
  await page.route("**/api/ballpark-quote", (route) => failed
    ? route.fulfill({ status: 500, json: { error: "server_error" } })
    : route.fulfill({ json: catalog }));
  await page.reload();
  await expect(page.getByRole("alert")).toContainText("Could not load the rental catalog.");
  failed = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await page.getByRole("button", { name: "Add Powered speaker", exact: true }).click();
  await expect(page.getByLabel("Quantity for Powered speaker")).toHaveValue("1");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
