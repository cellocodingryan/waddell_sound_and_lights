import { readFile } from 'node:fs/promises';
import path from 'node:path';

const aliases = new Map([['/requestquote', '/request-quote'], ['/quote', '/request-quote'], ['/index.html', '/']]);
const escapeHtml = value => value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

export function canonicalPath(pathname) {
  const clean = pathname.replace(/\/+$/, '') || '/';
  return aliases.get(clean.toLowerCase()) || clean.toLowerCase();
}

// Serve the canonical in the first HTML response, including requests without JS.
// Only known public pages participate; API URLs and private tokens are untouched.
export async function createCanonicalMiddleware({ dist, siteUrl = 'https://waddellsoundandlights.com', production = false }) {
  const origin = new URL(siteUrl).origin;
  // Runtime Docker images contain dist only; source checkouts can start before a build.
  const sitemap = await readFile(path.join(dist, 'sitemap.xml'), 'utf8').catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return readFile(path.join(dist, '../public/sitemap.xml'), 'utf8');
  });
  const publicPaths = new Set([...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => new URL(match[1]).pathname));
  let template;
  return async (req, res, next) => {
    if (!['GET', 'HEAD'].includes(req.method)) return next();
    const pathname = canonicalPath(req.path);
    if (!publicPaths.has(pathname)) return next();
    const host = req.hostname.toLowerCase();
    const siteHost = new URL(origin).hostname;
    const alternateOrigin = production && [siteHost, `www.${siteHost}`].includes(host)
      && (host !== siteHost || req.protocol !== new URL(origin).protocol.slice(0, -1));
    if (pathname !== req.path || alternateOrigin) {
      const query = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
      return res.redirect(308, `${alternateOrigin ? origin : ''}${pathname}${query}`);
    }
    try {
      template ||= await readFile(path.join(dist, 'index.html'), 'utf8');
      const canonical = escapeHtml(`${origin}${pathname}`);
      const html = template.replace(/<link\b[^>]*rel=["']canonical["'][^>]*>/gi, '')
        .replace('</head>', `<link rel="canonical" href="${canonical}" />\n</head>`);
      res.set('Link', `<${origin}${pathname}>; rel="canonical"`);
      return res.type('html').send(html);
    } catch (error) { return next(error); }
  };
}
