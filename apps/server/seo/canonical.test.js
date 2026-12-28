import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { createCanonicalMiddleware } from './canonical.js';

test('public HTML canonicalizes aliases, scheme and hostname without altering API or private routes', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'waddell-canonical-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const dist = path.join(root, 'dist');
  await mkdir(dist); await mkdir(path.join(root, 'public'));
  await writeFile(path.join(root, 'public/sitemap.xml'), '<loc>https://example.com/</loc><loc>https://example.com/packages</loc><loc>https://example.com/request-quote</loc>');
  await writeFile(path.join(dist, 'index.html'), '<html><head></head><body>Public site</body></html>');
  const app = express(); app.set('trust proxy', 1);
  app.use(await createCanonicalMiddleware({ dist, siteUrl: 'https://example.com', production: true }));
  app.use((_req, res) => res.status(404).send('other route'));
  const server = app.listen(0, '127.0.0.1'); t.after(() => server.close());
  await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}`;
  const get = (route, host = 'example.com', protocol = 'https') => fetch(url + route, { redirect: 'manual', headers: { 'x-forwarded-host': host, 'x-forwarded-proto': protocol } });
  for (const [route, target] of [['/Packages/?utm_source=test', '/packages?utm_source=test'], ['/quote', '/request-quote'], ['/index.html', '/']]) {
    const response = await get(route); assert.equal(response.status, 308); assert.equal(response.headers.get('location'), target);
  }
  const response = await get('/packages?tracking=1');
  assert.equal(response.status, 200);
  assert.match(await response.text(), /rel="canonical" href="https:\/\/example.com\/packages"/);
  assert.equal(response.headers.get('link'), '<https://example.com/packages>; rel="canonical"');
  assert.equal((await get('/packages', 'www.example.com', 'http')).headers.get('location'), 'https://example.com/packages');
  for (const route of ['/api/Private', '/sign-contract/Secret', '/unknown']) assert.equal((await get(route)).status, 404);
});


test('canonical middleware initializes in a dist-only production image', async t => {
  const dist = await mkdtemp(path.join(os.tmpdir(), 'waddell-canonical-runtime-'));
  t.after(() => rm(dist, { recursive: true, force: true }));
  await writeFile(path.join(dist, 'sitemap.xml'), '<loc>https://example.com/</loc>');
  assert.equal(typeof await createCanonicalMiddleware({ dist }), 'function');
});
