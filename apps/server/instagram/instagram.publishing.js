import crypto from "node:crypto";
import path from "node:path";
import { promises as fs } from "node:fs";
import { pool } from "../db/pool.js";
import { logRequestError, logProcessError } from "../utils/logging.js";
import { getInstagramConnection } from "./instagram.connection.js";
import { getInstagramDeletionConnection } from "./instagram.deletion.js";
import { createInstagramApi, createInstagramContainer, validateInstagramPost, waitForInstagramContainer } from "./instagram.api.js";
import { claimAutoPublication } from './instagram.autoSchedule.js';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const activeStatuses = ["queued", "preparing", "processing", "publishing"];
const running = new Set();

function publicationShape(row) {
  return { id: row.id, social_post_id: row.social_post_id, status: row.status, error: row.error, media_id: row.instagram_media_id, published_at: row.published_at, scheduled_at: row.scheduled_at || null,
    auto_scheduled: Boolean(row.auto_scheduled), caption: row.snapshot?.post?.body || "", deleted_at: row.deleted_at || null, deletion_status: row.deletion_status || null, deletion_error: row.deletion_error || null };
}

export async function listInstagramPublications(req, res) {
  if (!uuid.test(req.params.id)) return res.status(400).json({ error: "Invalid show ID." });
  res.set("Cache-Control", "no-store");
  try {
    const result = await pool.query("select * from instagram_publications where show_id = $1 order by created_at", [req.params.id]);
    const deletionConnection = await getInstagramDeletionConnection();
    return res.json({ publications: result.rows.map(publicationShape), deletion_available: Boolean(deletionConnection) });
  } catch (error) {
    logRequestError(req, error, "Listing Instagram publications failed");
    return res.status(500).json({ error: "Could not load Instagram publishing status. Apply the database schema and try again." });
  }
}

export async function publishInstagramPost(req, res) {
  const { id: showId, socialPostId } = req.params;
  if (!uuid.test(showId) || !uuid.test(socialPostId)) return res.status(400).json({ error: "Invalid show or post ID." });
  res.set("Cache-Control", "no-store");
  let scheduledAt = null;
  if (req.body?.scheduled_at != null) {
    const value = req.body.scheduled_at;
    if (typeof value !== "string" || !/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value)
      || !Number.isFinite(Date.parse(value)) || Date.parse(value) <= Date.now()) {
      return res.status(400).json({ error: "Choose a future date and time with a timezone." });
    }
    scheduledAt = new Date(value).toISOString();
  }
  try {
    const previous = await pool.query("select * from instagram_publications where show_id = $1 and social_post_id = $2 and deleted_at is null", [showId, socialPostId]);
    if (previous.rows[0] && !["failed", "cancelled"].includes(previous.rows[0].status)) {
      if (activeStatuses.includes(previous.rows[0].status)) launchPublication(previous.rows[0].id);
      return res.status(activeStatuses.includes(previous.rows[0].status) ? 202 : 200).json({ publication: publicationShape(previous.rows[0]) });
    }
    const config = await getInstagramConnection();
    if (!config.configured) return res.status(503).json({ error: "Connect Instagram in Settings and configure PUBLIC_SITE_URL with the public HTTPS site URL first." });
    const result = await pool.query(`select esp.* from event_page_social_posts esp
      join event_pages ep on ep.id = esp.event_page_id
      join shows s on s.id = ep.show_id
      where esp.id = $2 and ep.show_id = $1 and s.deleted_at is null`, [showId, socialPostId]);
    const post = result.rows[0];
    if (!post) return res.status(404).json({ error: "Save the Instagram post before publishing." });
    const selected = await pool.query(`select mu.id, mu.mime_type, mu.byte_size, mu.is_social_approved
      from event_page_social_post_media pm join media_uploads mu on mu.id = pm.media_upload_id
      where pm.social_post_id = $1 and mu.show_id = $2 order by pm.sort_order, mu.uploaded_at`, [socialPostId, showId]);
    if (selected.rows.some((item) => !item.is_social_approved)) return res.status(400).json({ error: "All selected media must still be approved for social media." });
    try { validateInstagramPost(post, selected.rows); } catch (error) { return res.status(400).json({ error: error.message }); }
    const snapshot = { post: { body: post.body, post_type: post.post_type }, media: selected.rows, accountId: config.accountId, loginMethod: config.loginMethod, publicOrigin: config.publicOrigin, version: config.version };
    // No foreign key to the draft: saving marketing deletes and reinserts draft rows.
    // Keep each deleted publication as history, with at most one undeleted job per draft.
    const saved = await pool.query(`insert into instagram_publications
      (show_id, social_post_id, snapshot, media_token, media_expires_at, scheduled_at)
      values ($1, $2, $3::jsonb, $4, coalesce($5::timestamptz, now()) + interval '24 hours', $5)
      on conflict (social_post_id) where deleted_at is null do update set status = 'queued', snapshot = excluded.snapshot,
        media_token = excluded.media_token, media_expires_at = excluded.media_expires_at, scheduled_at = excluded.scheduled_at,
        auto_scheduled = false, container_id = null, error = null, updated_at = now()
      where instagram_publications.status in ('failed', 'cancelled') and instagram_publications.show_id = excluded.show_id
      returning *`, [showId, socialPostId, JSON.stringify(snapshot), crypto.randomBytes(32).toString("hex"), scheduledAt]);
    const row = saved.rows[0] || (await pool.query("select * from instagram_publications where show_id = $1 and social_post_id = $2 and deleted_at is null", [showId, socialPostId])).rows[0];
    if (!row) return res.status(409).json({ error: "This post ID belongs to another show. Create a new social post." });
    if (activeStatuses.includes(row.status)) launchPublication(row.id);
    return res.status(202).json({ publication: publicationShape(row) });
  } catch (error) {
    logRequestError(req, error, "Queueing Instagram publication failed");
    return res.status(500).json({ error: "Could not start Instagram publishing. Check the publishing status before trying again." });
  }
}

