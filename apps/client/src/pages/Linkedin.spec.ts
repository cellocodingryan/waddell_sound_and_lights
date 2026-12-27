import { test, expect } from '@playwright/test';
test('privacy draft is public and linked in the footer', async ({ page }) => {
  await page.route('**/api/**', route => route.fulfill({ json: { user: null } }));
  await page.goto('/privacy');
  await expect(page.getByRole('heading', { name: 'Privacy policy', exact: true })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Draft for business review' })).toBeVisible();
  await expect(page.locator('footer').getByRole('link', { name: 'Privacy policy' })).toHaveAttribute('href', '/privacy');
});
