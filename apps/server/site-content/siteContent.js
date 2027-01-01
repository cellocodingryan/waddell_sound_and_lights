import { Router } from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pool } from "../db/pool.js";
import { requireBusinessAdmin } from "../auth/requireBusinessAdmin.js";
const idPattern = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i;
const imageTypes = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
];
const text = (v, max = 20000) => typeof v === "string" && v.length <= max;
const validPath = (v) =>
  v === "/" ||
  (typeof v === "string" &&
    /^\/(?:[a-z0-9]+(?:-[a-z0-9]+)*\/)*[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v) &&
    v.length <= 180);
export function validatePage(body) {
  if (
    !body ||
    !validPath(body.path) ||
    !["about", "home", "service", "event", "article"].includes(body.kind) ||
    !text(body.title, 200) ||
    !body.title.trim() ||
    !text(body.description, 500) ||
    !text(body.intro) ||
    typeof body.is_published !== "boolean"
  )
    throw Object.assign(Error("Invalid page title, path or content."), {
      status: 400,
    });
  for (const [key, fields] of [
    ["sections", ["heading", "body"]],
    ["faqs", ["question", "answer"]],
    ["testimonials", ["quote", "attribution"]],
  ]) {
    if (
      !Array.isArray(body[key]) ||
      body[key].length > 40 ||
      body[key].some(
        (item) => !item || fields.some((field) => !text(item[field])),
      )
    )
      throw Object.assign(Error(`Invalid ${key}.`), { status: 400 });
  }
  if (
    !Array.isArray(body.media) ||
    body.media.length > 60 ||
    body.media.some(
      (item) =>
        !idPattern.test(item.id) ||
        !["hero", "gallery"].includes(item.role) ||
        !text(item.alt, 500) ||
        !item.alt.trim() ||
        !text(item.caption, 1000),
    ) ||
    new Set(body.media.map((item) => item.id)).size !== body.media.length ||
    body.media.filter((item) => item.role === "hero").length > 1
  )
    throw Object.assign(
      Error(
        "Choose unique photographs, one hero image, and alternative text for each.",
      ),
      { status: 400 },
    );
  if (
    !Array.isArray(body.featured_event_ids) ||
    body.featured_event_ids.length > 30 ||
    body.featured_event_ids.some((id) => !idPattern.test(id)) ||
    !Array.isArray(body.related_paths) ||
    body.related_paths.length > 30 ||
    body.related_paths.some((p) => !validPath(p))
  )
    throw Object.assign(Error("Invalid related links or featured events."), {
      status: 400,
    });
  return body;
}
export async function loadPage(db, where, args, { preview = false } = {}) {
  const { rows } = await db.query(
    `select id,path,kind,title,description,intro,sections,faqs,testimonials,related_paths,featured_event_ids,is_published,updated_at,ai_status,ai_result,ai_error,ai_prompt from site_pages where ${where}`,
    args,
  );
  if (!rows.length) return null;
  const page = rows[0];
  page.media = (
    await db.query(
      `select m.id,m.show_id,pm.role,pm.alt,pm.caption,pm.sort_order from site_page_media pm join media_uploads m on m.id=pm.media_upload_id join shows s on s.id=m.show_id where pm.page_id=$1 and s.deleted_at is null and m.mime_type=any($2) order by pm.sort_order`,
      [page.id, imageTypes],
    )
  ).rows.map(({ show_id, ...item }) => ({
    ...item,
    url: preview
      ? `/api/shows/${show_id}/media/${item.id}/content`
      : `/api/site-content/pages/${page.id}/media/${item.id}`,
  }));
  page.featured_events = (
    await db.query(
      `select ep.id,ep.title,ep.slug from event_pages ep join shows s on s.id=ep.show_id where ep.id=any($1::uuid[]) and ep.is_published and s.deleted_at is null order by array_position($1::uuid[],ep.id)`,
      [page.featured_event_ids],
    )
  ).rows;
  if (!preview)
    for (const key of ["ai_status", "ai_result", "ai_error", "ai_prompt"])
      delete page[key];
  return page;
}
export async function savePage(db, body, id = null) {
  const page = validatePage(body);
  const client = await db.connect();
  try {
    await client.query("begin");
    if (
      id &&
      !(
        await client.query("select id from site_pages where id=$1 for update", [
          id,
        ])
      ).rowCount
    )
      throw Object.assign(Error("Page not found."), { status: 404 });
    const images = await client.query(
      `select m.id from media_uploads m join shows s on s.id=m.show_id where m.id=any($1::uuid[]) and m.mime_type=any($2) and s.deleted_at is null`,
      [page.media.map((item) => item.id), imageTypes],
    );
    if (images.rowCount !== page.media.length)
      throw Object.assign(Error("One or more photographs are unavailable."), {
        status: 400,
      });
    const values = [
      page.path,
      page.kind,
      page.title.trim(),
      page.description,
      page.intro,
      JSON.stringify(page.sections),
      JSON.stringify(page.faqs),
      JSON.stringify(page.testimonials),
      page.featured_event_ids,
      page.related_paths,
      page.is_published,
    ];
    const result = id
      ? await client.query(
          `update site_pages set path=$1,kind=$2,title=$3,description=$4,intro=$5,sections=$6::jsonb,faqs=$7::jsonb,testimonials=$8::jsonb,featured_event_ids=$9,related_paths=$10,is_published=$11,updated_at=now() where id=$12 returning id`,
          [...values, id],
        )
      : await client.query(
          `insert into site_pages(path,kind,title,description,intro,sections,faqs,testimonials,featured_event_ids,related_paths,is_published) values($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8::jsonb,$9,$10,$11) returning id`,
          values,
        );
    const pageId = result.rows[0].id;
    await client.query("delete from site_page_media where page_id=$1", [
      pageId,
    ]);
    for (const [index, item] of page.media.entries())
      await client.query(
        "insert into site_page_media(page_id,media_upload_id,role,alt,caption,sort_order) values($1,$2,$3,$4,$5,$6)",
        [pageId, item.id, item.role, item.alt, item.caption, index],
      );
    await client.query("commit");
    return pageId;
  } catch (error) {
    await client.query("rollback");
    if (error.code === "23505")
      error = Object.assign(Error("This page path is already in use."), {
        status: 409,
      });
    throw error;
  } finally {
    client.release();
  }
}
const wrap = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch((error) =>
    error.status
      ? res.status(error.status).json({ error: error.message })
      : next(error),
  );
