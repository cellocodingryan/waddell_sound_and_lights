import { expect, test } from "@playwright/test";
import { expectPageToRender } from "../test/pageSmoke";

test("MediaMarketingShow page renders", async ({ page }) => {
  await expectPageToRender(page, {
    path: "/media-marketing/shows/show_test",
    expectedText: "Marketing",
  });
});

test("unpublish keeps the draft and unsaved edits, and can be published again", async ({ page }) => {
  await expectPageToRender(page, { path: "/media-marketing/shows/show_test", expectedText: "Social Media Copy" });
  let draft = {
    id: "page_test", slug: "test-event", title: "Saved headline", is_published: true,
    media_upload_ids: [], services_provided: ["A1"], social_posts: [],
  };
  let saves = 0;
  await page.route("**/api/shows/show_test/event-page", async (route) => {
    if (route.request().method() === "PUT") {
      saves += 1;
      draft = { ...draft, ...route.request().postDataJSON() };
    }
    await route.fulfill({ json: { event_page: draft } });
  });
  await page.route("**/api/shows/show_test/event-page/unpublish", async (route) => {
    expect(route.request().method()).toBe("POST");
    draft = { ...draft, is_published: false };
    await route.fulfill({ json: { event_page: { id: draft.id, is_published: false, published_at: null } } });
  });
  await page.reload();
  const headline = page.getByRole("textbox", { name: "Marketing headline", exact: true });
  await headline.fill(""); // Unpublishing must not require valid edits or save them.
  await page.getByRole("button", { name: "Unpublish", exact: true }).click();
  await expect(page.getByText("Event page unpublished. Your draft is saved.", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "View public page", exact: true })).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: "Published", exact: true })).not.toBeChecked();
  await expect(headline).toHaveValue("");
  expect(saves).toBe(0);
  expect(draft.title).toBe("Saved headline");
  await page.reload();
  await expect(headline).toHaveValue("Saved headline");
  await expect(page.getByRole("button", { name: "Unpublish", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByRole("link", { name: "View public page", exact: true })).toBeVisible();
  expect(draft.is_published).toBe(true);
});

