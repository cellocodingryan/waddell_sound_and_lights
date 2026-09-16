import { test } from "@playwright/test";
import { expectPageToRender } from "../test/pageSmoke";

test("AddQuote page renders", async ({ page }) => {
  await expectPageToRender(page, {
    path: "/shows/new",
    expectedText: "Add Quote",
  });
});
