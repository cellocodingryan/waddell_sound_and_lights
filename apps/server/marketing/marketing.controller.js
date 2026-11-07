import path from "node:path";
import { promises as fsp } from "node:fs";
import { pool } from "../db/pool.js";
import { logRequestError } from "../utils/logging.js";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const uploadRoot = path.resolve(process.env.MEDIA_UPLOAD_DIR || "uploads");

function apiOrigin(req) {
  const configured = String(process.env.PUBLIC_SITE_URL || "").trim().replace(/\/$/, "");
  return configured || `${req.protocol}://${req.get("host")}`;
}

function mediaShape(req, row) {
  return {
    id: row.media_id,
    filename: row.original_filename || row.filename,
    mime_type: row.mime_type || "application/octet-stream",
    byte_size: row.byte_size == null ? null : Number(row.byte_size),
    taken_at: row.taken_at,
    uploaded_at: row.uploaded_at,
    url: `${apiOrigin(req)}/api/marketing/shows/${row.show_id}/media/${row.media_id}/content`,
  };
}

function requestedPlatforms(req) {
  const values = Array.isArray(req.query.platform) ? req.query.platform : [req.query.platform];
  return [...new Set(values
    .flatMap((value) => String(value || "").split(","))
    .map((value) => value.trim())
    .filter(Boolean))];
}

export async function listMarketingPlatforms(req, res) {
  try {
    const result = await pool.query(`
      select distinct esp.platform
      from event_page_social_posts esp
      join event_pages ep on ep.id = esp.event_page_id
      join shows s on s.id = ep.show_id
      where nullif(btrim(esp.body), '') is not null
        and nullif(btrim(esp.platform), '') is not null
        and ep.is_published = true
        and s.deleted_at is null
      order by esp.platform
    `);

    res.setHeader("Cache-Control", "private, no-store");
    return res.json({ platforms: result.rows.map((row) => row.platform) });
  } catch (err) {
    logRequestError(req, err, "Listing marketing platforms failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function listMarketingShows(req, res) {
  try {
    const platforms = requestedPlatforms(req);
    const result = await pool.query(`
      select
        s.id as show_id,
        s.title as show_title,
        ep.slug,
        ep.is_published,
        ep.published_at,
        esp.id as social_post_id,
        esp.platform,
        esp.post_type,
        esp.body,
        esp.notes,
        esp.sort_order as post_sort_order,
        mu.id as media_id,
        mu.filename,
        mu.original_filename,
        mu.mime_type,
        mu.byte_size,
        mu.taken_at,
        mu.uploaded_at,
        espm.sort_order as media_sort_order
      from event_page_social_posts esp
      join event_pages ep on ep.id = esp.event_page_id
      join shows s on s.id = ep.show_id
      left join event_page_social_post_media espm on espm.social_post_id = esp.id
      left join media_uploads mu
        on mu.id = espm.media_upload_id
        and mu.show_id = s.id
        and mu.is_social_approved = true
      where nullif(btrim(esp.body), '') is not null
        and ep.is_published = true
        and s.deleted_at is null
        and ($1::text[] = '{}'::text[] or lower(esp.platform) = any($1::text[]))
      order by ep.updated_at desc, s.id, esp.sort_order, esp.created_at, espm.sort_order, mu.uploaded_at
    `, [platforms.map((platform) => platform.toLowerCase())]);

    const showsById = new Map();
    for (const row of result.rows) {
      let show = showsById.get(row.show_id);
      if (!show) {
        show = {
          id: row.show_id,
          title: row.show_title,
          slug: row.slug,
          is_published: Boolean(row.is_published),
          published_at: row.published_at,
          media: [],
          social_posts: [],
        };
        showsById.set(row.show_id, show);
      }

      let post = show.social_posts.at(-1);
      if (!post || post.id !== row.social_post_id) {
        post = {
          id: row.social_post_id,
          platform: row.platform,
          post_type: row.post_type,
          text: row.body,
          notes: row.notes,
          media: [],
        };
        show.social_posts.push(post);
      }
      if (row.media_id) post.media.push(mediaShape(req, row));
    }

    const shows = [...showsById.values()];
    if (shows.length > 0) {
      const selectedMediaResult = await pool.query(`
        select
          mu.show_id,
          mu.id as media_id,
          mu.filename,
          mu.original_filename,
          mu.mime_type,
          mu.byte_size,
          mu.taken_at,
          mu.uploaded_at,
          0 as media_sort_order
        from media_uploads mu
        where mu.show_id = any($1::uuid[])
          and mu.is_social_approved = true
          and (
            mu.compressed_from_media_upload_id is not null
            or not exists (
              select 1
              from media_uploads compressed
              where compressed.compressed_from_media_upload_id = mu.id
                and compressed.is_social_approved = true
            )
          )
        order by mu.show_id, coalesce(mu.taken_at, mu.uploaded_at) desc, mu.uploaded_at desc
      `, [shows.map((show) => show.id)]);

      for (const row of selectedMediaResult.rows) {
        showsById.get(row.show_id)?.media.push(mediaShape(req, row));
      }

      for (const show of shows) {
        for (const post of show.social_posts) {
          if (post.media.length === 0) post.media = [...show.media];
        }
      }
    }

    res.setHeader("Cache-Control", "private, no-store");
    return res.json({
      platforms,
      shows,
    });
  } catch (err) {
    logRequestError(req, err, "Listing marketing shows failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function serveMarketingMedia(req, res) {
  const { showId, mediaId } = req.params;
  if (!uuidPattern.test(showId) || !uuidPattern.test(mediaId)) {
    return res.status(400).json({ error: "invalid_id" });
  }

  try {
    const result = await pool.query(`
      select mu.filename, mu.original_filename, mu.storage_path, mu.mime_type
      from media_uploads mu
      where mu.id = $2
        and mu.show_id = $1
        and mu.is_social_approved = true
        and exists (
          select 1
          from event_pages ep
          join event_page_social_posts esp on esp.event_page_id = ep.id
          join shows s on s.id = ep.show_id
          where ep.show_id = $1
            and ep.is_published = true
            and s.deleted_at is null
            and nullif(btrim(esp.body), '') is not null
        )
      limit 1
    `, [showId, mediaId]);

    const media = result.rows[0];
    if (!media) return res.status(404).json({ error: "not_found" });

    const filePath = path.resolve(media.storage_path || path.join(uploadRoot, media.filename));
    const stat = await fsp.stat(filePath).catch((err) => err?.code === "ENOENT" ? null : Promise.reject(err));
    if (!stat?.isFile()) return res.status(404).json({ error: "not_found" });

    const safeName = path.basename(media.original_filename || media.filename).replace(/["\r\n]/g, "_");
    res.setHeader("Content-Type", media.mime_type || "application/octet-stream");
    res.setHeader("Content-Disposition", `inline; filename="${safeName}"`);
    res.setHeader("Cache-Control", "private, max-age=3600");
    return res.sendFile(filePath);
  } catch (err) {
    logRequestError(req, err, "Serving marketing media failed");
    return res.status(500).json({ error: "server_error" });
  }
}
