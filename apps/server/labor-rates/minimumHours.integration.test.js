import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";

const enabled = (...ids) => ids.map((id) => ({ id, is_applied: true }));
const connectionString = process.env.LABOR_BONUS_TEST_DATABASE_URL;

test("labor minimums agree across saved shows, lists, and documents", { skip: !connectionString }, async (t) => {
  const schema = `minimum_hours_test_${randomUUID().replaceAll("-", "")}`;
  const admin = new pg.Pool({ connectionString });
  const db = new pg.Pool({ connectionString, options: `-c search_path=${schema},public` });
  process.env.MAILTRAP_TOKEN ||= "test-placeholder";
  const { pool } = await import("../db/pool.js");
  const api = await import("../quote/quotes.controller.js");
  const rates = await import("./laborRates.controller.js");
  t.mock.method(pool, "query", (...args) => db.query(...args));
  t.mock.method(pool, "connect", (...args) => db.connect(...args));
  await admin.query(`create schema ${schema}`);
  try {
    await db.query(await readFile(new URL("../schema.sql", import.meta.url), "utf8"));
    const userId = (await db.query("insert into users (email) values ('minimums@example.test') returning id")).rows[0].id;
    async function invoke(handler, body = {}, id, query = {}) {
      const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
      await handler({ body, params: { id }, query, session: { user: { id: userId } } }, res);
      assert.ok(res.statusCode < 300, JSON.stringify(res.body));
      return res.body;
    }
    const at = (hours) => new Date(Date.parse("2026-01-14T13:00:00Z") + hours * 36e5).toISOString();
    async function fixture(scheduledHours, actualHours, rateOptions = {}) {
      const { labor_rate: rate } = await invoke(rates.createLaborRate, {
        name: "Technician", rate_cents: 10000, possible_minimum_hours: [5, 10],
        flat_minimum_hours: true, overtime_after_hours: 24, ...rateOptions,
      });
      let { show } = await invoke(api.createShow, {
        title: "Minimum regression", status: "QUOTE", schedule_items: scheduledHours == null ? [] : [{
          item_type: "show", starts_at: at(0), ends_at: at(scheduledHours), labor_rate_id: rate.id,
        }],
      });
      const schedule = show.schedule_items[0];
      if (actualHours != null) {
        ({ show } = await invoke(api.updateShow, { status: "QUOTE", labor_entries: [{
          rate_id: rate.id, schedule_item_id: schedule?.id, clock_in_at: at(0), clock_out_at: at(actualHours),
        }] }, show.id));
      }
      return { show, rate, schedule };
    }
    async function expectTotals(show, expectedHours, quoteHours = expectedHours) {
      const invoice = api.buildShowDocument(show, "invoice");
      assert.equal(invoice.lines.filter((line) => line.kind === "labor").reduce((sum, line) => sum + line.quantity, 0), expectedHours);
      assert.equal(invoice.totals.total_cents, expectedHours * 10000);
      for (const type of ["quote", "contract"]) assert.equal(api.buildShowDocument(show, type).totals.total_cents, quoteHours * 10000);
      const { shows } = await invoke(api.listShows, {}, undefined, { view: "quotes" });
      assert.equal(shows.find((item) => item.id === show.id).total_cents, invoice.totals.total_cents);
    }

    for (const [scheduled, actual, expected, quote] of [
      [null, 4, 5, 0], [null, 6, 10, 0], [null, 11, 10, 0],
      [4, 4, 5, 5], [5, 4, 5, 5], [10, 1, 10, 10],
      [5, 6, 10, 5], [5, 11, 10, 5], [11, 1, 10, 10],
      [4, null, 5, 5], [6, null, 10, 10], [11, null, 10, 10],
    ]) {
      await t.test(`minimum only: scheduled ${scheduled}, actual ${actual} bills ${expected}`, async () => {
        const { show } = await fixture(scheduled, actual);
        await expectTotals(show, expected, quote);
      });
    }
    await t.test("one configured minimum is both the floor and cap", async () => {
      for (const actual of [1, 4, 5, 11]) {
        const { show } = await fixture(5, actual, { possible_minimum_hours: [5] });
        await expectTotals(show, 5);
      }
    });
    await t.test("minimum-only boundaries use exact time rather than hourly rounding", async () => {
      const { show } = await fixture(null, 5 + 1 / 60, {
        charges_by_hour: true, hourly_rounding_threshold_minutes: 30,
      });
      await expectTotals(show, 10, 0);
    });
    await t.test("hourly rates retain hourly overages and ignore scheduled guarantees", async () => {
      for (const [scheduled, actual, expected] of [[10, 1, 5], [5, 11, 11]]) {
        const { show } = await fixture(scheduled, actual, { flat_minimum_hours: false, charges_by_hour: true });
        await expectTotals(show, expected, scheduled);
      }
    });
    await t.test("split actual entries share one scheduled guarantee and cap", async () => {
      const { show, rate, schedule } = await fixture(10, null, { possible_minimum_hours: [5, 10, 15] });
      const { show: saved } = await invoke(api.updateShow, { status: "QUOTE", labor_entries: [
        { rate_id: rate.id, schedule_item_id: schedule.id, clock_in_at: at(0), clock_out_at: at(3) },
        { rate_id: rate.id, schedule_item_id: schedule.id, clock_in_at: at(3), clock_out_at: at(6) },
      ] }, show.id);
      await expectTotals(saved, 10);
    });
    await t.test("adjacent scheduled calls share the minimum-only cap", async () => {
      const { show, rate } = await fixture(null, null);
      const { show: saved } = await invoke(api.updateShow, { status: "QUOTE", schedule_items: [
        { item_type: "load in", labor_rate_id: rate.id, starts_at: at(0), ends_at: at(4) },
        { item_type: "show", labor_rate_id: rate.id, starts_at: at(4), ends_at: at(11) },
      ] }, show.id);
      await expectTotals(saved, 10);
    });
    await t.test("catalog changes and deletion preserve saved prices, minimums, and bonuses", async () => {
      const { show, rate, schedule } = await fixture(5, 4, { bonuses: [{ name: "On time", amount_cents: 2500 }] });
      const bonusId = rate.bonuses[0].id;
      let { show: saved } = await invoke(api.updateShow, { status: "QUOTE",
        schedule_items: [{ ...schedule, labor_bonuses: enabled(bonusId) }],
        labor_entries: [{ ...show.labor_entries[0], labor_bonuses: enabled(bonusId) }],
      }, show.id);
      const original = api.buildShowDocument(saved, "invoice");
      await invoke(rates.updateLaborRate, { ...rate, name: "Changed", rate_cents: 50000,
        possible_minimum_hours: [20], flat_minimum_hours: false, overtime_after_hours: 0,
        effective_rate_changes: [{ effective_date: "2020-01-01", rate_cents: 99000 }],
        bonuses: [{ ...rate.bonuses[0], name: "Changed bonus", amount_cents: 9999 }],
      }, rate.id);
      await invoke(rates.deleteLaborRate, {}, rate.id);
      assert.equal((await invoke(rates.listLaborRates)).labor_rates.some((item) => item.id === rate.id), false);
      ({ show: saved } = await invoke(api.getShow, {}, show.id));
      assert.deepEqual(api.buildShowDocument(saved, "invoice"), original);
      assert.equal(api.buildShowDocument(saved, "quote").totals.total_cents, original.totals.total_cents);
      const { shows } = await invoke(api.listShows, {}, undefined, { view: "quotes" });
      assert.equal(shows.find((item) => item.id === show.id).total_cents, original.totals.total_cents);
      // Re-saving an old show with a removed catalog rate remains supported.
      ({ show: saved } = await invoke(api.updateShow, { status: "QUOTE",
        schedule_items: saved.schedule_items, labor_entries: saved.labor_entries,
      }, show.id));
      assert.deepEqual(api.buildShowDocument(saved, "invoice"), original);
    });
  } finally {
    await admin.query(`drop schema ${schema} cascade`);
    await db.end();
    await admin.end();
    await pool.end();
  }
});
