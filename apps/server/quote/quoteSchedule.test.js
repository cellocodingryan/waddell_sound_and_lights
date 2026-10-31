import test from "node:test";
import assert from "node:assert/strict";
import { normalizeQuoteSchedule } from "./quoteSchedule.js";

test("keeps multiple activities and calculates ends from stated durations", () => {
  const items = normalizeQuoteSchedule([
    { item_type: "load in", starts_at: "2027-09-14T14:00:00-04:00", duration_minutes: 90, notes: "A2" },
    { item_type: "show", starts_at: "2027-09-14T18:00:00-04:00", ends_at: "2027-09-14T22:00:00-04:00", duration_minutes: 5 },
    { item_type: "load out", starts_at: "2027-09-14T22:00:00-04:00", duration_minutes: 60 },
  ]);
  assert.deepEqual(items.map((item) => [item.item_type, item.ends_at, item.duration_minutes]), [
    ["load in", "2027-09-14T19:30:00.000Z", 90],
    ["show", "2027-09-15T02:00:00.000Z", 240],
    ["load out", "2027-09-15T03:00:00.000Z", 60],
  ]);
  assert.equal(items[0].notes, "A2");
});

test("durations cross midnight and daylight saving changes as elapsed time", () => {
  const [item] = normalizeQuoteSchedule([{ item_type: "show", starts_at: "2026-10-31T23:30:00-04:00", duration_minutes: 240 }]);
  assert.equal(item.ends_at, "2026-11-01T07:30:00.000Z");
  const [range] = normalizeQuoteSchedule([{ starts_at: "2026-11-01T01:00:00-04:00", ends_at: "2026-11-01T02:00:00-05:00" }]);
  assert.equal(range.duration_minutes, 120);
});

test("an open-ended call defaults to ten hours without a labor rate", () => {
  const [item] = normalizeQuoteSchedule([{ item_type: "prep", starts_at: "2027-09-14T08:00:00-04:00", notes: "Full day A1" }]);
  assert.equal(item.ends_at, "2027-09-14T22:00:00.000Z");
  assert.equal(item.duration_minutes, 600);
  assert.equal(item.end_time_source, "default");
});

test("keeps duration-only activities without inventing dates", () => {
  const [item] = normalizeQuoteSchedule([{ item_type: "prep", duration_minutes: 120 }]);
  assert.equal(item.starts_at, null);
  assert.equal(item.ends_at, null);
  assert.equal(item.duration_minutes, 120);
});

test("drops unsupported activities and rejects malformed or reversed times", () => {
  assert.deepEqual(normalizeQuoteSchedule(null), []);
  const items = normalizeQuoteSchedule([null, [], { item_type: "invented" },
    { item_type: "show", starts_at: "bad", ends_at: "2027-09-14T22:00:00", duration_minutes: -1 },
    { item_type: "show", starts_at: "2027-09-14T18:00:00-04:00", ends_at: "2027-09-14T17:00:00-04:00" },
  ]);
  assert.equal(items.length, 2);
  assert.equal(items[0].starts_at, null);
  assert.equal(items[0].ends_at, null);
  assert.equal(items[0].duration_minutes, null);
  assert.equal(items[1].ends_at, "2027-09-15T08:00:00.000Z");
  assert.equal(items[1].duration_minutes, 600);
});

test("uses the matched labor rate's largest minimum while preserving explicit times and durations", () => {
  const laborRates = [{ id: "a1", possible_minimum_hours: [4, "8"] }, { id: "none", possible_minimum_hours: [] }];
  const items = normalizeQuoteSchedule([
    { starts_at: "2027-09-14T08:00:00-04:00", labor_rate_id: "a1" },
    { starts_at: "2027-09-14T08:00:00-04:00", labor_rate_id: "a1", duration_minutes: 90 },
    { starts_at: "2027-09-14T08:00:00-04:00", labor_rate_id: "a1", ends_at: "2027-09-14T09:00:00-04:00" },
    { starts_at: "2027-09-14T08:00:00-04:00", labor_rate_id: "unknown" },
    { starts_at: "2027-09-14T08:00:00-04:00", labor_rate_id: "none" },
  ], laborRates);
  assert.deepEqual(items.map((item) => item.duration_minutes), [480, 90, 60, 600, 600]);
  assert.deepEqual(items.map((item) => item.end_time_source), ["labor_minimum", "duration", "explicit", "default", "default"]);
  assert.equal(items[0].labor_rate_id, "a1");
  assert.equal(items[0].ends_at, "2027-09-14T20:00:00.000Z");
  assert.equal(items[3].labor_rate_id, null);
});
