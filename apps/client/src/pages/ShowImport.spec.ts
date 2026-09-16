import { test } from "@playwright/test";
import { expectPageToRender } from "../test/pageSmoke";

test("ShowImport page renders", async ({ page }) => {
  await expectPageToRender(page, {
    path: "/shows/import",
    expectedText: "Import Shows",
  });
});
