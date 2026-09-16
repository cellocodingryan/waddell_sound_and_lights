import { test } from "@playwright/test";
import { expectPageToRender } from "../test/pageSmoke";

test("Packages page renders", async ({ page }) => {
  await expectPageToRender(page, {
    path: "/packages",
    expectedText: "Gear and labor that fit the room.",
  });
});
