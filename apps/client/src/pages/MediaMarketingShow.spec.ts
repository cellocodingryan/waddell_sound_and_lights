import { expect, test } from "@playwright/test";
import { expectPageToRender } from "../test/pageSmoke";

test("MediaMarketingShow page renders", async ({ page }) => {
  await expectPageToRender(page, {
    path: "/media-marketing/shows/show_test",
    expectedText: "Marketing",
  });
});

test("social post types follow the selected platform", async ({ page }) => {
  await expectPageToRender(page, {
    path: "/media-marketing/shows/show_test",
    expectedText: "Social Media Copy",
  });

  const post = page.locator("article").filter({ has: page.getByRole("combobox", { name: "Platform", exact: true }) }).first();
  await post.getByRole("textbox", { name: "Post copy", exact: true }).fill("Event highlights");
  await post.getByRole("combobox", { name: "Post type", exact: true }).selectOption("Reel");
  await post.getByRole("combobox", { name: "Platform", exact: true }).selectOption("LinkedIn");
  await expect(post.getByRole("combobox", { name: "Post type", exact: true })).toHaveValue("Company update");
  await expect(post.getByRole("combobox", { name: "Post type", exact: true }).locator("option", { hasText: "Reel" })).toHaveCount(0);
  await expect(post.getByRole("textbox", { name: "Post copy", exact: true })).toHaveValue("Event highlights");

  await page.getByRole("button", { name: "Add post", exact: true }).click();
  const newPost = page.locator("article").filter({ has: page.getByRole("combobox", { name: "Platform", exact: true }) }).last();
  await expect(newPost.getByRole("combobox", { name: "Post type", exact: true })).toBeDisabled();
  await newPost.getByRole("combobox", { name: "Platform", exact: true }).selectOption("Facebook");
  await expect(newPost.getByRole("combobox", { name: "Post type", exact: true })).toHaveValue("Page post");
  await newPost.getByRole("combobox", { name: "Post type", exact: true }).selectOption("Photo album");
  await expect(newPost.getByRole("combobox", { name: "Post type", exact: true })).toHaveValue("Photo album");
});

test("private AI instructions save without updating importance", async ({ page }) => {
  await expectPageToRender(page, { path: "/media-marketing/shows/show_test", expectedText: "Social Media Copy" });
  await expect(page.getByRole("combobox", { name: "Importance", exact: true })).toHaveCount(0);
  const instructions = page.getByRole("textbox", { name: "AI instructions (private)", exact: true });
  await instructions.fill("Emphasize my audio role; avoid naming the client.");
  let importanceUpdates = 0;
  await page.route("**/api/shows/show_test/marketing", async (route) => {
    importanceUpdates += 1;
    await route.fulfill({ json: {} });
  });
  let saved: Record<string, unknown> = {};
  await page.route("**/api/shows/show_test/event-page", async (route) => {
    if (route.request().method() === "PUT") saved = route.request().postDataJSON();
    await route.fulfill({ json: { event_page: { ...saved, id: "page_test" } } });
  });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Marketing saved.", { exact: true })).toBeVisible();
  expect(saved.llm_instructions).toBe("Emphasize my audio role; avoid naming the client.");
  expect(saved).not.toHaveProperty("show_importance");
  expect(importanceUpdates).toBe(0);
  await expect(instructions).toHaveValue(saved.llm_instructions as string);
});

