import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { inheritScheduledBonuses, saveAppliedBonuses } from "./appliedLaborBonuses.js";

const enabled = (...ids) => ids.map((id) => ({ id, is_applied: true }));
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
        labor_rate_id: rate.id, labor_bonuses: enabled(bonus.id),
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
      let saved = await update(show.id, { schedule_items: [{ ...schedule, labor_bonuses: [] }] });
      assert.deepEqual(saved.schedule_items[0].labor_bonuses.filter((bonus) => bonus.is_applied).map((bonus) => bonus.id), []);
      assert.equal(saved.schedule_items[0].labor_bonuses[0].is_applied, false);
      await update(show.id, { schedule_items: [{ ...schedule, labor_bonuses: undefined }] });
      assert.equal((await applied("schedule_item_id", schedule.id))[0].is_applied, false);
      saved = await update(show.id, { schedule_items: [{ ...schedule, labor_bonuses: enabled(bonus.id.toUpperCase()) }] });
      assert.deepEqual(saved.schedule_items[0].labor_bonuses.filter((bonus) => bonus.is_applied).map((bonus) => bonus.id), [bonus.id]);
      const final = (await applied("schedule_item_id", schedule.id))[0];
      assert.equal(final.id, original.id);
      assert.equal(final.amount_cents, 2500);
      await assert.rejects(db.query("insert into applied_labor_bonuses (bonus_id, name, amount_cents) values ($1, 'Invalid', 0)", [bonus.id]), /check constraint/);
      await assert.rejects(db.query("insert into applied_labor_bonuses (schedule_item_id, bonus_id, name, amount_cents) values ($1, $2, 'Duplicate', 0)", [schedule.id, bonus.id]), /unique constraint/);
    });

    await t.test("manual actual time inherits scheduled true and false states; actual overrides remain independent", async () => {
      const { show, schedule, bonus, otherBonus } = await fixture();
      await update(show.id, { schedule_items: [{ ...schedule, labor_bonuses: enabled(bonus.id, otherBonus.id) }] });
      await update(show.id, { schedule_items: [{ ...schedule, labor_bonuses: enabled(bonus.id) }] });
      let saved = await update(show.id, { labor_entries: [actualFor(schedule)] });
      const entry = saved.labor_entries[0];
      assert.deepEqual(entry.labor_bonuses.filter((bonus) => bonus.is_applied).map((bonus) => bonus.id), [bonus.id]);
      assert.equal(entry.labor_bonuses.find((item) => item.id === otherBonus.id).is_applied, false);
      assert.equal(api.buildShowDocument(saved, "invoice").lines.filter((line) => line.kind === "labor_bonus").length, 1);
      saved = await update(show.id, { labor_entries: [{ ...entry, labor_bonuses: [] }] });
      assert.deepEqual(saved.labor_entries[0].labor_bonuses.filter((bonus) => bonus.is_applied).map((bonus) => bonus.id), []);
      await inheritScheduledBonuses(db, entry.id, schedule.id);
      await update(show.id, { labor_entries: [{ ...entry, labor_bonuses: undefined }] });
      saved = ok(await invoke(api.getShow, {}, show.id)).show;
      assert.deepEqual(saved.schedule_items[0].labor_bonuses.filter((bonus) => bonus.is_applied).map((bonus) => bonus.id), [bonus.id]);
      assert.deepEqual(saved.labor_entries[0].labor_bonuses.filter((bonus) => bonus.is_applied).map((bonus) => bonus.id), []);
      assert.equal((await applied("labor_entry_id", entry.id)).length, 2);
      assert.equal(api.buildShowDocument(saved, "invoice").lines.filter((line) => line.kind === "labor_bonus").length, 0);
      saved = await update(show.id, { labor_entries: [{ ...entry, labor_bonuses: enabled(bonus.id) }] });
      assert.equal(saved.labor_entries[0].labor_bonuses.find((item) => item.id === bonus.id).is_applied, true);
      // Explicitly empty selections on newly added actual time override inheritance.
      saved = await update(show.id, { labor_entries: [actualFor(schedule, { labor_bonuses: [] })] });
      assert.equal(saved.labor_entries[0].labor_bonuses.find((item) => item.id === bonus.id).is_applied, false);
    });

    await t.test("clock-in/out inherits without overwriting an actual bonus removal; clock-out alone also inherits", async () => {
      const { show, schedule, bonus } = await fixture();
      let saved = ok(await invoke(api.clockShowLabor, { action: "clock_in", schedule_item_id: schedule.id, rate_id: schedule.labor_rate_id }, show.id)).show;
      const entry = saved.labor_entries[0];
      assert.deepEqual(entry.labor_bonuses.filter((bonus) => bonus.is_applied).map((bonus) => bonus.id), [bonus.id]);
      saved = ok(await invoke(api.clockShowLabor, { action: "clock_in", schedule_item_id: schedule.id }, show.id)).show;
      assert.equal(saved.labor_entries.length, 1);
      await update(show.id, { labor_entries: [{ ...entry, labor_bonuses: [] }] });
      saved = ok(await invoke(api.clockShowLabor, { action: "clock_out", labor_entry_id: entry.id }, show.id)).show;
      assert.deepEqual(saved.labor_entries[0].labor_bonuses.filter((bonus) => bonus.is_applied).map((bonus) => bonus.id), []);
      assert.equal(saved.labor_entries[0].labor_bonuses[0].is_applied, false);
      assert.ok(saved.labor_entries[0].clock_out_at);
      const next = await fixture();
      saved = ok(await invoke(api.clockShowLabor, { action: "clock_out" }, next.show.id)).show;
      assert.deepEqual(saved.labor_entries[0].labor_bonuses.filter((bonus) => bonus.is_applied).map((bonus) => bonus.id), [next.bonus.id]);
    });

    await t.test("catalog edits preserve applied snapshots; deletion preserves prices, documents, and toggles", async () => {
      const { rate, bonus, show, schedule } = await fixture();
      const original = api.buildShowDocument(show, "quote");
      assert.equal(original.lines.find((line) => line.kind === "labor_bonus").total_cents, 2500);
      const edited = ok(await invoke(rates.updateLaborRate, { ...rate, bonuses: rate.bonuses.map((item) => item.id === bonus.id ? { ...item, name: "Renamed", amount_cents: 9999 } : item) }, rate.id)).labor_rate;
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
      saved = await update(show.id, { labor_entries: [{ ...entry, labor_bonuses: [] }] });
      saved = await update(show.id, { labor_entries: [{ ...entry, labor_bonuses: enabled(bonus.id) }] });
      assert.equal(saved.labor_entries[0].labor_bonuses[0].amount_cents, 2500);
    });

    await t.test("unknown and other-rate bonuses are rejected and API changes roll back", async () => {
      const { show, schedule, rate } = await fixture();
      const other = await fixture();
      for (const id of [randomUUID(), other.bonus.id]) {
        const res = await invoke(api.updateShow, { status: "QUOTE", title: "Must roll back", schedule_items: [{ ...schedule, labor_bonuses: enabled(id) }] }, show.id);
        assert.equal(res.statusCode, 400);
        assert.equal(res.body.error, "invalid_labor_bonus_ids");
        assert.equal((await db.query("select title from shows where id = $1", [show.id])).rows[0].title, "Bonus regression");
      }
      await assert.rejects(saveAppliedBonuses(db, { scheduleItemId: schedule.id, rateId: rate.id, bonuses: enabled(other.bonus.id) }), /invalid_labor_bonus_ids/);
      const invalidCreate = await invoke(api.createShow, { status: "QUOTE", schedule_items: [{ ...schedule, id: undefined, labor_bonuses: enabled(randomUUID()) }] });
      assert.equal(invalidCreate.statusCode, 400);
    });

    await t.test("one bonus list controls state while the server owns names and prices", async () => {
      const { show, schedule, bonus, otherBonus } = await fixture();
      const saved = await update(show.id, { schedule_items: [{ ...schedule, labor_bonuses: [
        { ...bonus, is_applied: false, name: "Forged", amount_cents: 1 },
        { ...otherBonus, is_applied: true, name: "Forged", amount_cents: 1 },
      ] }] });
      const bonuses = saved.schedule_items[0].labor_bonuses;
      assert.deepEqual(bonuses.find((item) => item.id === bonus.id), { ...bonus, is_applied: false });
      assert.deepEqual(bonuses.find((item) => item.id === otherBonus.id), { ...otherBonus, is_applied: true });
      assert.equal(Object.hasOwn(saved.schedule_items[0], "selected_labor_bonus_ids"), false);
      assert.equal(api.buildShowDocument(saved, "quote").lines.find((line) => line.kind === "labor_bonus").total_cents, 1000);
      for (const invalid of [enabled(bonus.id, bonus.id), [{ id: bonus.id }], [{ id: bonus.id, is_applied: "true" }]]) {
        const res = await invoke(api.updateShow, { status: "QUOTE", schedule_items: [{ ...schedule, labor_bonuses: invalid }] }, show.id);
        assert.equal(res.statusCode, 400);
      }
    });

    await t.test("actual-only bonuses and actual history survive removing the scheduled call", async () => {
      const { show, schedule, bonus, otherBonus } = await fixture();
      let saved = await update(show.id, { labor_entries: [actualFor(schedule, { labor_bonuses: enabled(bonus.id, otherBonus.id) })] });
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

    await t.test("empty actual bonus decisions stay independent of later schedule edits", async () => {
      const { show, schedule, bonus } = await fixture();
      let saved = await update(show.id, {
        schedule_items: [{ ...schedule, labor_bonuses: [] }],
        labor_entries: [actualFor(schedule)],
      });
      const entry = saved.labor_entries[0];
      assert.deepEqual(entry.labor_bonuses.filter((bonus) => bonus.is_applied).map((bonus) => bonus.id), []);
      saved = await update(show.id, { schedule_items: [{ ...schedule, labor_bonuses: enabled(bonus.id) }] });
      await inheritScheduledBonuses(db, entry.id, schedule.id);
      saved = ok(await invoke(api.getShow, {}, show.id)).show;
      assert.deepEqual(saved.labor_entries[0].labor_bonuses.filter((bonus) => bonus.is_applied).map((bonus) => bonus.id), []);
      assert.equal(api.buildShowDocument(saved, "invoice").lines.filter((line) => line.kind === "labor_bonus").length, 0);
    });

    await t.test("all legacy arrays migrate into bonus rows, including unknown details, and are removed", async () => {
      const { show, schedule, bonus } = await fixture();
      const missingId = randomUUID();
      const saved = await update(show.id, { labor_entries: [actualFor(schedule)] });
      const entry = saved.labor_entries[0];
      await db.query("delete from applied_labor_bonuses where schedule_item_id = $1 or labor_entry_id = $2", [schedule.id, entry.id]);
      await db.query("alter table show_schedule_items add column selected_labor_bonus_ids uuid[]");
      await db.query("alter table show_labor_entries add column selected_labor_bonus_ids uuid[]");
      await db.query("update show_schedule_items set selected_labor_bonus_ids = $2 where id = $1", [schedule.id, [bonus.id, missingId, bonus.id]]);
      await db.query("update show_labor_entries set selected_labor_bonus_ids = $2 where id = $1", [entry.id, [bonus.id, missingId]]);
      await db.query("alter table show_schedule_items add column legacy_labor_bonus_ids uuid[]");
      await db.query("alter table show_labor_entries add column legacy_labor_bonus_ids uuid[]");
      await db.query("update show_schedule_items set legacy_labor_bonus_ids=$2 where id=$1",[schedule.id,[bonus.id,missingId]]);
      await db.query("update show_labor_entries set legacy_labor_bonus_ids=$2 where id=$1",[entry.id,[bonus.id,missingId]]);
      const upgrade = schemaSql.slice(schemaSql.indexOf("-- Labor billing history."));
      await db.query(upgrade);
      await db.query(upgrade);
      let recovered = ok(await invoke(api.getShow, {}, show.id)).show;
      for (const item of [recovered.schedule_items[0], recovered.labor_entries[0]]) {
        assert.equal(item.labor_bonuses.length, 2);
        assert.equal(item.labor_bonuses[0].name, "On time");
        assert.equal(item.labor_bonuses[0].amount_cents, 2500);
        const unknown = item.labor_bonuses.find(row=>row.id===missingId);
        assert.equal(unknown.name,null);
        assert.equal(unknown.amount_cents,null);
        assert.equal(unknown.is_applied,true);
        assert.equal(Object.hasOwn(item,"unresolved_labor_bonus_ids"),false);
        assert.equal(Object.hasOwn(item,"legacy_labor_bonus_ids"),false);
        assert.equal(Object.hasOwn(item, "selected_labor_bonus_ids"), false);
      }
      await update(show.id, { schedule_items: [{ ...recovered.schedule_items[0], labor_bonuses: [] }] });
      await db.query("update labor_rate_bonuses set amount_cents=9999 where id=$1", [bonus.id]);
      await db.query(upgrade);
      recovered = ok(await invoke(api.getShow, {}, show.id)).show;
      assert.equal(recovered.schedule_items[0].labor_bonuses[0].amount_cents, 2500);
      assert.equal(recovered.schedule_items[0].labor_bonuses[0].is_applied, false);
      assert.equal((await db.query(`select column_name from information_schema.columns
        where table_schema=$1 and column_name in ('selected_labor_bonus_ids','legacy_labor_bonus_ids')`, [schema])).rowCount, 0);
      await db.query("insert into labor_rate_bonuses(id,labor_rate_id,name,amount_cents) values($1,$2,'Recovered travel',3500)",[missingId,schedule.labor_rate_id]);
      await db.query(upgrade);
      recovered = ok(await invoke(api.getShow, {}, show.id)).show;
      const resolved = recovered.schedule_items[0].labor_bonuses.find(row=>row.id===missingId);
      assert.equal(resolved.name,'Recovered travel');
      assert.equal(resolved.amount_cents,3500);
      assert.equal(resolved.is_applied,false);
      assert.equal(recovered.labor_entries[0].labor_bonuses.find(row=>row.id===missingId).is_applied,true);
    });
  } finally {
    await admin.query(`drop schema ${schema} cascade`);
    await db.end();
    await admin.end();
    await pool.end();
  }
});
