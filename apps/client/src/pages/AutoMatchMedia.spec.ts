import { test } from "@playwright/test";
import { expectPageToRender } from "../test/pageSmoke";

test("AutoMatchMedia page renders", async ({ page }) => {
  await expectPageToRender(page, {
    path: "/shows/media/auto-match",
    expectedText: "Auto-match media",
  });
});
