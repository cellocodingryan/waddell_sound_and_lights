// A catalog edit must not retroactively change work already priced for a show.
// Bonus definitions remain current; applied bonuses carry their own snapshots.
export async function showLaborRateMaps(db, showIds, catalog) {
  const result = await db.query(
    "select show_id, labor_rate_id, rate from show_labor_rates where show_id = any($1::uuid[])",
    [showIds]
  );
  const maps = new Map(showIds.map((id) => [id, new Map(catalog.map((rate) => [rate.id, rate]))]));
  for (const row of result.rows) {
    const rates = maps.get(row.show_id);
    rates.set(row.labor_rate_id, { ...rates.get(row.labor_rate_id), ...row.rate, bonuses: rates.get(row.labor_rate_id)?.bonuses ?? [] });
  }
  return maps;
}
