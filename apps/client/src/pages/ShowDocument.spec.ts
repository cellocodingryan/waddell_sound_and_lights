import { expect, test } from "@playwright/test";
import { documentFixture, expectPageToRender } from "../test/pageSmoke";

test("ShowDocument page renders", async ({ page }) => {
  await expectPageToRender(page, {
    path: "/shows/show_test/document",
    expectedText: "Print / Save PDF",
  });
});

for (const type of ["quote", "contract", "invoice"] as const) {
  test(`${type} lists package contents and switches price views for preview, print, and sending`, async ({ page }) => {
    await expectPageToRender(page, { path: `/shows/show_test/document?type=${type}`, expectedText: "Print / Save PDF" });
    const fixture = {
      ...documentFixture, type, title: type.charAt(0).toUpperCase() + type.slice(1),
      recipients: [{ id: "client_test", name: "Test Client", email: "client@example.com" }],
      lines: [{
        kind: "equipment", description: "PA", quantity: 2, unit_price_cents: 10000, total_cents: 20000,
        package_items: [
          { name: "Speaker", quantity: 4, unit_price_cents: 5000, total_cents: 20000 },
          { name: "Microphone", quantity: 2, unit_price_cents: 2000, total_cents: 4000 },
        ],
      }],
      totals: { ...documentFixture.totals, calculated_subtotal_cents: 20000, subtotal_cents: 20000, total_cents: 20000 },
    };
    await page.route("**/api/shows/show_test/document?*", (route) => route.fulfill({ json: { document: fixture } }));
    let sent: Record<string, unknown> = {};
    await page.route("**/api/shows/show_test/document/send", (route) => {
      sent = route.request().postDataJSON();
      return route.fulfill({ json: { to: "client@example.com" } });
    });
    await page.reload();
    const paperwork = page.locator(".document-page:not(.document-measure)");
    const contents = paperwork.getByRole("list", { name: "Contents of PA", exact: true });
    await expect(contents.getByRole("listitem")).toHaveText(["4 × Speaker", "2 × Microphone"]);
    const pricing = page.getByRole("combobox", { name: "Package pricing", exact: true });
    await expect(pricing).toHaveValue("package");
    const packageRow = paperwork.getByRole("row").filter({ has: page.getByRole("cell", { name: /^PA(?:\s|$)/ }) });
    await expect(packageRow.getByRole("cell").nth(2)).toHaveText("$100.00");
    await expect(packageRow.getByRole("cell").nth(3)).toHaveText("$200.00");
    await expect(paperwork.getByRole("row", { name: /Package discount/ })).toHaveCount(0);

    await pricing.selectOption("items");
    const speakers = paperwork.getByRole("row", { name: /^4 Speaker(?:\s|$)/ });
    await expect(speakers.getByRole("cell").nth(2)).toHaveText("$50.00");
    await expect(speakers.getByRole("cell").nth(3)).toHaveText("$200.00");
    await expect(paperwork.getByRole("row", { name: /^2 Microphone / }).getByRole("cell").nth(3)).toHaveText("$40.00");
    await expect(paperwork.getByRole("row", { name: /Package discount/ })).toContainText("-$40.00");
    await expect(packageRow.getByRole("cell").nth(3)).toBeEmpty();
    await page.getByRole("button", { name: "Send to Test Client", exact: true }).click();
    await expect(page.getByText("Sent to Test Client.", { exact: true })).toBeVisible();
    expect(sent).toMatchObject({ type, recipient_id: "client_test", show_line_costs: true, package_pricing: "items" });
    await page.emulateMedia({ media: "print" });
    await expect(speakers).toBeVisible();
    await expect(paperwork.getByRole("row", { name: /Package discount/ })).toBeVisible();
    await page.emulateMedia({ media: "screen" });

    await page.getByRole("checkbox", { name: "Line costs", exact: true }).uncheck();
    await expect(speakers.getByRole("cell")).toHaveCount(2);
    await expect(speakers).toContainText("Speaker");
    await page.getByRole("checkbox", { name: "Line costs", exact: true }).check();
    await pricing.selectOption("package");
    await expect(contents.getByRole("listitem")).toHaveText(["4 × Speaker", "2 × Microphone"]);
    await expect(packageRow.getByRole("cell").nth(3)).toHaveText("$200.00");
  });
}
