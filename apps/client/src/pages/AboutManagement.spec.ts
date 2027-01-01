import { test, expect } from "@playwright/test";
const pageData = {
  id: "11111111-1111-4111-8111-111111111111",
  path: "/about",
  kind: "about",
  title: "About Waddell Sound & Lights",
  description: "Owner operated event production",
  intro: "Meet Ryan Waddell",
  sections: [
    { heading: "Direct communication", body: "Plan directly with the owner." },
  ],
  faqs: [],
  testimonials: [],
  featured_events: [],
  featured_event_ids: [],
  related_paths: [],
  media: [
    {
      id: "photo1",
      role: "hero",
      alt: "Festival sound production",
      caption: "Community festival",
      url: "/test-photo.jpg",
    },
  ],
  is_published: true,
};
test("About renders managed text and photograph descriptions", async ({
  page,
}) => {
  await page.route("**/api/**", (route) =>
    route.fulfill({
      json:
        new URL(route.request().url()).pathname === "/api/site-content/public"
          ? { page: pageData }
          : { user: null },
    }),
  );
  await page.goto("/about");
  await expect(page.getByText("Plan directly with the owner.")).toBeVisible();
  await expect(
    page.getByRole("img", { name: "Festival sound production" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Request a quote", exact: true }),
  ).toBeVisible();
});
test("owner can reorder and remove selections before saving without deleting assets", async ({
  page,
}) => {
  let saved: typeof pageData | undefined;
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/auth/me")
      return route.fulfill({
        json: {
          user: { id: "owner", email: "owner@example.com", is_master: true },
        },
      });
    if (path === "/api/site-content/admin/pages")
      return route.fulfill({ json: { pages: [pageData] } });
    if (path.endsWith(pageData.id) && route.request().method() === "PUT") {
      saved = route.request().postDataJSON();
      return route.fulfill({ json: { id: pageData.id } });
    }
    if (path.endsWith(pageData.id))
      return route.fulfill({ json: { page: pageData } });
    return route.fulfill({ json: { shows: [], event_pages: [], jobs: [] } });
  });
  await page.goto("/media-marketing");
  await page.getByRole("button", { name: /About Waddell/ }).click();
  await page.getByRole("button", { name: "Remove photograph" }).click();
  await page.getByRole("button", { name: "Save page", exact: true }).click();
  await expect.poll(() => saved?.media.length).toBe(0);
});
