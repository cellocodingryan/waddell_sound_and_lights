import test from "node:test";
import assert from "node:assert/strict";
import { getDocumentDisplayLines } from "./documentLines.js";

const packageLine = {
  kind: "equipment", description: "PA", quantity: 2, unit_price_cents: 10000, total_cents: 20000,
  package_items: [
    { name: "Speaker", quantity: 4, unit_price_cents: 5000, total_cents: 20000 },
    { name: "Microphone", quantity: 2, unit_price_cents: 2000, total_cents: 4000 },
  ],
};

test("package pricing retains package contents without additional billable lines", () => {
  assert.deepEqual(getDocumentDisplayLines([packageLine]), [packageLine]);
});

test("item pricing shows individual rates and a discount while preserving the agreed total", () => {
  const manual = { kind: "equipment", description: "Stand", quantity: 1, unit_price_cents: 1000, total_cents: 1000 };
  const original = structuredClone([packageLine, manual]);
  const lines = getDocumentDisplayLines(original, "items");
  assert.equal(lines[0].hide_price, true);
  assert.equal(lines[0].package_items, undefined);
  assert.deepEqual(lines.slice(1, 3).map((line) => [line.quantity, line.description, line.unit_price_cents, line.total_cents]), [
    [4, "Speaker", 5000, 20000], [2, "Microphone", 2000, 4000],
  ]);
  assert.equal(lines[3].description, "Package discount");
  assert.equal(lines[3].total_cents, -4000);
  assert.equal(lines.reduce((sum, line) => sum + line.total_cents, 0), 21000);
  assert.deepEqual(original, [packageLine, manual]);
});

test("item pricing handles package markups, zero prices, and missing package contents", () => {
  for (const total of [0, 24000, 26000]) {
    const lines = getDocumentDisplayLines([{ ...packageLine, total_cents: total }], "items");
    assert.equal(lines.reduce((sum, line) => sum + line.total_cents, 0), total);
    assert.equal(lines.length, total === 24000 ? 3 : 4);
    if (total === 26000) assert.equal(lines[3].description, "Package price adjustment");
  }
  const withoutContents = { ...packageLine, package_items: undefined };
  assert.deepEqual(getDocumentDisplayLines([withoutContents], "items"), [withoutContents]);
});
