import { test } from "@playwright/test";
import { expectPageToRender } from "../test/pageSmoke";

test("404 page renders", async ({ page }) => {
  await expectPageToRender(page, {
    path: "/definitely-not-a-real-page",
    expectedText: "Page not found",
  });
});
