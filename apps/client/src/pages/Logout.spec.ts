import { test } from "@playwright/test";
import { expectPageToRender } from "../test/pageSmoke";

test("Logout page renders", async ({ page }) => {
  await expectPageToRender(page, {
    path: "/logout",
    expectedText: "Logout successful",
  });
});
