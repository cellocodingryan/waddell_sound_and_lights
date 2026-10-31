import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import pg from "pg";

const connectionString = process.env.INVENTORY_TEST_DATABASE_URL;
const response = () => ({ statusCode: 200, setHeader() {}, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } });
async function invoke(handler, body = {}, id, query = {}) {
  const res = response();
  await handler({ body, params: { id }, query, session: { user: {} } }, res);
  return res;
}

test("schema.sql upgrades existing inventory and inventory/package/show API round trips", { skip: !connectionString }, async (t) => {
  const schema = `inventory_test_${randomUUID().replaceAll("-", "")}`;
  const admin = new pg.Pool({ connectionString });
  const db = new pg.Pool({ connectionString, options: `-c search_path=${schema},public` });
  const previousToken = process.env.MAILTRAP_TOKEN;
  process.env.MAILTRAP_TOKEN ||= "test-only-placeholder";
  const { pool } = await import("../db/pool.js");
  const inventoryApi = await import("./inventory.controller.js");
  const packageApi = await import("../packages/packages.controller.js");
  const { updateShow, getShow, getShowDocument, buildShowDocument } = await import("../quote/quotes.controller.js");
  if (previousToken === undefined) delete process.env.MAILTRAP_TOKEN;
  t.mock.method(pool, "query", (...args) => db.query(...args));
  t.mock.method(pool, "connect", (...args) => db.connect(...args));
  await admin.query(`create schema ${schema}`);
  try {
    await db.query(`create table inventory_item (
      id uuid primary key default gen_random_uuid(), name text not null,
      total_quantity int not null default 0, cost_cents int not null default 0,
      default_rental_price_cents int not null default 0,
      created_at timestamptz not null default now(), updated_at timestamptz not null default now()
    )`);
    await db.query(`insert into inventory_item (name, default_rental_price_cents) values ('Legacy rental', 2500)`);
    const schemaSql = await readFile(new URL("../schema.sql", import.meta.url), "utf8");
    await db.query(schemaSql);
    await db.query(schemaSql);
    const legacy = (await db.query(`select * from inventory_item`)).rows[0];
    assert.equal(legacy.is_rentable, true);
    assert.equal(legacy.is_container, false);
    assert.equal(legacy.default_rental_price_cents, 2500);

    const base = { total_quantity: 10, cost_cents: 10000, default_rental_price_cents: 5000, linked_items: [], contents: [] };
    async function create(name, extra = {}) {
      const res = await invoke(inventoryApi.createInventoryItem, { ...base, name, ...extra });
      assert.equal(res.statusCode, 201, JSON.stringify(res.body));
      return res.body.inventory_item;
    }
    const power = await create("Power cable", { is_rentable: false, barcodes: ["POWER-001"] });
    const xlr = await create("XLR", { is_rentable: false });
    const mic = await create("Microphone");
    const roadCase = await create("Cable case", { is_container: true, is_rentable: true, total_quantity: 4, contents: [
      { inventory_item_id: xlr.id, quantity: 2 }, { inventory_item_id: mic.id, quantity: 1 },
    ] });
    assert.equal(roadCase.is_rentable, false);
    assert.equal(roadCase.default_rental_price_cents, 0);
    assert.equal(power.default_rental_price_cents, 0);
    const speaker = await create("Speaker", { linked_items: [
      { inventory_item_id: power.id, quantity: 1 }, { inventory_item_id: roadCase.id, quantity: 1 },
    ] });
    const pkgRes = await invoke(packageApi.createPackage, { package_name: "PA", items: [{ inventory_item_id: speaker.id, quantity: 2 }] });
    assert.equal(pkgRes.statusCode, 201, JSON.stringify(pkgRes.body));
    const pkg = pkgRes.body.package;
    assert.equal(pkg.default_rental_price_cents, 10000);
    for (const item of [power, roadCase]) {
      const invalid = await invoke(packageApi.createPackage, { package_name: "Invalid", items: [{ inventory_item_id: item.id, quantity: 1 }] });
      assert.equal(invalid.statusCode, 400);
      assert.equal(invalid.body.error, "package_requires_rentable_items");
    }
    const conversion = await invoke(inventoryApi.updateInventoryItem, { ...speaker, is_rentable: false }, speaker.id);
    assert.equal(conversion.statusCode, 409);
    assert.equal(conversion.body.error, "inventory_item_in_package");
    const circular = await invoke(inventoryApi.updateInventoryItem, { ...power, linked_items: [{ inventory_item_id: speaker.id, quantity: 1 }] }, power.id);
    assert.equal(circular.statusCode, 400);
    assert.equal(circular.body.error, "inventory_link_cycle");
    assert.deepEqual((await db.query(`select barcode from inventory_item_barcodes where inventory_item_id = $1`, [power.id])).rows, [{ barcode: "POWER-001" }]);
    const missing = await invoke(inventoryApi.updateInventoryItem, { ...speaker, linked_items: [{ inventory_item_id: randomUUID(), quantity: 1 }] }, speaker.id);
    assert.equal(missing.statusCode, 400);
    const removal = await invoke(inventoryApi.deleteInventoryItem, {}, xlr.id);
    assert.equal(removal.statusCode, 409);
    // Older editors that omit the new fields preserve flags, contents, and links.
    const oldClient = await invoke(inventoryApi.updateInventoryItem, { ...base, total_quantity: 4, contents: undefined, linked_items: undefined, name: "Updated case" }, roadCase.id);
    assert.equal(oldClient.statusCode, 200, JSON.stringify(oldClient.body));
    assert.equal(oldClient.body.inventory_item.is_container, true);
    assert.equal(oldClient.body.inventory_item.is_rentable, false);
    assert.equal(oldClient.body.inventory_item.contents.length, 2);

    const showId = (await db.query(`insert into shows (title) values ('Inventory test') returning id`)).rows[0].id;
    const showBody = { title: "Inventory test", status: "QUOTE", discount_percent: 0, show_equipment_items: [{ package_id: pkg.id, quantity: 2 }] };
    const saved = await invoke(updateShow, showBody, showId);
    assert.equal(saved.statusCode, 200, JSON.stringify(saved.body));
    let show = saved.body.show;
    const quantities = Object.fromEntries(show.show_inventory_items.map((item) => [item.inventory_item_id, item.quantity]));
    assert.equal(quantities[speaker.id], 4);
    assert.equal(quantities[power.id], 4);
    assert.equal(quantities[roadCase.id], 4);
    assert.equal(quantities[xlr.id], 8);
    assert.equal(quantities[mic.id], 4);
    assert.equal(show.show_equipment_items.length, 1);
    const doc = buildShowDocument(show, "quote");
    assert.equal(doc.totals.calculated_subtotal_cents, 20000);
    assert.equal(doc.lines.filter((line) => line.kind === "equipment").length, 1);
    assert.deepEqual(doc.lines.find((line) => line.kind === "equipment").package_items, [
      { name: "Speaker", quantity: 4, unit_price_cents: 5000, total_cents: 20000 },
    ]);
    const reloaded = await invoke(getShow, {}, showId);
    assert.deepEqual(reloaded.body.show.show_inventory_items, show.show_inventory_items);
    // Repeated saves, quantity edits, and removals never leave stale support rows.
    const resized = await invoke(updateShow, { ...showBody, show_equipment_items: [{ package_id: pkg.id, quantity: 1 }] }, showId);
    assert.equal(resized.body.show.show_inventory_items.find((item) => item.inventory_item_id === xlr.id).quantity, 4);
    const free = await invoke(updateShow, { ...showBody, show_equipment_items: [{ equipment_id: roadCase.id, quantity: 1, price_cents: 100 }] }, showId);
    assert.equal(free.statusCode, 400);
    const cleared = await invoke(updateShow, { ...showBody, show_equipment_items: [] }, showId);
    assert.equal(cleared.statusCode, 200);
    assert.deepEqual(cleared.body.show.show_inventory_items, []);

    const twoSpeakers = await create("Package stock speakers", { total_quantity: 2 });
    const packageInput = (name, quantity) => ({ package_name: name, items: [{ inventory_item_id: twoSpeakers.id, quantity }] });
    const firstBundle = await invoke(packageApi.createPackage, packageInput("Full PA", 2));
    const secondBundle = await invoke(packageApi.createPackage, packageInput("Full DJ", 2));
    assert.equal(firstBundle.statusCode, 201);
    assert.equal(secondBundle.statusCode, 201);
    const oversizedPackage = await invoke(packageApi.createPackage, packageInput("Too large", 3));
    assert.equal(oversizedPackage.statusCode, 409);
    const oversizedUpdate = await invoke(packageApi.updatePackage, packageInput("Full PA", 3), firstBundle.body.package.id);
    assert.equal(oversizedUpdate.statusCode, 409);
    const smallerInventory = await invoke(inventoryApi.updateInventoryItem, { ...twoSpeakers, total_quantity: 1 }, twoSpeakers.id);
    assert.equal(smallerInventory.statusCode, 409);
    assert.equal(smallerInventory.body.error, "package_quantity_exceeds_stock");

    // Legacy shortages elsewhere in a package must not block stock corrections.
    const legacySpeaker = await create("Legacy package speaker", { total_quantity: 2 });
    const legacyConsole = await create("Yamaha LS9-32", { total_quantity: 2 });
    const legacyBundle = await invoke(packageApi.createPackage, { package_name: "Legacy console PA", items: [
      { inventory_item_id: legacySpeaker.id, quantity: 1 },
      { inventory_item_id: legacyConsole.id, quantity: 2 },
    ] });
    assert.equal(legacyBundle.statusCode, 201);
    await db.query(`update inventory_item set total_quantity = 0 where id = $1`, [legacyConsole.id]);
    const moreSpeakers = await invoke(inventoryApi.updateInventoryItem, { ...legacySpeaker, total_quantity: 3 }, legacySpeaker.id);
    assert.equal(moreSpeakers.statusCode, 200, JSON.stringify(moreSpeakers.body));
    const partialCorrection = await invoke(inventoryApi.updateInventoryItem, { ...legacyConsole, total_quantity: 1 }, legacyConsole.id);
    assert.equal(partialCorrection.statusCode, 200, JSON.stringify(partialCorrection.body));
    assert.equal((await db.query(`select total_quantity from inventory_item where id = $1`, [legacyConsole.id])).rows[0].total_quantity, 1);
    const worsenShortage = await invoke(inventoryApi.updateInventoryItem, { ...legacyConsole, total_quantity: 0 }, legacyConsole.id);
    assert.equal(worsenShortage.statusCode, 409);
    assert.equal(worsenShortage.body.package_name, "Legacy console PA");
    assert.equal((await db.query(`select total_quantity from inventory_item where id = $1`, [legacyConsole.id])).rows[0].total_quantity, 1);

    for (const extra of [
      { package_id: secondBundle.body.package.id, quantity: 1 },
      { equipment_id: twoSpeakers.id, quantity: 1 },
    ]) {
      const overbooked = await invoke(updateShow, { ...showBody, title: "Must roll back", show_equipment_items: [
        { package_id: firstBundle.body.package.id, quantity: 1 }, extra,
      ] }, showId);
      assert.equal(overbooked.statusCode, 409, JSON.stringify(overbooked.body));
      assert.equal(overbooked.body.error, "show_quantity_exceeds_stock");
      assert.equal(overbooked.body.stock_conflicts[0].inventory_item_id, twoSpeakers.id);
      const unchanged = await invoke(getShow, {}, showId);
      assert.equal(unchanged.body.show.title, "Inventory test");
      assert.deepEqual(unchanged.body.show.show_equipment_items, []);
    }
    const atLimit = await invoke(updateShow, { ...showBody, show_equipment_items: [{ package_id: firstBundle.body.package.id, quantity: 1 }] }, showId);
    assert.equal(atLimit.statusCode, 200);
    assert.equal(atLimit.body.show.show_inventory_items.find((item) => item.inventory_item_id === twoSpeakers.id).quantity, 2);
    for (const type of ["quote", "contract", "invoice"]) {
      const lines = buildShowDocument(atLimit.body.show, type).lines.filter((line) => line.kind === "equipment");
      assert.equal(lines.length, 1);
      assert.equal(lines[0].description, "Full PA");
      assert.deepEqual(lines[0].package_items, [{ name: "Package stock speakers", quantity: 2, unit_price_cents: 5000, total_cents: 10000 }]);
      const preview = await invoke(getShowDocument, {}, showId, { type, package_pricing: "items", show_line_costs: "false" });
      assert.equal(preview.statusCode, 200);
      assert.deepEqual(preview.body.document.display_options, { show_line_costs: false, package_pricing: "items" });
      assert.deepEqual(preview.body.document.lines[0].package_items, lines[0].package_items);
    }

    const limitedItem = await create("Two speakers", { total_quantity: 2 });
    const content = (quantity) => [{ inventory_item_id: limitedItem.id, quantity }];
    const firstCase = await create("First case", { is_container: true, total_quantity: 1, contents: content(1) });
    const secondCase = await create("Second case", { is_container: true, total_quantity: 1, contents: content(1) });
    const thirdCase = await invoke(inventoryApi.createInventoryItem, {
      ...base, name: "Third case", is_container: true, total_quantity: 1, contents: content(1),
    });
    assert.equal(thirdCase.statusCode, 409);
    assert.deepEqual(thirdCase.body.stock_conflict, {
      inventory_item_id: limitedItem.id, name: limitedItem.name, total_quantity: 2, allocated_quantity: 3,
    });
    assert.equal((await db.query(`select id from inventory_item where name = 'Third case'`)).rowCount, 0);
    const overfilled = await invoke(inventoryApi.updateInventoryItem, { ...firstCase, contents: content(2) }, firstCase.id);
    assert.equal(overfilled.statusCode, 409);
    const reducedStock = await invoke(inventoryApi.updateInventoryItem, { ...limitedItem, total_quantity: 1 }, limitedItem.id);
    assert.equal(reducedStock.statusCode, 409);
    assert.equal((await db.query(`select total_quantity from inventory_item where id = $1`, [limitedItem.id])).rows[0].total_quantity, 2);
    const multiplied = await invoke(inventoryApi.updateInventoryItem, { ...secondCase, total_quantity: 2 }, secondCase.id);
    assert.equal(multiplied.statusCode, 409);
    // Removing an assignment frees stock for another container.
    const emptied = await invoke(inventoryApi.updateInventoryItem, { ...firstCase, contents: [] }, firstCase.id);
    assert.equal(emptied.statusCode, 200);
    const moved = await invoke(inventoryApi.updateInventoryItem, { ...secondCase, contents: content(2) }, secondCase.id);
    assert.equal(moved.statusCode, 200);
    // Replacement excludes a container's own previous allocation.
    const unchanged = await invoke(inventoryApi.updateInventoryItem, moved.body.inventory_item, secondCase.id);
    assert.equal(unchanged.statusCode, 200);
    const released = await invoke(inventoryApi.updateInventoryItem, { ...secondCase, contents: [] }, secondCase.id);
    assert.equal(released.statusCode, 200);
    // Concurrent edits cannot each claim the same remaining units.
    const competing = await Promise.all([
      invoke(inventoryApi.updateInventoryItem, { ...firstCase, contents: content(2) }, firstCase.id),
      invoke(inventoryApi.updateInventoryItem, { ...secondCase, contents: content(2) }, secondCase.id),
    ]);
    assert.deepEqual(competing.map((res) => res.statusCode).sort(), [200, 409]);
    assert.equal((await db.query(`select sum(quantity)::int as assigned from inventory_item_relations where relation_type = 'contents' and related_item_id = $1`, [limitedItem.id])).rows[0].assigned, 2);
  } finally {
    await db.end();
    await admin.query(`drop schema ${schema} cascade`);
    await admin.end();
  }
});
