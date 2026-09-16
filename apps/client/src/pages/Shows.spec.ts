import { test } from "@playwright/test";
import { expectPageToRender } from "../test/pageSmoke";

test("Shows page renders", async ({ page }) => {
  await expectPageToRender(page, {
    path: "/quotes",
    expectedText: "Quotes",
  });
});
