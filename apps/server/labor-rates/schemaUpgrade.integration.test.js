import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { upgradeSchema } from "../scripts/upgrade-schema.mjs";
import { readinessHandler } from "../db/readiness.js";

const connectionString = process.env.LABOR_BONUS_TEST_DATABASE_URL;
test("production schema upgrades preserve historical bonuses and roll back incomplete migrations", { skip: !connectionString }, async (t) => {
  const schema = `upgrade_test_${randomUUID().replaceAll("-", "")}`;
  const admin = new pg.Pool({ connectionString });
  const db = new pg.Pool({ connectionString, options: `-c search_path=${schema},public` });
  const sql = await readFile(new URL("../schema.sql", import.meta.url), "utf8");
  const response = () => ({ statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } });
  process.env.MAILTRAP_TOKEN ||= "test-placeholder";
  const { pool } = await import("../db/pool.js");
  const api = await import("../quote/quotes.controller.js");
  t.mock.method(pool, "query", (...args) => db.query(...args));
  t.mock.method(pool, "connect", (...args) => db.connect(...args));
  await admin.query(`create schema ${schema}`);
  try {
    let health = response();
    await readinessHandler(db)({}, health);
    assert.equal(health.statusCode, 503);
    await db.query(sql);
    health = response();
    await readinessHandler(db)({}, health);
    assert.equal(health.statusCode, 200);

    const rate = (await db.query(`insert into labor_rates (name, rate_cents, overtime_after_hours, overtime_time_ranges, effective_rate_changes)
      values ('Original technician', 6000, 100, '[{"start":"08:00","end":"09:00"}]', '[{"effective_date":"2099-01-01","rate_cents":9000}]') returning id`)).rows[0].id;
    const show = (await db.query("insert into shows (title) values ('Historical production') returning id")).rows[0].id;
    const schedule = (await db.query(`insert into show_schedule_items (show_id, item_type, labor_rate_id, starts_at, ends_at)
      values ($1, 'show', $2, '2027-09-14T08:00:00-04:00', '2027-09-14T12:00:00-04:00') returning id`, [show, rate])).rows[0].id;
    const actual = (await db.query(`insert into show_labor_entries (show_id, schedule_item_id, rate_id, clock_in_at, clock_out_at)
      values ($1, $2, $3, '2027-09-14T08:00:00-04:00', '2027-09-14T12:00:00-04:00') returning id`, [show, schedule, rate])).rows[0].id;
    const bonus = (await db.query("insert into labor_rate_bonuses (labor_rate_id, name, amount_cents) values ($1, 'Original allowance', 2500) returning id", [rate])).rows[0].id;
    const retired = (await db.query("insert into labor_rate_bonuses (labor_rate_id, name, amount_cents) values ($1, 'Retired allowance', 3700) returning id", [rate])).rows[0].id;
    for (const [column, id, selected] of [["schedule_item_id", schedule, true], ["labor_entry_id", actual, false]]) {
      await db.query(`insert into applied_labor_bonuses (${column}, bonus_id, name, amount_cents, is_applied)
        values ($1, $2, 'Original allowance', 2500, $3), ($1, $4, 'Retired allowance', 3700, $5)`, [id, bonus, selected, retired, !selected]);
    }
    await db.query("update labor_rate_bonuses set name = 'Changed catalog', amount_cents = 9999 where id = $1", [bonus]);
    await db.query("delete from labor_rate_bonuses where id = $1", [retired]);
    await db.query("alter table show_schedule_items add column if not exists selected_labor_bonus_ids uuid[] not null default '{}'");
    await db.query("alter table show_labor_entries add column if not exists selected_labor_bonus_ids uuid[]");
    // Deliberately stale legacy selections must not reactivate disabled snapshots.
    await db.query("update show_schedule_items set selected_labor_bonus_ids = $2 where id = $1", [schedule, [bonus, retired]]);
    await db.query("update show_labor_entries set selected_labor_bonus_ids = $2 where id = $1", [actual, [bonus]]);
    async function update() { const c = await db.connect(); try { await upgradeSchema(c); } finally { c.release(); } }
    async function state() {
      return {
        bonuses: (await db.query("select * from applied_labor_bonuses order by id")).rows,
        rates: (await db.query("select * from labor_rates order by id")).rows,
        savedRates: (await db.query("select * from show_labor_rates order by show_id, labor_rate_id")).rows,
      };
    }
    async function documents() {
      const res = response();
      await api.getShow({ params: { id: show } }, res);
      assert.equal(res.statusCode, 200);
      return ["quote", "invoice"].map((type) => api.buildShowDocument(res.body.show, type));
    }
    await t.test("re-running an update preserves names, cents, IDs, timestamps, false states, windows, and document totals", async () => {
      const before = await state();
      const beforeDocs = await documents();
      for (let run = 0; run < 3; run++) {
        await update();
        assert.deepEqual(await state(), before);
        const afterDocs = await documents();
        for (const [index, doc] of afterDocs.entries()) {
          assert.deepEqual(doc.lines, beforeDocs[index].lines);
          assert.deepEqual(doc.totals, beforeDocs[index].totals);
        }
      }
    });

    await t.test("unresolved legacy selections remain untouched during additive updates", async () => {
      const orphan = randomUUID();
      const entry = (await db.query("insert into show_labor_entries (show_id, rate_id, selected_labor_bonus_ids) values ($1, $2, $3) returning id", [show, rate, [orphan]])).rows[0].id;
      const before = await state();
      await update();
      assert.deepEqual(await state(), before);
      assert.deepEqual((await db.query("select selected_labor_bonus_ids from show_labor_entries where id = $1", [entry])).rows[0].selected_labor_bonus_ids, [orphan]);
      await db.query("delete from show_labor_entries where id = $1", [entry]);
      await update();
    });

    await t.test("existing zero placeholders are never rewritten or removed by schema updates", async () => {
      const placeholder = (await db.query("insert into applied_labor_bonuses (schedule_item_id, bonus_id, name, amount_cents) values ($1, $2, 'Unavailable bonus', 0) returning id", [schedule, randomUUID()])).rows[0].id;
      const before = await state();
      await update();
      assert.deepEqual(await state(), before);
      await db.query("delete from applied_labor_bonuses where id = $1", [placeholder]);
    });
  } finally {
    await db.end();
    await admin.query(`drop schema ${schema} cascade`);
    await admin.end();
    await pool.end();
  }
});
