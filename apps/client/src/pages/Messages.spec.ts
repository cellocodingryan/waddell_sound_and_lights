import { expect, test, type Page } from "@playwright/test";
import { expectPageToRender } from "../test/pageSmoke";
import { decodeEmailBody, decodeEmailHeader } from "../components/messages/emailDisplay";

const firstId = "11111111-1111-4111-8111-111111111111";
const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=";
const messages = [
  {
    id: firstId, from_email: `${"client".repeat(15)}@example.com`, to_email: "office@example.com",
    first_name: "Renée", last_name: "Client", subject: `Event details ${"longsubject".repeat(20)}`,
    created_at: "2026-12-26T12:00:00Z", direction: "received",
    body: `<html><head><style>td{padding:10px}</style></head><body><table width="1200"><tr><td><strong>Café event details</strong><img src="data:image/png;base64,${png}" alt="Inline logo"><img src="https://tracking.example.com/pixel" alt="Remote logo"></td></tr></table><script>parent.document.body.dataset.compromised='yes'</script><img src="x" onerror="parent.document.body.dataset.compromised='yes'"><a href="javascript:alert(1)">Unsafe link</a><a href="https://example.com">Event website</a><form action="https://tracking.example.com/send"><input name="secret"></form><p><a href="https://media.example.com/stage-plan.pdf">Stage plan</a> <a href="https://media.example.com/stage-video.mp4">Stage video</a> <a href="https://media.example.com/logo.png">Logo</a></p></body></html>`,
  },
  { id: "second", from_email: "other@example.com", to_email: "office@example.com", first_name: null, last_name: null, subject: "Second message", body: "A different conversation", created_at: "2026-12-25T12:00:00Z" },
];
const clients = [
  { email: "renee@example.com", first_name: "Renée", last_name: "Client", company_name: "Stage Company" },
  { email: "RENEE@example.com", first_name: "Duplicate", company_name: null },
  { email: "alex@example.com", first_name: "Alex", last_name: "Customer", company_name: "Lighting Events" },
  { email: null, first_name: "No email" },
];

async function mockInbox(page: Page, inbox = messages) {
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/auth/me") return route.fulfill({ json: { user: { id: "office", email: "office@example.com" } } });
    if (path === "/api/email/messages") return route.fulfill({ json: { messages: inbox } });
    if (path === "/api/reply-drafts") return route.fulfill({ json: { pending_count: 0, enabled: false, drafts: [] } });
    if (path === "/api/reply-drafts/conversation") return route.fulfill({ json: { draft: null } });
    if (path === "/api/clients") return route.fulfill({ json: { clients } });
    return route.fulfill({ json: {} });
  });
  await page.route("https://media.example.com/**", (route) => route.fulfill({
    contentType: route.request().url().endsWith(".png") ? "image/png" : "application/octet-stream", body: Buffer.from(png, "base64"),
  }));
}

async function expectNoOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

test("Messages page renders", async ({ page }) => {
  await expectPageToRender(page, { path: "/messages", expectedText: "Messages" });
});

for (const width of [320, 390, 768, 1280]) {
  test(`inbox, formatted email and linked media fit a ${width}px viewport`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await mockInbox(page);
    await page.goto("/messages");
    const list = page.getByRole("navigation", { name: "Message list" });
    const details = page.getByRole("article", { name: "Message details" });
    await expect(list).toBeVisible();
    if (width < 768) await expect(details).toBeHidden();
    await list.getByRole("button").first().click();
    await expect(details).toBeVisible();
    if (width < 768) await expect(list).toBeHidden();
    await expectNoOverflow(page);
    const email = page.frameLocator('iframe[title="Email content"]');
    await expect(email.getByText("Café event details")).toBeVisible();
    await expect(email.getByAltText("Inline logo")).toHaveJSProperty("naturalWidth", 1);
    const media = details.getByRole("region", { name: "Linked media" });
    await expect(media.locator("video, iframe, img")).toHaveCount(0);
    await media.getByText("Preview logo.png", { exact: true }).click();
    await expect(media.getByRole("img", { name: "logo.png", exact: true })).toBeVisible();
    await media.getByText("Preview stage-video.mp4", { exact: true }).click();
    await expect(media.locator("video")).toHaveAttribute("controls", "");
    await media.getByText("Preview stage-plan.pdf", { exact: true }).click();
    await expect(media.getByTitle("PDF: stage-plan.pdf")).toBeVisible();
    await expectNoOverflow(page);
    if (width < 768) {
      await page.getByRole("button", { name: "Back to inbox" }).click();
      await expect(list).toBeVisible();
      await expect(details).toBeHidden();
    }
  });
}

