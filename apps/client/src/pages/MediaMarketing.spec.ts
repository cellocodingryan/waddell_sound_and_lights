import { test } from "@playwright/test";
import { expectPageToRender } from "../test/pageSmoke";

test("MediaMarketing page renders", async ({ page }) => {
  await expectPageToRender(page, {
    path: "/media-marketing",
    expectedText: "Media & Marketing",
  });
});
