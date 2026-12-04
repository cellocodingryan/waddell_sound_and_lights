import { expect, test } from "@playwright/test";
import { expectPageToRender } from "../test/pageSmoke";

test("Settings page renders", async ({ page }) => {
  await expectPageToRender(page, {
    path: "/settings",
    expectedText: "Settings",
  });
});

test("editing a labor bonus keeps its definition ID in the save payload", async ({ page }) => {
  await expectPageToRender(page, { path: "/settings", expectedText: "Settings" });
  const rate = { id: "a1", name: "A1", rate_cents: 10000, bonuses: [{ id: "on-time", name: "On time", amount_cents: 2500 }] };
  let saved: unknown;
  await page.route("**/api/labor-rates", (route) => route.fulfill({ json: { labor_rates: [rate] } }));
  await page.route("**/api/labor-rates/a1", (route) => {
    saved = route.request().postDataJSON().bonuses;
    return route.fulfill({ json: { labor_rate: { ...rate, ...route.request().postDataJSON() } } });
  });
  await page.reload();
  await page.getByRole("button", { name: "Labor Rates", exact: true }).click();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Bonus name", { exact: true }).fill("Renamed bonus");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Labor rate saved.", { exact: true })).toBeVisible();
  expect(saved).toEqual([{ id: "on-time", name: "Renamed bonus", amount_cents: 2500 }]);
});

test("ballpark day rate saves in cents and reloads without touching model settings", async ({ page }) => {
  await expectPageToRender(page, { path: "/settings?tab=ballpark", expectedText: "Settings" });
  let cents = 50000;
  let saved: unknown;
  await page.route("**/api/settings", (route) => {
    if (route.request().method() === "PUT") {
      saved = route.request().postDataJSON();
      cents = route.request().postDataJSON().ballpark.day_rate_cents;
    }
    return route.fulfill({ json: { ballpark: { day_rate_cents: cents } } });
  });
  await page.reload();
  const rate = page.getByLabel("Ballpark day rate (USD)");
  await expect(rate).toHaveValue("500.00");
  await rate.fill("725.50");
  await page.getByRole("button", { name: "Save ballpark settings" }).click();
  await expect(page.getByRole("status")).toHaveText("Ballpark day rate saved.");
  expect(saved).toEqual({ ballpark: { day_rate_cents: 72550 } });
  await page.reload();
  await expect(rate).toHaveValue("725.50");
  await expect(page.getByRole("link", { name: "View calculator" })).toHaveAttribute("href", "/ballpark-quote");
});

test("owned quantity edits reject blank drafts and save the entered count including explicit zero", async ({ page }) => {
  await expectPageToRender(page, { path: "/settings", expectedText: "Settings" });
  let item = { id: "console", name: "Yamaha LS9-32", total_quantity: 1, cost_cents: 0, default_rental_price_cents: 0,
    is_rentable: true, is_container: false, barcodes: [], linked_items: [], contents: [] };
  const savedQuantities: number[] = [];
  await page.route("**/api/inventory-items", (route) => route.fulfill({ json: { inventory_items: [item] } }));
  await page.route("**/api/inventory-items/console", (route) => {
    const data = route.request().postDataJSON();
    savedQuantities.push(data.total_quantity);
    item = { ...item, ...data };
    return route.fulfill({ json: { inventory_item: item } });
  });
  await page.reload();
  await page.getByRole("button", { name: "Inventory", exact: true }).click();
  const row = page.getByRole("region", { name: "Inventory item: Yamaha LS9-32", exact: true });
  await row.getByRole("button", { name: "Edit", exact: true }).click();
  const quantity = row.getByLabel("Quantity", { exact: true });
  for (const draft of ["", "-1", "1.5"]) {
    await quantity.fill(draft);
    await row.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText(/Owned quantity must be a whole number/)).toBeVisible();
  }
  expect(savedQuantities).toEqual([]);
  await quantity.fill("3");
  await expect(page.getByText(/Owned quantity must be a whole number/)).toHaveCount(0);
  await row.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Inventory item saved.", { exact: true })).toBeVisible();
  await expect(quantity).toHaveValue("3");
  await quantity.fill("0");
  await row.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Inventory item saved.", { exact: true })).toBeVisible();
  expect(savedQuantities).toEqual([3, 0]);
});
