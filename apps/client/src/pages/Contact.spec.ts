import { test } from "@playwright/test";
import { expectPageToRender } from "../test/pageSmoke";

test("Contact page renders", async ({ page }) => {
  await expectPageToRender(page, {
    path: "/contact",
    expectedText: "Let’s talk through the setup.",
  });
});
