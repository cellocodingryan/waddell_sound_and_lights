export function readinessHandler(db) {
  return async (_req, res) => {
    try {
      // Verify the schema needed by this release, rather than only a live socket.
      await db.query("select ab.is_applied, slr.rate from applied_labor_bonuses ab, show_labor_rates slr limit 0");
      return res.json({ ok: true });
    } catch {
      return res.status(503).json({ ok: false });
    }
  };
}
