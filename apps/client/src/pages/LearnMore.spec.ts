import { test } from "@playwright/test";
import { expectPageToRender } from "../test/pageSmoke";

test("LearnMore page renders", async ({ page }) => {
  await expectPageToRender(page, {
    path: "/learn",
    expectedText: "Event production resource center",
  });
});
