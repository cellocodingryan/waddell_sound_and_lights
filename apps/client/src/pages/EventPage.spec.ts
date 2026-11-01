import { expect, test } from "@playwright/test";
import { expectPageToRender } from "../test/pageSmoke";

test("EventPage page renders", async ({ page }) => {
  await expectPageToRender(page, {
    path: "/events/test-event",
    expectedText: "Test Event Production",
  });
});

test("public event media loads without signing in", async ({ page }) => {
  await expectPageToRender(page, { path: "/events/test-event", expectedText: "Test Event Production", authenticated: false });
  const mediaUrl = "/api/event-pages/test-event/media/original-image/content";
  await page.route("**/api/event-pages/test-event", (route) => route.fulfill({ json: { event_page: {
    id: "page_test", slug: "test-event", title: "Test Event Production", services_provided: [],
    media: [{ id: "original-image", mime_type: "image/png", view_url: mediaUrl }],
  } } }));
  await page.route(`**${mediaUrl}`, (route) => route.fulfill({
    contentType: "image/png",
    body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ioAAAAASUVORK5CYII=", "base64"),
  }));
  await page.reload();
  const hero = page.getByRole("img", { name: "Test Event Production event production", exact: true });
  const gallery = page.getByRole("img", { name: "Test Event Production photo 1", exact: true });
  for (const image of [hero, gallery]) {
    await expect(image).toBeVisible();
    await expect(image).toHaveJSProperty("naturalWidth", 1);
    await expect(image).toHaveAttribute("src", mediaUrl);
  }
});
