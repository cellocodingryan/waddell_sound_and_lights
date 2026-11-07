import { expect, test } from "@playwright/test";
import { expectPageToRender } from "../test/pageSmoke";

const defaults = { image_quality: 92, image_max_dimension: 3840, image_chroma_subsampling: "4:4:4", video_quality: 90, video_max_dimension: 3840, video_encoder_effort: 2, video_audio_bitrate: 192, video_max_fps: 0 };

test("independent compression controls save, reload, and restore defaults", async ({ page }) => {
  await expectPageToRender(page, { path: "/settings", expectedText: "Settings" });
  let settings = { ...defaults };
  const writes: unknown[] = [];
  await page.route("**/api/settings/compression", (route) => {
    if (route.request().method() === "PUT") {
      const body = route.request().postDataJSON();
      writes.push(body);
      settings = body.compression;
    }
    return route.fulfill({ json: { compression: settings, defaults } });
  });
  await page.goto("/settings?tab=compression");
  await expect(page.getByRole("slider", { name: "Image quality", exact: true })).toHaveValue("92");
  await page.getByLabel("Image quality value", { exact: true }).fill("97");
  await page.getByRole("combobox", { name: "Image maximum dimension", exact: true }).selectOption("0");
  await page.getByRole("combobox", { name: "JPEG color detail", exact: true }).selectOption("4:2:0");
  await page.getByLabel("Video quality value", { exact: true }).fill("95");
  await page.getByRole("combobox", { name: "Video maximum dimension", exact: true }).selectOption("2560");
  await page.getByRole("slider", { name: "Video encoding effort", exact: true }).press("End");
  await page.getByRole("slider", { name: "Video audio bitrate", exact: true }).press("End");
  await page.getByRole("combobox", { name: /^Video frame rate limit/ }).selectOption("30");
  await page.getByRole("button", { name: "Save compression settings", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("New compression jobs will use these values");
  expect(writes).toEqual([{ compression: { image_quality: 97, image_max_dimension: 0, image_chroma_subsampling: "4:2:0", video_quality: 95, video_max_dimension: 2560, video_encoder_effort: 4, video_audio_bitrate: 320, video_max_fps: 30 } }]);
  await page.reload();
  await expect(page.getByLabel("Image quality value", { exact: true })).toHaveValue("97");
  await expect(page.getByRole("combobox", { name: "Image maximum dimension", exact: true })).toHaveValue("0");
  await expect(page.getByRole("slider", { name: "Video encoding effort", exact: true })).toHaveValue("4");
  await expect(page.getByRole("slider", { name: "Video audio bitrate", exact: true })).toHaveValue("320");
  await expect(page.getByRole("combobox", { name: "JPEG color detail", exact: true })).toHaveValue("4:2:0");
  await page.getByRole("button", { name: "Restore defaults", exact: true }).click();
  expect(writes).toHaveLength(1);
  await expect(page.getByLabel("Image quality value", { exact: true })).toHaveValue("92");
  await page.getByRole("button", { name: "Save compression settings", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("settings saved");
  expect(settings).toEqual(defaults);
});

test("invalid values and failed saves keep the edited settings available to correct or retry", async ({ page }) => {
  await expectPageToRender(page, { path: "/settings", expectedText: "Settings" });
  let writes = 0;
  await page.route("**/api/settings/compression", (route) => {
    if (route.request().method() === "PUT") { writes += 1; return route.fulfill({ status: 500, json: { error: "Could not save compression settings. Please try again." } }); }
    return route.fulfill({ json: { compression: defaults, defaults } });
  });
  await page.getByRole("button", { name: "Media compression", exact: true }).click();
  const quality = page.getByLabel("Image quality value", { exact: true });
  const save = page.getByRole("button", { name: "Save compression settings", exact: true });
  for (const invalid of ["", "49", "101", "92.5"]) {
    await quality.fill(invalid);
    await expect(save).toBeDisabled();
    await expect(page.getByRole("alert")).toBeVisible();
  }
  expect(writes).toBe(0);
  await quality.fill("96");
  await save.click();
  await expect(page.getByRole("alert")).toHaveText("Could not save compression settings. Please try again.");
  await expect(quality).toHaveValue("96");
  await expect(save).toBeEnabled();
});

test("existing display copies expose recompression and link to compression settings", async ({ page }) => {
  await expectPageToRender(page, { path: "/media-marketing/shows/show_test", expectedText: "Social Media Copy" });
  await page.route("**/api/shows/show_test", (route) => route.fulfill({ json: { show: { id: "show_test", title: "Test show", media_uploads: [{
    id: "compressed_photo", filename: "photo.jpg", original_filename: "photo_compressed.jpg", mime_type: "image/jpeg", compressed_from_media_upload_id: "original_photo", view_url: "/test-photo.jpg", is_public_approved: false, is_social_approved: false,
  }] } } }));
  let recompressed = false;
  await page.route("**/api/shows/show_test/media/compressed_photo/compress", (route) => {
    recompressed = route.request().method() === "POST";
    return route.fulfill({ status: 202, json: { compression_job: { id: "completed", status: "completed", total: 1, completed: 1 } } });
  });
  await page.reload();
  await page.getByRole("button", { name: "Media", exact: true }).click();
  await expect(page.getByRole("link", { name: "Compression settings", exact: true })).toHaveAttribute("href", "/settings?tab=compression");
  await page.getByRole("button", { name: "Recompress media", exact: true }).click();
  await expect(page.getByText("Compression queued for 1 file.", { exact: true })).toBeVisible();
  expect(recompressed).toBe(true);
});

test("an HTML response during loading shows an actionable error and retry recovers", async ({ page }) => {
  await expectPageToRender(page, { path: "/settings", expectedText: "Settings" });
  let available = false;
  await page.route("**/api/settings/compression", (route) => available
    ? route.fulfill({ json: { compression: defaults, defaults } })
    : route.fulfill({ contentType: "text/html", body: "<!doctype html><html><body>App shell</body></html>" }));
  await page.getByRole("button", { name: "Media compression", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText("The server did not return compression settings. Restart or redeploy the app server, then try again.");
  await expect(page.getByText(/JSON.parse|Unexpected token|unexpected character/)).toHaveCount(0);
  available = true;
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(page.getByRole("slider", { name: "Image quality", exact: true })).toHaveValue("92");
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("a non-JSON save failure keeps the draft and handles expired sessions", async ({ page }) => {
  await expectPageToRender(page, { path: "/settings", expectedText: "Settings" });
  let status = 502;
  await page.route("**/api/settings/compression", (route) => route.request().method() === "PUT"
    ? route.fulfill({ status, contentType: "text/html", body: "<html>Gateway error</html>" })
    : route.fulfill({ json: { compression: defaults, defaults } }));
  await page.getByRole("button", { name: "Media compression", exact: true }).click();
  const quality = page.getByLabel("Image quality value", { exact: true });
  const save = page.getByRole("button", { name: "Save compression settings", exact: true });
  await quality.fill("96");
  await save.click();
  await expect(page.getByRole("alert")).toHaveText("The app server is temporarily unavailable. Please try again.");
  await expect(quality).toHaveValue("96");
  status = 401;
  await save.click();
  await expect(page.getByRole("alert")).toHaveText("Your session has expired. Sign in again to manage compression settings.");
  await expect(quality).toHaveValue("96");
  await expect(save).toBeEnabled();
});
