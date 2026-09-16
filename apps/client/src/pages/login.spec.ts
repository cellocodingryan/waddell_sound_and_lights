import { test } from "@playwright/test";
import { expectPageToRender } from "../test/pageSmoke";

test("login page renders", async ({ page }) => {
  await expectPageToRender(page, {
    path: "/login",
    expectedText: "Welcome back",
    authenticated: false,
  });
});
