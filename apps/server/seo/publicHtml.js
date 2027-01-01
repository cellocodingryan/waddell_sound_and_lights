import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parseHTML } from 'linkedom';
import { pool } from '../db/pool.js';

const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const publicColumns = 'ep.slug, ep.title, ep.event_type, ep.city, ep.state, ep.venue_name, ep.services_provided, ep.equipment_used, ep.summary, ep.quote_cta';
const published = 'from event_pages ep join shows s on s.id = ep.show_id where ep.is_published = true and s.deleted_at is null';

export function httpsRedirect({ siteUrl, production }) {
  const origin = new URL(siteUrl).origin;
  const host = new URL(origin).hostname;
  return (req, res, next) => {
    if (!production || ![host, `www.${host}`].includes(req.hostname.toLowerCase()) || (req.secure && req.hostname.toLowerCase() === host)) return next();
    const pathname = /^\/index\.(?:php|html)\/?$/i.test(req.path) ? '/' : req.path;
    const query = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
    return res.redirect(['GET', 'HEAD'].includes(req.method) ? 301 : 308, `${origin}${pathname}${query}`);
  };
}

export function render(template, { title, description, canonical, content, noindex = false }) {
  const { document } = parseHTML(template);
  document.title = title;
  for (const selector of ['link[rel="canonical"]', 'meta[name="description"]', 'meta[name="robots"]', 'meta[property^="og:"]']) {
    for (const element of document.querySelectorAll(selector)) element.remove();
  }
  const meta = (attribute, name, value) => {
    const element = document.createElement('meta');
    element.setAttribute(attribute, name); element.setAttribute('content', value); document.head.appendChild(element);
  };
  meta('name', 'description', description);
  meta('name', 'robots', noindex ? 'noindex, nofollow' : 'index, follow');
  if (canonical) {
    const link = document.createElement('link'); link.setAttribute('rel', 'canonical'); link.setAttribute('href', canonical); document.head.appendChild(link);
    meta('property', 'og:url', canonical);
    meta('property', 'og:title', title);
    meta('property', 'og:description', description);
    meta('property', 'og:type', 'website');
  }
  document.getElementById('root').innerHTML = content;
  return document.toString();
}

export async function createPublicHtmlMiddleware({ dist, siteUrl = 'https://waddellsoundandlights.com', db = pool }) {
  const origin = new URL(siteUrl).origin;
  const sitemap = await readFile(path.join(dist, 'sitemap.xml'), 'utf8').catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return readFile(path.join(dist, '../public/sitemap.xml'), 'utf8');
  });
  // A sitemap may contain only local canonical paths, never aliases or old event snapshots.
  const staticPaths = [...new Set([...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].flatMap(([, value]) => {
    const url = new URL(value);
    return !url.search && !url.hash && !url.pathname.startsWith('/events/') && !/\.(?:php|html)$/i.test(url.pathname) ? [url.pathname] : [];
  }).concat('/events', '/privacy'))];
  let template;
  return async (req, res, next) => {
    if (!['GET', 'HEAD'].includes(req.method)) return next();
    const eventRoute = /^\/events(?:\/([^/]+))?\/?$/i.exec(req.path);
    if (!eventRoute && req.path !== '/sitemap.xml') return next();
    res.set('Cache-Control', 'no-cache');
    try {
      if (req.path === '/sitemap.xml') {
        const { rows } = await db.query(`select ep.slug ${published} order by ep.slug`);
        const managed = await db.query('select path,is_published from site_pages order by path');
        const articlePaths = managed.rows.filter(row => row.is_published && typeof row.path === 'string' && (['/','/about'].includes(row.path) || /^\/(?:learn|services|event-types)\/[a-z0-9-]+$/.test(row.path))).map(row => row.path);
        const paths = [...new Set([...staticPaths.filter(value => !managed.rows.some(row=>row.path===value) && !['/learn/concert-sound-clarity-fullness','/learn/corporate-event-audio-clarity'].includes(value)), ...articlePaths, ...rows.filter(row => slugPattern.test(row.slug)).map(row => `/events/${row.slug}`)])];
        return res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${paths.map(value => `<url><loc>${escape(origin + value)}</loc></url>`).join('')}</urlset>`);
      }
      template ||= await readFile(path.join(dist, 'index.html'), 'utf8');
      if (!eventRoute[1]) {
        if (req.path !== '/events') return res.redirect(301, '/events');
        const { rows } = await db.query(`select ${publicColumns} ${published} order by ep.published_at desc`);
        const content = `<main><h1>Recent events</h1><ul>${rows.map(page => `<li><a href="/events/${escape(page.slug)}">${escape(page.title)}</a><p>${escape(page.summary)}</p></li>`).join('')}</ul><a href="/request-quote">Request a quote</a></main>`;
        res.set('Link', `<${origin}/events>; rel="canonical"`);
        return res.type('html').send(render(template, { title: 'Recent Events | Waddell Sound & Lights', description: 'Recent event production by Waddell Sound & Lights.', canonical: `${origin}/events`, content }));
      }
      const slug = eventRoute[1].toLowerCase();
      const { rows } = slug.length <= 96 && slugPattern.test(slug)
        ? await db.query(`select ${publicColumns} ${published} and ep.slug = $1 limit 1`, [slug]) : { rows: [] };
      const page = rows[0];
      if (!page) {
        res.set('X-Robots-Tag', 'noindex, nofollow');
        return res.status(404).type('html').send(render(template, { title: 'Event page not found | Waddell Sound & Lights', description: 'This event page is unavailable.', noindex: true, content: '<main><h1>Event page not found</h1><a href="/pastwork">View past work</a></main>' }));
      }
      const pagePath = `/events/${page.slug}`;
      if (req.path !== pagePath) return res.redirect(301, pagePath);
      const location = [page.venue_name, [page.city, page.state].filter(Boolean).join(', ')].filter(Boolean).join(' in ');
      const description = page.summary || `${page.title}${location ? ` at ${location}` : ''}: ${(page.services_provided || []).join(', ') || 'event production'} by Waddell Sound & Lights.`;
      const content = `<main><h1>${escape(page.title)}</h1><p>${escape(description)}</p><p>${escape(page.event_type)}</p><p>${escape(location)}</p><h2>Services</h2><ul>${(page.services_provided || []).map(service => `<li>${escape(service)}</li>`).join('')}</ul>${page.equipment_used ? `<h2>Production details</h2><p>${escape(page.equipment_used)}</p>` : ''}<a href="/request-quote">${escape(page.quote_cta || 'Request a quote')}</a><a href="/events">More events</a></main>`;
      res.set('Link', `<${origin}${pagePath}>; rel="canonical"`);
      return res.type('html').send(render(template, { title: `${page.title} | Waddell Sound & Lights`, description, canonical: origin + pagePath, content }));
    } catch (error) {
      res.set({ 'X-Robots-Tag': 'noindex, nofollow', 'Retry-After': '60' });
      return next(error);
    }
  };
}
