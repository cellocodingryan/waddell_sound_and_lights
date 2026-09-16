import { test } from "@playwright/test";
import { expectPageToRender } from "../test/pageSmoke";

test("Home page renders", async ({ page }) => {
  await expectPageToRender(page, {
    path: "/",
    expectedText: "Recent work",
    authenticated: false,
  });
});
