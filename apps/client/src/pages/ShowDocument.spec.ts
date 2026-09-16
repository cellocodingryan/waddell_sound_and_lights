import { test } from "@playwright/test";
import { expectPageToRender } from "../test/pageSmoke";

test("ShowDocument page renders", async ({ page }) => {
  await expectPageToRender(page, {
    path: "/shows/show_test/document",
    expectedText: "Print / Save PDF",
  });
});
