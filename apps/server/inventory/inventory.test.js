import test from "node:test";
import assert from "node:assert/strict";

const previousToken = process.env.MAILTRAP_TOKEN;
process.env.MAILTRAP_TOKEN ||= "test-only-placeholder";
const { normalizeInventoryItem } = await import("../quote/quotes.controller.js");
if (previousToken === undefined) delete process.env.MAILTRAP_TOKEN;

const base = { name: "Speaker", total_quantity: 2, cost_cents: 50000, default_rental_price_cents: 7500 };
const cableId = "11111111-1111-4111-8111-111111111111";

test("existing inventory input remains rentable by default", () => {
  const { inventoryItem } = normalizeInventoryItem(base);
  assert.equal(inventoryItem.isRentable, true);
  assert.equal(inventoryItem.isContainer, false);
  assert.equal(inventoryItem.defaultRentalPriceCents, 7500);
});

test("containers and non-rentable items cannot retain rental pricing", () => {
  for (const flags of [{ is_container: true, is_rentable: true }, { is_rentable: false }]) {
    const { inventoryItem } = normalizeInventoryItem({ ...base, ...flags });
    assert.equal(inventoryItem.isRentable, false);
    assert.equal(inventoryItem.defaultRentalPriceCents, 0);
  }
});

test("relationship validation rejects duplicates, missing targets, and invalid quantities", () => {
  for (const quantity of [0, -1, 1.5, 2147483648, "abc"]) {
    assert.equal(normalizeInventoryItem({ ...base, linked_items: [{ inventory_item_id: cableId, quantity }] }).error, "invalid_quantity");
  }
  const relation = { inventory_item_id: cableId, quantity: 2 };
  assert.equal(normalizeInventoryItem({ ...base, linked_items: [relation, relation] }).error, "duplicate_inventory_relation");
  assert.equal(normalizeInventoryItem({ ...base, linked_items: [{ quantity: 1 }] }).error, "invalid_inventory_item_id");
  assert.equal(normalizeInventoryItem({ ...base, contents: [relation] }).error, "only_containers_have_contents");
  assert.deepEqual(normalizeInventoryItem({ ...base, is_container: true, contents: [relation] }).inventoryItem.contents,
    [{ inventoryItemId: cableId, quantity: 2 }]);
});

test("rentability fields require booleans", () => {
  assert.equal(normalizeInventoryItem({ ...base, is_rentable: "false" }).error, "invalid_is_rentable");
  assert.equal(normalizeInventoryItem({ ...base, is_container: 1 }).error, "invalid_is_container");
});

test("containers have one identifying barcode while inventory items allow multiple unit barcodes", () => {
  assert.equal(normalizeInventoryItem({ ...base, is_container: true, barcodes: ["10001", "10002"] }).error,
    "container_requires_single_barcode");
  assert.equal(normalizeInventoryItem({ ...base, is_container: true, barcodes: ["10001"], barcode: "10002" }).error,
    "container_requires_single_barcode");
  for (const barcodes of [[], ["10001"], ["10001", "10001"]]) {
    assert.deepEqual(normalizeInventoryItem({ ...base, is_container: true, barcodes }).inventoryItem.barcodes, [...new Set(barcodes)]);
  }
  assert.deepEqual(normalizeInventoryItem({ ...base, barcodes: ["10001", "10002"] }).inventoryItem.barcodes,
    ["10001", "10002"]);
});
