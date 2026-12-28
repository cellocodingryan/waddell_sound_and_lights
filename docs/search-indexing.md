# Search indexing

Public sitemap pages return their canonical link in the initial HTML and HTTP Link
header. Legacy public aliases, capitalization, trailing slashes, and production
HTTP/www variants permanently redirect to the preferred URL. Query parameters are
retained on redirects but excluded from canonicals. Set PUBLIC_SITE_URL and
VITE_SITE_URL to the same production origin when building/deploying.

The www hostname needs a DNS record, TLS coverage, and routing to this application
(or an equivalent edge redirect) before its redirect can work. It did not resolve
in the December 27, 2026 check. This PR does not change DNS or deploy the app.

After deployment, inspect representative URLs in Google Search Console and submit
the sitemap again. Google selects the final canonical and needs to recrawl; these
changes do not guarantee indexing. See Google's canonicalization guidance:
https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls

Run `node --test apps/server/seo/*.test.js` for HTTP regressions.