export async function serveInstagramMedia(req, res) {
  const { publicationId, mediaId } = req.params;
  const token = typeof req.query.token === "string" ? req.query.token : "";
  res.set({ "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow" });
  if (!uuid.test(publicationId) || !uuid.test(mediaId) || !/^[0-9a-f]{64}$/.test(token)) return res.sendStatus(404);
  try {
    const result = await pool.query(`select mu.filename, mu.storage_path, mu.mime_type
      from instagram_publications ip
      join shows s on s.id = ip.show_id and s.deleted_at is null
      join media_uploads mu on mu.show_id = ip.show_id and mu.id = $2::uuid and mu.is_social_approved = true
      where ip.id = $1 and ip.media_token = $3 and ip.media_expires_at > now()
        and ip.status in ('preparing', 'processing', 'publishing', 'published', 'unknown')
        and exists (select 1 from jsonb_array_elements(ip.snapshot->'media') item where item->>'id' = $2::text)`,
    [publicationId, mediaId, token]);
    const media = result.rows[0];
    if (!media) return res.sendStatus(404);
    const file = path.resolve(media.storage_path || path.join(process.env.MEDIA_UPLOAD_DIR || "uploads", media.filename));
    if (!(await fs.stat(file).catch(() => null))?.isFile()) return res.sendStatus(404);
    res.type(media.mime_type);
    return res.sendFile(file);
  } catch (error) {
    logRequestError(req, error, "Serving Instagram media failed");
    return res.sendStatus(500);
  }
}

export function launchPublication(id) {
  if (running.has(id) || running.size >= 2) return;
  running.add(id);
  void runInstagramPublication(id).catch((error) => logProcessError("Instagram publishing worker failed", error)).finally(() => running.delete(id));
}

