import { expect, test, type Page } from "@playwright/test";

const first = { id: "t_first=", participant: { id: "456", username: "event_customer" }, updated_at: "2026-12-26T11:00:00Z" };
const second = { id: "t_second", participant: { id: "457", username: "another_customer" }, updated_at: "2026-12-25T11:00:00Z" };
const firstThread = {
  conversation: first,
  messages: [{ id: "m_one", text: "Can you light our event?", direction: "received", created_at: "2026-12-26T11:00:00Z", attachments: [] }],
};

async function mockInstagram(page: Page, options: { outboundOnly?: boolean; paginated?: boolean } = {}) {
  await page.route("**/api/**", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/auth/me") return route.fulfill({ json: { user: { id: "office", email: "office@example.com" } } });
    if (url.pathname === "/api/reply-drafts") return route.fulfill({ json: { pending_count: 0, enabled: false, drafts: [] } });
    if (url.pathname === "/api/reply-drafts/conversation") return route.fulfill({ json: { draft: null } });
    if (url.pathname === "/api/email/messages") return route.fulfill({ json: { messages: [] } });
    if (url.pathname === "/api/instagram/conversations") return route.fulfill({ json: {
      conversations: options.paginated ? (url.searchParams.has("after") ? [second] : [first]) : [first, second],
      next_cursor: options.paginated && !url.searchParams.has("after") ? "next & cursor" : null, username: "waddell",
    } });
    if (url.pathname.endsWith("/messages")) return route.fulfill({ json: url.pathname.includes(second.id)
      ? { ...firstThread, conversation: second, messages: [{ ...firstThread.messages[0], id: "m_two", text: "A second conversation" }] }
      : { ...firstThread,
        messages: options.outboundOnly ? [{ ...firstThread.messages[0], direction: "sent", text: "this is a test" }] : firstThread.messages } });
    if (url.pathname.endsWith("/reply")) return route.fulfill({ json: { sent: true, message_id: "m_sent" } });
    return route.fulfill({ json: {} });
  });
}

test("Messages defaults to email and switches to Instagram using the channel controls", async ({ page }) => {
  await mockInstagram(page);
  const instagramRequests: string[] = [];
  page.on("request", (request) => { if (request.url().includes("/api/instagram/conversations")) instagramRequests.push(request.url()); });
  await page.goto("/messages");
  await expect(page.getByText("No messages yet.")).toBeVisible();
  expect(instagramRequests).toHaveLength(0);
  await page.getByRole("navigation", { name: "Message channels" }).getByRole("button", { name: "Instagram", exact: true }).click();
  await expect(page).toHaveURL(/channel=instagram/);
  await expect(page.getByRole("heading", { name: "Instagram inbox" })).toBeVisible();
  await expect(page.getByText("Can you light our event?")).toBeVisible();
  await page.getByRole("textbox", { name: "Instagram reply" }).fill("Keep my Instagram draft");
  await page.getByRole("button", { name: "Email", exact: true }).click();
  await expect(page.getByText("No messages yet.")).toBeVisible();
  await page.getByRole("button", { name: "Instagram", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Instagram reply" })).toHaveValue("Keep my Instagram draft");
});

for (const width of [320, 390, 768, 1280]) {
  test(`Instagram inbox and conversation fit a ${width}px viewport`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await mockInstagram(page);
    await page.goto("/messages?channel=instagram");
    const list = page.getByRole("navigation", { name: "Instagram conversations" });
    const details = page.getByRole("article", { name: "Instagram conversation", exact: true });
    await expect(list).toBeVisible();
    if (width < 768) await expect(details).toBeHidden();
    await list.getByRole("button", { name: /event_customer/ }).click();
    await expect(details.getByText("Can you light our event?")).toBeVisible();
    if (width < 768) await expect(list).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    if (width < 768) {
      await page.getByRole("button", { name: "Back to Instagram inbox" }).click();
      await expect(list).toBeVisible();
      await expect(details).toBeHidden();
    }
  });
}

test("replies send through the selected conversation, clear on success, and preserve drafts per conversation", async ({ page }) => {
  await mockInstagram(page);
  await page.goto("/messages?channel=instagram");
  const input = page.getByRole("textbox", { name: "Instagram reply" });
  await input.fill("Happy to help!");
  const list = page.getByRole("navigation", { name: "Instagram conversations" });
  await list.getByRole("button", { name: /another_customer/ }).click();
  await expect(page.getByText("A second conversation")).toBeVisible();
  await expect(input).toHaveValue("");
  await input.fill("Second draft");
  await list.getByRole("button", { name: /event_customer/ }).click();
  await expect(input).toHaveValue("Happy to help!");
  const request = page.waitForRequest((request) => request.method() === "POST" && request.url().endsWith("/reply"));
  await page.getByRole("button", { name: "Send Instagram reply", exact: true }).click();
  const sent = await request;
  expect(new URL(sent.url()).pathname).toBe("/api/instagram/conversations/t_first%3D/reply");
  expect(sent.postDataJSON()).toEqual({ text: "Happy to help!" });
  await expect(page.getByText("Reply sent.")).toBeVisible();
  await expect(input).toHaveValue("");
});

test("UTF-8 byte counts allow exactly 1,000 bytes and block longer Unicode replies", async ({ page }) => {
  await mockInstagram(page);
  let sends = 0;
  await page.route("**/conversations/*/reply", (route) => {
    sends += 1;
    expect(route.request().postDataJSON()).toEqual({ text: "😀".repeat(250) });
    return route.fulfill({ json: { sent: true, message_id: "m_sent" } });
  });
  await page.goto("/messages?channel=instagram");
  const input = page.getByRole("textbox", { name: "Instagram reply" });
  const send = page.getByRole("button", { name: "Send Instagram reply", exact: true });
  for (const text of ["é".repeat(501), "😀".repeat(251)]) {
    await input.fill(text);
    await expect(input).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByText(/Shorten this reply to 1,000 UTF-8 bytes/)).toBeVisible();
    await expect(send).toBeDisabled();
    expect(sends).toBe(0);
  }
  await input.fill("😀".repeat(250));
  await expect(page.getByText("1,000/1,000 bytes", { exact: true })).toBeVisible();
  await expect(input).toHaveAttribute("aria-invalid", "false");
  await expect(send).toBeEnabled();
  await send.click();
  await expect(page.getByText("Reply sent.")).toBeVisible();
  expect(sends).toBe(1);
});

