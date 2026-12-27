import { expect, test } from "@playwright/test";
import { expectPageToRender } from "../test/pageSmoke";

test("automatic drafting is controlled in Settings and stays in sync with Messages", async ({ page }) => {
  await expectPageToRender(page, { path: "/settings?tab=integrations", expectedText: "Settings" });
  let enabled = false;
  await page.route("**/api/reply-drafts**", route => {
    if (new URL(route.request().url()).pathname === '/api/reply-drafts/settings') {
      expect(route.request().method()).toBe('PUT');
      enabled = route.request().postDataJSON().enabled;
      return route.fulfill({ json: { enabled } });
    }
    return route.fulfill({ json: { enabled, pending_count: 0, drafts: [], draft: null } });
  });
  await page.reload();
  const controls = page.getByRole('region', { name: 'Reply drafting controls' });
  await controls.getByRole('button', { name: 'Enable automatic drafting' }).click();
  await expect(controls.getByRole('status')).toContainText('Enabled');
  await page.reload();
  await expect(controls.getByRole('button', { name: 'Disable automatic drafting' })).toBeEnabled();
  await page.goto('/messages');
  await controls.getByRole('button', { name: 'Disable automatic drafting' }).click();
  await page.goto('/settings?tab=integrations');
  await expect(controls.getByRole('status')).toContainText('Disabled');
  await expect(controls.getByRole('button', { name: 'Enable automatic drafting' })).toBeEnabled();
});

