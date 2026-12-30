import crypto from 'node:crypto';
import { pool } from '../db/pool.js';
import { isBusinessAdmin } from '../auth/requireBusinessAdmin.js';
import { getInstagramConnection } from './instagram.connection.js';
import { validateInstagramPost } from './instagram.api.js';
import { logRequestError } from '../utils/logging.js';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const weekMs = 7 * 24 * 60 * 60 * 1000;
export const nextAutoSlot = (postsPerWeek, previous, now = Date.now()) => new Date(Math.max(now, previous ? new Date(previous).getTime() : 0) + weekMs / postsPerWeek).toISOString();
const fail = (status, message) => Object.assign(new Error(message), { status });

function queueShape(row) {
  return { id: row.id, social_post_id: row.social_post_id, status: row.status, scheduled_at: row.scheduled_at, error: row.error, caption: row.snapshot?.post?.body || '' };
}

async function transaction(run) {
  const client = await pool.connect();
  try {
    await client.query('begin');
    // Serializes reservations and schedule changes across server processes.
    const { rows } = await client.query('select * from instagram_auto_schedule where id = 1 for update');
    if (!rows[0]) throw fail(503, 'Apply the database schema before using automatic scheduling.');
    const result = await run(client, rows[0]);
    await client.query('commit');
    return result;
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally { client.release(); }
}

function report(req, res, error) {
  if (!error.status) logRequestError(req, error, 'Instagram automatic scheduling failed');
  return res.status(error.status || 500).json({ error: error.status ? error.message : 'Could not update the automatic schedule. Apply the database schema and refresh before retrying.' });
}

export async function getAutoSchedule(req, res) {
  res.set('Cache-Control', 'no-store');
  try {
    const schedule = (await pool.query('select * from instagram_auto_schedule where id = 1')).rows[0];
    if (!schedule) throw fail(503, 'Apply the database schema before using automatic scheduling.');
    const queue = await pool.query(`select ip.id, ip.show_id, s.title, ip.scheduled_at, ip.status
      from instagram_publications ip join shows s on s.id = ip.show_id
      where ip.auto_scheduled and ip.status = 'queued' and s.deleted_at is null order by ip.scheduled_at limit 100`);
    return res.json({ schedule, queue: queue.rows, can_manage: isBusinessAdmin(req.session?.user) });
  } catch (error) { return report(req, res, error); }
}

export async function saveAutoSchedule(req, res) {
  const { enabled, posts_per_week: count } = req.body || {};
  if (typeof enabled !== 'boolean' || !Number.isInteger(count) || count < 1 || count > 21) return res.status(400).json({ error: 'Choose a whole number from 1 to 21 posts per week and an enabled state.' });
  res.set('Cache-Control', 'no-store');
  try {
    const schedule = await transaction(async (client, old) => {
      if (enabled !== old.enabled || count !== old.posts_per_week) {
        // Resuming never releases overdue posts in a burst. In-flight/manual jobs keep their times.
        const history = await client.query(`select max(coalesce(published_at, scheduled_at)) as last_slot_at
          from instagram_publications where auto_scheduled and status not in ('queued', 'cancelled', 'failed')`);
        let previous = history.rows[0].last_slot_at;
        const queued = await client.query(`select id from instagram_publications where auto_scheduled and status = 'queued'
          order by scheduled_at, created_at, id for update`);
        for (const row of queued.rows) {
          previous = nextAutoSlot(count, previous);
          await client.query(`update instagram_publications set scheduled_at = $2, media_expires_at = $2::timestamptz + interval '24 hours', updated_at = now()
            where id = $1 and status = 'queued'`, [row.id, previous]);
        }
        await client.query('update instagram_auto_schedule set last_slot_at = $1 where id = 1', [previous]);
      }
      return (await client.query(`update instagram_auto_schedule set enabled = $1, posts_per_week = $2, updated_at = now() where id = 1 returning *`, [enabled, count])).rows[0];
    });
    return res.json({ schedule });
  } catch (error) { return report(req, res, error); }
}

export async function getShowAutoQueue(req, res) {
  if (!uuid.test(req.params.id)) return res.status(400).json({ error: 'Invalid show ID.' });
  res.set('Cache-Control', 'no-store');
  try {
    const result = await pool.query(`select * from instagram_publications where show_id = $1 and auto_scheduled order by created_at`, [req.params.id]);
    const schedule = (await pool.query('select enabled, posts_per_week from instagram_auto_schedule where id = 1')).rows[0];
    if (!schedule) throw fail(503, 'Apply the database schema before using automatic scheduling.');
    return res.json({ publications: result.rows.map(queueShape), schedule, can_manage: isBusinessAdmin(req.session?.user) });
  } catch (error) { return report(req, res, error); }
}

export async function queueReadyShow(req, res) {
  const showId = req.params.id;
  if (!uuid.test(showId)) return res.status(400).json({ error: 'Invalid show ID.' });
  res.set('Cache-Control', 'no-store');
  try {
    const publications = await transaction(async (client, schedule) => {
      const show = await client.query("select id from shows where id = $1 and deleted_at is null and status <> 'CANCELLED' for share", [showId]);
      if (!show.rows[0]) throw fail(404, 'This show is unavailable or cancelled.');
      const config = await getInstagramConnection(client);
      if (!config.configured) throw fail(503, 'Connect Instagram in Settings before adding posts to the posting queue.');
      const posts = await client.query(`select esp.* from event_page_social_posts esp join event_pages ep on ep.id = esp.event_page_id
        where ep.show_id = $1 and lower(trim(esp.platform)) = 'instagram' order by esp.sort_order, esp.id for share of esp`, [showId]);
      if (!posts.rows.length) throw fail(400, 'Save at least one Instagram post before adding it to the posting queue.');
      let previous = schedule.last_slot_at;
      const output = [];
      for (const post of posts.rows) {
        const existing = (await client.query('select * from instagram_publications where social_post_id = $1 and deleted_at is null', [post.id])).rows[0];
        // Failed/unknown publications require the existing explicit retry/reconciliation flow.
        if (existing && existing.status !== 'cancelled') {
          if (existing.auto_scheduled) output.push(existing);
          continue;
        }
        const media = await client.query(`select mu.id, mu.mime_type, mu.byte_size, mu.is_social_approved
          from event_page_social_post_media pm join media_uploads mu on mu.id = pm.media_upload_id
          where pm.social_post_id = $1 and mu.show_id = $2 order by pm.sort_order, mu.uploaded_at for share of mu`, [post.id, showId]);
        if (media.rows.some(item => !item.is_social_approved)) throw fail(400, 'All selected media must still be approved for social media.');
        try { validateInstagramPost(post, media.rows); } catch (error) { throw fail(400, error.message); }
        const snapshot = { post: { body: post.body, post_type: post.post_type }, media: media.rows, accountId: config.accountId, loginMethod: config.loginMethod, publicOrigin: config.publicOrigin, version: config.version };
        const scheduledAt = nextAutoSlot(schedule.posts_per_week, previous);
        const saved = await client.query(`insert into instagram_publications
          (show_id, social_post_id, snapshot, media_token, media_expires_at, scheduled_at, auto_scheduled)
          values ($1, $2, $3::jsonb, $4, $5::timestamptz + interval '24 hours', $5, true)
          on conflict (social_post_id) where deleted_at is null do update set status = 'queued', snapshot = excluded.snapshot,
            media_token = excluded.media_token, media_expires_at = excluded.media_expires_at, scheduled_at = excluded.scheduled_at,
            auto_scheduled = true, container_id = null, error = null, updated_at = now()
          where instagram_publications.status = 'cancelled' and instagram_publications.show_id = excluded.show_id returning *`,
        [showId, post.id, JSON.stringify(snapshot), crypto.randomBytes(32).toString('hex'), scheduledAt]);
        if (saved.rows[0]) { previous = scheduledAt; output.push(saved.rows[0]); }
      }
      await client.query('update instagram_auto_schedule set last_slot_at = $1 where id = 1', [previous]);
      return output.map(queueShape);
    });
    return res.status(202).json({ publications });
  } catch (error) { return report(req, res, error); }
}

export async function removeReadyShow(req, res) {
  const showId = req.params.id;
  if (!uuid.test(showId)) return res.status(400).json({ error: 'Invalid show ID.' });
  res.set('Cache-Control', 'no-store');
  try {
    await transaction(async client => {
      const { rows } = await client.query(`select id from instagram_publications where show_id = $1 and auto_scheduled and status = 'queued' order by id`, [showId]);
      for (const row of rows) {
        const lock = await client.query('select pg_try_advisory_xact_lock(hashtext($1)) as locked', [`instagram:${row.id}`]);
        if (!lock.rows[0].locked) throw fail(409, 'Publishing has already started. Refresh the queue.');
      }
      await client.query(`update instagram_publications set status = 'cancelled', error = null, updated_at = now()
        where show_id = $1 and auto_scheduled and status = 'queued'`, [showId]);
    });
    return res.json({ removed: true });
  } catch (error) { return report(req, res, error); }
}

// Called under the existing per-publication session lock. The shared row lock
// prevents multiple workers consuming slots together after downtime.
export async function claimAutoPublication(client, id) {
  try {
    await client.query('begin');
    const schedule = (await client.query('select * from instagram_auto_schedule where id = 1 for update')).rows[0];
    if (!schedule?.enabled) { await client.query('commit'); return null; }
    const claim = await client.query(`update instagram_publications set status = 'preparing', scheduled_at = now(), updated_at = now()
      where id = $1 and status = 'queued' and scheduled_at <= now()
        and id = (select id from instagram_publications where auto_scheduled and status = 'queued' order by scheduled_at, created_at, id limit 1)
        and not exists (select 1 from instagram_publications where auto_scheduled and status in ('preparing', 'processing', 'publishing'))
      returning *`, [id]);
    const row = claim.rows[0];
    if (row) {
      let previous = row.scheduled_at;
      const queued = await client.query(`select id from instagram_publications where auto_scheduled and status = 'queued' order by scheduled_at, created_at, id for update`);
      for (const item of queued.rows) {
        previous = nextAutoSlot(schedule.posts_per_week, previous);
        await client.query(`update instagram_publications set scheduled_at = $2, media_expires_at = $2::timestamptz + interval '24 hours', updated_at = now() where id = $1`, [item.id, previous]);
      }
      await client.query('update instagram_auto_schedule set last_slot_at = $1 where id = 1', [previous]);
    }
    await client.query('commit');
    return row || null;
  } catch (error) { await client.query('rollback'); throw error; }
}
