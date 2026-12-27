import { expect, test, type Locator, type Page } from "@playwright/test";
import { expectPageToRender } from "../test/pageSmoke";

test("ShowDetail page renders", async ({ page }) => {
  await expectPageToRender(page, {
    path: "/shows/show_test",
    expectedText: "Test Show",
  });
});

test("scheduled event end defaults to ten hours and follows labor minimums until manually edited", async ({ page }) => {
  await expectPageToRender(page, { path: "/shows/show_test", expectedText: "Test Show" });
  await page.route("**/api/shows/show_test", (route) => route.fulfill({ json: { show: {
    id: "show_test", title: "Test Show", status: "QUOTE", parameters: [], schedule_items: [], labor_entries: [],
    labor_rates: [{ id: "a1", name: "A1", rate_cents: 10000, possible_minimum_hours: [4, "8"], bonuses: [] }],
  } } }));
  await page.reload();
  await page.getByRole("button", { name: /Scheduled Events/ }).click();
  await page.getByRole("button", { name: "Add event", exact: true }).click();
  await page.getByLabel("Start date", { exact: true }).fill("09/14");
  await page.getByLabel("Start time", { exact: true }).fill("08:00");
  await expect(page.getByLabel("End time", { exact: true })).toHaveValue("18:00");
  await page.getByRole("combobox", { name: /^Labor rate/ }).selectOption("a1");
  await expect(page.getByLabel("End time", { exact: true })).toHaveValue("16:00");
  await page.getByLabel("End time", { exact: true }).fill("12:30");
  await page.getByRole("combobox", { name: /^Labor rate/ }).selectOption("");
  await expect(page.getByLabel("End time", { exact: true })).toHaveValue("12:30");
});

test("historical scheduled bonuses stay visible, inherit into actual time, and can be removed independently", async ({ page }) => {
  await expectPageToRender(page, { path: "/shows/show_test", expectedText: "Test Show" });
  const bonus = { id: "on-time", name: "On time", amount_cents: 2500, is_applied: true };
  const schedule = {
    id: "schedule", item_type: "show", starts_at: "2026-11-18T13:00:00Z", ends_at: "2026-11-18T14:00:00Z",
    labor_rate_id: "a1", labor_bonuses: [bonus], notes: null,
  };
  type Actual = { id: string | null; labor_bonuses: typeof bonus[] };
  let entries: Actual[] = [];
  let savedSelections: string[][] = [];
  await page.route("**/api/shows/show_test", (route) => {
    if (route.request().method() === "PATCH") {
      const data = route.request().postDataJSON();
      expect(data.labor_entries[0]).not.toHaveProperty("selected_labor_bonus_ids");
      expect(data.schedule_items[0]).not.toHaveProperty("selected_labor_bonus_ids");
      savedSelections = data.labor_entries.map((entry: Actual) => entry.labor_bonuses.filter((bonus) => bonus.is_applied).map((bonus) => bonus.id));
      entries = data.labor_entries.map((entry: Actual) => ({
        ...entry, id: "actual",
      }));
    }
    return route.fulfill({ json: { show: {
      id: "show_test", title: "Test Show", status: "QUOTE", parameters: [], schedule_items: [schedule], labor_entries: entries,
      // The definition was deleted; stored bonus details must still be usable.
      labor_rates: [{ id: "a1", name: "A1", rate_cents: 10000, charges_by_hour: true, overtime_after_hours: 8, bonuses: [] }],
    } } });
  });
  await page.reload();
  await page.getByRole("button", { name: /Scheduled Events/ }).click();
  const estimate = page.getByText("Estimate bonuses", { exact: true }).locator("..");
  await expect(estimate.getByRole("checkbox", { name: /On time/ })).toBeChecked();
  await expect(page.getByRole("button", { name: /Scheduled Events/ })).toContainText("$125.00");
  await page.getByRole("button", { name: /Actual Work/ }).click();
  await page.getByRole("button", { name: "Add actual time", exact: true }).click();
  const actual = page.getByText("Actual bonuses", { exact: true }).locator("..");
  const checkbox = actual.getByRole("checkbox", { name: /On time/ });
  await expect(checkbox).toBeChecked();
  await expect(page.getByRole("button", { name: /Actual Work/ })).toContainText("$125.00");
  await checkbox.uncheck();
  await expect(estimate.getByRole("checkbox", { name: /On time/ })).toBeChecked();
  await expect(page.getByRole("button", { name: /Actual Work/ })).toContainText("$100.00");
  await page.getByRole("button", { name: "Apply Changes", exact: true }).click();
  await expect(page.getByText("Show saved.", { exact: true })).toBeVisible();
  expect(savedSelections).toEqual([[]]);
  await page.reload();
  await page.getByRole("button", { name: /Actual Work/ }).click();
  await expect(checkbox).not.toBeChecked();
  await checkbox.check();
  await page.getByRole("button", { name: "Apply Changes", exact: true }).click();
  await expect(page.getByText("Show saved.", { exact: true })).toBeVisible();
  expect(savedSelections).toEqual([[bonus.id]]);
});

