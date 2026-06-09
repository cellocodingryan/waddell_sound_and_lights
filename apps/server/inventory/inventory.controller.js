import { pool } from "../db/pool.js";
import { logRequestError } from "../utils/logging.js";
import {
  cleanText,
  inventoryItemSelect,
  normalizeInventoryItem,
} from "../quote/quotes.controller.js";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function listInventoryItems(req, res) {
  try {
    const result = await pool.query(`${inventoryItemSelect} order by lower(name), name`);
    return res.json({ inventory_items: result.rows });
  } catch (err) {
    logRequestError(req, err, "Listing inventory items failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function createInventoryItem(req, res) {
  const normalized = normalizeInventoryItem(req.body ?? {});
  if (normalized.error) return res.status(400).json({ error: normalized.error });

  const item = normalized.inventoryItem;

  try {
    const result = await pool.query(
      `
        insert into inventory_item (
          name,
          total_quantity,
          cost_cents,
          default_rental_price_cents
        )
        values ($1, $2, $3, $4)
        returning *
      `,
      [
        item.name,
        item.totalQuantity,
        item.costCents,
        item.defaultRentalPriceCents,
      ]
    );

    return res.status(201).json({ inventory_item: result.rows[0] });
  } catch (err) {
    logRequestError(req, err, "Creating inventory item failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function updateInventoryItem(req, res) {
  const id = cleanText(req.params.id);
  if (!uuidPattern.test(id)) return res.status(400).json({ error: "invalid_inventory_item_id" });

  const normalized = normalizeInventoryItem(req.body ?? {});
  if (normalized.error) return res.status(400).json({ error: normalized.error });

  const item = normalized.inventoryItem;

  try {
    const result = await pool.query(
      `
        update inventory_item
        set
          name = $2,
          total_quantity = $3,
          cost_cents = $4,
          default_rental_price_cents = $5,
          updated_at = now()
        where id = $1
        returning *
      `,
      [
        id,
        item.name,
        item.totalQuantity,
        item.costCents,
        item.defaultRentalPriceCents,
      ]
    );

    if (result.rowCount === 0) return res.status(404).json({ error: "not_found" });
    return res.json({ inventory_item: result.rows[0] });
  } catch (err) {
    logRequestError(req, err, "Updating inventory item failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function deleteInventoryItem(req, res) {
  const id = cleanText(req.params.id);
  if (!uuidPattern.test(id)) return res.status(400).json({ error: "invalid_inventory_item_id" });

  try {
    const result = await pool.query(`delete from inventory_item where id = $1`, [id]);
    if (result.rowCount === 0) return res.status(404).json({ error: "not_found" });
    return res.json({ ok: true });
  } catch (err) {
    logRequestError(req, err, "Deleting inventory item failed");
    return res.status(500).json({ error: "server_error" });
  }
}
