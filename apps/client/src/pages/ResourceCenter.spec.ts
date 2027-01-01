import { test, expect } from "@playwright/test";
test("resource center lists published guides with quote and service links", async ({
  page,
}) => {
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill({
      json:
        path === "/api/site-content/public/pages"
          ? {
              pages: [
                {
                  id: "guide",
                  kind: "article",
                  path: "/learn/event-sound-production-cost",
                  title: "How much does event sound cost?",
                  description: "Compare the complete scope.",
                },
              ],
            }
          : { user: null },
    });
  });
  await page.goto("/learn");
  await expect(
    page.getByRole("heading", { name: "Event production resource center" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "How much does event sound cost?" }),
  ).toHaveAttribute("href", "/learn/event-sound-production-cost");
  await expect(
    page.getByRole("button", { name: "Generate an article draft" }),
  ).toHaveCount(0);
});
test("owner can create a saved AI draft and see it in management", async ({
  page,
}) => {
  let generated = false;
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/auth/me")
      return route.fulfill({
        json: {
          user: { id: "owner", email: "owner@example.com", is_master: true },
        },
      });
    if (path.endsWith("/articles/generate")) {
      generated = true;
      return route.fulfill({ status: 202, json: { id: "draft" } });
    }
    if (path === "/api/site-content/admin/pages")
      return route.fulfill({
        json: {
          pages: generated
            ? [
                {
                  id: "draft",
                  kind: "article",
                  path: "/learn/draft",
                  title: "My saved article",
                  is_published: false,
                },
              ]
            : [],
        },
      });
    return route.fulfill({
      json: { pages: [], event_pages: [], shows: [], jobs: [] },
    });
  });
  await page.goto("/learn");
  await page
    .getByLabel("Article brief")
    .fill("Help clients plan sound for an outdoor event");
  await page.getByRole("button", { name: "Generate an article draft" }).click();
  await expect(
    page.getByRole("button", { name: "My saved article · Draft" }),
  ).toBeVisible();
});
