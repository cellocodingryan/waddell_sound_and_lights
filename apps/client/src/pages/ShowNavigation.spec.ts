import { expect, test, type Page } from "@playwright/test";
import { expectPageToRender } from "../test/pageSmoke";

async function setup(page: Page) {
  await expectPageToRender(page, { path: "/quotes", expectedText: "Quotes" });
  const shows = ["First", "Second", "Third"].map((title, index) => ({
    id: `show_${index}`, title, status: "QUOTE", parameters: [], schedule_items: [], labor_entries: [],
  }));
  await page.route("**/api/shows?view=quotes", (route) => route.fulfill({
    json: { shows },
  }));
  await page.route(/\/api\/shows\/show_\d$/, (route) => route.fulfill({
    json: { show: shows.find((show) => route.request().url().endsWith(show.id)) },
  }));
  await page.reload();
  await expect(page.getByText("Second", { exact: true })).toBeVisible();
}

test("previous and next follow the originating list, keep its return link, and stop at the ends", async ({ page }) => {
  await setup(page);
  await page.getByText("Second", { exact: true }).click();
  await expect(page.getByRole("heading", { name: "Second", exact: true })).toBeVisible();
  await expect(page.getByText("2 of 3", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Previous show", exact: true }).click();
  await expect(page.getByRole("heading", { name: "First", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Previous show", exact: true })).toBeDisabled();
  await page.getByRole("link", { name: "Next show", exact: true }).click();
  await page.getByRole("link", { name: "Next show", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Third", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Next show", exact: true })).toBeDisabled();
  await expect(page.getByRole("link", { name: "Shows", exact: true }).last()).toHaveAttribute("href", "/quotes");
  await page.reload();
  await expect(page.getByText("3 of 3", { exact: true })).toBeVisible();
});

test("navigation confirms unsaved changes and clears show-specific drafts after leaving", async ({ page }) => {
  await setup(page);
  await page.getByText("Second", { exact: true }).click();
  await page.getByLabel("Title", { exact: true }).fill("Unsaved title");
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByRole("link", { name: "Next show", exact: true }).click();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Unsaved title");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("link", { name: "Next show", exact: true }).click();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Third");
});

test("failed navigation lookup leaves the show usable", async ({ page }) => {
  await setup(page);
  await page.route("**/api/shows?view=quotes", (route) => route.fulfill({ status: 503, json: {} }));
  await page.getByText("Second", { exact: true }).click();
  await expect(page.getByRole("heading", { name: "Second", exact: true })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Show navigation is unavailable" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Next show", exact: true })).toBeDisabled();
});
