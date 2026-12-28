import { test, expect, type Page } from '@playwright/test';
const incomingId = '11111111-1111-4111-8111-111111111111';
const id = '22222222-2222-4222-8222-222222222222';
async function setup(page: Page, channel: 'email' | 'instagram') {
  let draft = { id, channel, conversation_key: 'business:thread', source_id: channel === 'email' ? incomingId : 't_thread', incoming_id: incomingId,
    recipient: channel === 'email' ? 'client@example.com' : '456', revision: 1, status: 'pending', body: 'What date and venue do you have in mind?', missing_information: ['Check availability first.'], error: '' };
  const actions: { path: string; body: Record<string, unknown> }[] = [];
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url()); const path = url.pathname;
    if (path === '/api/auth/me') return route.fulfill({ json: { user: { id: 'office', email: 'office@example.com' } } });
    if (path === '/api/email/messages') return route.fulfill({ json: { messages: [{ id: incomingId, from_email: 'client@example.com', to_email: 'office@example.com', direction: 'received', subject: 'Show', body: 'Can you help with my event?', created_at: '2026-12-26T12:00:00Z' }] } });
    if (path === '/api/instagram/conversations') return route.fulfill({ json: { conversations: [{ id: 't_thread', participant: { id: '456', username: 'client' } }], next_cursor: null } });
    if (path === '/api/instagram/conversations/t_thread/messages') return route.fulfill({ json: { conversation: { id: 't_thread', participant: { id: '456', username: 'client' } }, messages: [{ id: incomingId, direction: 'received', text: 'Can you help with my event?', created_at: '2026-12-26T12:00:00Z', attachments: [] }] } });
    if (path === '/api/reply-drafts') return route.fulfill({ json: { pending_count: 1, enabled: true, drafts: [draft] } });
    if (path === '/api/reply-drafts/conversation') return route.fulfill({ json: { draft, conversation_key: draft.conversation_key } });
    if (path === '/api/email-ai-jobs' && route.request().method() === 'POST') {
      const input = route.request().postDataJSON().input;
      const suffix = input.action;
      const legacyPath = suffix === 'draft' ? '/api/reply-drafts/draft' : `/api/reply-drafts/${id}/${suffix}`;
      actions.push({ path: legacyPath, body: input });
      const text = suffix === 'draft' ? 'What date is your event?' : suffix === 'revise' ? 'We would be glad to help. What date is your event?' : 'What is your event date?';
      draft = { ...draft, status: 'pending', body: text, revision: draft.revision + 1 };
      return route.fulfill({ status: 202, json: { job: { id: 'job-test', kind: 'reply', status: 'completed', input, result: draft } } });
    }
    if (path === '/api/reply-drafts/draft') { actions.push({ path, body: route.request().postDataJSON() }); draft = { ...draft, status: 'pending', body: 'What date is your event?', revision: draft.revision + 1 }; return route.fulfill({ json: { draft } }); }
    if (path.startsWith(`/api/reply-drafts/${id}`)) {
      const body = route.request().postDataJSON(); actions.push({ path, body });
      if (route.request().method() === 'PATCH') draft = { ...draft, body: body.body, revision: draft.revision + 1 };
      if (path.endsWith('/approve-and-send')) {
        expect(body.confirm).toBe(true); expect(body.body).toBe(draft.body); expect(body.revision).toBe(draft.revision);
        expect(body.recipient).toBe(draft.recipient); expect(body.incoming_id).toBe(incomingId); expect(body.conversation_key).toBe(draft.conversation_key); expect(body.channel).toBe(channel);
        draft = { ...draft, status: 'sent' };
      }
      if (path.endsWith('/dismiss')) draft = { ...draft, status: 'dismissed', revision: draft.revision + 1 };
      if (path.endsWith('/regenerate')) draft = { ...draft, status: 'pending', body: 'What is your event date?', revision: draft.revision + 1 };
      if (path.endsWith('/revise')) { expect(body.instruction).toBe('Make it warmer and shorter.'); draft = { ...draft, status: 'pending', body: 'We would be glad to help. What date is your event?', revision: draft.revision + 1 }; }
      return route.fulfill({ json: { draft } });
    }
    return route.fulfill({ json: {} });
  });
  await page.goto(`/messages${channel === 'instagram' ? '?channel=instagram' : ''}`);
  return { actions, completeReply: (body: string) => { draft = { ...draft, body, status: 'pending', revision: draft.revision + 1 }; return draft; }, setUnknown: () => { draft = { ...draft, status: 'unknown', error: 'Delivery is uncertain. Check provider status; retry blocked.' }; } };
}
for (const channel of ['email','instagram'] as const) {
  test(`${channel}: automatic editable unsent draft requires review, save and exact approval`, async ({ page }) => {
    const { actions } = await setup(page, channel);
    const panel = page.getByRole('region', { name: 'Automatic reply draft', exact: true });
    await expect(panel.getByRole('textbox', { name: 'Automatic draft reply' })).toHaveValue('What date and venue do you have in mind?');
    await expect(page.getByText('1 pending reply drafts · Enabled')).toBeVisible();
    expect(actions.length).toBe(0);
    await panel.getByRole('textbox', { name: 'Automatic draft reply' }).fill('What venue is your event at?');
    await expect(panel.getByRole('button', { name: 'Approve and send draft' })).toBeDisabled();
    await panel.getByRole('button', { name: 'Save draft edits' }).click();
    await expect(panel.getByRole('button', { name: 'Approve and send draft' })).toBeEnabled();
    page.once('dialog', dialog => dialog.dismiss());
    await panel.getByRole('button', { name: 'Approve and send draft' }).click();
    expect(actions.some(item => item.path.endsWith('/approve-and-send'))).toBe(false);
    page.once('dialog', dialog => dialog.accept());
    await panel.getByRole('button', { name: 'Approve and send draft' }).click();
    await expect(panel.getByText('Draft status: sent · sent after approval')).toBeVisible();
    expect(actions.filter(item => item.path.endsWith('/approve-and-send')).length).toBe(1);
  });
}
test('regeneration, dismissal and unknown outcomes do not send automatically', async ({ page }) => {
  const f = await setup(page, 'email');
  const panel = page.getByRole('region', { name: 'Automatic reply draft', exact: true });
  await panel.getByRole('button', { name: 'Regenerate draft' }).click();
  await expect(panel.getByRole('textbox', { name: 'Automatic draft reply' })).toHaveValue('What is your event date?');
  await panel.getByRole('button', { name: 'Dismiss draft' }).click();
  await expect(panel.getByText('Draft status: dismissed')).toBeVisible();
  f.setUnknown();
  await expect(panel.getByText('Draft status: unknown')).toBeVisible({ timeout: 10000 });
  await expect(panel.getByRole('button', { name: 'Approve and send draft' })).toBeDisabled();
  expect(f.actions.filter(item => item.path.endsWith('/approve-and-send')).length).toBe(0);
  await expect(page.getByRole('textbox', { name: 'Reply', exact: true })).toBeEnabled();
});
test('manual drafting works while automatic drafting is disabled and model revisions stay unsent', async ({ page }) => {
  const setupResult = await setup(page, 'email');
  await page.route('**/api/reply-drafts/conversation?*', route => route.fulfill({ json: { draft: null, conversation_key: 'business:thread' } }));
  await page.reload();
  const panel = page.getByRole('region', { name: 'Automatic reply draft', exact: true });
  await panel.getByRole('button', { name: 'Draft reply with AI' }).click();
  await expect(panel.getByRole('textbox', { name: 'Automatic draft reply' })).toHaveValue('What date is your event?');
  await panel.getByLabel('Ask the model to revise this draft').fill('Make it warmer and shorter.');
  await panel.getByRole('button', { name: 'Revise draft' }).click();
  await expect(panel.getByRole('textbox', { name: 'Automatic draft reply' })).toHaveValue('We would be glad to help. What date is your event?');
  expect(setupResult.actions.some(item => item.path.endsWith('/approve-and-send'))).toBe(false);
  expect(setupResult.actions.map(item => item.path)).toContain('/api/reply-drafts/draft');
});
test('drafting failure leaves the manual reply form usable', async ({ page }) => {
  await setup(page, 'email');
  await page.route('**/api/reply-drafts/conversation?*', route => route.fulfill({ status: 503, json: { error: 'Model service is unavailable. Manual replies work.' } }));
  await page.reload();
  await expect(page.getByRole('alert').filter({ hasText: 'Model service is unavailable' })).toBeVisible();
  await page.getByRole('textbox', { name: 'Reply', exact: true }).fill('Manual reply');
  await expect(page.getByRole('textbox', { name: 'Reply', exact: true })).toHaveValue('Manual reply');
});


