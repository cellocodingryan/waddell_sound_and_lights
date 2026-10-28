import { test } from "@playwright/test";
import { expectPageToRender } from "../test/pageSmoke";

test("MediaMarketingShow page renders", async ({ page }) => {
  await expectPageToRender(page, {
    path: "/media-marketing/shows/show_test",
    expectedText: "Marketing",
  });
});
