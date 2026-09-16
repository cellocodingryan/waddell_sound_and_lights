import { test } from "@playwright/test";
import { expectPageToRender } from "../test/pageSmoke";

test("ServicePage page renders", async ({ page }) => {
  await expectPageToRender(page, {
    path: "/services/live-sound",
    expectedText: "Live Sound and Audio Engineering in Frederick, MD",
  });
});
