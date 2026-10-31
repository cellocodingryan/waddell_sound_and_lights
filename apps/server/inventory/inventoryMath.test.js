import test from "node:test";
import assert from "node:assert/strict";
import { findContainerStockConflict, findInventoryStockConflicts, getContainerStockUsage, resolveShowInventory } from "./inventoryMath.js";

const relation = (id, quantity = 1) => ({ inventory_item_id: id, quantity });
const inventory = [
  { id: "speaker", name: "Speaker", is_rentable: true, linked_items: [relation("power"), relation("case")] },
  { id: "power", name: "Power cable", is_rentable: false },
  { id: "case", name: "Cable case", is_container: true, is_rentable: false, contents: [relation("xlr", 3), relation("mic")] },
  { id: "xlr", name: "XLR", is_rentable: false },
  { id: "mic", name: "Microphone", is_rentable: true, linked_items: [relation("power")] },
];
const packages = [{ id: "pa", items: [relation("speaker", 2)] }];
const byId = (rows) => Object.fromEntries(rows.map((row) => [row.inventory_item_id, row]));

test("two owned items can be split between containers but a third assignment exceeds stock", () => {
  const catalog = [
    { id: "speaker", name: "Speaker", total_quantity: 2 },
    { id: "a", name: "Case A", is_container: true, total_quantity: 1, contents: [relation("speaker")] },
    { id: "b", name: "Case B", is_container: true, total_quantity: 1, contents: [relation("speaker")] },
  ];
  assert.equal(getContainerStockUsage(catalog).get("speaker"), 2);
  assert.equal(findContainerStockConflict(catalog), null);
  catalog[2].contents = [relation("speaker", 2)];
  assert.deepEqual(findContainerStockConflict(catalog), {
    inventory_item_id: "speaker", name: "Speaker", total_quantity: 2, allocated_quantity: 3,
  });
});

test("allocation counts every owned container and ignores show links and nested ownership paths", () => {
  const catalog = [
    { id: "cable", name: "Cable", total_quantity: 2 },
    { id: "small", name: "Small case", is_container: true, total_quantity: 2, contents: [relation("cable")] },
    { id: "large", name: "Large case", is_container: true, total_quantity: 1, contents: [relation("small", 2)] },
    { id: "speaker", name: "Speaker", total_quantity: 10, linked_items: [relation("cable", 20)] },
  ];
  assert.equal(findContainerStockConflict(catalog), null);
  assert.equal(getContainerStockUsage(catalog).get("cable"), 2);
  catalog[0].total_quantity = 1;
  assert.equal(findContainerStockConflict(catalog).allocated_quantity, 2);
});

test("packages expand rentable items, linked gear, and mixed container contents with per-unit quantities", () => {
  const rows = byId(resolveShowInventory([{ package_id: "pa", quantity: 3 }], inventory, packages));
  assert.equal(rows.speaker.quantity, 6);
  assert.equal(rows.case.quantity, 6);
  assert.equal(rows.case.is_rentable, false);
  assert.equal(rows.xlr.quantity, 18);
  assert.equal(rows.mic.quantity, 6);
  assert.equal(rows.power.quantity, 12);
  assert.equal(rows.speaker.automatic_quantity, 0);
  assert.equal(rows.power.automatic_quantity, 12);
  assert.deepEqual(rows.xlr.container_ids, ["case"]);
});

test("shared dependencies and repeated roots aggregate regardless of line order", () => {
  const lines = [{ equipment_id: "power", quantity: 2 }, { equipment_id: "speaker", quantity: 4 }, { package_id: "pa", quantity: 2 }];
  const result = resolveShowInventory(lines, inventory, packages);
  assert.deepEqual(resolveShowInventory([...lines].reverse(), inventory, packages), result);
  const rows = byId(result);
  assert.equal(rows.speaker.quantity, 8);
  assert.equal(rows.power.quantity, 18);
  assert.equal(rows.power.automatic_quantity, 16);
});

test("containers can be added directly and empty shows have empty packing lists", () => {
  const rows = byId(resolveShowInventory([{ equipment_id: "case", quantity: 2 }], inventory, packages));
  assert.equal(rows.xlr.quantity, 6);
  assert.equal(rows.power.quantity, 2);
  assert.deepEqual(resolveShowInventory([], inventory, packages), []);
});

test("cycles through links or container contents are rejected", () => {
  assert.throws(() => resolveShowInventory([{ equipment_id: "a", quantity: 1 }], [
    { id: "a", name: "A", linked_items: [relation("b")] },
    { id: "b", name: "B", is_container: true, contents: [relation("a")] },
  ], []), /inventory_link_cycle/);
});

test("missing targets and overflowing expanded quantities are rejected", () => {
  assert.throws(() => resolveShowInventory([{ equipment_id: "missing", quantity: 1 }], inventory, packages), /invalid_inventory_item_id/);
  assert.throws(() => resolveShowInventory([{ package_id: "missing", quantity: 1 }], inventory, packages), /invalid_package_id/);
  assert.throws(() => resolveShowInventory([{ equipment_id: "speaker", quantity: 2147483647 }], inventory, packages), /invalid_quantity/);
});

test("separate packages can each use full stock but their combined show cannot", () => {
  const stock = [{ id: "speaker", name: "Speaker", total_quantity: 2 }];
  const bundles = ["pa", "dj"].map((id) => ({ id, items: [relation("speaker", 2)] }));
  for (const pkg of bundles) {
    assert.deepEqual(findInventoryStockConflicts(resolveShowInventory([{ package_id: pkg.id, quantity: 1 }], stock, bundles), stock), []);
  }
  const combined = bundles.map((pkg) => ({ package_id: pkg.id, quantity: 1 }));
  assert.deepEqual(findInventoryStockConflicts(resolveShowInventory(combined, stock, bundles), stock), [
    { inventory_item_id: "speaker", name: "Speaker", total_quantity: 2, requested_quantity: 4 },
  ]);
});

test("stock limits include manual equipment, linked gear, container contents, and repeated lines", () => {
  const stock = inventory.map((item) => ({ ...item, total_quantity: item.id === "power" ? 3 : 10 }));
  const lines = [{ package_id: "pa", quantity: 1 }, { equipment_id: "power", quantity: 1 }];
  assert.deepEqual(findInventoryStockConflicts(resolveShowInventory(lines, stock, packages), stock), [
    { inventory_item_id: "power", name: "Power cable", total_quantity: 3, requested_quantity: 5 },
  ]);
  assert.deepEqual(findInventoryStockConflicts([relation("speaker", 6), relation("speaker", 5)], stock), [
    { inventory_item_id: "speaker", name: "Speaker", total_quantity: 10, requested_quantity: 11 },
  ]);
  const containers = stock.map((item) => ({ ...item, total_quantity: item.id === "xlr" ? 2 : item.total_quantity }));
  assert.equal(findInventoryStockConflicts(resolveShowInventory([{ equipment_id: "case", quantity: 1 }], containers, []), containers)[0].inventory_item_id, "xlr");
  assert.deepEqual(findInventoryStockConflicts([], stock), []);
});
