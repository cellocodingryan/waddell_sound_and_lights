import { expect, test } from "@playwright/test";
import { mockLaborWorkflow, openLaborRates } from "../test/laborWorkflow";

test("create, edit, reload, and delete a labor rate with billing rules and bonuses", async ({ page }) => {
  const api = await mockLaborWorkflow(page, []);
  await openLaborRates(page);
  await expect(page.getByText("No labor rates yet.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Add rate", exact: true }).click();
  await page.getByLabel("Name", { exact: true }).fill("A2 technician");
  await page.getByLabel("Base rate", { exact: true }).fill("62.75");
  await page.getByLabel("Minimum-hour options", { exact: true }).fill("4, 8");
  await page.getByRole("checkbox", { name: /^Pay time before scheduled start/ }).check();
  await page.getByRole("checkbox", { name: /^Charge by full hour/ }).check();
  await page.getByLabel("Minutes to round up", { exact: true }).fill("20");
  await page.getByLabel("OT after hours", { exact: true }).fill("8");
  await page.getByLabel("2x after hours", { exact: true }).fill("12");
  await page.getByRole("button", { name: "Add bonus", exact: true }).click();
  await page.getByLabel("Bonus name", { exact: true }).fill("Travel allowance");
  await page.getByLabel("Amount", { exact: true }).fill("35.50");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Labor rate saved.", { exact: true })).toBeVisible();
  expect(api.writes).toMatchObject([{ method: "POST", path: "/api/labor-rates", body: {
    name: "A2 technician", rate_cents: 6275, possible_minimum_hours: [4, 8],
    pays_before_scheduled_time: true, charges_by_hour: true, hourly_rounding_threshold_minutes: 20,
    overtime_after_hours: 8, double_time_after_hours: 12,
    bonuses: [{ name: "Travel allowance", amount_cents: 3550 }],
  } }]);
  const { id, bonuses: [bonus] } = api.rates[0];

  await openLaborRates(page);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(page.getByLabel("Base rate", { exact: true })).toHaveValue("62.75");
  await expect(page.getByLabel("Minimum-hour options", { exact: true })).toHaveValue("4, 8");
  await expect(page.getByRole("checkbox", { name: /^Pay time before scheduled start/ })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: /^Charge by full hour/ })).toBeChecked();
  await expect(page.getByLabel("Minutes to round up", { exact: true })).toHaveValue("20");
  await expect(page.getByLabel("OT after hours", { exact: true })).toHaveValue("8");
  await expect(page.getByLabel("2x after hours", { exact: true })).toHaveValue("12");
  await expect(page.getByLabel("Bonus name", { exact: true })).toHaveValue("Travel allowance");
  await expect(page.getByLabel("Amount", { exact: true })).toHaveValue("35.50");
  await page.getByLabel("Name", { exact: true }).fill("Lead A2");
  await page.getByLabel("Base rate", { exact: true }).fill("70.25");
  await page.getByLabel("Amount", { exact: true }).fill("40.75");
  await page.getByRole("checkbox", { name: /^Charge by full hour/ }).uncheck();
  await expect(page.getByLabel("Minutes to round up", { exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Labor rate saved.", { exact: true })).toBeVisible();
  expect(api.writes.at(-1)).toMatchObject({ method: "PATCH", path: `/api/labor-rates/${id}`, body: {
    name: "Lead A2", rate_cents: 7025, charges_by_hour: false,
    bonuses: [{ id: bonus.id, name: "Travel allowance", amount_cents: 4075 }],
  } });

  await openLaborRates(page);
  await expect(page.getByText("Lead A2", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(page.getByLabel("Base rate", { exact: true })).toHaveValue("70.25");
  await expect(page.getByLabel("Amount", { exact: true })).toHaveValue("40.75");
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByText("Labor rate deleted.", { exact: true })).toBeVisible();
  expect(api.writes.at(-1)).toEqual({ method: "DELETE", path: `/api/labor-rates/${id}`, body: null });
  await openLaborRates(page);
  await expect(page.getByText("No labor rates yet.", { exact: true })).toBeVisible();
});

for (const existing of [false, true]) {
  test(`failed labor rate ${existing ? "edit" : "creation"} preserves the draft for retry`, async ({ page }) => {
    const api = await mockLaborWorkflow(page, existing ? undefined : []);
    await openLaborRates(page);
    await page.getByRole("button", { name: existing ? "Edit" : "Add rate", exact: true }).click();
    await page.getByLabel("Name", { exact: true }).fill("Revised rate");
    await page.getByLabel("Base rate", { exact: true }).fill("85.25");
    api.failNext = { method: existing ? "PATCH" : "POST", path: existing ? "/api/labor-rates/a1" : "/api/labor-rates", error: "server_error" };
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Could not save labor rate: server_error", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Revised rate");
    await expect(page.getByLabel("Base rate", { exact: true })).toHaveValue("85.25");
    expect(api.rates).toHaveLength(existing ? 1 : 0);
    if (existing) expect(api.rates[0].rate_cents).toBe(5000);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Labor rate saved.", { exact: true })).toBeVisible();
    expect(api.writes).toHaveLength(2);
    expect(api.writes[0]).toEqual(api.writes[1]);
    await openLaborRates(page);
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await expect(page.getByLabel("Base rate", { exact: true })).toHaveValue("85.25");
  });
}

test("failed deletion keeps the labor rate available until a successful retry", async ({ page }) => {
  const api = await mockLaborWorkflow(page);
  await openLaborRates(page);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  api.failNext = { method: "DELETE", path: "/api/labor-rates/a1", error: "server_error" };
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByText("Could not delete labor rate.", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("A1");
  expect(api.rates).toHaveLength(1);
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByText("Labor rate deleted.", { exact: true })).toBeVisible();
  await openLaborRates(page);
  await expect(page.getByText("No labor rates yet.", { exact: true })).toBeVisible();
});

test("discarding an unsaved rate makes no API mutation", async ({ page }) => {
  const api = await mockLaborWorkflow(page, []);
  await openLaborRates(page);
  await page.getByRole("button", { name: "Add rate", exact: true }).click();
  await page.getByLabel("Name", { exact: true }).fill("Temporary rate");
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByText("No labor rates yet.", { exact: true })).toBeVisible();
  expect(api.writes).toEqual([]);
});
