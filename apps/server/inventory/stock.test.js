import test from "node:test";
import assert from "node:assert/strict";
import { pool } from "../db/pool.js";

const previousToken = process.env.MAILTRAP_TOKEN;
process.env.MAILTRAP_TOKEN ||= "test-only-placeholder";
const { buildShowDocument, documentHtml, inventoryItemSelect, updateShow } = await import("../quote/quotes.controller.js");
const { createPackage, updatePackage } = await import("../packages/packages.controller.js");
if (previousToken === undefined) delete process.env.MAILTRAP_TOKEN;

const speakerId = "11111111-1111-4111-8111-111111111111";
const cableId = "22222222-2222-4222-8222-222222222222";
const packageId = "33333333-3333-4333-8333-333333333333";
const otherPackageId = "44444444-4444-4444-8444-444444444444";
const showId = "55555555-5555-4555-8555-555555555555";
const stock = () => [
  { id: speakerId, name: "Speaker", total_quantity: 2, is_rentable: true, default_rental_price_cents: 1000, linked_items: [] },
  { id: cableId, name: "Cable", total_quantity: 2, is_rentable: false, default_rental_price_cents: 0 },
];
const bundles = () => [packageId, otherPackageId].map((id) => ({ id, package_name: id === packageId ? "PA" : "DJ", items: [{ inventory_item_id: speakerId, quantity: 2 }] }));
const response = () => ({ statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } });

function database(t, catalog = stock(), packages = bundles()) {
  const queries = [];
  const client = {
    async query(sql, params = []) {
      queries.push(sql.trim());
      if (sql === inventoryItemSelect) return { rows: catalog };
      if (sql.includes("from packages p")) return { rows: packages };
      if (sql.includes("select id, default_rental_price_cents")) return { rows: catalog.filter((item) => params[0].includes(item.id) && item.is_rentable) };
      if (sql.includes("insert into packages")) return { rows: [{ id: packageId }] };
      if (sql.includes("update shows") || sql.includes("update packages")) return { rowCount: 1, rows: [{ id: showId }] };
      return { rows: [], rowCount: 0 };
    },
    release() {},
  };
  t.mock.method(pool, "connect", async () => client);
  return queries;
}

test("package create and update reject quantities above owned stock before writing", async (t) => {
  const queries = database(t);
  for (const handler of [createPackage, updatePackage]) {
    const res = response();
    await handler({ params: { id: packageId }, body: { package_name: "PA", items: [{ inventory_item_id: speakerId, quantity: 3 }] } }, res);
    assert.equal(res.statusCode, 409);
    assert.equal(res.body.error, "package_quantity_exceeds_stock");
    assert.deepEqual(res.body.stock_conflicts, [{ inventory_item_id: speakerId, name: "Speaker", total_quantity: 2, requested_quantity: 3 }]);
  }
  assert.equal(queries.filter((sql) => sql === "rollback").length, 2);
  assert.ok(!queries.some((sql) => /insert into packages|update packages|delete from package_inventory_items/.test(sql)));
});

test("separate package definitions can each contain all owned units", async (t) => {
  const queries = database(t);
  for (const name of ["PA", "DJ"]) {
    const res = response();
    await createPackage({ body: { package_name: name, items: [{ inventory_item_id: speakerId, quantity: 2 }] } }, res);
    assert.equal(res.statusCode, 201);
  }
  assert.equal(queries.filter((sql) => sql === "commit").length, 2);
});

test("package limits include automatically linked inventory", async (t) => {
  const catalog = stock();
  catalog[0].linked_items = [{ inventory_item_id: cableId, quantity: 2 }];
  database(t, catalog);
  const res = response();
  await createPackage({ body: { package_name: "PA", items: [{ inventory_item_id: speakerId, quantity: 2 }] } }, res);
  assert.equal(res.statusCode, 409);
  assert.deepEqual(res.body.stock_conflicts, [{ inventory_item_id: cableId, name: "Cable", total_quantity: 2, requested_quantity: 4 }]);
});

test("show API rolls back overlapping packages, manual additions, and repeated equipment above stock", async (t) => {
  const queries = database(t);
  for (const lines of [
    [{ package_id: packageId, quantity: 1 }, { package_id: otherPackageId, quantity: 1 }],
    [{ package_id: packageId, quantity: 1 }, { equipment_id: speakerId, quantity: 1 }],
    [{ equipment_id: speakerId, quantity: 2 }, { equipment_id: speakerId, quantity: 1 }],
  ]) {
    const res = response();
    await updateShow({ params: { id: showId }, session: { user: {} }, body: { status: "QUOTE", show_equipment_items: lines } }, res);
    assert.equal(res.statusCode, 409);
    assert.equal(res.body.error, "show_quantity_exceeds_stock");
    assert.equal(res.body.stock_conflicts[0].inventory_item_id, speakerId);
  }
  assert.equal(queries.filter((sql) => sql === "rollback").length, 3);
  assert.ok(!queries.some((sql) => /delete from show_equipment_items|insert into show_equipment_items|^commit$/.test(sql)));
});

test("intact package paperwork uses its package name and price", () => {
  for (const type of ["quote", "contract", "invoice"]) {
    const document = buildShowDocument({ parameters: [], show_equipment_items: [
      { package_id: packageId, package_name: "PA", quantity: 1, package_default_rental_price_cents: 17500 },
    ] }, type);
    assert.deepEqual(document.lines.filter((line) => line.kind === "equipment"), [
      { kind: "equipment", description: "PA", quantity: 1, unit_price_cents: 17500, total_cents: 17500 },
    ]);
  }
});

test("paperwork includes scaled package contents and supports both price views in generated HTML", () => {
  for (const type of ["quote", "contract", "invoice"]) {
    const show = {
      id: showId, parameters: [],
      inventory_items: [{ id: speakerId, name: 'Speaker <A&B>', default_rental_price_cents: 1000 }],
      packages: [{ id: packageId, items: [{ inventory_item_id: speakerId, quantity: 2 }] }],
      show_equipment_items: [{ package_id: packageId, package_name: "PA", quantity: 2, package_default_rental_price_cents: 1750 }],
    };
    const document = buildShowDocument(show, type);
    assert.deepEqual(document.lines[0].package_items, [
      { name: 'Speaker <A&B>', quantity: 4, unit_price_cents: 1000, total_cents: 4000 },
    ]);
    assert.equal(document.totals.calculated_subtotal_cents, 3500);
    const html = documentHtml(document);
    assert.ok(html.includes("Included equipment (total)"));
    assert.ok(html.includes("4 × Speaker &lt;A&amp;B&gt;"));
    assert.ok(!html.includes("Speaker <A&B>"));
    assert.ok(!html.includes("Package discount"));

    const itemized = documentHtml({ ...document, display_options: { show_line_costs: true, package_pricing: "items" } });
    assert.ok(itemized.includes("$10.00"));
    assert.ok(itemized.includes("$40.00"));
    assert.ok(itemized.includes("Package discount"));
    assert.ok(itemized.includes("-$5.00"));
    const withoutPrices = documentHtml({ ...document, display_options: { show_line_costs: false, package_pricing: "items" } });
    assert.ok(!withoutPrices.includes("$10.00"));
    assert.ok(!withoutPrices.includes("$40.00"));
    assert.ok(withoutPrices.includes("Speaker &lt;A&amp;B&gt;"));
    assert.ok(withoutPrices.includes("$35.00"));
  }
});
