import { test } from "@playwright/test";
import { expectPageToRender } from "../test/pageSmoke";

test("Analytics page renders", async ({ page }) => {
  await expectPageToRender(page, {
    path: "/analytics",
    expectedText: "Site activity",
  });
});
