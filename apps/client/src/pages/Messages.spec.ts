import { test } from "@playwright/test";
import { expectPageToRender } from "../test/pageSmoke";

test("Messages page renders", async ({ page }) => {
  await expectPageToRender(page, {
    path: "/messages",
    expectedText: "Messages",
  });
});
