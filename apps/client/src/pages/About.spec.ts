import { test } from "@playwright/test";
import { expectPageToRender } from "../test/pageSmoke";

test("About page renders", async ({ page }) => {
  await expectPageToRender(page, {
    path: "/about",
    expectedText: "About Waddell Sound & Lights",
  });
});
