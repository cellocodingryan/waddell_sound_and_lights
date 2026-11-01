import { expect, test } from "@playwright/test";
import { expectPageToRender } from "../test/pageSmoke";

test("Pastwork page renders", async ({ page }) => {
  await expectPageToRender(page, {
    path: "/pastwork",
    expectedText: "Past work",
  });
});

for (const authenticated of [false, true]) {
  test(`published marketing events appear in Past Work for ${authenticated ? "signed-in users" : "visitors"} regardless of importance`, async ({ page }) => {
    await expectPageToRender(page, {
      path: "/pastwork",
      expectedText: "Past work",
      authenticated,
    });
    const events = [
      { slug: "setup-event", title: "Published setup event", show_importance: "setup_support" },
      { slug: "a2-event", title: "Published A2 event", show_importance: "a2" },
      { slug: "support-event", title: "Published support event", show_importance: "support_role" },
      { slug: "legacy-event", title: "Published legacy event", show_importance: "unimportant_stagehand" },
      { slug: "unranked-event", title: "Published unranked event" },
      { slug: "a1-event", title: "Published A1 event", show_importance: "a1" },
    ];
    await page.route("**/api/event-pages", (route) => route.fulfill({ json: {
      event_pages: events.map((event) => ({
        ...event,
        id: event.slug,
        event_type: "Concert",
        city: "Frederick",
        services_provided: ["Sound"],
        media_upload_ids: [],
        published_at: "2026-10-01T12:00:00Z",
      })),
    } }));
    await page.reload();

    for (const event of events) {
      await expect(page.getByRole("link", { name: `Open event page for ${event.title}`, exact: true }))
        .toHaveAttribute("href", `/events/${event.slug}`);
    }
    await expect(page.getByRole("link", { name: /^Open event page for/ })).toHaveCount(events.length);
    await expect(page.getByRole("link", { name: /^Open event page for/ }).first())
      .toHaveAccessibleName("Open event page for Published A1 event");

    await page.getByRole("link", { name: "Open event page for Published setup event", exact: true }).click();
    await expect(page).toHaveURL(/\/events\/setup-event$/);
  });
}
