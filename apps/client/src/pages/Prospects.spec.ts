import { test, expect } from "@playwright/test";
test("owner can save a prospect without triggering outreach", async ({
  page,
}) => {
  let saved = false;
  const calls: string[] = [];
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    calls.push(`${route.request().method()} ${path}`);
    if (path === "/api/auth/me")
      return route.fulfill({
        json: {
          user: { id: "owner", email: "owner@example.com", is_master: true },
        },
      });
    if (
      path === "/api/prospects/contacts" &&
      route.request().method() === "POST"
    ) {
      saved = true;
      return route.fulfill({
        status: 201,
        json: { contact: { id: "contact" } },
      });
    }
    return route.fulfill({
      json: {
        contacts: saved
          ? [
              {
                id: "contact",
                company_name: "Community arts",
                contact_name: "",
                email: "arts@example.com",
                tags: [],
                status: "new",
                follow_up_state: "no recorded communication",
              },
            ]
          : [],
        recent: [],
      },
    });
  });
  await page.goto("/media-marketing/contacts");
  await page.getByRole("button", { name: "New prospect", exact: true }).click();
  await page.getByLabel("company name", { exact: true }).fill("Community arts");
  await page.getByLabel("email", { exact: true }).fill("arts@example.com");
  await page.getByRole("button", { name: "Save contact" }).click();
  await expect(page.getByText("Community arts", { exact: true })).toBeVisible();
  expect(calls.some((call) => /send|campaign/.test(call))).toBe(false);
});
test("members cannot access CRM screen", async ({ page }) => {
  await page.route("**/api/**", (route) =>
    route.fulfill({
      json: {
        user: { id: "member", email: "member@example.com", is_master: false },
      },
    }),
  );
  await page.goto("/media-marketing/contacts");
  await expect(
    page.getByRole("heading", { name: "Administrator access required" }),
  ).toBeVisible();
});
