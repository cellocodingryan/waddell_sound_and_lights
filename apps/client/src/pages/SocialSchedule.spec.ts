import { expect, test } from '@playwright/test';
import { expectPageToRender } from '../test/pageSmoke';

test('Settings saves the weekly rate and enabled state, lists waiting shows, and preserves saved values after reload', async ({ page }) => {
  await expectPageToRender(page, { path: '/settings', expectedText: 'Settings' });
  let schedule = { enabled: false, posts_per_week: 3 };
  const writes: unknown[] = [];
  await page.route('**/api/settings/social-schedule', route => {
    if (route.request().method() === 'PUT') { schedule = route.request().postDataJSON(); writes.push(schedule); }
    return route.fulfill({ json: { schedule, can_manage: true, queue: [{ id: 'queued', show_id: 'show_test', title: 'Ready concert', scheduled_at: '2027-01-12T17:00:00Z' }] } });
  });
  await page.reload();
  const panel = page.getByRole('region', { name: 'Automatic Instagram posting', exact: true });
  await panel.getByLabel('Posts per week').fill('7');
  await panel.getByLabel('Enable automatic posting').check();
  await panel.getByRole('button', { name: 'Save posting schedule' }).click();
  await expect(panel.getByRole('status')).toContainText('enabled');
  expect(writes).toEqual([{ enabled: true, posts_per_week: 7 }]);
  await expect(panel.getByRole('link', { name: 'Ready concert' })).toHaveAttribute('href', '/media-marketing/shows/show_test');
  await page.reload();
  await expect(panel.getByLabel('Enable automatic posting')).toBeChecked();
  await expect(panel.getByLabel('Posts per week')).toHaveValue('7');
  await panel.getByLabel('Enable automatic posting').uncheck();
  await panel.getByRole('button', { name: 'Save posting schedule' }).click();
  await expect(panel.getByRole('status')).toContainText('paused');
});

test('adding posts saves the show and switches to removal until waiting posts are removed', async ({ page }) => {
  await expectPageToRender(page, { path: '/media-marketing/shows/show_test', expectedText: 'Social Media Copy' });
  const postId = '11111111-1111-4111-8111-111111111111';
  let draft = { id: 'page_test', title: 'Ready concert', slug: 'ready-concert', media_upload_ids: [], services_provided: [],
    social_posts: [{ id: postId, platform: 'Instagram', post_type: 'Feed caption', text: 'Initial caption', photo_ids: [], notes: '' }] };
  let publications: { id: string; status: string; caption: string; scheduled_at: string }[] = [];
  const operations: string[] = [];
  await page.route('**/api/shows/show_test/event-page', route => {
    if (route.request().method() === 'PUT') { operations.push('save'); draft = { ...draft, ...route.request().postDataJSON() }; }
    return route.fulfill({ json: { event_page: draft } });
  });
  await page.route('**/api/shows/show_test/instagram-auto-queue', route => {
    const method = route.request().method();
    if (method === 'POST') { operations.push('ready'); publications = [{ id: 'queued', status: 'queued', caption: draft.social_posts[0].text, scheduled_at: '2027-01-12T17:00:00Z' }]; }
    if (method === 'DELETE') { operations.push('remove'); publications = []; }
    return route.fulfill({ json: { publications, schedule: { enabled: false, posts_per_week: 3 }, can_manage: true } });
  });
  await page.reload();
  const instagram = page.getByRole('group', { name: 'Instagram publishing', exact: true });
  await expect(instagram.getByRole('button', { name: 'Publish to Instagram', exact: true })).toBeVisible();
  const panel = instagram.getByRole('region', { name: 'Show automatic posting', exact: true });
  await expect(panel).toContainText('Automatic posting is paused');
  await page.getByRole('textbox', { name: 'Post copy', exact: true }).fill('Reviewed caption');
  page.on('dialog', dialog => dialog.accept());
  await panel.getByRole('button', { name: 'Add post to posting queue', exact: true }).click();
  await expect(panel.getByRole('button', { name: 'Remove post from posting queue', exact: true })).toBeEnabled();
  await expect(panel.getByRole('button', { name: 'Add post to posting queue', exact: true })).toHaveCount(0);
  await expect(panel).toContainText('Reviewed caption');
  expect(operations).toEqual(['save', 'ready']);
  await page.reload();
  await expect(panel).toContainText('Queued (paused)');
  await panel.getByRole('button', { name: 'Remove post from posting queue', exact: true }).click();
  await expect(panel.getByRole('button', { name: 'Add post to posting queue', exact: true })).toBeEnabled();
  await expect(panel.getByRole('button', { name: 'Remove post from posting queue', exact: true })).toHaveCount(0);
  expect(operations).toEqual(['save', 'ready', 'remove']);
});

