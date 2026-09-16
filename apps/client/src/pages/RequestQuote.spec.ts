import { test } from "@playwright/test";
import { expectPageToRender } from "../test/pageSmoke";

test("RequestQuote page renders", async ({ page }) => {
  await expectPageToRender(page, {
    path: "/request-quote",
    expectedText: "Tell me what the event needs.",
  });
});
