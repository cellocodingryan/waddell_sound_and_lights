import { expect, test } from "@playwright/test";

const token = "a".repeat(64);
const base = `/api/contract-signing/${token}`;
const request = { number: "CTR-123", title: "Wedding reception", recipient_name: "Jane Doe",
  expires_at: "2030-12-01T00:00:00Z", signed: false, signed_at: null,
  consent: "I have reviewed this contract and agree to its terms. I consent to use this electronic signature to sign this contract." };

test.beforeEach(async ({ page }) => {
  await page.route("**/api/auth/me", (route) => route.fulfill({ status: 401, json: { user: null } }));
  await page.route(`**${base}`, (route) => route.fulfill({ json: request }));
  await page.route(`**${base}/document`, (route) => route.fulfill({ contentType: "text/html", body: "<h1>Event services contract</h1><p>Contract terms and pricing</p>" }));
});

test("client reviews and types a signature without logging in", async ({ page }) => {
  let submitted: Record<string, unknown> | undefined;
  await page.route(`**${base}/sign`, (route) => {
    submitted = route.request().postDataJSON();
    return route.fulfill({ json: { signed: true, signed_at: "2026-11-07T18:00:00Z" } });
  });
  await page.goto(`/sign-contract/${token}`);
  await expect(page.getByRole("heading", { name: "Review and sign your contract" })).toBeVisible();
  await expect(page.frameLocator('iframe[title="Contract preview"]').getByText("Contract terms and pricing")).toBeVisible();
  await expect(page.getByRole("link", { name: "Download PDF", exact: true })).toHaveAttribute("href", `${base}/pdf`);
  await page.getByLabel("Full name").fill("Jane Doe");
  await expect(page.getByLabel("Typed signature preview")).toHaveText("Jane Doe");
  await page.getByRole("button", { name: "Sign contract", exact: true }).click();
  expect(submitted).toBeUndefined(); // Browser requires consent before submission.
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Sign contract", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Contract signed", exact: true })).toBeVisible();
  expect(submitted).toEqual({ name: "Jane Doe", method: "typed", consent: true });
  await expect(page.getByRole("link", { name: "Download signed contract", exact: true })).toHaveAttribute("href", `${base}/pdf`);
  await expect(page.getByRole("button", { name: "Sign contract", exact: true })).toHaveCount(0);
});

test("drawing can be cleared and submitted on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let submitted: { method: string; strokes: number[][][] } | undefined;
  await page.route(`**${base}/sign`, (route) => {
    submitted = route.request().postDataJSON();
    return route.fulfill({ json: { signed: true, signed_at: "2026-11-07T18:00:00Z" } });
  });
  await page.goto(`/sign-contract/${token}`);
  await page.getByLabel("Full name").fill("Jane Doe");
  await page.getByLabel("Draw signature", { exact: true }).check();
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Sign contract", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Please draw your signature");
  const canvas = page.getByLabel("Draw your signature", { exact: true });
  async function draw() {
    await canvas.scrollIntoViewIfNeeded();
    const box = (await canvas.boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.1, box.y + box.height * 0.6);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.2, { steps: 5 });
    await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.7, { steps: 5 });
    await page.mouse.up();
  }
  await draw();
  await page.getByRole("button", { name: "Clear signature" }).click();
  await page.getByRole("button", { name: "Sign contract", exact: true }).click();
  expect(submitted).toBeUndefined();
  await draw();
  await page.getByRole("button", { name: "Sign contract", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Contract signed", exact: true })).toBeVisible();
  expect(submitted?.method).toBe("drawn");
  expect(submitted?.strokes).toHaveLength(1);
  expect(submitted!.strokes[0].length).toBeGreaterThan(2);
  for (const point of submitted!.strokes[0]) for (const value of point) {
    expect(value).toBeGreaterThanOrEqual(0);
    expect(value).toBeLessThanOrEqual(1);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("expired links show an actionable message without a signing form", async ({ page }) => {
  await page.route(`**${base}`, (route) => route.fulfill({ status: 410, json: { error: "signing_link_expired" } }));
  await page.goto(`/sign-contract/${token}`);
  await expect(page.getByRole("alert")).toContainText("This signing link has expired");
  await expect(page.getByLabel("Full name")).toHaveCount(0);
});

test("reopening a signed contract offers the saved PDF", async ({ page }) => {
  await page.route(`**${base}`, (route) => route.fulfill({ json: { ...request, signed: true, signed_at: "2026-11-07T18:00:00Z" } }));
  await page.goto(`/sign-contract/${token}`);
  await expect(page.getByRole("heading", { name: "Contract signed", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Download signed contract", exact: true })).toBeVisible();
  await expect(page.getByLabel("Full name")).toHaveCount(0);
});
