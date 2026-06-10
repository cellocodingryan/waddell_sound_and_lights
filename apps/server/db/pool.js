import pg from "pg";
const { Pool } = pg;

const APP_TIME_ZONE = /^[A-Za-z0-9_+\-/]+$/.test(process.env.APP_TIME_ZONE || "")
  ? process.env.APP_TIME_ZONE
  : "America/New_York";

process.env.TZ ||= APP_TIME_ZONE;

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: false,
  options: `-c timezone=${APP_TIME_ZONE}`,
});
