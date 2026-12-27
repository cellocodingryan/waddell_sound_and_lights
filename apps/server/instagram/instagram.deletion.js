import { pool } from "../db/pool.js";
import { createInstagramApi } from "./instagram.api.js";
import { getInstagramConnection } from "./instagram.connection.js";
import { logRequestError } from "../utils/logging.js";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
let permissionCheck;

export async function getInstagramDeletionConnection(db = pool, { forceRefresh = false } = {}) {
  const connection = await getInstagramConnection(db);
  if (!connection.accessToken || connection.host !== "graph.facebook.com" || !/^v\d+\.\d+$/.test(connection.version)) return null;

  // The login-method label alone does not identify the actual token's grants.
  // Cache only the UI readiness check; each deletion refreshes permissions and
  // still verifies media ownership and requires Meta's explicit success response.
  const key = `${connection.version}:${connection.accessToken}`;
  if (forceRefresh || permissionCheck?.key !== key || permissionCheck.expiresAt <= Date.now()) {
    permissionCheck = {
      key, expiresAt: Date.now() + 30_000,
      result: (async () => {
        try {
          const data = await createInstagramApi(connection)("me/permissions", undefined, { fields: null });
          const granted = new Set((Array.isArray(data.data) ? data.data : [])
            .filter((permission) => permission.status === "granted")
            .map((permission) => permission.permission));
          return granted.has("instagram_basic") && granted.has("instagram_manage_contents");
        } catch { return false; }
      })(),
    };
  }
  const check = permissionCheck;
  return await check.result ? connection : null;
}

export async function deleteInstagramPublication(req, res) {
  const { id: showId, publicationId } = req.params;
  res.set("Cache-Control", "no-store");
  if (!uuid.test(showId) || !uuid.test(publicationId)) return res.status(400).json({ error: "Invalid show or publication ID." });
  let client;
  let locked = false;
  let attempted = false;
  let row;
  try {
    client = await pool.connect();
    const lock = await client.query("select pg_try_advisory_lock(hashtext($1)) as locked", [`instagram:${publicationId}`]);
    locked = Boolean(lock.rows[0].locked);
    if (!locked) return res.status(409).json({ error: "This Instagram post is being updated. Wait a moment and try again." });
    const selected = await client.query("select * from instagram_publications where id = $1 and show_id = $2", [publicationId, showId]);
    row = selected.rows[0];
    if (!row) return res.status(404).json({ error: "Instagram publication not found for this show." });
    if (row.deleted_at) return res.json({ deleted: true, publication_id: row.id, deleted_at: row.deleted_at });
    if (row.status !== "published" || !/^\d+$/.test(row.instagram_media_id || "")) {
      return res.status(409).json({ error: "This post has no confirmed Instagram media ID. Check the account directly before removing it." });
    }
    const connection = await getInstagramDeletionConnection(client, { forceRefresh: true });
    if (!connection) return res.status(503).json({ error: "Could not verify instagram_basic and instagram_manage_contents for the connected account. Reconnect Instagram in Settings and approve those permissions." });
    const version = row.snapshot?.version || connection.version;
    if (!/^v\d+\.\d+$/.test(version)) return res.status(503).json({ error: "Configure a valid Instagram API version before deleting posts." });
    const api = createInstagramApi({ ...connection, version });
    // Always resolve the ID from the saved publication. Never accept a remote media
    // ID, caption, or account ID from the browser, even when the draft has changed.
    const media = await api(row.instagram_media_id, undefined, { fields: "id,owner" });
    if (media.id !== row.instagram_media_id || media.owner?.id !== row.snapshot?.accountId) {
      return res.status(409).json({ error: "Could not verify that this Instagram post belongs to the account saved for this show. Nothing was deleted." });
    }
    attempted = true;
    const deleted = await api(row.instagram_media_id, undefined, { method: "DELETE" });
    if (deleted.success !== true || (deleted.deleted_id && deleted.deleted_id !== row.instagram_media_id)) {
      throw new Error("Instagram did not confirm deletion of this post. Check the account directly before retrying.");
    }
    const updated = await client.query(`update instagram_publications set deleted_at = now(), deletion_status = 'deleted',
      deletion_error = null, updated_at = now() where id = $1 returning deleted_at`, [row.id]);
    return res.json({ deleted: true, publication_id: row.id, deleted_at: updated.rows[0].deleted_at });
  } catch (error) {
    const unknown = attempted && !error.metaRejected;
    const message = unknown
      ? "Instagram's deletion response was interrupted. The post may already be deleted; check Instagram before retrying removal."
      : `Could not remove the Instagram post. ${error.message}`;
    if (locked && row) {
      try {
        await client.query(`update instagram_publications set deletion_status = $2,
          deletion_error = $3, updated_at = now() where id = $1`, [row.id, unknown ? "unknown" : "failed", message]);
      } catch (saveError) { logRequestError(req, saveError, "Saving Instagram deletion result failed"); }
    }
    return res.status(502).json({ error: message });
  } finally {
    if (client) {
      if (locked) {
        try { await client.query("select pg_advisory_unlock(hashtext($1))", [`instagram:${publicationId}`]); }
        catch { client.release(true); client = null; }
      }
      client?.release();
    }
  }
}
