import { pool } from "../db/pool.js";
import { logRequestError } from "../utils/logging.js";
import {
  cleanText,
  inventoryItemSelect,
  normalizeInventoryItem,
} from "../quote/quotes.controller.js";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function replaceInventoryItemBarcodes(client, inventoryItemId, barcodes) {
  await client.query(`delete from inventory_item_barcodes where inventory_item_id = $1`, [inventoryItemId]);

  if (barcodes.length > 0) {
    await client.query(
      `
        insert into inventory_item_barcodes (inventory_item_id, barcode)
        select $1, unnest($2::text[])
      `,
      [inventoryItemId, barcodes]
    );
  }
}

async function getInventoryItem(client, inventoryItemId) {
  const result = await client.query(`${inventoryItemSelect} where id = $1`, [inventoryItemId]);
  return result.rows[0] ?? null;
}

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

  const client = await pool.connect();

  try {
    await client.query("begin");

    const result = await client.query(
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

    const inventoryItemId = result.rows[0].id;
    await replaceInventoryItemBarcodes(client, inventoryItemId, item.barcodes);
    const inventoryItem = await getInventoryItem(client, inventoryItemId);

    await client.query("commit");
    return res.status(201).json({ inventory_item: inventoryItem });
  } catch (err) {
    await client.query("rollback").catch(() => {});

    if (err?.code === "23505" && (err?.constraint === "inventory_item_barcode_unique_idx" || err?.constraint === "inventory_item_barcodes_barcode_key")) {
      return res.status(409).json({ error: "duplicate_barcode" });
    }

    logRequestError(req, err, "Creating inventory item failed");
    return res.status(500).json({ error: "server_error" });
  } finally {
    client.release();
  }
}

export async function updateInventoryItem(req, res) {
  const id = cleanText(req.params.id);
  if (!uuidPattern.test(id)) return res.status(400).json({ error: "invalid_inventory_item_id" });

  const normalized = normalizeInventoryItem(req.body ?? {});
  if (normalized.error) return res.status(400).json({ error: normalized.error });

  const item = normalized.inventoryItem;

  const client = await pool.connect();

  try {
    await client.query("begin");

    const result = await client.query(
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

    if (result.rowCount === 0) {
      await client.query("rollback");
      return res.status(404).json({ error: "not_found" });
    }

    await replaceInventoryItemBarcodes(client, id, item.barcodes);
    const inventoryItem = await getInventoryItem(client, id);

    await client.query("commit");
    return res.json({ inventory_item: inventoryItem });
  } catch (err) {
    await client.query("rollback").catch(() => {});

    if (err?.code === "23505" && (err?.constraint === "inventory_item_barcode_unique_idx" || err?.constraint === "inventory_item_barcodes_barcode_key")) {
      return res.status(409).json({ error: "duplicate_barcode" });
    }

    logRequestError(req, err, "Updating inventory item failed");
    return res.status(500).json({ error: "server_error" });
  } finally {
    client.release();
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
