import test from 'node:test';
import assert from 'node:assert/strict';
import { privateIndexing } from './indexing.js';
import { auditPublicCrawl } from '../scripts/audit-public-crawl.mjs';

test('private pages and authenticated APIs get noindex without changing access or public content', () => {
  for (const path of ['/messages', '/Messages', '/expenses', '/shows/private/document', '/api/email/messages', '/api/reply-drafts', '/sign-contract/private', '/__analytics/honeypot']) {
    const headers = {}; let next = false;
    privateIndexing({ path }, { set: (key, value) => { headers[key] = value; } }, () => { next = true; });
    assert.equal(headers['X-Robots-Tag'], 'noindex, nofollow'); assert.equal(next, true);
  }
  for (const path of ['/', '/about', '/contact', '/services/live-sound', '/events/public-show', '/api/event-pages/public-show', '/robots.txt', '/sitemap.xml']) {
    privateIndexing({ path }, { set: () => assert.fail('public route must remain indexable') }, () => {});
  }
});
test('crawl audit checks both agents and identifies forbidden/challenged and misconfigured public resources', async () => {
  const requests = [];
  const rows = await auditPublicCrawl('https://example.test', async (url, options) => {
    requests.push({ url, options });
    const path = new URL(url).pathname;
    const bot = options.headers['User-Agent'].includes('Googlebot');
    const type = path.endsWith('.xml') ? 'application/xml' : path.endsWith('.txt') ? 'text/plain' : 'text/html';
    return new Response('', { status: path === '/about' && bot ? 403 : 200, headers: { 'content-type': type, ...(path === '/contact' && bot ? { 'cf-mitigated': 'challenge', 'cf-ray': 'test-ray' } : {}) } });
  });
  assert.ok(rows.length > 20); assert.equal(requests.length, rows.length);
  assert.deepEqual(rows.filter(row => !row.ok).map(row => [row.path, row.agent]), [['/about', 'googlebot'], ['/contact', 'googlebot']]);
  assert.equal(rows.find(row => row.path === '/contact' && row.agent === 'googlebot').edge_request_id, 'test-ray');
  assert.ok(requests.every(row => row.options.redirect === 'manual' && row.url.startsWith('https://example.test/')));
  await assert.rejects(auditPublicCrawl('https://example.test/private?token=secret'), /origin/);
});