test("outbound-only history identifies the business sender and preserves a draft when Meta rejects sending", async ({ page }) => {
  await mockInstagram(page, { outboundOnly: true });
  let attempts = 0;
  await page.route("**/conversations/*/reply", (route) => {
    attempts += 1;
    return route.fulfill({ status: 502, json: { error: "Instagram rejected this reply (code 10). Instagram's messaging window may prevent API replies. Your draft has been kept." } });
  });
  await page.goto("/messages?channel=instagram");
  await expect(page.getByText("@waddell (your business)")).toBeVisible();
  await expect(page.getByText("this is a test")).toBeVisible();
  await expect(page.getByRole('region', { name: 'Automatic reply draft', exact: true })).toHaveCount(0);
  const input = page.getByRole("textbox", { name: "Instagram reply" });
  await input.fill("Can this conversation receive a reply?");
  await page.getByRole("button", { name: "Send Instagram reply", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Instagram rejected this reply");
  await expect(input).toHaveValue("Can this conversation receive a reply?");
  expect(attempts).toBe(1);
});

test('Instagram hides AI after a sent message and restores it for a new incoming message', async ({ page }) => {
  await mockInstagram(page);
  let lastDirection = 'received';
  await page.route('**/conversations/*/messages', route => route.fulfill({ json: { ...firstThread,
    messages: [firstThread.messages[0], { ...firstThread.messages[0], id: `latest-${lastDirection}`, direction: lastDirection,
      text: lastDirection === 'sent' ? 'We have replied.' : 'A new incoming question.' }] } }));
  await page.goto('/messages?channel=instagram');
  const ai = page.getByRole('region', { name: 'Automatic reply draft', exact: true });
  await expect(ai).toBeVisible();
  const refresh = page.getByRole('region', { name: 'Instagram inbox', exact: true }).getByRole('button', { name: 'Refresh', exact: true });
  lastDirection = 'sent';
  await refresh.click();
  await expect(page.getByText('We have replied.', { exact: true })).toBeVisible();
  await expect(ai).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Instagram reply' })).toBeEnabled();
  lastDirection = 'received';
  await refresh.click();
  await expect(ai).toBeVisible();
});

test("uncertain delivery preserves the draft and does not send again automatically", async ({ page }) => {
  await mockInstagram(page);
  let attempts = 0;
  await page.route("**/conversations/*/reply", (route) => {
    attempts += 1;
    return route.fulfill({ status: 502, json: { delivery_unknown: true, error: "Instagram did not confirm delivery. The reply may have been sent. Refresh the conversation and check Instagram before sending again." } });
  });
  await page.goto("/messages?channel=instagram");
  await page.getByRole("textbox", { name: "Instagram reply" }).fill("Keep this draft");
  await page.getByRole("button", { name: "Send Instagram reply", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("may have been sent");
  await expect(page.getByRole("textbox", { name: "Instagram reply" })).toHaveValue("Keep this draft");
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(page.getByRole("button", { name: "Refresh", exact: true })).toBeEnabled();
  expect(attempts).toBe(1);
});

for (const status of [200, 403, 502]) {
  test(`a non-JSON send response shows HTTP ${status} and keeps the draft`, async ({ page }) => {
    await mockInstagram(page);
    let attempts = 0;
    await page.route("**/conversations/*/reply", (route) => {
      attempts += 1;
      return route.fulfill({ status, contentType: "text/html", body: "<html><title>Bad gateway</title><p>private-proxy-response</p></html>" });
    });
    await page.goto("/messages?channel=instagram");
    const input = page.getByRole("textbox", { name: "Instagram reply" });
    await input.fill("Keep my reply");
    await page.getByRole("button", { name: "Send Instagram reply", exact: true }).click();
    await expect(page.getByRole("alert")).toContainText(`unreadable response (HTTP ${status})`);
    await expect(page.getByRole("alert")).toContainText("Delivery is unconfirmed");
    await expect(page.getByRole("alert")).not.toContainText("private-proxy-response");
    await expect(input).toHaveValue("Keep my reply");
    await expect(page.getByText("Reply sent.")).toHaveCount(0);
    expect(attempts).toBe(1);
  });
}

test("a network failure is distinguished from Meta rejecting the reply", async ({ page }) => {
  await mockInstagram(page);
  await page.route("**/conversations/*/reply", (route) => route.abort("connectionreset"));
  await page.goto("/messages?channel=instagram");
  const input = page.getByRole("textbox", { name: "Instagram reply" });
  await input.fill("Keep my reply");
  await page.getByRole("button", { name: "Send Instagram reply", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Could not reach this website's messaging server");
  await expect(input).toHaveValue("Keep my reply");
});

test("an incomplete success response cannot erase the draft or claim the reply was sent", async ({ page }) => {
  await mockInstagram(page);
  await page.route("**/conversations/*/reply", (route) => route.fulfill({ json: {} }));
  await page.goto("/messages?channel=instagram");
  const input = page.getByRole("textbox", { name: "Instagram reply" });
  await input.fill("Keep my reply");
  await page.getByRole("button", { name: "Send Instagram reply", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("did not confirm that the reply was accepted");
  await expect(input).toHaveValue("Keep my reply");
  await expect(page.getByText("Reply sent.")).toHaveCount(0);
});

test("an expired session returning HTML asks for sign-in and keeps the reply", async ({ page }) => {
  await mockInstagram(page);
  await page.route("**/conversations/*/reply", (route) => route.fulfill({ status: 401, contentType: "text/html", body: "Sign in" }));
  await page.goto("/messages?channel=instagram");
  const input = page.getByRole("textbox", { name: "Instagram reply" });
  await input.fill("Keep my reply");
  await page.getByRole("button", { name: "Send Instagram reply", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("sign-in expired");
  await expect(input).toHaveValue("Keep my reply");
});

test("connection errors link to settings and can be retried", async ({ page }) => {
  await mockInstagram(page);
  let unavailable = true;
  await page.route("**/api/instagram/conversations", (route) => unavailable
    ? route.fulfill({ status: 503, json: { error: "Connect Instagram in Settings before opening Instagram messages." } })
    : route.fulfill({ json: { conversations: [], next_cursor: null, username: "waddell" } }));
  await page.goto("/messages?channel=instagram");
  await expect(page.getByRole("alert")).toContainText("Connect Instagram in Settings");
  await expect(page.getByRole("link", { name: "Instagram settings" })).toHaveAttribute("href", "/settings");
  unavailable = false;
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(page.getByText("No Instagram conversations yet.")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("conversation pagination passes an encoded cursor and retains existing conversations", async ({ page }) => {
  await mockInstagram(page, { paginated: true });
  await page.goto("/messages?channel=instagram");
  const request = page.waitForRequest((request) => new URL(request.url()).searchParams.has("after"));
  await page.getByRole("button", { name: "Load more conversations" }).click();
  expect(new URL((await request).url()).searchParams.get("after")).toBe("next & cursor");
  const list = page.getByRole("navigation", { name: "Instagram conversations" });
  await expect(list.getByRole("button", { name: /event_customer/ })).toBeVisible();
  await expect(list.getByRole("button", { name: /another_customer/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Load more conversations" })).toHaveCount(0);
});
