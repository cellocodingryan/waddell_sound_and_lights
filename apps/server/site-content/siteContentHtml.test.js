import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import express from "express";
import { once } from "node:events";
import { createSiteContentHtmlMiddleware } from "./siteContentHtml.js";
import { createPublicHtmlMiddleware } from "../seo/publicHtml.js";
test(
  "managed landing pages render first-response content, canonical metadata and publication-aware sitemap",
  { skip: !process.env.ISSUES_TEST_DATABASE_URL },
  async (t) => {
    const { Pool } = await import("pg");
    const db = new Pool({
      connectionString: process.env.ISSUES_TEST_DATABASE_URL,
    });
    assert.match(
      new URL(process.env.ISSUES_TEST_DATABASE_URL).pathname,
      /_test$/,
    );
    t.after(() => db.end());
    const dist = await mkdtemp(path.join(tmpdir(), "wsl-content-html-"));
    t.after(() => rm(dist, { recursive: true, force: true }));
    await writeFile(
      path.join(dist, "index.html"),
      '<html><head></head><body><div id="root"></div></body></html>',
    );
    await writeFile(
      path.join(dist, "sitemap.xml"),
      "<loc>https://example.com/services/live-sound</loc>",
    );
    const app = express();
    app.use(
      createSiteContentHtmlMiddleware({
        dist,
        siteUrl: "https://example.com",
        db,
      }),
    );
    app.use(
      await createPublicHtmlMiddleware({
        dist,
        siteUrl: "https://example.com",
        db,
      }),
    );
    app.use((_req, res) => res.sendStatus(418));
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => {
      server.closeAllConnections();
      server.close();
    });
    const origin = `http://127.0.0.1:${server.address().port}`;
    const pages = (
      await db.query(
        "select path from site_pages where kind in ('service','event')",
      )
    ).rows;
    assert.equal(pages.length, 12);
    for (const page of pages) {
      const response = await fetch(origin + page.path);
      assert.equal(response.status, 200);
      const html = await response.text();
      assert.match(html, /<h1>[^<]+<\/h1>/);
      assert.ok(html.includes(`href="https://example.com${page.path}"`));
      assert.ok(html.includes("/request-quote"));
    }
    const missing = await fetch(origin + "/services/no-such-service");
    assert.equal(missing.status, 404);
    assert.match(missing.headers.get("x-robots-tag"), /noindex/);
    try {
      await db.query(
        "update site_pages set is_published=false where path='/services/live-sound'",
      );
      assert.equal((await fetch(origin + "/services/live-sound")).status, 404);
      const xml = await (await fetch(origin + "/sitemap.xml")).text();
      assert.ok(!xml.includes("/services/live-sound"));
      assert.ok(xml.includes("/event-types/graduation-ceremonies"));
    } finally {
      await db.query(
        "update site_pages set is_published=true where path='/services/live-sound'",
      );
    }
  },
);