for (const [scheduled, actual, expected] of [[5, 4, 5], [10, 1, 10], [5, 6, 10], [5, 11, 10]]) {
  test(`minimum-only preview: scheduled ${scheduled}, actual ${actual} bills ${expected} hours`, async ({ page }) => {
    await expectPageToRender(page, { path: "/shows/show_test", expectedText: "Test Show" });
    const at = (hours: number) => new Date(Date.parse("2026-11-18T13:00:00Z") + hours * 36e5).toISOString();
    await page.route("**/api/shows/show_test", (route) => route.fulfill({ json: { show: {
      id: "show_test", title: "Test Show", status: "QUOTE", parameters: [],
      schedule_items: [{ id: "schedule", item_type: "show", starts_at: at(0), ends_at: at(scheduled),
        labor_rate_id: "a1", labor_bonuses: [] }],
      labor_entries: [{ id: "actual", schedule_item_id: "schedule", rate_id: "a1",
        clock_in_at: at(0), clock_out_at: at(actual), labor_bonuses: [] }],
      labor_rates: [{ id: "a1", name: "A1", rate_cents: 10000, possible_minimum_hours: [5, 10],
        flat_minimum_hours: true, overtime_after_hours: 24, bonuses: [] }],
    } } }));
    await page.reload();
    await expect(page.getByRole("button", { name: /Actual Work/ })).toContainText(new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(expected * 100));
    await expect(page.getByRole("button", { name: /Scheduled Events/ })).toContainText(new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(scheduled * 100));
  });
}

test("split actual previews count a scheduled guarantee once", async ({ page }) => {
  await expectPageToRender(page, { path: "/shows/show_test", expectedText: "Test Show" });
  const at = (hours: number) => new Date(Date.parse("2026-11-18T13:00:00Z") + hours * 36e5).toISOString();
  await page.route("**/api/shows/show_test", (route) => route.fulfill({ json: { show: {
    id: "show_test", title: "Test Show", status: "QUOTE", parameters: [],
    schedule_items: [{ id: "schedule", item_type: "show", starts_at: at(0), ends_at: at(10),
      labor_rate_id: "a1", labor_bonuses: [] }],
    labor_entries: [0, 3].map((start) => ({ id: `actual-${start}`, schedule_item_id: "schedule", rate_id: "a1",
      clock_in_at: at(start), clock_out_at: at(start + 3), labor_bonuses: [] })),
    labor_rates: [{ id: "a1", name: "A1", rate_cents: 10000, possible_minimum_hours: [5, 10, 15],
      flat_minimum_hours: true, overtime_after_hours: 24, bonuses: [] }],
  } } }));
  await page.reload();
  await expect(page.getByRole("button", { name: /Actual Work/ })).toContainText("$1,000.00");
});

