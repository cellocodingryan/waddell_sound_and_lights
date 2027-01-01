import { test, expect } from '@playwright/test';

test.beforeEach(async ({page}) => {
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/auth/me') return route.fulfill({json:{user:{id:'member',email:'member@example.com',is_master:false}}});
    if (path === '/api/settings/email') return route.fulfill({json:{email_signature:'',email_enabled:false}});
    return route.fulfill({json:{shows:[],jobs:[],parameters:[]}});
  });
});
test('member sees personal settings without business controls', async ({page}) => {
  await page.goto('/settings');
  await expect(page.getByRole('heading',{name:'Personal settings'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Integrations',exact:true})).toHaveCount(0);
  await expect(page.getByRole('link',{name:'Media & Marketing'})).toHaveCount(0);
});
test('member cannot open creation or marketing screens', async ({page}) => {
  for (const path of ['/shows/new','/shows/import','/media-marketing','/media-marketing/auto-match']) {
    await page.goto(path);
    await expect(page.getByRole('heading',{name:'Administrator access required'})).toBeVisible();
  }
});
test('member can view shows without creation controls', async ({page}) => {
  await page.goto('/quotes');
  await expect(page.getByRole('heading',{name:'Quotes',exact:true})).toBeVisible();
  await expect(page.getByRole('link',{name:'Add Quote',exact:true})).toHaveCount(0);
  await expect(page.getByRole('link',{name:'Import CSV',exact:true})).toHaveCount(0);
});

test('member can expand show sections while editing remains disabled',async({page})=>{
 const {expectPageToRender}=await import('../test/pageSmoke');
 await expectPageToRender(page,{path:'/shows/show_test',expectedText:'Test Show'});
 await page.route('**/api/auth/me',route=>route.fulfill({json:{user:{id:'member',email:'member@example.com',is_master:false}}}));
 await page.reload();
 const overview=page.getByRole('button',{name:/Overview/});
 if(await overview.getAttribute('aria-expanded')!=='true')await overview.click();
 await expect(page.getByLabel('Title',{exact:true})).toBeDisabled();
 const schedule=page.getByRole('button',{name:/Scheduled Events/});
 await expect(schedule).toBeEnabled();
 const before=await schedule.getAttribute('aria-expanded');await schedule.click();
 await expect(schedule).toHaveAttribute('aria-expanded',before==='true'?'false':'true');
 await expect(page.getByRole('button',{name:'Save Show',exact:true})).toBeDisabled();
});