test('a failed marketing save never queues the show and keeps the edited caption', async ({ page }) => {
  await expectPageToRender(page, { path: '/media-marketing/shows/show_test', expectedText: 'Social Media Copy' });
  await page.route('**/api/shows/show_test/event-page', route => route.request().method() === 'PUT'
    ? route.fulfill({ status: 500, json: { error: 'Save failed' } })
    : route.fulfill({ json: { event_page: { title: 'Concert', slug: 'concert', media_upload_ids: [], services_provided: [], social_posts: [{ platform: 'Instagram', post_type: 'Feed caption', text: 'Original', photo_ids: [] }] } } }));
  let queued = false;
  await page.route('**/api/shows/show_test/instagram-auto-queue', route => {
    if (route.request().method() === 'POST') queued = true;
    return route.fulfill({ json: { publications: [], schedule: { enabled: true, posts_per_week: 3 }, can_manage: true } });
  });
  await page.reload();
  await page.getByRole('textbox', { name: 'Post copy', exact: true }).fill('Keep my edit');
  page.on('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Add post to posting queue', exact: true }).click();
  await expect(page.getByText('Could not save marketing: Save failed')).toBeVisible();
  expect(queued).toBe(false);
  await expect(page.getByRole('textbox', { name: 'Post copy', exact: true })).toHaveValue('Keep my edit');
});

test('queue controls appear once inside Instagram publishing and follow the Instagram platform', async ({ page }) => {
  await expectPageToRender(page, { path: '/media-marketing/shows/show_test', expectedText: 'Social Media Copy' });
  await page.route('**/api/shows/show_test/event-page', route => route.fulfill({ json: { event_page: {
    title: 'Concert', slug: 'concert', media_upload_ids: [], services_provided: [],
    social_posts: ['Facebook', 'Instagram', 'Instagram'].map((platform, index) => ({
      id: `11111111-1111-4111-8111-11111111111${index}`, platform, post_type: 'Feed caption', text: `${platform} caption ${index}`, photo_ids: [], notes: '',
    })),
  } } }));
  await page.reload();
  const queue = page.getByRole('region', { name: 'Show automatic posting', exact: true });
  const instagram = page.getByRole('group', { name: 'Instagram publishing', exact: true });
  const articles = page.getByRole('article').filter({ has: page.getByRole('combobox', { name: 'Platform', exact: true }) });
  await expect(queue).toHaveCount(1);
  await expect(instagram).toHaveCount(2);
  await expect(instagram.first().getByRole('region', { name: 'Show automatic posting', exact: true })).toBeVisible();
  await expect(articles.nth(0).getByRole('button', { name: 'Add post to posting queue', exact: true })).toHaveCount(0);

  await articles.nth(1).getByRole('combobox', { name: 'Platform', exact: true }).selectOption('Facebook');
  await expect(queue).toHaveCount(1);
  await expect(articles.nth(2).getByRole('group', { name: 'Instagram publishing', exact: true }).getByRole('region', { name: 'Show automatic posting', exact: true })).toBeVisible();

  await articles.nth(2).getByRole('combobox', { name: 'Platform', exact: true }).selectOption('Facebook');
  await expect(queue).toHaveCount(0);
});

test('read-only accounts can inspect the schedule without publishing controls', async ({ page }) => {
  await expectPageToRender(page, { path: '/settings', expectedText: 'Settings' });
  await page.route('**/api/settings/social-schedule', route => route.fulfill({ json: { schedule: { enabled: true, posts_per_week: 3 }, queue: [], can_manage: false } }));
  await page.reload();
  const panel = page.getByRole('region', { name: 'Automatic Instagram posting', exact: true });
  await expect(panel.getByLabel('Posts per week')).toBeDisabled();
  await expect(panel.getByRole('button', { name: 'Save posting schedule' })).toHaveCount(0);
});

test('queue validation errors remain visible after status refresh and allow retry', async ({ page }) => {
  await expectPageToRender(page, { path: '/media-marketing/shows/show_test', expectedText: 'Social Media Copy' });
  await page.route('**/api/shows/show_test/event-page', route => route.fulfill({ json: { event_page: { title: 'Concert', slug: 'concert', media_upload_ids: [], services_provided: [], social_posts: [{ id: '11111111-1111-4111-8111-111111111111', platform: 'Instagram', post_type: 'Feed caption', text: 'Caption', photo_ids: [] }] } } }));
  let reads = 0;
  await page.route('**/api/shows/show_test/instagram-auto-queue', route => {
    if (route.request().method() === 'POST') return route.fulfill({ status: 400, json: { error: 'All selected media must still be approved for social media.' } });
    reads++;
    return route.fulfill({ json: { publications: [], schedule: { enabled: true, posts_per_week: 3 }, can_manage: true } });
  });
  await page.reload();
  page.on('dialog', dialog => dialog.accept());
  const panel = page.getByRole('region', { name: 'Show automatic posting', exact: true });
  const before = reads;
  await panel.getByRole('button', { name: 'Add post to posting queue', exact: true }).click();
  await expect.poll(() => reads).toBeGreaterThan(before);
  await expect(panel.getByRole('alert')).toContainText('All selected media must still be approved');
  await expect(panel.getByRole('button', { name: 'Add post to posting queue', exact: true })).toBeEnabled();
});