const inventory = [
  { id: "speaker", name: "Speaker", total_quantity: 8, default_rental_price_cents: 1000, linked_items: [{ inventory_item_id: "cable", quantity: 1 }] },
  { id: "mic", name: "Microphone", total_quantity: 5, default_rental_price_cents: 3000 },
  { id: "stand", name: "Stand", total_quantity: 20, default_rental_price_cents: 500 },
  { id: "cable", name: "Cable", total_quantity: 8, default_rental_price_cents: 0, is_rentable: false },
];
const packages = [
  { id: "pa", package_name: "PA", default_rental_price_cents: 10000, items: [
    { inventory_item_id: "speaker", quantity: 2 },
    { inventory_item_id: "mic", quantity: 1 },
    { inventory_item_id: "stand", quantity: 4 },
  ] },
  { id: "solo", package_name: "Solo mic", default_rental_price_cents: 2000, items: [{ inventory_item_id: "mic", quantity: 1 }] },
];
type EquipmentLine = { package_id: string | null; equipment_id: string | null; quantity: number; price_cents: number | null };

async function equipmentShow(page: Page, initialLines: EquipmentLine[] = [], catalog = inventory) {
  await expectPageToRender(page, { path: "/shows/show_test", expectedText: "Test Show" });
  let lines = initialLines;
  let saved: EquipmentLine[] | undefined;
  await page.route("**/api/shows/show_test", (route) => {
    if (route.request().method() === "PATCH") {
      lines = route.request().postDataJSON().show_equipment_items;
      saved = lines;
    }
    return route.fulfill({ json: { show: {
      id: "show_test", title: "Test Show", status: "QUOTE", parameters: [], schedule_items: [], labor_entries: [],
      inventory_items: catalog, packages,
      show_equipment_items: lines.map((line, index) => ({ ...line, id: `line_${index}` })),
    } } });
  });
  await page.reload();
  await page.getByRole("button", { name: /Equipment & Packages/ }).click();
  return () => saved;
}

async function expectValues(fields: Locator, values: string[]) {
  await expect(fields).toHaveCount(values.length);
  for (const [index, value] of values.entries()) {
    await expect(fields.nth(index)).toHaveValue(value);
  }
}

test("removing a package item creates individual equipment with scaled quantities and survives saving", async ({ page }) => {
  const originalLines: EquipmentLine[] = [
    { package_id: "pa", equipment_id: null, quantity: 1, price_cents: 12500 },
    { package_id: null, equipment_id: "mic", quantity: 1, price_cents: 2500 },
  ];
  const savedLines = await equipmentShow(page, originalLines);
  await page.getByRole("button", { name: "Add package", exact: true }).click();
  await page.getByLabel("Quantity", { exact: true }).last().fill("3");
  const contents = page.getByRole("region", { name: "Package contents: PA", exact: true }).last();
  await expect(contents.getByRole("listitem").filter({ hasText: "Speaker" })).toContainText("× 6");
  await expect(contents.getByRole("listitem").filter({ hasText: "Stand" })).toContainText("× 12");
  await contents.getByRole("button", { name: "Remove Microphone from package", exact: true }).click();

  await expect(page.getByRole("region", { name: "Package contents: PA", exact: true })).toHaveCount(1);
  await expectValues(page.getByRole("combobox", { name: "Type", exact: true }), ["package", "equipment", "equipment", "equipment"]);
  await expectValues(page.getByRole("combobox", { name: "Item", exact: true }), ["pa", "mic", "speaker", "stand"]);
  await expectValues(page.getByLabel("Quantity", { exact: true }), ["1", "1", "6", "12"]);
  const packing = page.getByRole("region", { name: "Show packing list" });
  await expect(packing.getByRole("row", { name: /^Microphone / }).getByRole("cell").nth(1)).toHaveText("2");
  await expect(packing.getByRole("row", { name: /^Cable / }).getByRole("cell").nth(1)).toHaveText("8");
  await expect(page.getByRole("button", { name: /Equipment & Packages/ })).toContainText("Equipment $270.00");

  await page.getByRole("button", { name: "Apply Changes", exact: true }).click();
  await expect(page.getByText("Show saved.", { exact: true })).toBeVisible();
  expect(savedLines()).toEqual([
    ...originalLines,
    { package_id: null, equipment_id: "speaker", quantity: 6, price_cents: null },
    { package_id: null, equipment_id: "stand", quantity: 12, price_cents: null },
  ]);
  await page.reload();
  await page.getByRole("button", { name: /Equipment & Packages/ }).click();
  await expectValues(page.getByRole("combobox", { name: "Item", exact: true }), ["pa", "mic", "speaker", "stand"]);
  await expectValues(page.getByLabel("Quantity", { exact: true }), ["1", "1", "6", "12"]);
});

