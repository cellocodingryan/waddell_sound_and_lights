import { test, expect } from "@playwright/test";
import { expectPageToRender } from "../test/pageSmoke";
test("starting generation opens the saved draft without creating a second quote", async ({
  page,
}) => {
  await expectPageToRender(page, {
    path: "/shows/new",
    expectedText: "Add Quote",
  });
  let manualCreates = 0;
  await page.route("**/api/shows", (route) => {
    if (route.request().method() === "POST") manualCreates++;
    return route.fulfill({ json: { shows: [] } });
  });
  await page.route("**/api/shows/parse-quote", (route) =>
    route.fulfill({
      status: 202,
      json: { show_id: "show_test", llm_job: { id: "job", status: "queued" } },
    }),
  );
  await page.route("**/api/shows/show_test/generation", (route) =>
    route.fulfill({
      json: {
        generation: {
          status: "running",
          prompt: "Festival audio and lights",
          error: null,
          result: null,
        },
      },
    }),
  );
  await page
    .getByLabel("Paste a text, email, or show description")
    .fill("Festival audio and lights");
  await page.getByRole("button", { name: "Parse with LLM" }).click();
  await expect(page).toHaveURL(/\/shows\/show_test$/);
  await expect(page.getByText("AI quote: running")).toBeVisible();
  expect(manualCreates).toBe(0);
});
test("saved status and original prompt can be reviewed in a fresh browser visit", async ({
  page,
}) => {
  await expectPageToRender(page, {
    path: "/shows/show_test",
    expectedText: "Test Show",
  });
  await page.route("**/api/shows/show_test/generation", (route) =>
    route.fulfill({
      json: {
        generation: {
          status: "completed",
          prompt: "Original request from another device",
          error: null,
          result: { title: "Festival quote" },
        },
      },
    }),
  );
  await page.reload();
  await expect(page.getByText("AI quote: completed")).toBeVisible();
  await page.getByText("Original prompt", { exact: true }).click();
  await expect(
    page.getByText("Original request from another device"),
  ).toBeVisible();
});
