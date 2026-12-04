import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { upgradeSchema } from "../scripts/upgrade-schema.mjs";
import { showLaborRateMaps } from "./showLaborRates.js";

const connectionString = process.env.LABOR_BONUS_TEST_DATABASE_URL;
test("additive upgrades do not backfill data; explicit rate edits retain original show terms", { skip: !connectionString }, async () => {
  const schema = `show_rate_test_${randomUUID().replaceAll("-", "")}`;
  const admin = new pg.Pool({ connectionString });
  const db = new pg.Pool({ connectionString, options: `-c search_path=${schema},public` });
  await admin.query(`create schema ${schema}`);
  try {
    const sql = await readFile(new URL("../schema.sql", import.meta.url), "utf8");
    await db.query(sql);
    // Reproduce shows created before snapshots existed, including actual-only work.
    await db.query("drop trigger capture_scheduled_labor_rate on show_schedule_items");
    await db.query("drop trigger capture_actual_labor_rate on show_labor_entries");
    const rate = (await db.query("insert into labor_rates (name, rate_cents, possible_minimum_hours, overtime_after_hours) values ('Original', 6000, '{4,8}', 8) returning *")).rows[0];
    const oldShow = (await db.query("insert into shows (title) values ('Legacy scheduled') returning id")).rows[0].id;
    const oldActual = (await db.query("insert into shows (title) values ('Legacy actual') returning id")).rows[0].id;
    await db.query("insert into show_schedule_items (show_id, item_type, labor_rate_id) values ($1, 'show', $2)", [oldShow, rate.id]);
    await db.query("insert into show_labor_entries (show_id, rate_id) values ($1, $2)", [oldActual, rate.id]);
    assert.equal((await db.query("select count(*) from show_labor_rates")).rows[0].count, "0");

    const update = async () => { const c = await db.connect(); try { await upgradeSchema(c); } finally { c.release(); } };
    await update();
    assert.equal((await db.query("select count(*) from show_labor_rates")).rows[0].count, "0");
    await db.query("update labor_rates set name = 'Revised', rate_cents = 12000, possible_minimum_hours = '{12}', overtime_after_hours = 6 where id = $1", [rate.id]);
    const before = (await db.query("select show_id, rate from show_labor_rates order by show_id")).rows;
    assert.equal(before.length, 2);
    assert.equal(before[0].rate.rate_cents, 6000);
    assert.deepEqual(before[0].rate.possible_minimum_hours, [4, 8]);
    await update();
    assert.deepEqual((await db.query("select show_id, rate from show_labor_rates order by show_id")).rows, before);

    const newShow = (await db.query("insert into shows (title) values ('New scheduled') returning id")).rows[0].id;
    await db.query("insert into show_schedule_items (show_id, item_type, labor_rate_id) values ($1, 'show', $2)", [newShow, rate.id]);
    const newActual = (await db.query("insert into shows (title) values ('New actual') returning id")).rows[0].id;
    await db.query("insert into show_labor_entries (show_id, rate_id) values ($1, $2)", [newActual, rate.id]);
    const catalog = (await db.query("select * from labor_rates")).rows;
    const maps = await showLaborRateMaps(db, [oldShow, oldActual, newShow, newActual], catalog);
    for (const id of [oldShow, oldActual]) assert.equal(maps.get(id).get(rate.id).rate_cents, 6000);
    for (const id of [newShow, newActual]) assert.equal(maps.get(id).get(rate.id).rate_cents, 12000);
    // Re-saving a call does not replace the original terms with today's catalog.
    await db.query("update show_schedule_items set labor_rate_id = $2 where show_id = $1", [oldShow, rate.id]);
    assert.equal((await showLaborRateMaps(db, [oldShow], catalog)).get(oldShow).get(rate.id).name, "Original");
    await db.query("delete from shows where id = $1", [oldShow]);
    assert.equal((await db.query("select count(*) from show_labor_rates where show_id = $1", [oldShow])).rows[0].count, "0");
    assert.equal((await db.query("select count(*) from show_labor_rates where show_id = $1", [oldActual])).rows[0].count, "1");
  } finally {
    await db.end();
    await admin.query(`drop schema ${schema} cascade`);
    await admin.end();
  }
});
