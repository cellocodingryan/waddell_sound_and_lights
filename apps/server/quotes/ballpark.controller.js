import { pool } from "../db/pool.js";
import { getBallparkSettings } from "../settings/ballparkSettings.js";
import { logRequestError } from "../utils/logging.js";

export async function ballparkCatalog() {
  const { rows } = await pool.query(`select id, name,
      default_rental_price_cents as unit_price_cents, total_quantity as max_quantity
    from inventory_item
    where is_rentable = true and is_container = false and total_quantity > 0
    order by lower(name), name`);
  return rows.map((item) => ({
    id: item.id, name: item.name,
    unit_price_cents: Number(item.unit_price_cents), max_quantity: Number(item.max_quantity),
  }));
}

export function calculateBallpark(items, catalog, dayRateCents) {
  if (!Array.isArray(items) || items.length === 0 || items.length > 500) return { error: "invalid_items" };
  const seen = new Set();
  const lines = [];
  let equipmentTotal = 0;
  for (const line of items) {
    const item = catalog.find((entry) => entry.id === line?.inventory_item_id);
    if (!item || seen.has(item.id)) return { error: "invalid_item" };
    if (!Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > item.max_quantity) {
      return { error: "invalid_quantity" };
    }
    seen.add(item.id);
    const total = item.unit_price_cents * line.quantity;
    equipmentTotal += total;
    if (!Number.isSafeInteger(equipmentTotal)) return { error: "total_too_large" };
    lines.push({ inventory_item_id: item.id, name: item.name, quantity: line.quantity,
      unit_price_cents: item.unit_price_cents, total_cents: total });
  }
  const total = equipmentTotal + dayRateCents;
  if (!Number.isSafeInteger(total) || !Number.isSafeInteger(Math.round(total * 1.1))) return { error: "total_too_large" };
  return { quote: {
    items: lines,
    equipment_total_cents: equipmentTotal,
    day_rate_cents: dayRateCents,
    total_cents: total,
    low_cents: Math.round(total * 0.9),
    high_cents: Math.round(total * 1.1),
  } };
}

export async function getBallparkCatalog(req, res) {
  try {
    const [items, settings] = await Promise.all([ballparkCatalog(), getBallparkSettings()]);
    return res.json({ items, day_rate_cents: settings.day_rate_cents });
  } catch (err) {
    logRequestError(req, err, "Loading ballpark catalog failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function createBallparkQuote(req, res) {
  try {
    const [items, settings] = await Promise.all([ballparkCatalog(), getBallparkSettings()]);
    if (settings.day_rate_cents === null) return res.status(503).json({ error: "ballpark_not_configured" });
    const result = calculateBallpark(req.body?.items, items, settings.day_rate_cents);
    if (result.error) return res.status(400).json(result);
    return res.json(result);
  } catch (err) {
    logRequestError(req, err, "Calculating ballpark quote failed");
    return res.status(500).json({ error: "server_error" });
  }
}
