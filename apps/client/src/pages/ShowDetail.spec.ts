import { test } from "@playwright/test";
import { expectPageToRender } from "../test/pageSmoke";

test("ShowDetail page renders", async ({ page }) => {
  await expectPageToRender(page, {
    path: "/shows/show_test",
    expectedText: "Test Show",
  });
});
