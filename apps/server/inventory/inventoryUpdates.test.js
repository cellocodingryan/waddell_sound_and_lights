import test from "node:test";
import assert from "node:assert/strict";
import { pool } from "../db/pool.js";

const previousToken = process.env.MAILTRAP_TOKEN;
process.env.MAILTRAP_TOKEN ||= "test-only-placeholder";
const { inventoryItemSelect } = await import("../quote/quotes.controller.js");
const { updateInventoryItem } = await import("./inventory.controller.js");
if (previousToken === undefined) delete process.env.MAILTRAP_TOKEN;

const speakerId = "11111111-1111-4111-8111-111111111111";
const consoleId = "22222222-2222-4222-8222-222222222222";
const packageId = "33333333-3333-4333-8333-333333333333";
const stock = (consoleQuantity = 0) => [
  { id: speakerId, name: "Speaker", total_quantity: 2, cost_cents: 10000, default_rental_price_cents: 2500, is_rentable: true, is_container: false, linked_items: [], contents: [], barcodes: [] },
  { id: consoleId, name: "Yamaha LS9-32", total_quantity: consoleQuantity, cost_cents: 20000, default_rental_price_cents: 5000, is_rentable: true, is_container: false, linked_items: [], contents: [], barcodes: [] },
];

function database(t, initial = stock(), consoleRequired = 1) {
  let catalog = structuredClone(initial);
  let snapshot;
  const pkg = { id: packageId, package_name: "Full PA", items: [
    { inventory_item_id: speakerId, quantity: 1 },
    ...(consoleRequired ? [{ inventory_item_id: consoleId, quantity: consoleRequired }] : []),
  ] };
  const client = {
    async query(sql, params = []) {
      if (sql === "begin") snapshot = structuredClone(catalog);
      if (sql === "rollback") catalog = snapshot;
      if (sql === inventoryItemSelect) return { rows: structuredClone(catalog) };
      if (sql === `${inventoryItemSelect} where id = $1`) return { rows: structuredClone(catalog.filter((item) => item.id === params[0])) };
      if (sql.includes("from packages p")) return { rows: [pkg] };
      if (sql.includes("update inventory_item")) {
        const item = catalog.find((entry) => entry.id === params[0]);
        Object.assign(item, { name: params[1], total_quantity: params[2], cost_cents: params[3], default_rental_price_cents: params[4], is_rentable: params[5], is_container: params[6] });
        return { rows: [structuredClone(item)], rowCount: 1 };
      }
      if (sql.includes("delete from inventory_item_relations")) {
        catalog.find((item) => item.id === params[0])[params[1] === "linked" ? "linked_items" : "contents"] = [];
      }
      if (sql.includes("insert into inventory_item_relations")) {
        catalog.find((item) => item.id === params[0])[params[2] === "linked" ? "linked_items" : "contents"]
          .push({ inventory_item_id: params[1], quantity: params[3] });
      }
      if (sql.includes("select id from inventory_item")) return { rows: [{ id: params[0] }], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    },
    release() {},
  };
  t.mock.method(pool, "connect", async () => client);
  return () => catalog;
}

async function update(item, patch) {
  const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
  await updateInventoryItem({ params: { id: item.id }, body: { ...item, ...patch } }, res);
  return res;
}

test("increasing owned stock is not blocked by another package item's existing shortage", async (t) => {
  database(t);
  const res = await update(stock()[0], { total_quantity: 3 });
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  assert.equal(res.body.inventory_item.total_quantity, 3);
});

test("stock corrections can reduce an existing shortage without fixing all of it at once", async (t) => {
  database(t, stock(), 2);
  const res = await update(stock()[1], { total_quantity: 1 });
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  assert.equal(res.body.inventory_item.total_quantity, 1);
});

test("metadata edits do not re-reject an unchanged shortage", async (t) => {
  database(t);
  const res = await update(stock()[1], { name: "Yamaha LS9-32 Console" });
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  assert.equal(res.body.inventory_item.total_quantity, 0);
});

test("reductions that cause a new package shortage are still rejected and rolled back", async (t) => {
  const state = database(t, stock(1));
  const res = await update(stock(1)[1], { total_quantity: 0 });
  assert.equal(res.statusCode, 409);
  assert.equal(res.body.package_name, "Full PA");
  assert.equal(res.body.stock_conflicts[0].inventory_item_id, consoleId);
  assert.equal(state()[1].total_quantity, 1);
});

test("link edits cannot introduce or worsen a package shortage", async (t) => {
  database(t);
  const res = await update(stock()[0], { linked_items: [{ inventory_item_id: consoleId, quantity: 1 }] });
  assert.equal(res.statusCode, 409);
  assert.equal(res.body.stock_conflicts[0].requested_quantity, 2);
});
