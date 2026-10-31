import { pool } from "../db/pool.js";
import { logRequestError } from "../utils/logging.js";
import { findInventoryStockConflicts, resolveShowInventory } from "../inventory/inventoryMath.js";
import {
  cleanText,
  getPackageItemPriceSum,
  inventoryItemSelect,
  normalizePackage,
  packageSelect,
  replacePackageItems,
} from "../quote/quotes.controller.js";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function packageStockConflicts(client, items) {
  const catalog = await client.query(inventoryItemSelect);
  const requirements = resolveShowInventory(items.map((item) => ({ equipment_id: item.inventoryItemId, quantity: item.quantity })), catalog.rows, []);
  return findInventoryStockConflicts(requirements, catalog.rows);
}

export async function listPackages(req, res) {
  try {
    const result = await pool.query(`
      ${packageSelect}
      group by p.id
      order by lower(p.package_name), p.package_name
    `);
    return res.json({ packages: result.rows });
  } catch (err) {
    logRequestError(req, err, "Listing packages failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function createPackage(req, res) {
  const normalized = normalizePackage(req.body ?? {});
  if (normalized.error) return res.status(400).json({ error: normalized.error });

  const packageInput = normalized.package;
  const client = await pool.connect();

  try {
    await client.query("begin");
    await client.query("select pg_advisory_xact_lock(82017001)");

    const summedPriceCents = await getPackageItemPriceSum(client, packageInput.items);
    if (summedPriceCents === undefined) {
      await client.query("rollback");
      return res.status(400).json({ error: "package_requires_rentable_items" });
    }

    const conflicts = await packageStockConflicts(client, packageInput.items);
    if (conflicts.length) {
      await client.query("rollback");
      return res.status(409).json({ error: "package_quantity_exceeds_stock", stock_conflicts: conflicts });
    }

    const result = await client.query(
      `
        insert into packages (
          package_name,
          default_rental_price_cents
        )
        values ($1, $2)
        returning *
      `,
      [
        packageInput.packageName,
        packageInput.defaultRentalPriceCents ?? summedPriceCents,
      ]
    );

    const packageId = result.rows[0].id;
    await replacePackageItems(client, packageId, packageInput.items);

    const packageResult = await client.query(
      `
        ${packageSelect}
        where p.id = $1
        group by p.id
      `,
      [packageId]
    );

    await client.query("commit");
    return res.status(201).json({ package: packageResult.rows[0] });
  } catch (err) {
    try {
      await client.query("rollback");
    } catch {}
    logRequestError(req, err, "Creating package failed");
    return res.status(500).json({ error: "server_error" });
  } finally {
    client.release();
  }
}

export async function updatePackage(req, res) {
  const id = cleanText(req.params.id);
  if (!uuidPattern.test(id)) return res.status(400).json({ error: "invalid_package_id" });

  const normalized = normalizePackage(req.body ?? {});
  if (normalized.error) return res.status(400).json({ error: normalized.error });

  const packageInput = normalized.package;
  const client = await pool.connect();

  try {
    await client.query("begin");
    await client.query("select pg_advisory_xact_lock(82017001)");

    const summedPriceCents = await getPackageItemPriceSum(client, packageInput.items);
    if (summedPriceCents === undefined) {
      await client.query("rollback");
      return res.status(400).json({ error: "package_requires_rentable_items" });
    }

    const conflicts = await packageStockConflicts(client, packageInput.items);
    if (conflicts.length) {
      await client.query("rollback");
      return res.status(409).json({ error: "package_quantity_exceeds_stock", stock_conflicts: conflicts });
    }

    const updateResult = await client.query(
      `
        update packages
        set
          package_name = $2,
          default_rental_price_cents = $3,
          updated_at = now()
        where id = $1
        returning *
      `,
      [
        id,
        packageInput.packageName,
        packageInput.defaultRentalPriceCents ?? summedPriceCents,
      ]
    );

    if (updateResult.rowCount === 0) {
      await client.query("rollback");
      return res.status(404).json({ error: "not_found" });
    }

    await replacePackageItems(client, id, packageInput.items);

    const packageResult = await client.query(
      `
        ${packageSelect}
        where p.id = $1
        group by p.id
      `,
      [id]
    );

    await client.query("commit");
    return res.json({ package: packageResult.rows[0] });
  } catch (err) {
    try {
      await client.query("rollback");
    } catch {}
    logRequestError(req, err, "Updating package failed");
    return res.status(500).json({ error: "server_error" });
  } finally {
    client.release();
  }
}

export async function deletePackage(req, res) {
  const id = cleanText(req.params.id);
  if (!uuidPattern.test(id)) return res.status(400).json({ error: "invalid_package_id" });

  try {
    const result = await pool.query(`delete from packages where id = $1`, [id]);
    if (result.rowCount === 0) return res.status(404).json({ error: "not_found" });
    return res.json({ ok: true });
  } catch (err) {
    logRequestError(req, err, "Deleting package failed");
    return res.status(500).json({ error: "server_error" });
  }
}
