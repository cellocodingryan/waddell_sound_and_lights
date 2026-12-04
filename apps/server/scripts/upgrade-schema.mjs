import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import pg from "pg";

export const additiveMarker = "-- BEGIN ADDITIVE UPDATES: labor-history-v1";
export async function upgradeSchema(client, source) {
  const sql = source ?? await readFile(new URL("../schema.sql", import.meta.url), "utf8");
  const index = sql.indexOf(additiveMarker);
  if (index < 0) throw new Error("Additive schema section is missing; refusing to replay historical SQL.");
  await client.query("begin");
  try {
    await client.query("set local lock_timeout = '10s'");
    await client.query("select pg_advisory_xact_lock(184792316)");
    const existing = await client.query("select to_regclass('shows') as shows");
    if (!existing.rows[0].shows) throw new Error("This command upgrades an existing database; initialize a new database separately.");
    await client.query(sql.slice(index));
    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: false });
  try {
    await client.connect();
    await upgradeSchema(client);
    console.log("Missing schema structures added; existing ledger records were left unchanged.");
  } catch (error) {
    console.error(`Schema update rolled back: ${error.message}`);
    process.exitCode = 1;
  } finally {
    await client.end();
  }
}
