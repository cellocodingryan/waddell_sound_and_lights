import { test } from "@playwright/test";
import { expectPageToRender } from "../test/pageSmoke";

test("EventPages page renders", async ({ page }) => {
  await expectPageToRender(page, {
    path: "/events",
    expectedText: "Event Production Work",
  });
});
