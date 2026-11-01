import { expect, test } from "@playwright/test";
import { expectPageToRender } from "../test/pageSmoke";

test("MediaMarketing page renders", async ({ page }) => {
  await expectPageToRender(page, {
    path: "/media-marketing",
    expectedText: "Media & Marketing",
  });
});

test("unpublishing a listed event moves it to Unpublished with its draft intact", async ({ page }) => {
  await expectPageToRender(page, { path: "/media-marketing", expectedText: "Media & Marketing" });
  let published = true;
  await page.route("**/api/shows?*", (route) => route.fulfill({ json: { shows: [{
    id: "show_test", title: "Published event", status: "COMPLETE", event_date: "2026-10-01",
    event_page_id: "page_test", event_page_slug: "test-event", event_page_is_published: published,
  }] } }));
  await page.route("**/api/shows/show_test/event-page/unpublish", async (route) => {
    published = false;
    await route.fulfill({ json: { event_page: { id: "page_test", is_published: false, published_at: null } } });
  });
  await page.reload();
  await page.getByRole("button", { name: /^Published/ }).click();
  await expect(page.getByRole("heading", { name: "Published event", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Unpublish", exact: true }).click();
  await expect(page.getByText("No published event pages yet.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /^Unpublished/ }).click();
  await expect(page.getByRole("heading", { name: "Published event", exact: true })).toBeVisible();
  await expect(page.getByText("Draft", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Edit event page", exact: true })).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/media-marketing");
});
