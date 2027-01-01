import path from 'node:path';
import { canonicalPath, loadPublicPaths } from './canonical.js';

// Keep this list aligned with the client router. Unknown descendants must be 404s.
const appRoutes = /^\/(?:login|register|logout|messages|quotes|upcoming-shows|past-shows|cancelled-shows|deleted-shows|settings|expenses|analytics|media-marketing|media-marketing\/campaigns|media-marketing\/contacts|media-marketing\/auto-match|media-marketing\/shows\/[^/]+|shows\/(?:new|import|media\/auto-match|[^/]+(?:\/document)?)|unsubscribe\/[0-9a-f]{64}|sign-contract\/[^/]+|upcomingshows|pastshows|cancelledshows|deletedshows|importshows|mediamarketing|automatchmedia|addquote)$/i;

export async function createSpaFallback({ dist }) {
  const publicPaths = await loadPublicPaths(dist);
  return (req, res, next) => {
    if (!['GET', 'HEAD'].includes(req.method)) return next();
    const pathname = canonicalPath(req.path);
    const known = publicPaths.has(pathname) || appRoutes.test(pathname) || /^\/(?:events|event-types)\/[^/]+$/.test(pathname);
    if (!known) res.set('X-Robots-Tag', 'noindex, nofollow');
    return res.status(known ? 200 : 404).sendFile(path.join(dist, 'index.html'));
  };
}
