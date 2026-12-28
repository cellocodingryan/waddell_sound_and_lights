# Investigating Search Console 403 reports

Run `node apps/server/scripts/audit-public-crawl.mjs https://waddellsoundandlights.com`.
The audit checks every tracked sitemap page plus robots.txt and sitemap.xml using
browser and Googlebot user agents. It reports status, resource type, redirects,
noindex headers and Cloudflare challenge/request IDs, exits nonzero on failures,
and does not follow redirects. An alternate deployment origin can be passed.

On December 27, 2026 (America/New_York), all **36/36** checks against the live
production origin returned 200 with the expected content type and no challenge.
This does not prove that Google's real crawler IPs are allowed: changing a user
agent does not impersonate or authenticate a verified crawler. No 403 was
reproduced, so issue #19 remains open pending its exact Search Console URLs.

In Search Console's Page indexing report, export the URLs in the 403 group. For a
public sitemap URL, use URL Inspection's live test and record the URL, crawl time,
and response. Compare these with the application's request logs and Cloudflare
Security Events around that time. A Cloudflare challenge or blocked request that
never reaches the application requires correcting the specific edge rule; an
application 403 requires checking the configured direct-LAN host/IP policy for
that hostname. Existing access controls should still protect private content.

Authenticated business screens, login pages and private APIs now explicitly return
`X-Robots-Tag: noindex, nofollow`. Public event pages and their public data endpoints
remain indexable. A private API's 401/403 is intentional and does not need to become
public for Google. Google's HTTP-status guidance explains how 4xx responses are
handled: https://developers.google.com/crawling/docs/troubleshooting/http-status-codes

After identifying and correcting a public URL's actual block, repeat the live
inspection and request validation in Search Console. This change does not alter
Cloudflare, DNS, production configuration or Search Console settings.

Run `node --test apps/server/seo/*.test.js` for regressions.
