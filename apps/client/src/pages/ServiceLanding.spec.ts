import { test, expect } from "@playwright/test";
const content = {
  id: "landing",
  path: "/services/live-sound",
  kind: "service",
  title: "Live sound and audio engineering",
  description: "Clear sound for your event",
  intro: "Plan coverage around the audience.",
  sections: [
    { heading: "Live operation", body: "An agreed production scope." },
  ],
  media: [],
  faqs: [{ question: "Is operation included?", answer: "See your proposal." }],
  testimonials: [],
  featured_events: [],
  featured_event_ids: [],
  related_paths: ["/packages"],
  is_published: true,
};
test("managed landing page renders content, FAQ and quote links", async ({
  page,
}) => {
  await page.route("**/api/**", (route) =>
    route.fulfill({
      json:
        new URL(route.request().url()).pathname === "/api/site-content/public"
          ? { page: content }
          : { user: null },
    }),
  );
  await page.goto("/services/live-sound");
  await expect(
    page.getByRole("heading", { name: content.title }),
  ).toBeVisible();
  await page.getByText("Is operation included?").click();
  await expect(page.getByText("See your proposal.")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Request a quote", exact: true }),
  ).toBeVisible();
});
for (const mobile of [false, true])
  test(`Services menu groups services and event types (${mobile ? "mobile" : "desktop"})`, async ({
    page,
  }) => {
    if (mobile) await page.setViewportSize({ width: 390, height: 844 });
    await page.route("**/api/**", (route) =>
      route.fulfill({ json: { user: null } }),
    );
    await page.goto("/");
    if (mobile) await page.getByRole("button", { name: "Toggle menu" }).click();
    await page
      .locator("summary:visible")
      .filter({ hasText: "Services" })
      .click();
    await expect(
      page.getByRole("link", { name: "LED video wall rental", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Concerts and festivals", exact: true }),
    ).toHaveAttribute("href", "/event-types/concerts-festivals");
  });
