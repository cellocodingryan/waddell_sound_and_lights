import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export const crawlAgents = {
  browser: 'Mozilla/5.0 (compatible; WaddellPublicCrawlAudit/1.0)',
  googlebot: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
};
export async function auditPublicCrawl(origin, fetchImpl = fetch) {
  const site = new URL(origin);
  if (!['http:', 'https:'].includes(site.protocol) || site.username || site.password || site.pathname !== '/' || site.search || site.hash) throw new Error('Supply a public HTTP(S) origin without a path or credentials.');
  const sitemap = await readFile(new URL('../../client/public/sitemap.xml', import.meta.url), 'utf8');
  const paths = ['/robots.txt', '/sitemap.xml', ...new Set([...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => new URL(match[1]).pathname))];
  const results = [];
  for (const path of paths) {
    for (const [agent, userAgent] of Object.entries(crawlAgents)) {
      try {
        const response = await fetchImpl(`${site.origin}${path}`, { method: 'GET', redirect: 'manual', headers: { 'User-Agent': userAgent }, signal: AbortSignal.timeout(15_000) });
        const row = { path, agent, status: response.status, content_type: response.headers.get('content-type'),
          location: response.headers.get('location'), robots: response.headers.get('x-robots-tag'),
          edge_challenge: response.headers.get('cf-mitigated'), edge_request_id: response.headers.get('cf-ray') };
        row.ok = response.status === 200 && !row.edge_challenge && !/\bnoindex\b/i.test(row.robots || '')
          && (path.endsWith('.txt') ? /text\/plain/i : path.endsWith('.xml') ? /(?:application|text)\/xml/i : /text\/html/i).test(row.content_type || '');
        results.push(row);
        await response.body?.cancel();
      } catch {
        results.push({ path, agent, status: null, ok: false, error: 'Request failed or timed out; check DNS, TLS and network access.' });
      }
    }
  }
  return results;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const results = await auditPublicCrawl(process.argv[2] || 'https://waddellsoundandlights.com');
    for (const result of results) console.log(JSON.stringify(result));
    const failed = results.filter(row => !row.ok);
    console.log(`${results.length - failed.length}/${results.length} public crawl checks passed.`);
    if (failed.length) process.exitCode = 1;
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
