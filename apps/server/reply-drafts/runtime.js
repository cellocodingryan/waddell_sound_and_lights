import { pool } from '../db/pool.js';
import { createDraftStore } from './store.js';
import { createDraftService } from './service.js';
import { draftAdapters } from './adapters.js';
import { getLlmModelForWorkflow } from '../settings/llmSettings.js';
import { generateReply } from './generator.js';
export async function draftingEnabled() {
  if (!process.env.MASTER_USER_ID || process.env.REPLY_DRAFTS_ENABLED === 'false') return false;
  const { rows } = await pool.query("select value from app_settings where key='reply_drafting'");
  return rows[0]?.value?.enabled !== false;
}
export const draftService = createDraftService({ store: createDraftStore(), adapters: draftAdapters, generate: (snapshot, { db }) => generateReply(snapshot, fetch, workflow => getLlmModelForWorkflow(workflow, db)), enabled: draftingEnabled });
const scheduled = new Set();
let active = 0;
const backlog = [];
function drain() {
  while (active < 2 && backlog.length) {
    const { channel, sourceId, key } = backlog.shift();
    active += 1;
    let changedDuringGeneration = false;
    void draftService.observe(channel, sourceId).then(row => { changedDuringGeneration = Boolean(row?.retry_generation); }).catch(() => {
      // No message bodies, recipient addresses, tokens or provider details in logs.
      console.warn('Automatic reply drafting failed; check the drafts panel and database schema.');
    }).finally(() => { scheduled.delete(key); active -= 1; if (changedDuringGeneration) scheduleDraft(channel, sourceId); drain(); });
  }
}
export function scheduleDraft(channel, sourceId) {
  if (!process.env.MASTER_USER_ID || process.env.REPLY_DRAFTS_ENABLED === 'false') return;
  const key = `${channel}:${sourceId}`;
  if (scheduled.has(key) || backlog.length >= 200) return;
  scheduled.add(key); backlog.push({ channel, sourceId, key }); setImmediate(drain);
}

// Recover queued email work after a restart. Instagram detection uses its supported inbox refresh.
export async function recoverEmailDrafts() {
  if (!process.env.MASTER_USER_ID || process.env.REPLY_DRAFTS_ENABLED === 'false') return;
  try {
    if (!await draftingEnabled()) return;
    const { rows } = await pool.query(`select id from messages where to_user_id=$1 and is_filtered=false order by created_at desc limit 200`, [process.env.MASTER_USER_ID]);
    for (const row of rows) scheduleDraft('email', row.id);
  } catch { console.warn('Reply draft recovery is unavailable. Apply the schema; manual replies remain available.'); }
}
