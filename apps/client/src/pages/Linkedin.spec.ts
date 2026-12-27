import { test, expect } from '@playwright/test';
test('privacy policy is public, readable and linked in the footer', async ({ page }, testInfo) => {
  await page.route('**/api/**', route => route.fulfill({ json: { user: null } }));
  await page.goto('/privacy');
  await expect(page.getByRole('heading', { name: 'Privacy policy', exact: true })).toBeVisible();
  await expect(page.getByText('I keep the information I need to plan and run your show. I don’t sell your personal information.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Contact me', exact: true })).toHaveAttribute('href', '/contact');
  await expect(page.locator('footer').getByRole('link', { name: 'Privacy policy' })).toHaveAttribute('href', '/privacy');
  await page.screenshot({ path: testInfo.outputPath('privacy.png'), fullPage: true });
});