export const siteContentRouter = Router();
siteContentRouter.get(
  "/admin/pages",
  requireBusinessAdmin,
  wrap(async (_req, res) =>
    res.json({
      pages: (
        await pool.query(
          "select id,path,kind,title,is_published,updated_at from site_pages order by path",
        )
      ).rows,
    }),
  ),
);
siteContentRouter.get(
  "/admin/pages/:id",
  requireBusinessAdmin,
  wrap(async (req, res) => {
    if (!idPattern.test(req.params.id))
      return res.status(400).json({ error: "Invalid page ID." });
    const page = await loadPage(pool, "id=$1", [req.params.id], {
      preview: true,
    });
    res.status(page ? 200 : 404).json({ page });
  }),
);
siteContentRouter.post(
  "/admin/pages",
  requireBusinessAdmin,
  wrap(async (req, res) =>
    res.status(201).json({ id: await savePage(pool, req.body) }),
  ),
);
siteContentRouter.put(
  "/admin/pages/:id",
  requireBusinessAdmin,
  wrap(async (req, res) => {
    if (!idPattern.test(req.params.id))
      return res.status(400).json({ error: "Invalid page ID." });
    res.json({ id: await savePage(pool, req.body, req.params.id) });
  }),
);
siteContentRouter.get(
  "/admin/media",
  requireBusinessAdmin,
  wrap(async (req, res) => {
    const offset = Math.max(0, Number.parseInt(req.query.offset) || 0);
    const search = String(req.query.search || "").slice(0, 200);
    const { rows } = await pool.query(
      `select m.id,m.show_id,m.original_filename,s.title as show_title from media_uploads m join shows s on s.id=m.show_id where m.mime_type=any($1) and s.deleted_at is null and ($2='' or coalesce(s.title,'') ilike '%'||$2||'%' or m.original_filename ilike '%'||$2||'%') order by m.uploaded_at desc,m.id limit 60 offset $3`,
      [imageTypes, search, offset],
    );
    res.json({
      media: rows,
      next_offset: rows.length === 60 ? offset + 60 : null,
    });
  }),
);
siteContentRouter.get(
  "/public",
  wrap(async (req, res) => {
    res.set("Cache-Control", "no-store");
    const page = await loadPage(pool, "path=$1 and is_published=true", [
      String(req.query.path || ""),
    ]);
    res.status(page ? 200 : 404).json({ page });
  }),
);
siteContentRouter.get(
  "/public/pages",
  wrap(async (_req, res) =>
    res.json({
      pages: (
        await pool.query(
          "select id,path,kind,title,description from site_pages where is_published order by path",
        )
      ).rows,
    }),
  ),
);
const uploadRoot =
  process.env.MEDIA_UPLOAD_DIR ||
  fileURLToPath(
    new URL(
      process.env.NODE_ENV === "production"
        ? "../../../ops/uploads/media/"
        : "../uploads/media/",
      import.meta.url,
    ),
  );
siteContentRouter.get(
  "/pages/:pageId/media/:mediaId",
  wrap(async (req, res) => {
    if (
      !idPattern.test(req.params.pageId) ||
      !idPattern.test(req.params.mediaId)
    )
      return res.sendStatus(404);
    const { rows } = await pool.query(
      `select m.filename,m.storage_path,m.mime_type from site_page_media pm join site_pages p on p.id=pm.page_id join media_uploads m on m.id=pm.media_upload_id join shows s on s.id=m.show_id where p.id=$1 and m.id=$2 and p.is_published and s.deleted_at is null and m.mime_type=any($3)`,
      [req.params.pageId, req.params.mediaId, imageTypes],
    );
    if (!rows.length) return res.sendStatus(404);
    const media = rows[0];
    res.set({
      "Content-Type": media.mime_type,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-cache",
    });
    res.sendFile(
      path.resolve(media.storage_path || path.join(uploadRoot, media.filename)),
      (error) => {
        if (error && !res.headersSent)
          res.sendStatus(error.code === "ENOENT" ? 404 : 500);
      },
    );
  }),
);