test("removing the only item in a saved package removes the package from the show", async ({ page }) => {
  const savedLines = await equipmentShow(page, [
    { package_id: "solo", equipment_id: null, quantity: 2, price_cents: null },
  ]);
  await page.getByRole("button", { name: "Remove Microphone from package", exact: true }).click();
  await expect(page.getByText("No equipment or packages added yet.", { exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Show packing list" }).getByRole("row")).toHaveCount(0);
  await page.getByRole("button", { name: "Apply Changes", exact: true }).click();
  await expect(page.getByText("Show saved.", { exact: true })).toBeVisible();
  expect(savedLines()).toEqual([]);
});

test("package items cannot be removed while the package quantity is invalid", async ({ page }) => {
  await equipmentShow(page);
  await page.getByRole("button", { name: "Add package", exact: true }).click();
  const quantity = page.getByLabel("Quantity", { exact: true });
  const remove = page.getByRole("button", { name: "Remove Microphone from package", exact: true });
  const decrease = page.getByRole("button", { name: "Decrease Speaker quantity in package", exact: true });
  for (const value of ["", "0", "-1", "1.5", "2147483647"]) {
    await quantity.fill(value);
    await expect(remove).toBeDisabled();
    await expect(decrease).toBeDisabled();
  }
  await quantity.fill("2");
  await expect(remove).toBeEnabled();
  await expect(decrease).toBeEnabled();
});

test("decreasing a package item adjusts only its show quantity and preserves the other lines", async ({ page }) => {
  const originalLines: EquipmentLine[] = [
    { package_id: "solo", equipment_id: null, quantity: 1, price_cents: 1700 },
    { package_id: null, equipment_id: "speaker", quantity: 1, price_cents: 500 },
    { package_id: "pa", equipment_id: null, quantity: 3, price_cents: 2500 },
  ];
  const savedLines = await equipmentShow(page, originalLines);
  const contents = page.getByRole("region", { name: "Package contents: PA", exact: true });
  await expect(contents.getByRole("listitem").filter({ hasText: "Speaker" })).toContainText("× 6");
  await contents.getByRole("button", { name: "Decrease Speaker quantity in package", exact: true }).click();
  await expect(contents).toHaveCount(0);
  await expectValues(page.getByLabel("Quantity", { exact: true }), ["1", "1", "5", "3", "12"]);
  const packing = page.getByRole("region", { name: "Show packing list" });
  await expect(packing.getByRole("row", { name: /^Speaker / }).getByRole("cell").nth(1)).toHaveText("6");
  await expect(packing.getByRole("row", { name: /^Cable / }).getByRole("cell").nth(1)).toHaveText("6");
  // The converted equipment can be set directly to the count being brought.
  await page.getByLabel("Quantity", { exact: true }).nth(2).fill("2");
  await page.getByRole("button", { name: "Apply Changes", exact: true }).click();
  await expect(page.getByText("Show saved.", { exact: true })).toBeVisible();
  expect(savedLines()).toEqual([
    ...originalLines.slice(0, 2),
    { package_id: null, equipment_id: "speaker", quantity: 2, price_cents: null },
    { package_id: null, equipment_id: "mic", quantity: 3, price_cents: null },
    { package_id: null, equipment_id: "stand", quantity: 12, price_cents: null },
  ]);
  await page.reload();
  await page.getByRole("button", { name: /Equipment & Packages/ }).click();
  await expectValues(page.getByLabel("Quantity", { exact: true }), ["1", "1", "2", "3", "12"]);
  await page.getByRole("button", { name: "Add package", exact: true }).click();
  await expect(page.getByRole("region", { name: "Package contents: PA", exact: true }).getByRole("listitem").filter({ hasText: "Speaker" })).toContainText("× 2");
});

test("decreasing a package's last unit removes its equipment instead of saving a zero quantity", async ({ page }) => {
  const savedLines = await equipmentShow(page, [
    { package_id: "solo", equipment_id: null, quantity: 1, price_cents: null },
  ]);
  await page.getByRole("button", { name: "Decrease Microphone quantity in package", exact: true }).click();
  await expect(page.getByText("No equipment or packages added yet.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Apply Changes", exact: true }).click();
  await expect(page.getByText("Show saved.", { exact: true })).toBeVisible();
  expect(savedLines()).toEqual([]);
});

test("overlapping packages and manual equipment cannot add more than owned stock to a show", async ({ page }) => {
  const fullStock: Record<string, number> = { speaker: 2, mic: 1, stand: 4, cable: 2 };
  const savedLines = await equipmentShow(page, [], inventory.map((item) => ({ ...item, total_quantity: fullStock[item.id] })));
  await page.getByRole("button", { name: "Add package", exact: true }).click();
  const packageContents = page.getByRole("region", { name: "Package contents: PA", exact: true });
  await expect(packageContents.getByRole("listitem")).toHaveCount(3);
  await page.getByRole("button", { name: "Add package", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Microphone: 2 required, but only 1 owned.");
  await expect(page.getByRole("button", { name: "Remove equipment line", exact: true })).toHaveCount(1);
  await page.getByRole("button", { name: "Add equipment", exact: true }).click();
  await expect(page.getByRole("button", { name: "Remove equipment line", exact: true })).toHaveCount(1);

  await page.getByLabel("Quantity", { exact: true }).fill("2");
  await expect(page.getByRole("alert")).toContainText("Speaker: 4 required, but only 2 owned.");
  await expect(page.getByRole("alert")).toContainText("Cable: 4 required, but only 2 owned.");
  await expect(page.getByRole("button", { name: "Apply Changes", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Save Show", exact: true })).toBeDisabled();
  await page.getByLabel("Quantity", { exact: true }).fill("1");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await packageContents.getByRole("button", { name: "Remove Microphone from package", exact: true }).click();
  // The mic-only package can use the stock just released.
  await page.getByRole("button", { name: "Add package", exact: true }).click();
  await expect(page.getByRole("region", { name: "Package contents: Solo mic", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Apply Changes", exact: true }).click();
  await expect(page.getByText("Show saved.", { exact: true })).toBeVisible();
  expect(savedLines()).toEqual([
    { equipment_id: "speaker", package_id: null, quantity: 2, price_cents: null },
    { equipment_id: "stand", package_id: null, quantity: 4, price_cents: null },
    { equipment_id: null, package_id: "solo", quantity: 1, price_cents: null },
  ]);
});

test("show save displays a stock conflict if inventory changed on the server", async ({ page }) => {
  await equipmentShow(page);
  await page.getByRole("button", { name: "Add package", exact: true }).click();
  await page.route("**/api/shows/show_test", (route) => route.fulfill({ status: 409, json: {
    error: "show_quantity_exceeds_stock", stock_conflicts: [{ inventory_item_id: "speaker", name: "Speaker", total_quantity: 1, requested_quantity: 2 }],
  } }));
  await page.getByRole("button", { name: "Apply Changes", exact: true }).click();
  await expect(page.getByText("Speaker: 2 required, but only 1 owned.", { exact: true })).toBeVisible();
});

 test("unrecoverable legacy bonus details show a warning without a zero-priced placeholder", async ({ page }) => {
  await expectPageToRender(page, { path: "/shows/show_test", expectedText: "Test Show" });
  await page.route("**/api/shows/show_test", route => route.fulfill({ json: { show: {
    id: "show_test", title: "Test Show", status: "QUOTE", parameters: [], labor_rates: [],
    schedule_items: [{ id: "old", item_type: "show", starts_at: "2026-11-18T13:00:00Z", ends_at: "2026-11-18T14:00:00Z",
      labor_bonuses: [{ id: "missing", name: null, amount_cents: null, is_applied: true }] }], labor_entries: [],
  } } }));
  await page.reload();
  await page.getByRole("button", { name: /Scheduled Events/ }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Historical bonus details" })).toContainText("Totals exclude these amounts");
  await expect(page.getByText("Amount unknown", { exact: true })).toBeVisible();
  await expect(page.getByText("Unavailable bonus", { exact: true })).toHaveCount(0);
});
