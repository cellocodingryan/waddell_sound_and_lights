import { pool } from "../db/pool.js";
import { logRequestError } from "../utils/logging.js";
import { findContainerStockConflict, findInventoryStockConflicts, resolveShowInventory } from "./inventoryMath.js";
import {
  cleanText,
  inventoryItemSelect,
  normalizeInventoryItem,
  packageSelect,
} from "../quote/quotes.controller.js";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function replaceInventoryRelations(client, id, item, previousCatalog = null) {
  for (const [type, relations] of [["linked", item.linkedItems], ["contents", item.contents]]) {
    if (relations === null) continue;
    await client.query(`delete from inventory_item_relations where inventory_item_id = $1 and relation_type = $2`, [id, type]);
    for (const relation of relations) {
      if (relation.inventoryItemId === id) throw new Error("inventory_link_cycle");
      const exists = await client.query(`select id from inventory_item where id = $1`, [relation.inventoryItemId]);
      if (!exists.rowCount) throw new Error("invalid_inventory_item_id");
      await client.query(
        `insert into inventory_item_relations (inventory_item_id, related_item_id, relation_type, quantity) values ($1, $2, $3, $4)`,
        [id, relation.inventoryItemId, type, relation.quantity]
      );
    }
  }
  const catalog = await client.query(inventoryItemSelect);
  if (catalog.rows.some((entry) => !entry.is_container && entry.contents.length)) {
    throw new Error("only_containers_have_contents");
  }
  // Check every root, including incoming links to the item being changed.
  resolveShowInventory(catalog.rows.map((entry) => ({ equipment_id: entry.id, quantity: 1 })), catalog.rows, []);
  const stockConflict = findContainerStockConflict(catalog.rows);
  if (stockConflict) throw Object.assign(new Error("container_quantity_exceeds_stock"), { stockConflict });
  const packages = await client.query(`${packageSelect} group by p.id`);
  for (const pkg of packages.rows) {
    const requirements = resolveShowInventory([{ package_id: pkg.id, quantity: 1 }], catalog.rows, packages.rows);
    if (!requirements.some((part) => part.inventory_item_id === id)) continue;
    const previousShortages = previousCatalog
      ? new Map(findInventoryStockConflicts(
          resolveShowInventory([{ package_id: pkg.id, quantity: 1 }], previousCatalog, packages.rows), previousCatalog
        ).map((conflict) => [conflict.inventory_item_id, conflict.requested_quantity - conflict.total_quantity]))
      : new Map();
    // Existing shortages must not prevent unrelated edits or stock corrections.
    const stockConflicts = findInventoryStockConflicts(requirements, catalog.rows).filter((conflict) => (
      conflict.requested_quantity - conflict.total_quantity > (previousShortages.get(conflict.inventory_item_id) ?? 0)
    ));
    if (stockConflicts.length) throw Object.assign(new Error("package_quantity_exceeds_stock"), { stockConflicts, packageName: pkg.package_name });
  }
}

function inventoryError(res, err) {
  if (err?.message === "package_quantity_exceeds_stock") {
    return res.status(409).json({ error: err.message, stock_conflicts: err.stockConflicts, package_name: err.packageName });
  }
  if (err?.message === "container_quantity_exceeds_stock") {
    return res.status(409).json({ error: err.message, stock_conflict: err.stockConflict });
  }
  if (["inventory_link_cycle", "invalid_inventory_item_id", "invalid_quantity", "only_containers_have_contents"].includes(err?.message)) {
    return res.status(400).json({ error: err.message });
  }
  if (err?.code === "23503") return res.status(409).json({ error: "inventory_item_in_use" });
  return null;
}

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
    await client.query("select pg_advisory_xact_lock(82017001)");

    const result = await client.query(
      `
        insert into inventory_item (
          name,
          total_quantity,
          cost_cents,
          default_rental_price_cents,
          is_rentable,
          is_container
        )
        values ($1, $2, $3, $4, $5, $6)
        returning *
      `,
      [
        item.name,
        item.totalQuantity,
        item.costCents,
        item.defaultRentalPriceCents,
        item.isRentable,
        item.isContainer,
      ]
    );

    const inventoryItemId = result.rows[0].id;
    await replaceInventoryItemBarcodes(client, inventoryItemId, item.barcodes);
    await replaceInventoryRelations(client, inventoryItemId, item);
    const inventoryItem = await getInventoryItem(client, inventoryItemId);

    await client.query("commit");
    return res.status(201).json({ inventory_item: inventoryItem });
  } catch (err) {
    await client.query("rollback").catch(() => {});
    if (inventoryError(res, err)) return res;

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

  let item = normalized.inventoryItem;

  const client = await pool.connect();

  try {
    await client.query("begin");
    await client.query("select pg_advisory_xact_lock(82017001)");
    const existing = await getInventoryItem(client, id);
    if (!existing) {
      await client.query("rollback");
      return res.status(404).json({ error: "not_found" });
    }
    const merged = normalizeInventoryItem({ ...existing, ...req.body });
    if (merged.error) {
      await client.query("rollback");
      return res.status(400).json({ error: merged.error });
    }
    item = merged.inventoryItem;
    if (!item.isRentable) {
      const packages = await client.query(`select 1 from package_inventory_items where inventory_item_id = $1 limit 1`, [id]);
      if (packages.rowCount) {
        await client.query("rollback");
        return res.status(409).json({ error: "inventory_item_in_package" });
      }
    }

    const { rows: previousCatalog } = await client.query(inventoryItemSelect);
    const result = await client.query(
      `
        update inventory_item
        set
          name = $2,
          total_quantity = $3,
          cost_cents = $4,
          default_rental_price_cents = $5,
          is_rentable = $6,
          is_container = $7,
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
        item.isRentable,
        item.isContainer,
      ]
    );

    if (result.rowCount === 0) {
      await client.query("rollback");
      return res.status(404).json({ error: "not_found" });
    }

    await replaceInventoryItemBarcodes(client, id, item.barcodes);
    await replaceInventoryRelations(client, id, item, previousCatalog);
    const inventoryItem = await getInventoryItem(client, id);

    await client.query("commit");
    return res.json({ inventory_item: inventoryItem });
  } catch (err) {
    await client.query("rollback").catch(() => {});
    if (inventoryError(res, err)) return res;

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
    if (inventoryError(res, err)) return res;
    logRequestError(req, err, "Deleting inventory item failed");
    return res.status(500).json({ error: "server_error" });
  }
}
