import { pool } from "../db/pool.js";

export function validDayRate(value) {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 2147483647;
}

async function ensureTable() {
  await pool.query(`create table if not exists app_settings (
    key text primary key,
    value jsonb not null default '{}'::jsonb,
    updated_at timestamptz not null default now()
  )`);
}

export async function getBallparkSettings() {
  await ensureTable();
  const { rows } = await pool.query("select value from app_settings where key = 'ballpark_quote' limit 1");
  const value = rows[0]?.value?.day_rate_cents;
  return { day_rate_cents: validDayRate(value) ? value : null };
}

export async function updateBallparkSettings(dayRateCents) {
  if (!validDayRate(dayRateCents)) throw new Error("invalid_day_rate");
  await ensureTable();
  await pool.query(`insert into app_settings (key, value, updated_at)
    values ('ballpark_quote', $1::jsonb, now())
    on conflict (key) do update set value = excluded.value, updated_at = now()`,
  [JSON.stringify({ day_rate_cents: dayRateCents })]);
  return { day_rate_cents: dayRateCents };
}
