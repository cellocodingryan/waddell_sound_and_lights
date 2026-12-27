import 'dotenv/config';
import { pool } from '../db/pool.js';
import { applyReplyDraftSchema } from '../reply-drafts/schema.js';
try {
  await applyReplyDraftSchema(pool);
  console.log('Reply draft, audit, and inbound receipt tables are ready. No messages were generated or sent.');
} catch (error) {
  console.error('Reply draft schema setup failed.', { code: error.code || 'setup_failed' });
  process.exitCode = 1;
} finally { await pool.end(); }
