import { test } from "@playwright/test";
import { expectPageToRender } from "../test/pageSmoke";

test("Settings page renders", async ({ page }) => {
  await expectPageToRender(page, {
    path: "/settings",
    expectedText: "Settings",
  });
});
