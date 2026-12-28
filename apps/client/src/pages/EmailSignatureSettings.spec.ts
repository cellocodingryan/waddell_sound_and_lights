import { expect, test } from '@playwright/test';
import { expectPageToRender } from '../test/pageSmoke';

for (const emailEnabled of [true, false]) {
  test(`personal email signature saves, reloads and clears for ${emailEnabled ? 'master' : 'platform'} users`, async ({ page }) => {
    await expectPageToRender(page, { path: '/settings', expectedText: 'Settings' });
    let signature = '';
    await page.route('**/api/settings/email', route => {
      if (route.request().method() === 'PUT') {
        const payload = route.request().postDataJSON();
        expect(Object.keys(payload)).toEqual(['email_signature']);
        signature = payload.email_signature.trim();
      }
      return route.fulfill({ json: { email_signature: signature, email_enabled: emailEnabled,
        sender: emailEnabled ? { address: 'ryan@waddellsoundandlights.com' } : null } });
    });
    await page.goto('/settings?tab=email');
    const section = page.getByRole('region', { name: 'Email signature settings' });
    const input = section.getByRole('textbox', { name: 'Signature', exact: true });
    await expect(input).toHaveValue('');
    await input.fill('Ryan Waddell\nWaddell Sound & Lights\n<b>Literal text</b>');
    await expect(section.locator('pre')).toHaveText('Ryan Waddell\nWaddell Sound & Lights\n<b>Literal text</b>');
    await expect(section.locator('pre b')).toHaveCount(0);
    await section.getByRole('button', { name: 'Save signature' }).click();
    await expect(section.getByRole('status')).toHaveText('Email signature saved.');
    await page.reload();
    await expect(input).toHaveValue(signature);
    await expect(section).toContainText(emailEnabled ? 'ryan@waddellsoundandlights.com' : 'Your account sends messages on the platform.');
    await input.fill('');
    await section.getByRole('button', { name: 'Save signature' }).click();
    await expect(section.getByRole('status')).toHaveText('Email signature saved.');
    await page.reload();
    await expect(input).toHaveValue('');
  });
}

test('a failed signature save preserves the edit for retry', async ({ page }) => {
  await expectPageToRender(page, { path: '/settings', expectedText: 'Settings' });
  await page.route('**/api/settings/email', route => route.request().method() === 'PUT'
    ? route.fulfill({ status: 500, json: { error: 'Could not save your email signature.' } })
    : route.fulfill({ json: { email_signature: 'Original', email_enabled: true, sender: { address: 'ryan@waddellsoundandlights.com' } } }));
  await page.goto('/settings?tab=email');
  const section = page.getByRole('region', { name: 'Email signature settings' });
  await section.getByRole('textbox', { name: 'Signature', exact: true }).fill('Keep my changes');
  await section.getByRole('button', { name: 'Save signature' }).click();
  await expect(section.getByRole('alert')).toHaveText('Could not save your email signature.');
  await expect(section.getByRole('textbox', { name: 'Signature', exact: true })).toHaveValue('Keep my changes');
  await expect(section.getByRole('button', { name: 'Save signature' })).toBeEnabled();
});
