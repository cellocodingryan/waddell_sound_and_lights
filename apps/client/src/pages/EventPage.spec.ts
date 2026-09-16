import { test } from "@playwright/test";
import { expectPageToRender } from "../test/pageSmoke";

test("EventPage page renders", async ({ page }) => {
  await expectPageToRender(page, {
    path: "/events/test-event",
    expectedText: "Test Event Production",
  });
});