test("an OAuth connection is shown separately from a missing public media URL", async ({ page }) => {
  await expectPageToRender(page, { path: "/settings", expectedText: "Settings" });
  await page.route("**/api/instagram/status", (route) => route.fulfill({ json: {
    configured: true, connected: true, publishing_ready: false, account_id: "789",
    configuration_issues: ["Set PUBLIC_SITE_URL to the site's public HTTPS URL so Instagram can fetch the selected media."],
  } }));
  await page.reload();
  await expect(page.getByText("Connected: 789", { exact: true })).toBeVisible();
  await expect(page.getByText("Instagram is not connected.", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Set PUBLIC_SITE_URL to the site's public HTTPS URL so Instagram can fetch the selected media.", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Connect Instagram", exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Reconnect Instagram", exact: true })).toHaveAttribute("href", "/api/instagram/connect");
  await expect(page.getByRole("button", { name: "Disconnect Instagram", exact: true })).toBeVisible();
});

test("Instagram requires OAuth2 app configuration before connecting", async ({ page }) => {
  await expectPageToRender(page, { path: "/settings", expectedText: "Settings" });
  await page.reload();
  await expect(page.getByText("Instagram is not connected.", { exact: true })).toBeVisible();
  await expect(page.getByText("Configure the Meta app ID, app secret, configuration ID, and redirect URI on the server to enable Connect Instagram with OAuth2.", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Connect Instagram", exact: true })).toHaveCount(0);
});

test("Instagram connection is shown in integrations and can be disconnected", async ({ page }) => {
  await expectPageToRender(page, { path: "/settings", expectedText: "Settings" });
  let connected = true;
  await page.route("**/api/instagram/status", (route) => route.fulfill({ json: { configured: true, connected, username: "waddellsoundandlights", account_id: "789" } }));
  await page.route("**/api/instagram/disconnect", (route) => {
    expect(route.request().method()).toBe("POST");
    connected = false;
    return route.fulfill({ json: { disconnected: true } });
  });
  await page.reload();
  await expect(page.getByText("Connected: @waddellsoundandlights", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Reconnect Instagram", exact: true })).toHaveAttribute("href", "/api/instagram/connect");
  await page.getByRole("button", { name: "Disconnect Instagram", exact: true }).click();
  await expect(page.getByText("Instagram is not connected.", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Connect Instagram", exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText("Instagram is not connected.", { exact: true })).toBeVisible();
});

test("Instagram OAuth shows expiry and gives a specific missing-grants message", async ({ page }) => {
  await expectPageToRender(page, { path: "/settings", expectedText: "Settings" });
  await page.route("**/api/instagram/status", route => route.fulfill({ json: {
    configured: true, connected: true, username: "waddellsoundandlights",
    expires_at: "2027-02-21T06:31:54.000Z", configuration_issues: [],
  } }));
  await page.goto("/settings?instagram=permissions");
  await expect(page.getByText(/Instagram access expires/)).toContainText("Reconnect Instagram to renew access.");
  await expect(page.getByRole("status").filter({ hasText: "Instagram was not connected" })).toContainText("instagram_manage_contents");
  await expect(page.getByRole("link", { name: "Reconnect Instagram", exact: true })).toBeVisible();
});

test("multiple Instagram accounts can be selected in Settings and the confirmed choice survives reload", async ({ page }) => {
  await expectPageToRender(page, { path: "/settings", expectedText: "Settings" });
  let selected = false;
  await page.route("**/api/instagram/status", (route) => route.fulfill({ json: {
    configured: true, connected: true, publishing_ready: true,
    account_id: selected ? "789" : "999", username: selected ? "waddellsoundandlights" : "previous_account",
    configuration_issues: [], pending_accounts: selected ? [] : [
      { id: "111", username: "another_account" }, { id: "789", username: "waddellsoundandlights" },
    ],
  } }));
  await page.route("**/api/instagram/select-account", (route) => {
    expect(route.request().method()).toBe("POST");
    expect(route.request().postDataJSON()).toEqual({ account_id: "789" });
    selected = true;
    return route.fulfill({ json: { connected: true, account_id: "789", username: "waddellsoundandlights" } });
  });
  await page.goto("/settings?instagram=choose_account");
  await expect(page.getByText("Connected: @previous_account", { exact: true })).toBeVisible();
  const accounts = page.getByRole("combobox", { name: "Instagram account", exact: true });
  await expect(accounts.locator("option")).toHaveText(["Choose an account", "@another_account", "@waddellsoundandlights"]);
  await expect(page.getByRole("button", { name: "Use selected account", exact: true })).toBeDisabled();
  await page.reload();
  await expect(accounts).toBeVisible();
  await accounts.selectOption({ label: "@waddellsoundandlights" });
  await page.getByRole("button", { name: "Use selected account", exact: true }).click();
  await expect(page.getByText("Connected: @waddellsoundandlights", { exact: true })).toBeVisible();
  await expect(accounts).toHaveCount(0);
  await expect(page.getByText("Choose which Instagram account your team should use.", { exact: true })).toHaveCount(0);
  await page.reload();
  await expect(page.getByText("Connected: @waddellsoundandlights", { exact: true })).toBeVisible();
  await expect(accounts).toHaveCount(0);
});

test("an expired Instagram account selection explains how to restart login", async ({ page }) => {
  await expectPageToRender(page, { path: "/settings", expectedText: "Settings" });
  await page.route("**/api/instagram/status", (route) => route.fulfill({ json: {
    configured: true, connected: false, pending_accounts: [
      { id: "111", username: "another_account" }, { id: "789", username: "waddellsoundandlights" },
    ],
  } }));
  await page.route("**/api/instagram/select-account", (route) => route.fulfill({ status: 409, json: {
    error: "Instagram account selection expired or is unavailable. Connect Instagram again.",
  } }));
  await page.goto("/settings?instagram=choose_account");
  await page.getByRole("combobox", { name: "Instagram account", exact: true }).selectOption("789");
  await page.getByRole("button", { name: "Use selected account", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText("Instagram account selection expired or is unavailable. Connect Instagram again.");
  await expect(page.getByRole("link", { name: "Restart Instagram login", exact: true })).toHaveAttribute("href", "/api/instagram/connect");
  await expect(page.getByText("Instagram is not connected.", { exact: true })).toBeVisible();
});

test("failed Instagram connection shows the actual shared Pages and granted permissions", async ({ page }) => {
  await expectPageToRender(page, { path: "/settings", expectedText: "Settings" });
  await page.route("**/api/instagram/status", (route) => route.fulfill({ json: {
    configured: true, connected: false, connection_diagnostics: {
      login_method: "facebook", discovery_complete: true, error_code: null,
      attempted_at: "2026-12-26T12:00:00.000Z", outcome: "no_linked_account",
      steps: [{ at: "2026-12-26T12:00:00.000Z", step: "List Facebook Pages", method: "GET", path: "/v27.0/me/accounts", result: "success", http_status: 200, duration_ms: 42, record_count: 2, error_code: null, error_subcode: null }],
      pages: [
        { id: "111", name: "A different company Page", instagram_account_id: null, link_status: "not_returned", error_code: null },
        { id: "222", name: "Company Page", instagram_account_id: "789", link_status: "unreadable", error_code: 10 },
      ],
      permissions: [
        { permission: "instagram_basic", status: "granted" }, { permission: "ads_read", status: "not_granted" },
      ],
    },
  } }));
  await page.goto("/settings?instagram=no_linked_account");
  const details = page.locator("details").filter({ hasText: "Connection details from Meta" });
  await expect(details.getByText("A different company Page", { exact: true })).toBeVisible();
  await expect(details.getByText("Company Page", { exact: true })).toBeVisible();
  await expect(details.getByText("No readable Instagram link returned by Meta", { exact: true })).toBeVisible();
  await expect(details.getByText("Instagram link returned, but its profile could not be read (Meta code 10)", { exact: true })).toBeVisible();
  await expect(details.getByText("Instagram ID: 789", { exact: true })).toBeVisible();
  await expect(details.getByText("instagram_basic", { exact: true }).locator("..")).toHaveText("instagram_basic: Granted");
  await expect(details.getByText("ads_read", { exact: true }).locator("..")).toHaveText("ads_read: Not granted");
  const log = page.getByRole("textbox", { name: "Verbose connection log", exact: true });
  await expect(log).toHaveAttribute("readonly", "");
  const diagnostics = JSON.parse(await log.inputValue());
  expect(diagnostics.outcome).toBe("no_linked_account");
  expect(diagnostics.steps[0]).toMatchObject({ step: "List Facebook Pages", path: "/v27.0/me/accounts", http_status: 200, record_count: 2 });
  await expect(page.getByRole("link", { name: "Connect Instagram", exact: true })).toBeVisible();
});

test("Settings page renders", async ({ page }) => {
  await expectPageToRender(page, {
    path: "/settings",
    expectedText: "Settings",
  });
});

test("ballpark day rate saves in cents and reloads without touching model settings", async ({ page }) => {
  await expectPageToRender(page, { path: "/settings?tab=ballpark", expectedText: "Settings" });
  let cents = 50000;
  let saved: unknown;
  await page.route("**/api/settings", (route) => {
    if (route.request().method() === "PUT") {
      saved = route.request().postDataJSON();
      cents = route.request().postDataJSON().ballpark.day_rate_cents;
    }
    return route.fulfill({ json: { ballpark: { day_rate_cents: cents } } });
  });
  await page.reload();
  const rate = page.getByLabel("Ballpark day rate (USD)");
  await expect(rate).toHaveValue("500.00");
  await rate.fill("725.50");
  await page.getByRole("button", { name: "Save ballpark settings" }).click();
  await expect(page.getByRole("status")).toHaveText("Ballpark day rate saved.");
  expect(saved).toEqual({ ballpark: { day_rate_cents: 72550 } });
  await page.reload();
  await expect(rate).toHaveValue("725.50");
  await expect(page.getByRole("link", { name: "View calculator" })).toHaveAttribute("href", "/ballpark-quote");
});

test("owned quantity edits reject blank drafts and save the entered count including explicit zero", async ({ page }) => {
  await expectPageToRender(page, { path: "/settings", expectedText: "Settings" });
  let item = { id: "console", name: "Yamaha LS9-32", total_quantity: 1, cost_cents: 0, default_rental_price_cents: 0,
    is_rentable: true, is_container: false, barcodes: [], linked_items: [], contents: [] };
  const savedQuantities: number[] = [];
  await page.route("**/api/inventory-items", (route) => route.fulfill({ json: { inventory_items: [item] } }));
  await page.route("**/api/inventory-items/console", (route) => {
    const data = route.request().postDataJSON();
    savedQuantities.push(data.total_quantity);
    item = { ...item, ...data };
    return route.fulfill({ json: { inventory_item: item } });
  });
  await page.reload();
  await page.getByRole("button", { name: "Inventory", exact: true }).click();
  const row = page.getByRole("region", { name: "Inventory item: Yamaha LS9-32", exact: true });
  await row.getByRole("button", { name: "Edit", exact: true }).click();
  const quantity = row.getByLabel("Quantity", { exact: true });
  for (const draft of ["", "-1", "1.5"]) {
    await quantity.fill(draft);
    await row.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText(/Owned quantity must be a whole number/)).toBeVisible();
  }
  expect(savedQuantities).toEqual([]);
  await quantity.fill("3");
  await expect(page.getByText(/Owned quantity must be a whole number/)).toHaveCount(0);
  await row.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Inventory item saved.", { exact: true })).toBeVisible();
  await expect(quantity).toHaveValue("3");
  await quantity.fill("0");
  await row.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Inventory item saved.", { exact: true })).toBeVisible();
  expect(savedQuantities).toEqual([3, 0]);
});
