import { test } from "@playwright/test";
import { expectPageToRender } from "../test/pageSmoke";

test("register page renders", async ({ page }) => {
  await expectPageToRender(page, {
    path: "/register",
    expectedText: "Get started",
    authenticated: false,
  });
});