test("AI refinement reconnects after leaving and loads the saved result", async ({ page }) => {
  await expectPageToRender(page, { path: "/media-marketing/shows/show_test", expectedText: "Social Media Copy" });
  let running = false;
  let complete = false;
  const draft = {
    id: "page_test", slug: "test-show", title: "Polished event headline", event_type: "Concert",
    services_provided: ["A1"], equipment_used: "Audio production details.", summary: "Polished summary.",
    quote_cta: "Request a quote", media_upload_ids: [], social_posts: [], is_published: false,
    llm_instructions: "Keep the company anonymous.",
  };
  const job = () => ({ id: "job_test", status: complete ? "completed" : "running" });
  await page.route("**/api/shows/show_test/event-page/llm-jobs/**", async (route) => {
    await route.fulfill({ json: { llm_job: running ? job() : null } });
  });
  await page.route("**/api/shows/show_test/event-page", async (route) => {
    await route.fulfill({ json: { event_page: complete ? draft : null } });
  });
  await page.route("**/api/shows/show_test/event-page/finalize", async (route) => {
    const payload = route.request().postDataJSON();
    expect(payload.llm_instructions).toBe(draft.llm_instructions);
    expect(payload).not.toHaveProperty("show_importance");
    running = true;
    await route.fulfill({ status: 202, json: { llm_job: job() } });
  });
  await page.getByRole("textbox", { name: "AI instructions (private)", exact: true }).fill(draft.llm_instructions);
  await page.getByRole("button", { name: "Refine with AI", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "You can leave this page" })).toBeVisible();
  await page.goto("/media-marketing");
  await page.goto("/media-marketing/shows/show_test");
  await expect(page.getByRole("button", { name: "Refining with AI...", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  complete = true;
  await expect(page.getByRole("textbox", { name: "Marketing headline", exact: true })).toHaveValue(draft.title, { timeout: 10000 });
  await expect(page.getByText("AI refinement complete. Review the saved draft before publishing.", { exact: true })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "AI instructions (private)", exact: true })).toHaveValue(draft.llm_instructions);
  // Later visits load the current saved draft rather than replacing it with an old job snapshot.
  draft.title = "Manually revised headline";
  await page.reload();
  await expect(page.getByRole("textbox", { name: "Marketing headline", exact: true })).toHaveValue(draft.title);
});

test("returning to a failed AI job allows retry", async ({ page }) => {
  await expectPageToRender(page, { path: "/media-marketing/shows/show_test", expectedText: "Social Media Copy" });
  await page.route("**/api/shows/show_test/event-page/llm-jobs/latest?*", async (route) => {
    await route.fulfill({ json: { llm_job: { id: "job_test", status: "failed", error: "Event page refinement (model: selected-event-model): AI server returned HTTP 503: Model is not loaded" } } });
  });
  await page.reload();
  await expect(page.getByRole("alert")).toContainText("Event page refinement (model: selected-event-model): AI server returned HTTP 503: Model is not loaded");
  await expect(page.getByRole("button", { name: "Refine with AI", exact: true })).toBeEnabled();
});

for (const action of ["remove posts", "clear caption"] as const) {
  test(`saving does not recreate social copy after ${action}`, async ({ page }) => {
    await expectPageToRender(page, { path: "/media-marketing/shows/show_test", expectedText: "Social Media Copy" });
    let draft = {
      id: "page_test", title: "Test event", slug: "test-event", media_upload_ids: [], services_provided: ["A1"],
      social_posts: [
        { platform: "Instagram", post_type: "Feed caption", text: "Instagram copy", photo_ids: [], notes: "" },
        { platform: "Facebook", post_type: "Page post", text: "Facebook copy", photo_ids: [], notes: "" },
      ],
    };
    await page.route("**/api/shows/show_test/event-page", async (route) => {
      if (route.request().method() === "PUT") draft = { ...draft, ...route.request().postDataJSON() };
      await route.fulfill({ json: { event_page: draft } });
    });
    await page.reload();
    const captions = page.getByRole("textbox", { name: "Post copy", exact: true });
    await expect(captions).toHaveCount(2);
    if (action === "remove posts") {
      await page.getByRole("button", { name: "Remove social post", exact: true }).first().click();
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await expect(page.getByText("Marketing saved.", { exact: true })).toBeVisible();
      await expect(captions).toHaveCount(1);
      await expect(captions.first()).toHaveValue("Facebook copy");
      await page.getByRole("button", { name: "Remove social post", exact: true }).click();
    } else {
      await captions.first().fill("");
    }
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Marketing saved.", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Save", exact: true })).toBeEnabled();
    expect(draft.social_posts).toHaveLength(action === "remove posts" ? 0 : 2);
    if (action === "clear caption") expect(draft.social_posts[0].text).toBe("");
    await page.reload();
    await expect(captions).toHaveCount(action === "remove posts" ? 0 : 2);
    if (action === "clear caption") await expect(captions.first()).toHaveValue("");
  });
}