test('reply generation completes after leaving Messages and is ready for review on return', async ({ page }) => {
  const fixture = await setup(page, 'email');
  const jobId = '55555555-5555-4555-8555-555555555555';
  let job: Record<string, unknown> | null = null;
  await page.route('**/api/email-ai-jobs', route => {
    job = { id: jobId, kind: 'reply', status: 'queued', input: route.request().postDataJSON().input, result: null };
    return route.fulfill({ status: 202, json: { job } });
  });
  await page.route('**/api/email-ai-jobs/latest?*', route => route.fulfill({ json: { job } }));
  await page.route(`**/api/email-ai-jobs/${jobId}`, route => route.fulfill({ json: { job } }));
  const panel = page.getByRole('region', { name: 'Automatic reply draft', exact: true });
  await panel.getByRole('button', { name: 'Regenerate draft', exact: true }).click();
  await expect(panel.getByText(/running in the background/)).toBeVisible();
  await page.goto('/about');
  job = { ...job, status: 'completed', result: fixture.completeReply('A completed background reply.') };
  await page.goto('/messages');
  await expect(panel.getByRole('textbox', { name: 'Automatic draft reply' })).toHaveValue('A completed background reply.');
  await expect(panel.getByRole('button', { name: 'Approve and send draft', exact: true })).toBeEnabled();
  expect(fixture.actions.some(action => action.path.endsWith('/approve-and-send'))).toBe(false);
});

 test('missing draft schema shows setup guidance, backs off, and keeps manual reply usable', async ({ page }) => {
  await setup(page, 'instagram');
  let polls = 0;
  const unavailable = { available: false, enabled: false, drafts: [], pending_count: 0, draft: null,
    error: 'Reply drafting needs database setup. Manual replies remain available.' };
  await page.route('**/api/reply-drafts**', route => { polls += 1; return route.fulfill({ json: unavailable }); });
  await page.reload();
  const panel = page.getByRole('region', { name: 'Automatic reply draft', exact: true });
  await expect(panel.getByRole('alert')).toContainText('needs database setup');
  await expect(panel.getByRole('button', { name: 'Draft reply with AI' })).toBeDisabled();
  await expect(page.getByRole('textbox', { name: 'Instagram reply', exact: true })).toBeEnabled();
  const initial = polls;
  await page.clock.install();
  await page.clock.fastForward(15000);
  expect(polls).toBe(initial);
});