test("failed unpublish leaves the page published and allows retry", async ({ page }) => {
  await expectPageToRender(page, { path: "/media-marketing/shows/show_test", expectedText: "Social Media Copy" });
  await page.route("**/api/shows/show_test/event-page", (route) => route.fulfill({ json: { event_page: {
    id: "page_test", title: "Saved headline", slug: "test-event", is_published: true,
    media_upload_ids: [], services_provided: [], social_posts: [],
  } } }));
  await page.route("**/api/shows/show_test/event-page/unpublish", (route) => route.fulfill({ status: 500, json: { error: "server_error" } }));
  await page.reload();
  await page.getByRole("button", { name: "Unpublish", exact: true }).click();
  await expect(page.getByText("Could not unpublish the event page. Please try again.", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "View public page", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Unpublish", exact: true })).toBeEnabled();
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

test("single-caption revision saves current edits first and preserves other edits when the AI finishes", async ({ page }) => {
  await expectPageToRender(page, { path: "/media-marketing/shows/show_test", expectedText: "Social Media Copy" });
  const postId = "11111111-1111-4111-8111-111111111111";
  let draft = {
    id: "page_test", title: "Saved headline", slug: "test-event", media_upload_ids: [], services_provided: ["A1"],
    social_posts: [
      { id: postId, platform: "Instagram", post_type: "Feed caption", text: "Original caption", photo_ids: [], notes: "Instagram notes" },
      { id: "22222222-2222-4222-8222-222222222222", platform: "Facebook", post_type: "Page post", text: "Keep this Facebook caption", photo_ids: [], notes: "" },
    ],
  };
  let completed = false;
  let saves = 0;
  let revisions = 0;
  const job = () => ({ id: "revision_job", target_id: postId, status: completed ? "completed" : "running", result: completed ? { social_post: { id: postId, text: "Revised Instagram caption" } } : null });
  await page.route("**/api/shows/show_test/event-page", async (route) => {
    if (route.request().method() === "PUT") { saves += 1; draft = { ...draft, ...route.request().postDataJSON() }; }
    await route.fulfill({ json: { event_page: draft } });
  });
  await page.route(`**/api/shows/show_test/event-page/social-posts/${postId}/revise`, async (route) => {
    revisions += 1;
    expect(saves).toBe(1);
    expect(draft.title).toBe("Edited headline before revision");
    expect(draft.social_posts[0].text).toBe("My edited Instagram caption");
    expect(route.request().postDataJSON()).toEqual({ revision_instructions: "Make this warmer and shorter." });
    await route.fulfill({ status: 202, json: { llm_job: job() } });
  });
  await page.route("**/api/shows/show_test/event-page/llm-jobs/revision_job", (route) => route.fulfill({ json: { llm_job: job() } }));
  await page.reload();
  const post = page.locator("article").filter({ has: page.getByRole("combobox", { name: "Platform", exact: true }) }).first();
  const headline = page.getByRole("textbox", { name: "Marketing headline", exact: true });
  await headline.fill("Edited headline before revision");
  await post.getByRole("textbox", { name: "Post copy", exact: true }).fill("My edited Instagram caption");
  await expect(post.getByRole("button", { name: "Revise this post", exact: true })).toBeDisabled();
  await post.getByRole("textbox", { name: "Revision notes", exact: true }).fill("Make this warmer and shorter.");
  await post.getByRole("button", { name: "Revise this post", exact: true }).click();
  await expect(post.getByRole("status")).toContainText("Revising this caption");
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Refine with AI", exact: true })).toBeDisabled();
  await expect(post.getByRole("textbox", { name: "Post copy", exact: true })).toBeDisabled();
  await headline.fill("New unsaved headline while AI works");
  completed = true;
  await expect(post.getByRole("textbox", { name: "Post copy", exact: true })).toHaveValue("Revised Instagram caption", { timeout: 10000 });
  await expect(headline).toHaveValue("New unsaved headline while AI works");
  await expect(page.getByRole("textbox", { name: "Post copy", exact: true }).nth(1)).toHaveValue("Keep this Facebook caption");
  await expect(post.getByRole("textbox", { name: "Notes", exact: true })).toHaveValue("Instagram notes");
  await expect(post.getByRole("textbox", { name: "Revision notes", exact: true })).toHaveValue("");
  await expect(post.getByRole("status")).toHaveText("Caption revised and saved. Review the updated copy.");
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeEnabled();
  expect(revisions).toBe(1);
});

test("caption revision reconnects after leaving and does not overwrite later manual edits on reload", async ({ page }) => {
  await expectPageToRender(page, { path: "/media-marketing/shows/show_test", expectedText: "Social Media Copy" });
  const postId = "11111111-1111-4111-8111-111111111111";
  let complete = false;
  const post = { id: postId, platform: "Instagram", post_type: "Feed caption", text: "Original caption", photo_ids: [], notes: "" };
  const job = () => ({ id: "revision_job", target_id: postId, status: complete ? "completed" : "running", input: { revision_instructions: "Make it shorter." }, result: complete ? { social_post: { id: postId, text: "Short caption" } } : null });
  await page.route("**/api/shows/show_test/event-page", (route) => route.fulfill({ json: { event_page: {
    id: "page_test", title: "Saved headline", slug: "test-event", media_upload_ids: [], services_provided: ["A1"], social_posts: [post],
  } } }));
  await page.route("**/api/shows/show_test/event-page/llm-jobs/**", (route) => {
    const url = new URL(route.request().url());
    return route.fulfill({ json: { llm_job: url.searchParams.get("type") === "event_page_finalize" ? null : job() } });
  });
  await page.reload();
  await expect(page.getByRole("button", { name: "Revising this post...", exact: true })).toBeDisabled();
  await page.goto("/media-marketing");
  await page.goto("/media-marketing/shows/show_test");
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  await expect(page.getByRole("textbox", { name: "Revision notes", exact: true })).toHaveValue("Make it shorter.");
  complete = true;
  post.text = "Short caption";
  await expect(page.getByRole("textbox", { name: "Post copy", exact: true })).toHaveValue("Short caption", { timeout: 10000 });
  post.text = "Later manual caption";
  await page.reload();
  await expect(page.getByRole("textbox", { name: "Post copy", exact: true })).toHaveValue("Later manual caption");
});

test("new unsaved captions can be revised when randomUUID is unavailable on a local network", async ({ page }) => {
  await page.addInitScript(() => { Object.defineProperty(Crypto.prototype, "randomUUID", { value: undefined, configurable: true }); });
  await expectPageToRender(page, { path: "/media-marketing/shows/show_test", expectedText: "Social Media Copy" });
  let saved: Record<string, unknown> = {};
  let postId = "";
  await page.route("**/api/shows/show_test/event-page", async (route) => {
    if (route.request().method() === "PUT") saved = route.request().postDataJSON();
    await route.fulfill({ json: { event_page: { ...saved, id: "page_test" } } });
  });
  await page.route("**/api/shows/show_test/event-page/social-posts/*/revise", async (route) => {
    postId = route.request().url().split("/").at(-2)!;
    expect(postId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect((saved.social_posts as { id: string; text: string }[]).find((post) => post.id === postId)?.text).toBe("My new caption");
    await route.fulfill({ status: 202, json: { llm_job: { id: "new_post_revision", target_id: postId, status: "queued" } } });
  });
  await page.route("**/api/shows/show_test/event-page/llm-jobs/new_post_revision", (route) => route.fulfill({ json: {
    llm_job: { id: "new_post_revision", target_id: postId, status: "completed", result: { social_post: { id: postId, text: "Improved new caption" } } },
  } }));
  await page.getByRole("button", { name: "Add post", exact: true }).click();
  const post = page.locator("article").filter({ has: page.getByRole("combobox", { name: "Platform", exact: true }) }).last();
  await post.getByRole("combobox", { name: "Platform", exact: true }).selectOption("Threads");
  await post.getByRole("textbox", { name: "Post copy", exact: true }).fill("My new caption");
  await post.getByRole("textbox", { name: "Revision notes", exact: true }).fill("Make it warmer.");
  await post.getByRole("button", { name: "Revise this post", exact: true }).click();
  await expect(post.getByRole("textbox", { name: "Post copy", exact: true })).toHaveValue("Improved new caption");
});

test("caption revision failures keep the caption and revision notes available to retry", async ({ page }) => {
  await expectPageToRender(page, { path: "/media-marketing/shows/show_test", expectedText: "Social Media Copy" });
  const postId = "11111111-1111-4111-8111-111111111111";
  let draft = { id: "page_test", title: "Saved headline", slug: "test-event", media_upload_ids: [], services_provided: ["A1"], social_posts: [{ id: postId, platform: "Instagram", post_type: "Feed caption", text: "Keep my caption", photo_ids: [], notes: "" }] };
  let attempts = 0;
  await page.route("**/api/shows/show_test/event-page", async (route) => {
    if (route.request().method() === "PUT") draft = { ...draft, ...route.request().postDataJSON() };
    await route.fulfill({ json: { event_page: draft } });
  });
  await page.route(`**/api/shows/show_test/event-page/social-posts/${postId}/revise`, async (route) => {
    attempts += 1;
    if (attempts === 1) await route.fulfill({ status: 500, json: { error: "server_error" } });
    else await route.fulfill({ status: 202, json: { llm_job: { id: "failed_revision", target_id: postId, status: "queued" } } });
  });
  await page.route("**/api/shows/show_test/event-page/llm-jobs/failed_revision", (route) => route.fulfill({ json: { llm_job: { id: "failed_revision", target_id: postId, status: "failed", error: "AI server returned HTTP 503: Model is not loaded" } } }));
  await page.reload();
  const notes = page.getByRole("textbox", { name: "Revision notes", exact: true });
  const revise = page.getByRole("button", { name: "Revise this post", exact: true });
  await notes.fill("Keep this short.");
  await revise.click();
  await expect(page.getByRole("alert")).toContainText("Could not revise this post");
  await expect(revise).toBeEnabled();
  await expect(notes).toHaveValue("Keep this short.");
  await revise.click();
  await expect(page.getByRole("alert")).toContainText("Model is not loaded");
  await expect(page.getByRole("textbox", { name: "Post copy", exact: true })).toHaveValue("Keep my caption");
  await expect(notes).toHaveValue("Keep this short.");
  await expect(revise).toBeEnabled();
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

test("website and social image orders survive saving, publishing, and reloading", async ({ page }) => {
  await expectPageToRender(page, { path: "/media-marketing/shows/show_test", expectedText: "Social Media Copy" });
  const image = (id: string, filename: string, publicApproved = true) => ({
    id, filename, original_filename: filename, mime_type: "image/png",
    is_public_approved: publicApproved, is_social_approved: true,
    view_url: `/test-media/${id}`, download_url: `/test-media/${id}`,
    uploaded_at: "2026-10-01T12:00:00Z",
  });
  const media = [
    image("a", "wide.png"),
    image("b-original", "stage-original.png"),
    { ...image("b", "stage.png"), compressed_from_media_upload_id: "b-original" },
    image("c", "crowd.png"),
    image("d", "social-only.png", false),
    { ...image("private", "private.png", false), is_social_approved: false },
  ];
  let draft = {
    id: "page_test", slug: "test-event", title: "Ordered event", event_type: "Concert",
    city: "Frederick", services_provided: ["A1"], media_upload_ids: ["b-original", "a"],
    social_posts: [{ platform: "Instagram", post_type: "Carousel", text: "Highlights", photo_ids: ["a", "d"], notes: "" }],
    is_published: false,
  };
  await page.route("**/test-media/*", (route) => route.fulfill({
    contentType: "image/png",
    body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ioAAAAASUVORK5CYII=", "base64"),
  }));
  await page.route("**/api/shows/show_test", (route) => route.fulfill({ json: {
    show: { id: "show_test", title: "Test show", media_uploads: media },
  } }));
  await page.route("**/api/shows/show_test/event-page", async (route) => {
    if (route.request().method() === "PUT") draft = { ...draft, ...route.request().postDataJSON() };
    await route.fulfill({ json: { event_page: draft } });
  });
  await page.reload();
  const website = page.getByRole("list", { name: "Website media order", exact: true });
  const social = page.getByRole("list", { name: "Social media order", exact: true });
  await expect(website.getByRole("img")).toHaveCount(3);
  await expect(social.getByRole("img")).toHaveCount(4);
  await expect(website.getByRole("img").first()).toHaveAttribute("alt", "stage.png");
  await expect(website.getByRole("button", { name: "Move stage.png earlier in Website media order", exact: true })).toBeDisabled();
  await expect(website.getByRole("button", { name: "Move crowd.png later in Website media order", exact: true })).toBeDisabled();
  await website.getByRole("button", { name: "Move crowd.png earlier in Website media order", exact: true }).click();
  await website.getByRole("button", { name: "Move crowd.png earlier in Website media order", exact: true }).click();
  await social.getByRole("button", { name: "Move social-only.png earlier in Social media order", exact: true }).click();
  await social.getByRole("button", { name: "Move stage.png later in Social media order", exact: true }).click();
  await expect(website.getByRole("listitem").first()).toContainText("1 · Cover");
  for (const action of ["Save", "Publish"]) {
    await page.getByRole("button", { name: action, exact: true }).click();
    await expect(page.getByText(action === "Save" ? "Marketing saved." : "Marketing saved and published.", { exact: true })).toBeVisible();
    expect(draft.media_upload_ids).toEqual(["c", "b", "a"]);
    expect(draft.social_posts[0].photo_ids).toEqual(["d", "a", "c", "b"]);
    await page.reload();
    await expect(website.getByRole("img")).toHaveCount(3);
    await expect(website.getByRole("img").first()).toHaveAttribute("alt", "crowd.png");
    await expect(social.getByRole("img").first()).toHaveAttribute("alt", "social-only.png");
  }
  let refined = false;
  await page.route("**/api/shows/show_test/event-page/finalize", async (route) => {
    const payload = route.request().postDataJSON();
    expect(payload.media_upload_ids).toEqual(["c", "b", "a"]);
    expect(payload.social_posts[0].photo_ids).toEqual(["d", "a", "c", "b"]);
    refined = true;
    await route.fulfill({ status: 202, json: { llm_job: { id: "ordered_job", status: "running" } } });
  });
  await page.getByRole("button", { name: "Refine with AI", exact: true }).click();
  await expect(page.getByRole("button", { name: "Refining with AI...", exact: true })).toBeDisabled();
  expect(refined).toBe(true);
  await expect(website.getByRole("button", { name: "Move crowd.png later in Website media order", exact: true })).toBeDisabled();
  await page.route("**/api/event-pages", (route) => route.fulfill({ json: { event_pages: [draft] } }));
  await page.route("**/api/event-pages/test-event", (route) => route.fulfill({ json: {
    event_page: { ...draft, media: draft.media_upload_ids.map((id) => media.find((item) => item.id === id)) },
  } }));
  await page.goto("/pastwork");
  const eventLink = page.getByRole("link", { name: "Open event page for Ordered event", exact: true });
  await expect(eventLink.getByRole("img")).toHaveAttribute("src", "/api/event-pages/test-event/media/c/content");
  await eventLink.click();
  await expect(page.getByRole("img", { name: "Ordered event event production", exact: true })).toHaveAttribute("src", "/test-media/c");
  const gallery = page.getByRole("img", { name: /^Ordered event photo/ });
  await expect(gallery).toHaveCount(3);
  for (const [index, id] of draft.media_upload_ids.entries()) {
    await expect(gallery.nth(index)).toHaveAttribute("src", `/test-media/${id}`);
  }
});
