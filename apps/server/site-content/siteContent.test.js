import test from "node:test";
import assert from "node:assert/strict";
import {
  savePage,
  loadPage,
  validatePage,
  siteContentRouter,
} from "./siteContent.js";
import { pageHtml } from "./siteContentHtml.js";
import express from "express";
import { once } from "node:events";
const base = {
  path: "/about-test",
  kind: "about",
  title: "Owner story",
  description: "Production services",
  intro: "Meet the owner",
  sections: [{ heading: "Planning", body: "From load-in to strike" }],
  faqs: [],
  testimonials: [],
  featured_event_ids: [],
  related_paths: ["/packages"],
  media: [],
  is_published: true,
};
test("validation rejects duplicate images, missing alt, scripts and external paths", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  const media = { id, role: "gallery", alt: "Live stage", caption: "" };
  for (const body of [
    { ...base, path: "//evil.example" },
    { ...base, path: "/about<script>" },
    { ...base, media: [media, media] },
    { ...base, media: [{ ...media, alt: "" }] },
    { ...base, related_paths: ["javascript:alert(1)"] },
  ])
    assert.throws(() => validatePage(body));
  assert.equal(validatePage(base).title, base.title);
});
test("public HTML escapes editable text and includes the quote CTA", () => {
  const html = pageHtml({
    ...base,
    title: "<script>alert(1)</script>",
    featured_events: [],
  });
  assert.ok(!html.includes("<script>"));
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /href="\/request-quote"/);
});
test("all administrative content routes reject regular users", async (t) => {
  process.env.MASTER_USER_ID = "owner";
  const app = express();
  app.use((req, _res, next) => {
    req.session = { user: { id: "member", is_master: true } };
    next();
  });
  app.use(siteContentRouter);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  for (const layer of siteContentRouter.stack) {
    if (!layer.route || !layer.route.path.startsWith("/admin")) continue;
    for (const method of Object.keys(layer.route.methods)) {
      const response = await fetch(
        `http://127.0.0.1:${server.address().port}${layer.route.path.replace(":id", "invalid")}`,
        { method },
      );
      assert.equal(response.status, 403);
    }
  }
});
test(
  "PostgreSQL media references persist and removing them preserves source assets",
  { skip: !process.env.ISSUES_TEST_DATABASE_URL },
  async () => {
    const { Pool } = await import("pg");
    const db = new Pool({
      connectionString: process.env.ISSUES_TEST_DATABASE_URL,
    });
    assert.match(
      new URL(process.env.ISSUES_TEST_DATABASE_URL).pathname,
      /_test$/,
    );
    let pageId, showId;
    try {
      showId = (
        await db.query(
          "insert into shows(title,status) values('Source event','CONFIRMED') returning id",
        )
      ).rows[0].id;
      const first = (
        await db.query(
          "insert into media_uploads(show_id,filename,mime_type) values($1,'one.jpg','image/jpeg') returning id",
          [showId],
        )
      ).rows[0].id;
      const second = (
        await db.query(
          "insert into media_uploads(show_id,filename,mime_type) values($1,'two.jpg','image/jpeg') returning id",
          [showId],
        )
      ).rows[0].id;
      const body = {
        ...base,
        media: [
          { id: second, role: "hero", alt: "Hero", caption: "Caption" },
          { id: first, role: "gallery", alt: "Gallery", caption: "" },
        ],
      };
      pageId = await savePage(db, body);
      let page = await loadPage(db, "id=$1", [pageId]);
      assert.deepEqual(
        page.media.map((item) => item.id),
        [second, first],
      );
      assert.equal(page.media[0].caption, "Caption");
      assert.ok(!JSON.stringify(page).includes("storage_path"));
      await savePage(db, { ...body, media: [] }, pageId);
      page = await loadPage(db, "id=$1", [pageId]);
      assert.equal(page.media.length, 0);
      assert.equal(
        (
          await db.query("select id from media_uploads where show_id=$1", [
            showId,
          ])
        ).rowCount,
        2,
      );
      await assert.rejects(
        savePage(
          db,
          {
            ...body,
            media: [
              { ...body.media[0], id: "11111111-1111-4111-8111-111111111111" },
            ],
          },
          pageId,
        ),
        /unavailable/,
      );
      assert.equal((await loadPage(db, "id=$1", [pageId])).media.length, 0);
    } finally {
      if (pageId)
        await db.query("delete from site_pages where id=$1", [pageId]);
      if (showId) {
        await db.query("delete from media_uploads where show_id=$1", [showId]);
        await db.query("delete from shows where id=$1", [showId]);
      }
      await db.end();
    }
  },
);
