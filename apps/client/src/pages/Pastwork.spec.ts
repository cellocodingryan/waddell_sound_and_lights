import { test } from "@playwright/test";
import { expectPageToRender } from "../test/pageSmoke";

test("Pastwork page renders", async ({ page }) => {
  await expectPageToRender(page, {
    path: "/pastwork",
    expectedText: "Past work",
  });
});
