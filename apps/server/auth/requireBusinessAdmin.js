// Registration is public. A login alone must never grant business integration access.
export function isBusinessAdmin(user) {
  return Boolean(process.env.MASTER_USER_ID && user?.id === process.env.MASTER_USER_ID);
}

export function requireBusinessAdmin(req, res, next) {
  if (!req.session?.user?.id) return res.status(401).json({ error: "unauthorized" });
  if (!isBusinessAdmin(req.session.user)) return res.status(403).json({ error: "Business administrator access required." });
  next();
}
