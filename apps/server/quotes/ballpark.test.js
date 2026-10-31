import test from "node:test";
import assert from "node:assert/strict";
import { pool } from "../db/pool.js";
import { calculateBallpark, getBallparkCatalog, createBallparkQuote } from "./ballpark.controller.js";
import { getSettings, updateSettings } from "../settings/settings.controller.js";
import { recordUnknownPathProbe } from "../analytics/analytics.controller.js";

const catalog = [
  { id: "speaker", name: "Speaker", unit_price_cents: 7500, max_quantity: 2 },
  { id: "mic", name: "Microphone", unit_price_cents: 2500, max_quantity: 4 },
];
const response = () => ({ statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } });

function database(t, initial = { day_rate_cents: 50000 }) {
  const stored = { ballpark_quote: initial, llm_models: { quote_creation: "chosen-model" } };
  const writes = [];
  t.mock.method(pool, "query", async (sql, params = []) => {
    if (sql.includes("from inventory_item")) {
      assert.match(sql, /is_rentable = true/);
      assert.match(sql, /is_container = false/);
      assert.match(sql, /total_quantity > 0/);
      return { rows: catalog.map((item) => ({ ...item, cost_cents: 99999, barcodes: ["private"] })) };
    }
    const key = sql.includes("'ballpark_quote'") ? "ballpark_quote" : "llm_models";
    if (/select value/.test(sql)) return { rows: stored[key] ? [{ value: stored[key] }] : [] };
    if (/insert into app_settings/.test(sql)) {
      writes.push(key);
      stored[key] = JSON.parse(params[0]);
    }
    return { rows: [] };
  });
  return { stored, writes };
}

test("ballpark adds gear quantities and one day rate before applying plus/minus ten percent", () => {
  const { quote } = calculateBallpark([{ inventory_item_id: "speaker", quantity: 2 }, { inventory_item_id: "mic", quantity: 1 }], catalog, 50000);
  assert.equal(quote.equipment_total_cents, 17500);
  assert.equal(quote.total_cents, 67500);
  assert.equal(quote.low_cents, 60750);
  assert.equal(quote.high_cents, 74250);
  const cents = calculateBallpark([{ inventory_item_id: "mic", quantity: 1 }], [{ ...catalog[1], unit_price_cents: 303 }], 199).quote;
  assert.equal(cents.total_cents, 502);
  assert.equal(cents.low_cents, 452);
  assert.equal(cents.high_cents, 552);
});

test("rejects empty selections, unavailable gear, duplicate lines and invalid quantities", () => {
  for (const items of [null, [], {}, [{ inventory_item_id: "private", quantity: 1 }],
    [{ inventory_item_id: "speaker", quantity: 1 }, { inventory_item_id: "speaker", quantity: 1 }]]) {
    assert.ok(calculateBallpark(items, catalog, 0).error);
  }
  for (const quantity of [0, -1, 1.5, 3, "1", NaN, Infinity]) {
    assert.equal(calculateBallpark([{ inventory_item_id: "speaker", quantity }], catalog, 0).error, "invalid_quantity");
  }
});

test("anonymous catalog exposes only rental fields and the configured day rate", async (t) => {
  database(t);
  const res = response();
  await getBallparkCatalog({}, res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { items: catalog, day_rate_cents: 50000 });
});

test("server ignores supplied prices and day rates and calculates from stored values", async (t) => {
  database(t);
  const res = response();
  await createBallparkQuote({ body: { day_rate_cents: 1, items: [{ inventory_item_id: "speaker", quantity: 2, unit_price_cents: 1 }] } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.quote.total_cents, 65000);
  assert.equal(res.body.quote.low_cents, 58500);
  assert.equal(res.body.quote.high_cents, 71500);
});

test("unconfigured day rate blocks estimates while a saved zero rate works", async (t) => {
  const db = database(t, null);
  const req = { body: { items: [{ inventory_item_id: "mic", quantity: 1 }] } };
  const unavailable = response();
  await createBallparkQuote(req, unavailable);
  assert.equal(unavailable.statusCode, 503);
  db.stored.ballpark_quote = { day_rate_cents: 0 };
  const configured = response();
  await createBallparkQuote(req, configured);
  assert.equal(configured.body.quote.total_cents, 2500);
});

test("day rate settings persist without resetting LLM models, and model edits preserve the day rate", async (t) => {
  const db = database(t);
  const saved = response();
  await updateSettings({ body: { ballpark: { day_rate_cents: 72550 } } }, saved);
  assert.equal(saved.statusCode, 200);
  assert.deepEqual(db.writes, ["ballpark_quote"]);
  assert.equal(db.stored.llm_models.quote_creation, "chosen-model");
  const loaded = response();
  await getSettings({}, loaded);
  assert.equal(loaded.body.ballpark.day_rate_cents, 72550);
  await updateSettings({ body: { llm: { models: { quote_creation: "new-model" } } } }, response());
  assert.equal(db.stored.ballpark_quote.day_rate_cents, 72550);
  assert.deepEqual(db.writes, ["ballpark_quote", "llm_models"]);
});

test("invalid day rates cannot be saved", async (t) => {
  const db = database(t);
  for (const day_rate_cents of [null, "50000", -1, 1.5, 2147483648]) {
    const res = response();
    await updateSettings({ body: { ballpark: { day_rate_cents } } }, res);
    assert.equal(res.statusCode, 400);
  }
  assert.deepEqual(db.writes, []);
});

test("the public calculator page is a recognized route rather than an unknown-path probe", (t) => {
  const query = t.mock.method(pool, "query", async () => ({ rows: [] }));
  let continued = false;
  recordUnknownPathProbe({ method: "GET", path: "/ballpark-quote", headers: { accept: "text/html" } }, {}, () => { continued = true; });
  assert.equal(continued, true);
  assert.equal(query.mock.callCount(), 0);
});
