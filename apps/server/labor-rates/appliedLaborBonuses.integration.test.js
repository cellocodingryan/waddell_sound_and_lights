import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { upgradeSchema } from "../scripts/upgrade-schema.mjs";
import { inheritScheduledBonuses, saveAppliedBonuses } from "./appliedLaborBonuses.js";

const connectionString = process.env.LABOR_BONUS_TEST_DATABASE_URL;

test("persistent scheduled and actual labor bonuses", { skip: !connectionString }, async (t) => {
  const schema = `labor_bonus_test_${randomUUID().replaceAll("-", "")}`;
  const admin = new pg.Pool({ connectionString });
  const db = new pg.Pool({ connectionString, options: `-c search_path=${schema},public` });
  const previousToken = process.env.MAILTRAP_TOKEN;
  process.env.MAILTRAP_TOKEN ||= "test-placeholder";
  const { pool } = await import("../db/pool.js");
  const api = await import("../quote/quotes.controller.js");
  const rates = await import("./laborRates.controller.js");
  if (previousToken === undefined) delete process.env.MAILTRAP_TOKEN;
  t.mock.method(pool, "query", (...args) => db.query(...args));
  t.mock.method(pool, "connect", (...args) => db.connect(...args));
  await admin.query(`create schema ${schema}`);
  try {
    const schemaSql = await readFile(new URL("../schema.sql", import.meta.url), "utf8");
    await db.query(schemaSql);
    const userId = (await db.query("insert into users (email) values ('bonuses@example.test') returning id")).rows[0].id;
    async function invoke(handler, body = {}, id, query = {}) {
      const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
      await handler({ body, params: { id }, query, session: { user: { id: userId } } }, res);
      return res;
    }
    const ok = (res, status = 200) => { assert.equal(res.statusCode, status, JSON.stringify(res.body)); return res.body; };
    async function fixture() {
      const rate = ok(await invoke(rates.createLaborRate, {
        name: "Technician", rate_cents: 10000, charges_by_hour: true, overtime_after_hours: 8,
        bonuses: [{ name: "On time", amount_cents: 2500 }, { name: "Travel", amount_cents: 1000 }],
      }), 201).labor_rate;
      const bonus = rate.bonuses.find((item) => item.name === "On time");
      const otherBonus = rate.bonuses.find((item) => item.name === "Travel");
      const show = ok(await invoke(api.createShow, { title: "Bonus regression", status: "QUOTE", schedule_items: [{
        item_type: "show", starts_at: "2026-01-14T13:00:00Z", ends_at: "2026-01-14T14:00:00Z",
        labor_rate_id: rate.id, selected_labor_bonus_ids: [bonus.id],
      }] }), 201).show;
      return { rate, bonus, otherBonus, show, schedule: show.schedule_items[0] };
    }
    async function update(showId, body) {
      return ok(await invoke(api.updateShow, { status: "QUOTE", ...body }, showId)).show;
    }
    const actualFor = (schedule, extra = {}) => ({
      schedule_item_id: schedule.id, rate_id: schedule.labor_rate_id,
      clock_in_at: schedule.starts_at, clock_out_at: schedule.ends_at, ...extra,
    });
    const applied = async (column, id) => (await db.query(`select * from applied_labor_bonuses where ${column} = $1 order by bonus_id`, [id])).rows;

    await t.test("new rows default true; unchecking, saving, and rechecking retain the same record", async () => {
      const { show, schedule, bonus } = await fixture();
      const original = (await applied("schedule_item_id", schedule.id))[0];
      assert.equal(original.is_applied, true);
      assert.equal(original.name, "On time");
      let saved = await update(show.id, { schedule_items: [{ ...schedule, selected_labor_bonus_ids: [] }] });
      assert.deepEqual(saved.schedule_items[0].selected_labor_bonus_ids, []);
      assert.equal(saved.schedule_items[0].labor_bonuses[0].is_applied, false);
      await update(show.id, { schedule_items: [{ ...schedule, selected_labor_bonus_ids: undefined }] });
      assert.equal((await applied("schedule_item_id", schedule.id))[0].is_applied, false);
      saved = await update(show.id, { schedule_items: [{ ...schedule, selected_labor_bonus_ids: [bonus.id.toUpperCase()] }] });
      assert.deepEqual(saved.schedule_items[0].selected_labor_bonus_ids, [bonus.id]);
      const final = (await applied("schedule_item_id", schedule.id))[0];
      assert.equal(final.id, original.id);
      assert.equal(final.amount_cents, 2500);
      await assert.rejects(db.query("insert into applied_labor_bonuses (bonus_id, name, amount_cents) values ($1, 'Invalid', 0)", [bonus.id]), /check constraint/);
      await assert.rejects(db.query("insert into applied_labor_bonuses (schedule_item_id, bonus_id, name, amount_cents) values ($1, $2, 'Duplicate', 0)", [schedule.id, bonus.id]), /unique constraint/);
    });

    await t.test("manual actual time inherits scheduled true and false states; actual overrides remain independent", async () => {
      const { show, schedule, bonus, otherBonus } = await fixture();
      await update(show.id, { schedule_items: [{ ...schedule, selected_labor_bonus_ids: [bonus.id, otherBonus.id] }] });
      await update(show.id, { schedule_items: [{ ...schedule, selected_labor_bonus_ids: [bonus.id] }] });
      let saved = await update(show.id, { labor_entries: [actualFor(schedule)] });
      const entry = saved.labor_entries[0];
      assert.deepEqual(entry.selected_labor_bonus_ids, [bonus.id]);
      assert.equal(entry.labor_bonuses.find((item) => item.id === otherBonus.id).is_applied, false);
      assert.equal(api.buildShowDocument(saved, "invoice").lines.filter((line) => line.kind === "labor_bonus").length, 1);
      saved = await update(show.id, { labor_entries: [{ ...entry, selected_labor_bonus_ids: [] }] });
      assert.deepEqual(saved.labor_entries[0].selected_labor_bonus_ids, []);
      await inheritScheduledBonuses(db, entry.id, schedule.id);
      await update(show.id, { labor_entries: [{ ...entry, selected_labor_bonus_ids: undefined }] });
      saved = ok(await invoke(api.getShow, {}, show.id)).show;
      assert.deepEqual(saved.schedule_items[0].selected_labor_bonus_ids, [bonus.id]);
      assert.deepEqual(saved.labor_entries[0].selected_labor_bonus_ids, []);
      assert.equal((await applied("labor_entry_id", entry.id)).length, 2);
      assert.equal(api.buildShowDocument(saved, "invoice").lines.filter((line) => line.kind === "labor_bonus").length, 0);
      saved = await update(show.id, { labor_entries: [{ ...entry, selected_labor_bonus_ids: [bonus.id] }] });
      assert.equal(saved.labor_entries[0].labor_bonuses.find((item) => item.id === bonus.id).is_applied, true);
      // Explicitly empty selections on newly added actual time override inheritance.
      saved = await update(show.id, { labor_entries: [actualFor(schedule, { selected_labor_bonus_ids: [] })] });
      assert.equal(saved.labor_entries[0].labor_bonuses.find((item) => item.id === bonus.id).is_applied, false);
    });

    await t.test("clock-in/out inherits without overwriting an actual bonus removal; clock-out alone also inherits", async () => {
      const { show, schedule, bonus } = await fixture();
      let saved = ok(await invoke(api.clockShowLabor, { action: "clock_in", schedule_item_id: schedule.id, rate_id: schedule.labor_rate_id }, show.id)).show;
      const entry = saved.labor_entries[0];
      assert.deepEqual(entry.selected_labor_bonus_ids, [bonus.id]);
      saved = ok(await invoke(api.clockShowLabor, { action: "clock_in", schedule_item_id: schedule.id }, show.id)).show;
      assert.equal(saved.labor_entries.length, 1);
      await update(show.id, { labor_entries: [{ ...entry, selected_labor_bonus_ids: [] }] });
      saved = ok(await invoke(api.clockShowLabor, { action: "clock_out", labor_entry_id: entry.id }, show.id)).show;
      assert.deepEqual(saved.labor_entries[0].selected_labor_bonus_ids, []);
      assert.equal(saved.labor_entries[0].labor_bonuses[0].is_applied, false);
      assert.ok(saved.labor_entries[0].clock_out_at);
      const next = await fixture();
      saved = ok(await invoke(api.clockShowLabor, { action: "clock_out" }, next.show.id)).show;
      assert.deepEqual(saved.labor_entries[0].selected_labor_bonus_ids, [next.bonus.id]);
    });

    await t.test("catalog edits preserve IDs and applied snapshots; deletion preserves prices, documents, and toggles", async () => {
      const { rate, bonus, show, schedule } = await fixture();
      const original = api.buildShowDocument(show, "quote");
      assert.equal(original.lines.find((line) => line.kind === "labor_bonus").total_cents, 2500);
      let edited = ok(await invoke(rates.updateLaborRate, { ...rate, bonuses: rate.bonuses.map((item) => item.id === bonus.id ? { ...item, name: "Renamed", amount_cents: 9999 } : item) }, rate.id)).labor_rate;
      assert.equal(edited.bonuses.find((item) => item.name === "Renamed").id, bonus.id);
      // Older clients that omit IDs still preserve IDs by name.
      edited = ok(await invoke(rates.updateLaborRate, { ...edited, bonuses: edited.bonuses.map(({ id, ...item }) => item) }, rate.id)).labor_rate;
      assert.equal(edited.bonuses.find((item) => item.name === "Renamed").id, bonus.id);
      await invoke(rates.updateLaborRate, { ...edited, bonuses: [] }, rate.id).then(ok);
      let saved = await update(show.id, { labor_entries: [actualFor(schedule)] });
      assert.equal(saved.labor_rates.find((item) => item.id === rate.id).bonuses.length, 0);
      for (const type of ["quote", "invoice"]) {
        const line = api.buildShowDocument(saved, type).lines.find((item) => item.kind === "labor_bonus");
        assert.equal(line.total_cents, 2500);
        assert.match(line.description, /On time/);
      }
      const listed = ok(await invoke(api.listShows, {}, undefined, { view: "quotes" })).shows.find((item) => item.id === show.id);
      assert.equal(listed.total_cents, 12500);
      const entry = saved.labor_entries[0];
      saved = await update(show.id, { labor_entries: [{ ...entry, selected_labor_bonus_ids: [] }] });
      saved = await update(show.id, { labor_entries: [{ ...entry, selected_labor_bonus_ids: [bonus.id] }] });
      assert.equal(saved.labor_entries[0].labor_bonuses[0].amount_cents, 2500);
    });

    await t.test("unknown and other-rate bonuses are rejected and API changes roll back", async () => {
      const { show, schedule, rate } = await fixture();
      const other = await fixture();
      for (const id of [randomUUID(), other.bonus.id]) {
        const res = await invoke(api.updateShow, { status: "QUOTE", title: "Must roll back", schedule_items: [{ ...schedule, selected_labor_bonus_ids: [id] }] }, show.id);
        assert.equal(res.statusCode, 400);
        assert.equal(res.body.error, "invalid_labor_bonus_ids");
        assert.equal((await db.query("select title from shows where id = $1", [show.id])).rows[0].title, "Bonus regression");
      }
      const invalidRate = await invoke(rates.updateLaborRate, { ...rate, bonuses: [{ ...other.bonus }] }, rate.id);
      assert.equal(invalidRate.statusCode, 400);
      await assert.rejects(saveAppliedBonuses(db, { scheduleItemId: schedule.id, rateId: rate.id, selectedIds: [other.bonus.id] }), /invalid_labor_bonus_ids/);
      const invalidCreate = await invoke(api.createShow, { status: "QUOTE", schedule_items: [{ ...schedule, id: undefined, selected_labor_bonus_ids: [randomUUID()] }] });
      assert.equal(invalidCreate.statusCode, 400);
    });

    await t.test("actual-only bonuses and actual history survive removing the scheduled call", async () => {
      const { show, schedule, bonus, otherBonus } = await fixture();
      let saved = await update(show.id, { labor_entries: [actualFor(schedule, { selected_labor_bonus_ids: [bonus.id, otherBonus.id] })] });
      const entryId = saved.labor_entries[0].id;
      assert.equal(saved.labor_entries[0].labor_bonuses.length, 2);
      assert.equal(saved.schedule_items[0].labor_bonuses.length, 1);
      saved = await update(show.id, { schedule_items: [] });
      assert.equal(saved.labor_entries[0].schedule_item_id, null);
      assert.equal((await applied("labor_entry_id", entryId)).length, 2);
      assert.equal((await applied("schedule_item_id", schedule.id)).length, 0);
      assert.equal(api.buildShowDocument(saved, "invoice").lines.filter((line) => line.kind === "labor_bonus").length, 2);
      await db.query("delete from shows where id = $1", [show.id]);
      assert.equal((await applied("labor_entry_id", entryId)).length, 0);
    });

    await t.test("legacy selections are read in place; additive updates never copy or rewrite them", async () => {
      const { show, schedule, bonus, otherBonus, rate } = await fixture();
      await db.query("delete from applied_labor_bonuses where schedule_item_id = $1", [schedule.id]);
      await db.query("update show_schedule_items set selected_labor_bonus_ids = $2 where id = $1", [schedule.id, [bonus.id]]);
      const inherited = (await db.query("insert into show_labor_entries (show_id, schedule_item_id, rate_id) values ($1, $2, $3) returning id", [show.id, schedule.id, rate.id])).rows[0];
      const removed = (await db.query("insert into show_labor_entries (show_id, schedule_item_id, rate_id, selected_labor_bonus_ids) values ($1, $2, $3, '{}') returning id", [show.id, schedule.id, rate.id])).rows[0];
      const explicit = (await db.query("insert into show_labor_entries (show_id, schedule_item_id, rate_id, selected_labor_bonus_ids) values ($1, $2, $3, $4) returning id", [show.id, schedule.id, rate.id, [otherBonus.id]])).rows[0];
      const before = (await db.query("select * from applied_labor_bonuses order by id")).rows;
      const client = await db.connect();
      try { await upgradeSchema(client); } finally { client.release(); }
      assert.deepEqual((await db.query("select * from applied_labor_bonuses order by id")).rows, before);
      let saved = ok(await invoke(api.getShow, {}, show.id)).show;
      assert.deepEqual(saved.schedule_items[0].selected_labor_bonus_ids, [bonus.id]);
      assert.deepEqual(saved.labor_entries.find((entry) => entry.id === inherited.id).selected_labor_bonus_ids, [bonus.id]);
      assert.deepEqual(saved.labor_entries.find((entry) => entry.id === removed.id).selected_labor_bonus_ids, []);
      assert.deepEqual(saved.labor_entries.find((entry) => entry.id === explicit.id).selected_labor_bonus_ids, [otherBonus.id]);
      // Only a user-requested catalog edit appends original bonus details. The
      // old arrays remain unchanged and definitions cannot reprice those shows.
      ok(await invoke(rates.updateLaborRate, { ...rate, bonuses: [] }, rate.id));
      saved = ok(await invoke(api.getShow, {}, show.id)).show;
      assert.equal(saved.schedule_items[0].labor_bonuses[0].amount_cents, 2500);
      assert.equal(saved.labor_entries.find((entry) => entry.id === inherited.id).labor_bonuses[0].amount_cents, 2500);
      assert.deepEqual(saved.labor_entries.find((entry) => entry.id === removed.id).selected_labor_bonus_ids, []);
      assert.deepEqual((await db.query("select selected_labor_bonus_ids from show_schedule_items where id = $1", [schedule.id])).rows[0].selected_labor_bonus_ids, [bonus.id]);
    });
  } finally {
    await admin.query(`drop schema ${schema} cascade`);
    await db.end();
    await admin.end();
    await pool.end();
  }
});
