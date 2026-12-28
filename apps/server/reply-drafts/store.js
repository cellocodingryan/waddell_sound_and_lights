import { mailboxLockKey } from '../contact/emailConversations.js';
import { pool } from '../db/pool.js';
export function createDraftStore(db = pool) {
  return {
    async lock(channel, key, run) {
      const client = await db.connect();
      const lockKey = channel === 'email' ? mailboxLockKey(process.env.MASTER_USER_ID) : `reply-draft:${channel}:${key}`;
      let locked = false;
      let broken = false;
      try {
        // Same session lock for generation, edits, dismissals, and approved sends.
        await client.query('select pg_advisory_lock(hashtext($1))', [lockKey]);
        locked = true;
        const store = {
          db: client,
          async get() { return (await client.query('select * from reply_drafts where channel=$1 and conversation_key=$2', [channel, key])).rows[0]; },
          async save(value) {
            const fields = ['source_id','incoming_id','recipient','fingerprint','revision','status','body','missing_information','error','provider_message_id'];
            return (await client.query(`insert into reply_drafts (channel,conversation_key,${fields.join(',')})
              values ($1,$2,${fields.map((_, i) => `$${i + 3}`).join(',')}) on conflict(channel,conversation_key) do update set
              ${fields.map(field => `${field}=excluded.${field}`).join(',')},updated_at=now() returning *`,
            [channel, key, ...fields.map(field => field === 'missing_information' ? JSON.stringify(value[field] || []) : value[field] ?? null)])).rows[0];
          },
          async event(row, action, actorId = null) {
            await client.query('insert into reply_draft_events (draft_id,actor_id,action,revision) values ($1,$2,$3,$4)', [row.id, actorId, action, row.revision]);
          },
        };
        return await run(store);
      } finally {
        if (locked) try { await client.query('select pg_advisory_unlock(hashtext($1))', [lockKey]); } catch { broken = true; }
        client.release(broken);
      }
    },
    async byId(id) { return (await db.query('select * from reply_drafts where id=$1', [id])).rows[0]; },
    async pendingCount() { return Number((await db.query("select count(*) as count from reply_drafts where status in ('pending','failed','generating','unknown','sending')")).rows[0].count); },
    async list() { return (await db.query('select * from reply_drafts order by updated_at desc limit 200')).rows; },
  };
}
