// Public pages remain crawlable. Login and business screens are not search results.
const privatePages = /^\/(?:login|register|logout|messages|quotes|upcoming-shows|past-shows|cancelled-shows|deleted-shows|shows|settings|analytics|expenses|media-marketing|sign-contract|unsubscribe)(?:\/|$)/i;
const privateApis = /^\/api\/(?:auth|email|email-ai-jobs|reply-drafts|settings|analytics|clients|inventory-items|labor-rates|google-calendar|shows|prospects|outreach)(?:\/|$)/i;
export function privateIndexing(req, res, next) {
  if (privatePages.test(req.path) || privateApis.test(req.path) || req.path.startsWith('/__analytics/')) {
    res.set('X-Robots-Tag', 'noindex, nofollow');
  }
  next();
}