test("HTML is isolated and sanitized, remote images require an explicit click", async ({ page }) => {
  let remoteRequests = 0;
  await page.route("https://tracking.example.com/**", (route) => {
    remoteRequests++;
    return route.fulfill({ contentType: "image/png", body: Buffer.from(png, "base64") });
  });
  await mockInbox(page);
  await page.goto(`/messages?message=${firstId}`);
  const email = page.frameLocator('iframe[title="Email content"]');
  await expect(email.getByText("Café event details")).toBeVisible();
  await expect(email.locator("script, form, input, [onerror]")).toHaveCount(0);
  await expect(email.getByText("Unsafe link")).not.toHaveAttribute("href");
  await expect(email.getByText("Event website")).toHaveAttribute("rel", "noopener noreferrer");
  await expect(email.getByAltText("Remote logo")).not.toHaveAttribute("src");
  expect(remoteRequests).toBe(0);
  expect(await page.locator("body").getAttribute("data-compromised")).toBeNull();
  await page.getByRole("button", { name: "Load remote images" }).click();
  await expect(email.getByAltText("Remote logo")).toHaveAttribute("src", "https://tracking.example.com/pixel");
  await expect.poll(() => remoteRequests).toBeGreaterThan(0);
  await page.getByRole("button", { name: "Show plain text" }).click();
  await expect(page.getByRole("article").getByText("Café event details", { exact: false }).first()).toBeVisible();
});

test("mobile deep links open the message and preserve drafts separately", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockInbox(page);
  await page.goto(`/messages?message=${firstId}`);
  await expect(page.getByRole("article", { name: "Message details" })).toBeVisible();
  await page.getByRole("textbox", { name: "Reply", exact: true }).fill("Draft for first client");
  await page.getByRole("button", { name: "Back to inbox" }).click();
  await page.getByRole("button", { name: /Second message/ }).click();
  await expect(page.getByRole("textbox", { name: "Reply", exact: true })).toHaveValue("");
  await page.getByRole("button", { name: "Back to inbox" }).click();
  await page.getByRole("navigation", { name: "Message list" }).getByRole("button").first().click();
  await expect(page.getByRole("textbox", { name: "Reply", exact: true })).toHaveValue("Draft for first client");
});

test("compose and replies keep the existing JSON API and preserve failed drafts", async ({ page }) => {
  await mockInbox(page);
  await page.goto("/messages");
  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("combobox", { name: "To", exact: true }).fill("new@example.com");
  await page.getByRole("textbox", { name: "Subject", exact: true }).fill("Updated plan");
  await page.getByRole("textbox", { name: "Message", exact: true }).fill("Here is the plan.");
  await page.route("**/api/email/messages", (route) => route.request().method() === "POST"
    ? route.fulfill({ status: 500, json: { error: "send_failed" } }) : route.fallback());
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Failed to send message");
  await expect(page.getByRole("textbox", { name: "Message", exact: true })).toHaveValue("Here is the plan.");
  await page.route("**/api/email/messages", (route) => route.request().method() === "POST"
    ? route.fulfill({ status: 201, json: { ok: true } }) : route.fallback());
  const sent = page.waitForRequest((request) => request.method() === "POST" && new URL(request.url()).pathname === "/api/email/messages");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  expect((await sent).postDataJSON()).toEqual({ to_email: "new@example.com", subject: "Updated plan", body: "Here is the plan." });
  await expect(page.getByRole("button", { name: "New", exact: true })).toBeVisible();
  await page.getByRole("textbox", { name: "Reply", exact: true }).fill("Thanks for the update.");
  const reply = page.waitForRequest((request) => request.url().endsWith(`/${firstId}/reply`));
  await page.getByRole("button", { name: "Reply", exact: true }).click();
  expect((await reply).postDataJSON()).toEqual({ body: "Thanks for the update." });
});

