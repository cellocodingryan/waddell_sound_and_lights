import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import express from 'express';
import { parseHTML } from 'linkedom';
import { createPublicHtmlMiddleware, httpsRedirect } from './publicHtml.js';

test('event HTML has unique public content and metadata before JavaScript, with live canonical sitemap and real event 404s', async t => {
  const dist = await mkdtemp(path.join(os.tmpdir(), 'waddell-event-seo-'));
  t.after(() => rm(dist, { recursive: true, force: true }));
  await writeFile(path.join(dist, 'sitemap.xml'), '<loc>https://example.com/</loc><loc>https://example.com/events/stale</loc><loc>https://example.com/index.php</loc>');
  await writeFile(path.join(dist, 'index.html'), '<html><head><title>Homepage</title><meta name="description" content="Homepage"><link rel="canonical" href="https://example.com/"></head><body><div id="root"><h1>Homepage content</h1><div>Nested</div></div><script src="/assets/app.js"></script></body></html>');
  const pages = [
    { slug: 'jazz-hamilton', title: 'Jazz Hamilton', summary: 'Live sound for a jazz concert.', city: 'Frederick', services_provided: ['Sound'], equipment_used: '<script>private()</script>' },
    { slug: 'kimbra-vows-reimagined-at-reformation-church-e-000431', title: 'Kimbra Vows Reimagined', summary: 'Concert audio at Reformation Church.', services_provided: ['Audio support'] },
  ];
  const db = { query: async (sql, values) => {
    if(sql.includes('from site_pages')) return {rows:[{path:'/',is_published:true},{path:'/about',is_published:true},{path:'/learn/event-sound-production-cost',is_published:true},{path:'/services/unpublished',is_published:false}]};
    assert.match(sql, /ep.is_published = true and s.deleted_at is null/);
    return { rows: values ? pages.filter(page => page.slug === values[0]) : pages };
  } };
  const app = express(); app.set('trust proxy', 1);
  app.use(httpsRedirect({ siteUrl: 'https://example.com', production: true }));
  app.use(await createPublicHtmlMiddleware({ dist, siteUrl: 'https://example.com', db }));
  app.use((_req, res) => res.sendStatus(418));
  const server = app.listen(0, '127.0.0.1'); t.after(() => server.close());
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  const get = (route, extra = {}) => fetch(origin + route, { redirect: 'manual', ...extra });
  for (const page of pages) {
    const response = await get(`/events/${page.slug}`);
    assert.equal(response.status, 200);
    const html = await response.text();
    const { document } = parseHTML(html);
    assert.equal(document.title, `${page.title} | Waddell Sound & Lights`);
    assert.equal(document.querySelector('meta[name="description"]').getAttribute('content'), page.summary);
    assert.equal(document.querySelectorAll('link[rel="canonical"]').length, 1);
    assert.equal(document.querySelector('link[rel="canonical"]').getAttribute('href'), `https://example.com/events/${page.slug}`);
    assert.equal(document.querySelector('h1').textContent, page.title);
    assert.ok(!html.includes('Homepage content'));
    assert.ok(!html.includes('<script>private()'));
    assert.ok(html.includes('/assets/app.js'));
    assert.equal((await get(`/events/${page.slug}`, { method: 'HEAD' })).status, 200);
  }
  assert.equal((await get('/events/Jazz-Hamilton/')).headers.get('location'), '/events/jazz-hamilton');
  for (const route of ['/events/missing', '/events/draft', '/events/deleted', '/events/bad%20slug']) {
    const response = await get(route);
    assert.equal(response.status, 404);
    assert.equal(response.headers.get('x-robots-tag'), 'noindex, nofollow');
    assert.ok(!(await response.text()).includes('rel="canonical"'));
  }
  const sitemap = await get('/sitemap.xml');
  assert.match(sitemap.headers.get('content-type'), /xml/);
  const xml = await sitemap.text();
  for (const page of pages) assert.ok(xml.includes(`https://example.com/events/${page.slug}`));
  assert.doesNotMatch(xml, /stale|index.php|missing|draft|deleted/);
  assert.ok(xml.includes("<loc>https://example.com/</loc>"));
  assert.ok(xml.includes("<loc>https://example.com/about</loc>"));
  assert.doesNotMatch(xml,/services\/unpublished/);
  assert.match(xml,/learn\/event-sound-production-cost/);
  const events = await get('/events');
  assert.ok((await events.text()).includes('/events/jazz-hamilton'));
  for (const route of ['/', '/index.php', '/events/jazz-hamilton', '/unknown']) {
    const response = await get(route, { headers: { 'x-forwarded-host': 'example.com', 'x-forwarded-proto': 'http' } });
    assert.equal(response.status, 301);
    assert.equal(response.headers.get('location'), `https://example.com${route === '/index.php' ? '/' : route}`);
  }
  assert.equal((await get('/api/private')).status, 418);
});

test('publication database failures do not serve indexable homepage HTML', async t => {
  const dist = await mkdtemp(path.join(os.tmpdir(), 'waddell-seo-failure-'));
  t.after(() => rm(dist, { recursive: true, force: true }));
  await writeFile(path.join(dist, 'sitemap.xml'), '<loc>https://example.com/</loc>');
  await writeFile(path.join(dist, 'index.html'), '<html><head></head><body><div id="root"></div></body></html>');
  const middleware = await createPublicHtmlMiddleware({ dist, db: { query: async () => { throw new Error('database unavailable'); } } });
  for (const path of ['/sitemap.xml', '/events/jazz-hamilton']) {
    let failure;
    const headers = {};
    await middleware({ path, method: 'GET' }, { set(key, value) { if (typeof key === 'object') Object.assign(headers, key); else headers[key] = value; } }, error => { failure = error; });
    assert.equal(failure.message, 'database unavailable');
    assert.equal(headers['X-Robots-Tag'], 'noindex, nofollow');
  }
});
