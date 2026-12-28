import { expect, test } from '@playwright/test';

test('overhead expenses save cents and PDFs, manage categories, and link show costs', async ({ page }) => {
  const categories = [{ id: 'equipment', name: 'Equipment' }, { id: 'supplies', name: 'Supplies' }];
  const expenses: { id: string; name: string; category: string; category_name: string; amount_cents: number; incurred_on: string; receipt_filename: string | null }[] = [];
  await page.route('**/api/**', route => route.fulfill({ json: new URL(route.request().url()).pathname === '/api/auth/me' ? { user: { id: 'admin', email: 'admin@example.test' } } : { ok: true } }));
  await page.route('**/api/expenses/categories', async route => {
    if (route.request().method() === 'POST') { categories.push({ id: 'markers', name: route.request().postDataJSON().name }); return route.fulfill({ status: 201, json: { category: categories.at(-1) } }); }
    return route.fulfill({ json: { categories } });
  });
  await page.route('**/api/expenses/categories/*', route => {
    const id = new URL(route.request().url()).pathname.split('/').at(-1);
    const row = categories.find(item => item.id === id)!;
    if (route.request().method() === 'PUT') row.name = route.request().postDataJSON().name;
    if (route.request().method() === 'DELETE') categories.splice(categories.indexOf(row), 1);
    return route.fulfill({ json: { ok: true, category: row } });
  });
  let creates = 0;
  await page.route('**/api/expenses', route => {
    if (route.request().method() === 'POST') {
      creates++;
      const data = route.request().postDataJSON(); expect(data.amount_cents).toBe(12345);
      expenses.push({ ...data, id: 'expense-one', category_name: 'Equipment', receipt_filename: null });
      return route.fulfill({ status: 201, json: { expense: expenses[0] } });
    }
    return route.fulfill({ json: { expenses } });
  });
  await page.route('**/api/expenses/expense-one/receipt', route => {
    expect(route.request().method()).toBe('PUT');
    expect(route.request().headers()['content-type']).toContain('multipart/form-data');
    expenses[0].receipt_filename = 'proof.pdf';
    return route.fulfill({ json: { receipt_filename: 'proof.pdf' } });
  });
  await page.route('**/api/expenses/expense-one', route => {
    if (route.request().method() === 'DELETE') expenses.splice(0, 1);
    return route.fulfill({ json: { ok: true } });
  });
  await page.route('**/api/analytics/business?year=all', route => route.fulfill({ json: { shows: [{ id: 'show-one', title: 'Concert', date: '2026-01-01', expenses: [{ name: 'Crew', amount_cents: 20000 }] }] } }));
  await page.goto('/expenses');
  await page.getByLabel('Expense name', { exact: true }).fill('New microphone');
  await page.getByLabel('Category', { exact: true }).selectOption('equipment');
  await page.getByLabel('Amount ($)', { exact: true }).fill('123.45');
  await page.getByLabel('Date incurred').fill('2026-01-01');
  await page.getByLabel('PDF receipt (up to 15 MB)').setInputFiles({ name: 'proof.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\nproof') });
  await page.getByRole('button', { name: 'Save expense', exact: true }).click();
  await expect(page.getByText('Overhead expense saved.', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Download PDF: proof.pdf' })).toHaveAttribute('href', '/api/expenses/expense-one/receipt');
  await expect(page.getByText('Total: $123.45', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'New microphone' })).toBeVisible();
  await page.getByText('Manage categories', { exact: true }).click();
  await page.getByLabel('New category', { exact: true }).fill('Markers');
  await page.getByRole('button', { name: 'Add category', exact: true }).click();
  await expect(page.getByLabel('Category', { exact: true }).getByRole('option', { name: 'Markers' })).toHaveCount(1);
  await page.getByText('Manage categories', { exact: true }).click();
  await page.getByLabel('Category name: Markers', { exact: true }).fill('Markers & tape');
  await page.getByRole('button', { name: 'Rename Markers', exact: true }).click();
  await expect(page.getByLabel('Category', { exact: true }).getByRole('option', { name: 'Markers & tape' })).toHaveCount(1);
  await page.getByRole('button', { name: 'Show expenses', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Concert', exact: true })).toHaveAttribute('href', '/shows/show-one');
  await expect(page.getByText('Crew', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Overhead', exact: true }).click();
  page.on('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Delete expense', exact: true }).click();
  await expect(page.getByText('No overhead expenses for this selection.', { exact: true })).toBeVisible();
  expect(creates).toBe(1);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('a failed PDF upload preserves the saved expense and retries without duplicating it', async ({ page }) => {
  await page.route('**/api/**', route => route.fulfill({ json: new URL(route.request().url()).pathname === '/api/auth/me' ? { user: { id: 'admin', email: 'admin@example.test' } } : { ok: true } }));
  await page.route('**/api/expenses/categories', route => route.fulfill({ json: { categories: [{ id: 'equipment', name: 'Equipment' }] } }));
  let creates = 0; let updates = 0;
  await page.route('**/api/expenses', route => {
    if (route.request().method() === 'POST') { creates++; return route.fulfill({ status: 201, json: { expense: { id: 'expense-one' } } }); }
    return route.fulfill({ json: { expenses: [] } });
  });
  await page.route('**/api/expenses/expense-one', route => { updates++; return route.fulfill({ json: { expense: { id: 'expense-one' } } }); });
  let uploads = 0;
  await page.route('**/api/expenses/expense-one/receipt', route => { uploads++; return route.fulfill(uploads === 1 ? { status: 500, json: { error: 'Please retry.' } } : { json: { receipt_filename: 'proof.pdf' } }); });
  await page.goto('/expenses');
  await page.getByLabel('Expense name', { exact: true }).fill('Microphone');
  await page.getByLabel('Category', { exact: true }).selectOption('equipment');
  await page.getByLabel('Amount ($)', { exact: true }).fill('10.00');
  await page.getByLabel('PDF receipt (up to 15 MB)').setInputFiles({ name: 'proof.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\nproof') });
  await page.getByRole('button', { name: 'Save expense', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Expense saved. PDF upload failed: Please retry.');
  await expect(page.getByLabel('Expense name', { exact: true })).toHaveValue('Microphone');
  await page.getByRole('button', { name: 'Save expense', exact: true }).click();
  await expect(page.getByText('Overhead expense saved.', { exact: true })).toBeVisible();
  expect(creates).toBe(1); expect(updates).toBe(1); expect(uploads).toBe(2);
});
