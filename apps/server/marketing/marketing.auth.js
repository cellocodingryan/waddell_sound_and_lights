import crypto from "node:crypto";

function bearerToken(req) {
  const match = String(req.get("authorization") || "").match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || "";
}

function tokensMatch(actual, expected) {
  const actualBuffer = Buffer.from(actual);
  const expectedBuffer = Buffer.from(expected);
  return actualBuffer.length === expectedBuffer.length
    && crypto.timingSafeEqual(actualBuffer, expectedBuffer);
}

export function requireMarketingApiKey(req, res, next) {
  const expected = String(process.env.MARKETING_API_KEY || "").trim();
  if (!expected) {
    return res.status(503).json({ error: "marketing_api_not_configured" });
  }

  const actual = bearerToken(req);
  if (!actual || !tokensMatch(actual, expected)) {
    res.setHeader("WWW-Authenticate", 'Bearer realm="marketing"');
    return res.status(401).json({ error: "unauthorized" });
  }

  return next();
}
