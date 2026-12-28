import { expect, test, type Page } from '@playwright/test';

async function setup(page: Page) {
  const generations: Record<string, string>[] = [];
  const sends: Record<string, string>[] = [];
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/auth/me') return route.fulfill({ json: { user: { id: 'office', email: 'login@example.test' } } });
    if (path === '/api/email/messages') {
      if (route.request().method() === 'POST') {
        sends.push(route.request().postDataJSON());
        return route.fulfill({ status: 201, json: { ok: true, delivery_channel: 'email' } });
      }
      return route.fulfill({ json: { messages: [], email_enabled: true, email_signature: 'Ryan Waddell\nWaddell Sound & Lights',
        sender: { address: 'ryan@waddellsoundandlights.com', name: 'Ryan Waddell' } } });
    }
    if (path === '/api/clients') return route.fulfill({ json: { clients: [{ email: 'client@example.test', first_name: 'Client' }] } });
    if (path === '/api/reply-drafts') return route.fulfill({ json: { drafts: [], pending_count: 0, enabled: false } });
    if (path === '/api/reply-drafts/compose') {
      const input = route.request().postDataJSON();
      generations.push(input);
      return route.fulfill({ json: { draft: { subject: input.instruction ? 'Short introduction' : 'Sound and lighting for your event',
        body: input.instruction ? 'What date and venue are you planning?' : 'We would be glad to discuss sound and lighting for your event. What date and venue are you planning?',
        missing_information: ['Confirm the event details before making commitments.'] } } });
    }
    return route.fulfill({ json: {} });
  });
  await page.goto('/messages');
  await expect(page.getByText('No messages yet.')).toBeVisible();
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await page.getByRole('combobox', { name: 'To', exact: true }).fill('client@example.test');
  await page.getByRole('combobox', { name: 'To', exact: true }).press('ArrowDown');
  await page.getByRole('combobox', { name: 'To', exact: true }).press('Enter');
  const panel = page.getByRole('region', { name: 'New email draft', exact: true });
  await panel.getByText('Draft email with AI', { exact: true }).click();
  return { panel, generations, sends };
}

test('a prompt drafts a new email, reuses the revision editor and sends only the explicitly approved email', async ({ page }) => {
  const { panel, generations, sends } = await setup(page);
  await panel.getByRole('textbox', { name: 'Email prompt', exact: true }).fill('Introduce our sound and lighting services and ask about the date and venue.');
  await panel.getByRole('button', { name: 'Generate email draft' }).click();
  await expect(panel.getByRole('textbox', { name: 'Subject', exact: true })).toHaveValue('Sound and lighting for your event');
  await expect(panel).toContainText('Confirm the event details before making commitments.');
  await expect(panel.getByRole('region', { name: 'Email signature added when sent' })).toContainText('Ryan Waddell');
  expect(generations).toHaveLength(1);
  expect(sends).toHaveLength(0);
  await panel.getByRole('textbox', { name: 'Subject', exact: true }).fill('Edited subject');
  await panel.getByRole('textbox', { name: 'Message', exact: true }).fill('My edited draft.');
  await panel.getByLabel('Ask the model to revise this draft').fill('Make it shorter.');
  await panel.getByRole('button', { name: 'Revise draft' }).click();
  await expect(panel.getByRole('textbox', { name: 'Message', exact: true })).toHaveValue('What date and venue are you planning?');
  expect(generations[1]).toMatchObject({ instruction: 'Make it shorter.', subject: 'Edited subject', body: 'My edited draft.', to_email: 'client@example.test' });
  await panel.getByRole('button', { name: 'Regenerate draft' }).click();
  await expect(panel.getByRole('textbox', { name: 'Subject', exact: true })).toHaveValue('Sound and lighting for your event');
  expect(generations).toHaveLength(3);
  expect(sends).toHaveLength(0);
  await panel.getByRole('textbox', { name: 'Subject', exact: true }).fill('Reviewed introduction');
  await panel.getByRole('textbox', { name: 'Message', exact: true }).fill('The exact email I want to send.');
  const approve = page.getByRole('button', { name: 'Approve and send email', exact: true });
  page.once('dialog', dialog => dialog.dismiss());
  await approve.click();
  expect(sends).toHaveLength(0);
  page.once('dialog', dialog => {
    expect(dialog.message()).toContain('client@example.test');
    expect(dialog.message()).toContain('Reviewed introduction');
    expect(dialog.message()).toContain('The exact email I want to send.');
    expect(dialog.message()).toContain('Ryan Waddell');
    return dialog.accept();
  });
  await approve.click();
  await expect(page.getByRole('button', { name: 'New', exact: true })).toBeVisible();
  expect(sends).toEqual([{ to_email: 'client@example.test', subject: 'Reviewed introduction', body: 'The exact email I want to send.',
    expected_email_signature: 'Ryan Waddell\nWaddell Sound & Lights', expected_from_address: 'ryan@waddellsoundandlights.com' }]);
});

for (const incomplete of [false, true]) {
  test(`${incomplete ? 'incomplete output' : 'a generation failure'} preserves the current subject, message and recipient`, async ({ page }) => {
    const { panel, sends } = await setup(page);
    await page.route('**/api/reply-drafts/compose', route => route.fulfill(incomplete
      ? { json: { draft: { subject: 'Partial output' } } }
      : { status: 503, json: { error: 'Email drafting is unavailable. Your existing text is preserved.' } }));
    await panel.getByRole('textbox', { name: 'Subject', exact: true }).fill('Keep my subject');
    await panel.getByRole('textbox', { name: 'Message', exact: true }).fill('Keep my message.');
    await panel.getByRole('textbox', { name: 'Email prompt', exact: true }).fill('Improve the draft.');
    await panel.getByRole('button', { name: 'Generate email draft' }).click();
    await expect(panel.getByRole('alert')).toContainText('preserved');
    await expect(panel.getByRole('textbox', { name: 'Subject', exact: true })).toHaveValue('Keep my subject');
    await expect(panel.getByRole('textbox', { name: 'Message', exact: true })).toHaveValue('Keep my message.');
    await expect(page.getByRole('combobox', { name: 'To', exact: true })).toHaveValue('client@example.test');
    await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeEnabled();
    expect(sends).toHaveLength(0);
  });
}

test('dismissing an AI email does not send, and generation is unavailable to platform-only users', async ({ page }) => {
  const { panel, sends } = await setup(page);
  await panel.getByRole('textbox', { name: 'Email prompt', exact: true }).fill('Write an introduction.');
  await panel.getByRole('button', { name: 'Generate email draft' }).click();
  await panel.getByRole('button', { name: 'Dismiss draft', exact: true }).click();
  await expect(panel.getByRole('textbox', { name: 'Message', exact: true })).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeDisabled();
  expect(sends).toHaveLength(0);
  await page.route('**/api/email/messages', route => route.fulfill({ json: { messages: [], email_enabled: false, sender: null, email_signature: '' } }));
  await page.reload();
  await expect(page.getByText('Messages are delivered here on the platform to registered users.')).toBeVisible();
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await expect(page.getByRole('region', { name: 'New email draft', exact: true })).toHaveCount(0);
  await expect(page.getByText('Draft email with AI', { exact: true })).toHaveCount(0);
});
