import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import { pool } from '../db/pool.js';
let client;
try {
  const schema = await readFile(new URL('../schema.sql', import.meta.url), 'utf8');
  const start = schema.indexOf('-- Email provider metadata:');
  const end = schema.indexOf('-- End email provider metadata.', start);
  if (start < 0 || end < start) throw new Error('Email schema boundaries are missing.');
  client = await pool.connect();
  await client.query('begin');
  await client.query(schema.slice(start, end));
  // Subject-based drafts must be reviewed again, if draft setup is installed.
  if ((await client.query("select to_regclass('reply_drafts') as drafts")).rows[0].drafts) {
    await client.query(`update reply_drafts set status='stale',revision=revision+1,
      error='Email threading was upgraded. Generate and review a fresh draft.',updated_at=now()
      where channel='email' and conversation_key not like 'email-thread:%' and status in ('pending','failed','generating')`);
  }
  await client.query('commit');
  console.log('Email conversation metadata is ready. Existing messages and attachments were preserved.');
} catch (error) {
  if (client) await client.query('rollback').catch(() => {});
  console.error('Email conversation schema setup failed.', { code: error.code || 'setup_failed' });
  process.exitCode = 1;
} finally { client?.release(); await pool.end(); }
