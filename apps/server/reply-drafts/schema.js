import { readFile } from 'node:fs/promises';

// Keep the shared schema as the source of truth, with explicit boundaries so this
// additive installer can never execute unrelated application migrations.
export async function replyDraftSchemaSql() {
  const schema = await readFile(new URL('../schema.sql', import.meta.url), 'utf8');
  const start = schema.indexOf('-- Automatic reply drafts, explicit approval and audit history.');
  const end = schema.indexOf('-- End automatic reply draft schema.', start);
  if (start < 0 || end < start) throw new Error('Reply draft schema boundaries are missing.');
  return schema.slice(start, end);
}

export async function applyReplyDraftSchema(db) {
  const client = await db.connect();
  try {
    await client.query('begin');
    await client.query(await replyDraftSchemaSql());
    await client.query('commit');
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally { client.release(); }
}