for (const width of [320, 1280]) {
  test(`recipient autocomplete searches client names, companies and emails at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await mockInbox(page);
    await page.goto("/messages");
    await page.getByRole("button", { name: "New", exact: true }).click();
    const recipient = page.getByRole("combobox", { name: "To", exact: true });
    await recipient.fill("renee");
    await expect(page.getByRole("option")).toHaveCount(1);
    await expect(page.getByRole("option")).toContainText("Renée Client");
    await recipient.press("ArrowDown");
    await recipient.press("Enter");
    await expect(recipient).toHaveValue("renee@example.com");
    await expect(page.getByRole("listbox")).toBeHidden();
    await recipient.fill("lighting");
    await page.getByRole("option", { name: /alex@example.com/ }).click();
    await expect(recipient).toHaveValue("alex@example.com");
    await recipient.fill("alex@");
    await expect(page.getByRole("option")).toContainText("Alex Customer");
    await recipient.press("Escape");
    await expect(page.getByRole("listbox")).toBeHidden();
    await expect(recipient).toHaveValue("alex@");
    await expectNoOverflow(page);
  });
}

test("client lookup failure still allows a new email address", async ({ page }) => {
  await mockInbox(page);
  await page.route("**/api/clients", (route) => route.fulfill({ status: 500, json: {} }));
  await page.goto("/messages");
  await page.getByRole("button", { name: "New", exact: true }).click();
  const recipient = page.getByRole("combobox", { name: "To", exact: true });
  await recipient.fill("new@example.com");
  await expect(page.getByRole("status").filter({ hasText: "suggestions are unavailable" })).toBeVisible();
  await expect(recipient).toHaveValue("new@example.com");
  expect(await recipient.evaluate((input: HTMLInputElement) => input.checkValidity())).toBe(true);
});

const storedGigSaladBody = `R2lnU2FsYWQ6IGh0dHBzOi8vdHJhY2tpbmcuZ2lnc2FsYWQuY29tL3RyYWNraW5nL2NsaWNrP2Q9
bXhwZ2t6SEtjNWFHV1NMOVltSEZGR3FmOVU0VTNfMWlNc25jOWZ3WFdjeVRILTJmRkNubW5ndVBX
enVrdUdaVk9tSnVqODhienFlTk5kSXVGSHVzTE1KNUYyamNQbjJWQjhMVXI2ZGNfMlljZ3BibXdV
akJOeUVkelV3a0Jmc1Nud2c2d0lMQ19pS0VlMG9XTWlDM2RuUTEKCiMgUmdpIEUuIG1hZGUgc29t
ZSBjaGFuZ2VzCgpIaSBXYWRkZWxsIFNvdW5kIGFuZCBMaWdodHMsCgotIFRoZSBldmVudCBkZXRh
aWxzIGhhdmUgYmVlbiBjaGFuZ2VkIHRvOiBXZSdyZSBzcGVjaWZpY2FsbHkgc2Vla2luZyBhIHNw`;

test("existing GigSalad records display decoded subjects and bodies", async ({ page }) => {
  await mockInbox(page, [{ ...messages[0], subject: "=?utf-8?b?4pyP77iP?= Details in your lead have changed.", body: storedGigSaladBody }]);
  await page.goto("/messages");
  await expect(page.getByRole("article").getByRole("heading", { level: 3 })).toHaveText("✏️ Details in your lead have changed.");
  const details = page.getByRole("article");
  await expect(details).toContainText("Hi Waddell Sound and Lights,");
  await expect(details).toContainText("The event details have been changed to:");
  await expect(details).not.toContainText("R2lnU2FsYWQ6");
  await expect(details.getByRole("link", { name: /^https:\/\/tracking.gigsalad.com/ })).toBeVisible();
});

test("email display decodes MIME text while preserving normal and malformed content", () => {
  expect(decodeEmailHeader("=?utf-8?b?8J+UlA==?= New lead")).toBe("🔔 New lead");
  expect(decodeEmailHeader("Let us know how =?utf-8?b?d2XigJlyZQ==?= doing!")).toBe("Let us know how we’re doing!");
  expect(decodeEmailHeader("=?utf-8?Q?Ren=C3=A9e_?=\r\n =?utf-8?Q?Client?=")).toBe("Renée Client");
  expect(decodeEmailHeader("=?iso-8859-1?Q?Caf=E9?=")).toBe("Café");
  expect(decodeEmailHeader("=?unknown?b?aGVsbG8=?=")).toBe("=?unknown?b?aGVsbG8=?=");
  expect(decodeEmailBody(storedGigSaladBody)).toContain("Hi Waddell Sound and Lights,");
  expect(decodeEmailBody("Caf=C3=A9 event=\r\n details")).toBe("Café event details");
  expect(decodeEmailBody("Content-Type: text/plain; charset=iso-8859-1\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\nCaf=E9 event")).toBe("Café event");
  for (const body of ["Ordinary email text", "x=20 and y=30", "=?broken header", "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", "not-valid-base64==="]) {
    expect(decodeEmailBody(body)).toBe(body);
  }
});

test('email conversations label directions, collapse older and quoted content, and reply to the latest incoming', async ({ page }) => {
  await mockInbox(page);
  const history = Array.from({ length: 5 }, (_, index) => ({
    id: `message-${index}`, from_email: index % 2 ? 'office@example.com' : 'client@example.com',
    to_email: index % 2 ? 'client@example.com' : 'office@example.com', first_name: null, last_name: null,
    subject: 'Event', direction: index % 2 ? 'sent' : 'received', body: `Exchange ${index}`,
    created_at: `2026-12-${20 + index}T12:00:00Z`, sent_at: `2026-12-${20 + index}T12:00:00Z`,
    new_text: `Exchange ${index}`, has_quoted_history: false, has_raw_email: false,
  }));
  history[4] = { ...history[4], body: 'Correction: Friday, please.\nRegards, Renée\n> Old quoted question',
    new_text: 'Correction: Friday, please.\nRegards, Renée', has_quoted_history: true, has_raw_email: true };
  const conversation = { key: 'thread-one', messages: history, latest_incoming_id: 'message-4', needs_reply: true, history_incomplete: false };
  await page.route('**/api/email/messages', route => route.fulfill({ json: { messages: [...history, messages[1]], conversations: [conversation,
    { key: 'unrelated', messages: [{ ...messages[1], subject: 'Event' }], latest_incoming_id: messages[1].id, needs_reply: true, history_incomplete: true }] } }));
  await page.goto('/messages?message=message-4');
  const list = page.getByRole('navigation', { name: 'Message list' });
  await expect(list.getByRole('button')).toHaveCount(2);
  const thread = page.getByRole('region', { name: 'Email conversation history' });
  await expect(thread.getByRole('status')).toHaveText('Latest incoming message needs a reply.');
  await expect(thread.getByText('Received · Latest incoming message', { exact: true })).toContainText('Received');
  await expect(thread.getByText('Exchange 0', { exact: true })).toBeHidden();
  await expect(thread.getByText('Exchange 1', { exact: true })).toBeHidden();
  await expect(thread.getByText('Exchange 2', { exact: true })).toBeVisible();
  await expect(thread.getByText('Old quoted question', { exact: false })).toBeHidden();
  await expect(thread).toContainText('Correction: Friday, please.');
  await expect(thread).toContainText('Regards, Renée');
  await expect(thread.getByRole('link', { name: 'Download original email with attachments (.eml)' })).toHaveAttribute('href','/api/email/messages/message-4/original');
  await thread.getByText('Show full original and quoted history').click();
  await expect(thread.getByText('Old quoted question', { exact: false })).toBeVisible();
  await thread.locator('summary').filter({ hasText: 'Received · client@example.com' }).first().click();
  await expect(thread.getByText('Exchange 0', { exact: true })).toBeVisible();
  await page.getByRole('textbox', { name: 'Reply', exact: true }).fill('We will check Friday for you.');
  const request = page.waitForRequest(request => request.method() === 'POST' && request.url().endsWith('/message-4/reply'));
  await page.getByRole('button', { name: 'Reply', exact: true }).click();
  expect((await request).postDataJSON()).toEqual({ body: 'We will check Friday for you.' });
});

test('repeated refreshes show an external sent reply once and preserve a manual draft', async ({ page }) => {
  await mockInbox(page);
  const incoming = { ...messages[1], id: 'incoming', subject: 'Event', direction: 'received' };
  const outgoing = { ...incoming, id: 'outgoing', from_email: 'office@example.com', to_email: 'other@example.com', direction: 'sent',
    body: 'Sent from the business mailbox.', created_at: '2026-12-26T12:00:00Z' };
  let replied = false;
  let followup = false;
  await page.route('**/api/email/messages', route => {
    const newest = { ...incoming, id: 'new-incoming', body: 'A new incoming question.', created_at: '2026-12-27T12:00:00Z' };
    const history = followup ? [incoming,outgoing,newest] : replied ? [incoming,outgoing] : [incoming];
    return route.fulfill({ json: { messages: [...history].reverse(), conversations: [{ key: 'stable-thread', messages: history,
      latest_incoming_id: followup ? newest.id : incoming.id, needs_reply: followup || !replied, history_incomplete: false }] } });
  });
  await page.goto('/messages?message=incoming');
  const thread = page.getByRole('region', { name: 'Email conversation history' });
  const ai = page.getByRole('region', { name: 'Automatic reply draft', exact: true });
  await expect(ai).toBeVisible();
  await page.getByRole('textbox', { name: 'Reply', exact: true }).fill('My unsent follow-up');
  replied = true;
  await page.getByRole('button', { name: 'Refresh email' }).click();
  await expect(thread.getByRole('status')).toHaveText('A sent reply follows the latest incoming message.');
  await expect(thread.getByText('Sent from the business mailbox.', { exact: true })).toHaveCount(1);
  await expect(ai).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Reply', exact: true })).toHaveValue('My unsent follow-up');
  await page.getByRole('button', { name: 'Refresh email' }).click();
  await expect(thread.getByText('Sent from the business mailbox.', { exact: true })).toHaveCount(1);
  followup = true;
  await page.getByRole('button', { name: 'Refresh email' }).click();
  await expect(ai).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Reply', exact: true })).toHaveValue('My unsent follow-up');
});

test('sent-only email keeps manual follow-ups available without offering AI drafting', async ({ page }) => {
  await mockInbox(page, [{ ...messages[0], direction: 'sent', from_email: 'ryan@waddellsoundandlights.com' }]);
  const lookups: string[] = [];
  page.on('request', request => { if (request.url().includes('/api/reply-drafts/conversation')) lookups.push(request.url()); });
  await page.goto(`/messages?message=${firstId}`);
  await expect(page.getByText('This conversation contains sent messages only.')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Automatic reply draft', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Draft reply with AI', exact: true })).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Reply', exact: true })).toBeEnabled();
  expect(lookups).toHaveLength(0);
});

test('email does not offer AI drafting when the server marks the conversation ineligible', async ({ page }) => {
  await mockInbox(page);
  const incoming = messages[0];
  await page.route('**/api/email/messages', route => route.fulfill({ json: { email_enabled: true, messages: [incoming],
    conversations: [{ key: 'ineligible', messages: [incoming], latest_incoming_id: firstId, needs_reply: true, can_draft_reply: false, history_incomplete: false }] } }));
  await page.goto(`/messages?message=${firstId}`);
  await expect(page.getByRole('textbox', { name: 'Reply', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Automatic reply draft', exact: true })).toHaveCount(0);
});

test('test1 stays in one conversation and uses the configured sender instead of the login email', async ({ page }) => {
  const { buildEmailConversations } = await import('../../../server/contact/emailConversations.js');
  const rows = [
    { id: firstId, from_user_id: 'office', to_user_id: 'client', from_email: 'ryan@waddellsoundandlights.com', to_email: 'ryantechie53@gmail.com',
      subject: 'test1', body: 'This is a message.', email_message_id: '<stored-send@example.test>', created_at: '2026-12-27T23:15:57Z' },
    { id: 'incoming-test1', from_user_id: 'client', to_user_id: 'office', from_email: 'ryantechie53@gmail.com', to_email: 'ryan@waddellsoundandlights.com',
      subject: 'Re: test1', body: 'This is a reply.', email_in_reply_to: '<provider-replaced@example.test>', created_at: '2026-12-27T23:16:57Z' },
  ];
  const conversations = buildEmailConversations(rows, 'office');
  await mockInbox(page);
  await page.route('**/api/email/messages', route => route.fulfill({ json: { conversations,
    messages: conversations.flatMap(thread => thread.messages), sender: { address: 'ryan@waddellsoundandlights.com', name: 'Ryan Waddell' } } }));
  await page.goto(`/messages?message=${firstId}`);
  const list = page.getByRole('navigation', { name: 'Message list' });
  await expect(list.getByRole('button')).toHaveCount(1);
  await expect(list).toContainText('2 messages · Needs reply');
  const thread = page.getByRole('region', { name: 'Email conversation history' });
  await expect(thread).toContainText('This is a message.');
  await expect(thread).toContainText('This is a reply.');
  await expect(thread.getByText('From: ryan@waddellsoundandlights.com', { exact: true })).toBeVisible();
  await expect(thread).not.toContainText('From: office@example.com');
  await page.getByRole('textbox', { name: 'Reply', exact: true }).fill('Replying in the same thread.');
  const request = page.waitForRequest(request => request.method() === 'POST' && request.url().endsWith('/incoming-test1/reply'));
  await page.getByRole('button', { name: 'Reply', exact: true }).click();
  expect((await request).postDataJSON()).toEqual({ body: 'Replying in the same thread.' });
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await expect(page.locator('form').filter({ has: page.getByRole('combobox', { name: 'To', exact: true }) }))
    .toContainText('From: ryan@waddellsoundandlights.com');
});

async function formattedInbox(page: Page, input: string) {
  const { normalizeStoredEmail } = await import('../../../server/contact/emailMime.js');
  const { buildEmailConversations } = await import('../../../server/contact/emailConversations.js');
  const message = await normalizeStoredEmail({ id: firstId, from_user_id: 'client', to_user_id: 'office',
    from_email: 'client@example.test', to_email: 'office@example.test', first_name: 'Client', last_name: null,
    subject: 'Event services contract', body: input, email_message_id: '<latest@example.test>', created_at: '2026-12-26T12:00:00Z' });
  const conversations = buildEmailConversations([message], 'office');
  await mockInbox(page);
  await page.route('**/api/email/messages',route=>route.fulfill({json:{messages:conversations.flatMap(item=>item.messages),conversations}}));
  await page.goto(`/messages?message=${firstId}`);
  return page.getByRole('region',{name:'Email conversation history'});
}

test('platform members send internal messages with their account identity and no email signature', async ({ page }) => {
  await mockInbox(page);
  const platformMessage = { ...messages[1], id: firstId, delivery_channel: 'platform', subject: 'Internal conversation', body: '<p>Literal platform text</p>' };
  await page.route('**/api/email/messages', route => route.request().method() === 'POST'
    ? route.fulfill({ status: 201, json: { ok: true, delivery_channel: 'platform' } })
    : route.fulfill({ json: { messages: [platformMessage], email_enabled: false, sender: null, email_signature: '' } }));
  await page.goto(`/messages?message=${firstId}`);
  await expect(page.getByText('Messages are delivered here on the platform to registered users.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Instagram', exact: true })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Automatic reply draft' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Email signature added when sent' })).toHaveCount(0);
  const history = page.getByRole('region', { name: 'Email conversation history' });
  await expect(history).toContainText('Delivered on the platform');
  await expect(history).toContainText('<p>Literal platform text</p>');
  await expect(history.locator('iframe')).toHaveCount(0);
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await page.getByRole('textbox', { name: 'To', exact: true }).fill('member@example.test');
  await page.getByRole('textbox', { name: 'Subject', exact: true }).fill('Internal subject');
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Keep this on the platform.');
  const request = page.waitForRequest(request => request.method() === 'POST' && new URL(request.url()).pathname === '/api/email/messages');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  expect((await request).postDataJSON()).toEqual({ to_email: 'member@example.test', subject: 'Internal subject', body: 'Keep this on the platform.' });
});

test('email composers show the signature separately and submit the typed reply once', async ({ page }) => {
  await mockInbox(page);
  await page.route('**/api/email/messages', route => route.fulfill({ json: { messages, email_enabled: true,
    sender: { address: 'ryan@waddellsoundandlights.com' }, email_signature: 'Ryan Waddell\nWaddell Sound & Lights' } }));
  await page.goto(`/messages?message=${firstId}`);
  const footer = page.getByRole('region', { name: 'Email signature added when sent' });
  await expect(footer).toContainText('Ryan Waddell');
  await page.getByRole('textbox', { name: 'Reply', exact: true }).fill('My reply.');
  const request = page.waitForRequest(request => request.method() === 'POST' && request.url().endsWith(`/${firstId}/reply`));
  await page.getByRole('button', { name: 'Reply', exact: true }).click();
  expect((await request).postDataJSON()).toEqual({ body: 'My reply.' });
});
for(const width of [320,1280]) {
  test(`mixed prose and an HTML inventory table render as cells at ${width}px`,async({page})=>{
    const { mixedTable } = await import('../../../server/contact/fixtures/emailFormats.js');
    await page.setViewportSize({width,height:900});
    const thread=await formattedInbox(page,mixedTable);
    const email=thread.frameLocator('iframe[title="Email content"]').first();
    await expect(email.getByText('The following Items were checked IN for you:')).toBeVisible();
    await expect(email.getByRole('columnheader',{name:'Part Number'})).toBeVisible();
    await expect(email.getByRole('cell',{name:'RADIO UHF'})).toBeVisible();
    await expect(email.getByRole('row')).toHaveCount(2);
    expect(await thread.locator('iframe[title="Email content"]').first().evaluate(frame=>frame.getBoundingClientRect().height)).toBeLessThan(320);
    await expectNoOverflow(page);
  });
}
test('legacy Outlook multipart displays decoded text and separate, attributed historical replies',async({page})=>{
  const { brokenOutlookMultipart } = await import('../../../server/contact/fixtures/emailFormats.js');
  const thread=await formattedInbox(page,brokenOutlookMultipart());
  const latest=thread.frameLocator('iframe[title="Email content"]').first();
  await expect(latest.getByText('Printer working!!!',{exact:true})).toBeVisible();
  await expect(latest.getByText('No worries.',{exact:false})).toHaveCount(0);
  await expect(latest.getByRole('link',{name:'Portfolio'})).toHaveAttribute('href','https://example.test/portfolio');
  const quotes=thread.getByRole('region',{name:'Earlier messages quoted in this email'});
  await expect(quotes.locator('summary')).toHaveCount(2);
  await expect(quotes.locator('summary').nth(0)).toContainText('office@example.test');
  await expect(quotes.locator('summary').nth(1)).toContainText('client@example.test');
  await quotes.locator('summary').nth(1).click();
  const prior=quotes.locator('details').nth(1).frameLocator('iframe[title="Email content"]');
  await expect(prior.getByText('No worries. My printer is not working yet.',{exact:true})).toBeVisible();
  await expect(prior.getByText('I attached the event services contract.',{exact:false})).toHaveCount(0);
  await quotes.locator('summary').nth(0).click();
  await expect(quotes.locator('details').nth(0).frameLocator('iframe[title="Email content"]').getByText('I attached the event services contract.',{exact:false})).toBeVisible();
  await expect(thread.getByText('Content-Transfer-Encoding: base64',{exact:false})).toHaveCount(0);
  expect(await thread.locator('iframe[title="Email content"]').first().evaluate(frame=>frame.getBoundingClientRect().height)).toBeLessThan(300);
});
test('Gmail replies show the newest question and retain two individually readable older messages',async({page})=>{
  const { gmailHtml }=await import('../../../server/contact/fixtures/emailFormats.js');
  const thread=await formattedInbox(page,gmailHtml);
  const latest=thread.frameLocator('iframe[title="Email content"]').first();
  await expect(latest.getByText('Friday works. Can you add two microphones?',{exact:true})).toBeVisible();
  await expect(latest.getByText('Could you confirm the event date?',{exact:true})).toHaveCount(0);
  const quotes=thread.getByRole('region',{name:'Earlier messages quoted in this email'});
  await expect(quotes.locator('summary')).toHaveCount(2);
  await quotes.locator('summary').nth(1).click();
  await expect(quotes.locator('details').nth(1).frameLocator('iframe[title="Email content"]').getByText('Could you confirm the event date?',{exact:true})).toBeVisible();
});
