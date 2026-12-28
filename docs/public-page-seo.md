# Public event HTML

The Express server renders published `/events/:slug` pages into the built client
HTML before sending it, including a unique title, description, canonical and
public event content. The client still loads the full interactive page. Missing,
unpublished and deleted-show event URLs return HTTP 404 and `noindex`.

`/events` includes published event links in its initial HTML. `/sitemap.xml`
combines the static public paths with current published event slugs. Unpublishing
an event or deleting its show removes it on the next sitemap request.

Set `PUBLIC_SITE_URL=https://waddellsoundandlights.com` in production. The app
redirects HTTP and the www hostname to the configured origin before serving
content. The reverse proxy must send the original protocol in `X-Forwarded-Proto`;
Express trusts the immediately preceding proxy. If the edge terminates HTTP before
it reaches Express, configure the same permanent HTTPS redirect at that edge.

Deploy alongside the general unknown-route and legacy homepage routing fix. These
event routes validate publication before the SPA fallback runs. No schema change
is required.

Run `node --test apps/server/seo/*.test.js apps/server/event-pages/*.test.js`.