export async function runInstagramPublication(id) {
  const client = await pool.connect();
  let locked = false;
  let publishing = false;
  try {
    // A session lock prevents multiple server processes from publishing the same job.
    const lock = await client.query("select pg_try_advisory_lock(hashtext($1)) as locked", [`instagram:${id}`]);
    locked = Boolean(lock.rows[0].locked);
    if (!locked) return;
    const selected = await client.query("select * from instagram_publications where id = $1", [id]);
    let row = selected.rows[0];
    if (!row || !activeStatuses.includes(row.status) || (row.status === "queued" && row.scheduled_at && new Date(row.scheduled_at).getTime() > Date.now())) return;
    if (row.auto_scheduled && row.status === 'queued') {
      // Atomic claim rechecks pause and rescheduling after any concurrent Settings save.
      row = await claimAutoPublication(client, id);
      if (!row) return;
    }
    publishing = row.status === "publishing";
    const config = await getInstagramConnection(client);
    if (!config.configured || config.accountId !== row.snapshot.accountId || config.loginMethod !== row.snapshot.loginMethod) throw new Error("The Instagram connection changed or expired. Reconnect the original account.");
    const api = createInstagramApi({ ...config, version: row.snapshot.version });
    if (publishing) {
      // A crash may occur after Meta publishes but before we save its response.
      // Reconcile without sending a second media_publish request.
      const status = await api(row.container_id);
      const published = status.status_code === "PUBLISHED";
      await client.query(`update instagram_publications set status = $2, published_at = case when $2 = 'published' then now() else null end,
        error = $3, updated_at = now() where id = $1`, [id, published ? "published" : "unknown", published ? null : "Instagram's response was interrupted. Check the account directly before creating another post."]);
      return;
    }
    if (row.auto_scheduled) {
      const available = await client.query("select id from shows where id = $1 and deleted_at is null and status <> 'CANCELLED'", [row.show_id]);
      if (!available.rows[0]) throw new Error('This show was deleted or cancelled after its posts were added to the posting queue.');
    }
    const waitUntilReady = (container) => waitForInstagramContainer(container, api);
    let containerId = row.container_id;
    if (!containerId) {
      await client.query("update instagram_publications set status = 'preparing', media_expires_at = now() + interval '24 hours', updated_at = now() where id = $1", [id]);
      containerId = await createInstagramContainer({
        ...row.snapshot, api, accountId: config.accountId, waitUntilReady,
        mediaUrl: (mediaId) => `${row.snapshot.publicOrigin}/api/instagram/media/${id}/${mediaId}?token=${row.media_token}`,
      });
      await client.query("update instagram_publications set status = 'processing', container_id = $2, updated_at = now() where id = $1", [id, containerId]);
    }
    await waitUntilReady(containerId);
    // Recheck approval immediately before the irreversible API call.
    const approved = await client.query(`select mu.id from media_uploads mu join shows s on s.id = mu.show_id
      where mu.show_id = $1 and mu.id = any($2::uuid[]) and mu.is_social_approved = true and s.deleted_at is null
        and ($3::boolean = false or s.status <> 'CANCELLED')`, [row.show_id, row.snapshot.media.map((item) => item.id), Boolean(row.auto_scheduled)]);
    if (approved.rows.length !== row.snapshot.media.length) throw new Error("Selected media is no longer approved for social media, or the show was deleted.");
    const currentConnection = await getInstagramConnection(client);
    if (!currentConnection.configured || currentConnection.accountId !== config.accountId || currentConnection.loginMethod !== config.loginMethod) throw new Error("The Instagram account was disconnected or changed before publishing.");
    await client.query("update instagram_publications set status = 'publishing', updated_at = now() where id = $1", [id]);
    publishing = true;
    const published = await api(`${config.accountId}/media_publish`, { creation_id: containerId });
    if (!/^\d+$/.test(published.id)) throw new Error("Instagram did not return a published media ID.");
    await client.query("update instagram_publications set status = 'published', instagram_media_id = $2, published_at = now(), error = null, updated_at = now() where id = $1", [id, published.id]);
  } catch (error) {
    if (!locked) throw error;
    // Any failure after sending media_publish has an uncertain outcome and cannot be retried automatically.
    await client.query("update instagram_publications set status = $2, error = $3, updated_at = now() where id = $1", [id, publishing ? "unknown" : "failed", publishing ? "Instagram's publishing response was interrupted. Check the account directly before creating another post." : error.message]);
  } finally {
    if (locked) {
      try { await client.query("select pg_advisory_unlock(hashtext($1))", [`instagram:${id}`]); }
      catch { client.release(true); return; }
    }
    client.release();
  }
}

export function startInstagramPublishingSchedule() {
  async function recover() {
    try {
      const result = await pool.query(`select id from instagram_publications where status = any($1::text[])
        and (status <> 'queued' or scheduled_at is null or scheduled_at <= now())
        and (not auto_scheduled or status <> 'queued' or exists (select 1 from instagram_auto_schedule where id = 1 and enabled))
        order by coalesce(scheduled_at, created_at), created_at, id limit 20`, [activeStatuses]);
      for (const row of result.rows) launchPublication(row.id);
    } catch (error) {
      // Older installations can start without the optional integration's new tables.
      if (error.code !== "42P01") logProcessError("Recovering Instagram publications failed", error);
    }
  }
  void recover();
  const timer = setInterval(() => void recover(), 60_000);
  timer.unref();
}

export async function cancelScheduledPublication(req, res) {
  const { id: showId, publicationId } = req.params;
  if (!uuid.test(showId) || !uuid.test(publicationId)) return res.status(400).json({ error: "Invalid show or publication ID." });
  res.set("Cache-Control", "no-store");
  let client;
  let locked = false;
  try {
    client = await pool.connect();
    locked = Boolean((await client.query("select pg_try_advisory_lock(hashtext($1)) as locked", [`instagram:${publicationId}`])).rows[0].locked);
    if (!locked) return res.status(409).json({ error: "Publishing has already started. Refresh the status." });
    const result = await client.query(`update instagram_publications set status = 'cancelled', error = null, updated_at = now()
      where id = $1 and show_id = $2 and status = 'queued' and scheduled_at is not null returning *`, [publicationId, showId]);
    if (!result.rows[0]) return res.status(409).json({ error: "This post is no longer scheduled. Refresh the status." });
    return res.json({ publication: publicationShape(result.rows[0]) });
  } catch (error) {
    logRequestError(req, error, "Cancelling scheduled Instagram publication failed");
    return res.status(500).json({ error: "Could not cancel the scheduled post. Refresh its status before retrying." });
  } finally {
    if (client) {
      if (locked) {
        try { await client.query("select pg_advisory_unlock(hashtext($1))", [`instagram:${publicationId}`]); }
        catch { client.release(true); return; }
      }
      client.release();
    }
  }
}
