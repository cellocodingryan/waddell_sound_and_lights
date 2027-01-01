import { test, expect } from "@playwright/test";
const settings = {
  enabled: false,
  daily_limit: 20,
  cooldown_days: 14,
  mailing_address: "",
  timezone: "America/New_York",
  start_hour: 9,
  end_hour: 17,
  weekdays: [1, 2, 3, 4, 5],
};
test("owner creates a draft campaign without enrolling or sending", async ({
  page,
}) => {
  let created = false;
  const calls: string[] = [];
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    calls.push(route.request().method() + " " + path);
    if (path === "/api/auth/me")
      return route.fulfill({
        json: {
          user: { id: "owner", email: "owner@example.com", is_master: true },
        },
      });
    if (path.endsWith("/campaigns") && route.request().method() === "POST") {
      created = true;
      return route.fulfill({
        status: 201,
        json: { campaign: { id: "campaign" } },
      });
    }
    if (path.endsWith("/campaigns"))
      return route.fulfill({
        json: {
          campaigns: created
            ? [
                {
                  id: "campaign",
                  name: "Community venues",
                  kind: "cold",
                  status: "draft",
                  starts_at: new Date().toISOString(),
                  enrolled: "0",
                  responses: "0",
                  unsubscribed: "0",
                  inquiries: "0",
                  associated_quotes: "0",
                  associated_bookings: "0",
                },
              ]
            : [],
          counts: [],
        },
      });
    if (path.endsWith("/settings"))
      return route.fulfill({ json: { settings } });
    return route.fulfill({
      json: { templates: [], suppressions: [], audit: [], contacts: [] },
    });
  });
  await page.goto("/media-marketing/campaigns");
  await page
    .getByText("Create campaign and reusable templates", { exact: true })
    .click();
  await page
    .getByLabel("Campaign name", { exact: true })
    .fill("Community venues");
  await page.getByRole("button", { name: "Create draft campaign" }).click();
  await expect(
    page.getByRole("heading", { name: "Community venues", exact: true }),
  ).toBeVisible();
  expect(calls.some((call) => /enroll|approve|send/.test(call))).toBe(false);
});
test("unsubscribe confirmation needs no login and points to the POST mechanism", async ({
  page,
}) => {
  await page.route("**/api/**", (route) =>
    route.fulfill({ json: { user: null } }),
  );
  const token = "a".repeat(64);
  await page.goto("/unsubscribe/" + token);
  await expect(
    page.getByRole("heading", { name: "Unsubscribe from marketing outreach" }),
  ).toBeVisible();
  await expect(page.locator("form")).toHaveAttribute(
    "action",
    "/api/outreach/unsubscribe/" + token,
  );
  await expect(page.locator("form")).toHaveAttribute("method", "post");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    "noindex, nofollow",
  );
});
test("regular member cannot access campaigns", async ({ page }) => {
  await page.route("**/api/**", (route) =>
    route.fulfill({
      json: {
        user: { id: "member", email: "member@example.com", is_master: false },
      },
    }),
  );
  await page.goto("/media-marketing/campaigns");
  await expect(
    page.getByRole("heading", { name: "Administrator access required" }),
  ).toBeVisible();
});
