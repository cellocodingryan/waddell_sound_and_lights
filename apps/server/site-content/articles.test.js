import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeArticle,
  generateArticleDraft,
  articleAdminRouter,
} from "./articles.js";
import { loadPage } from "./siteContent.js";
const article = {
  title: "Planning event sound",
  description: "A guide for event organizers.",
  intro: "Start with your audience.",
  sections: [
    {
      heading: "Send the brief",
      body: "Provide venue details and the running order.",
    },
  ],
};
test("invalid model output cannot become article content", () => {
  for (const result of [
    null,
    {},
    [],
    { ...article, sections: [] },
    { ...article, title: "x".repeat(201) },
  ])
    assert.throws(() => normalizeArticle(result));
  assert.deepEqual(normalizeArticle(article), article);
});
test(
  "generation saves result separately and leaves publication to the owner",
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
    let id;
    try {
      id = (
        await db.query(
          "insert into site_pages(path,kind,title,ai_prompt,ai_status) values('/learn/draft-test','article','Original title','Private brief','queued') returning id",
        )
      ).rows[0].id;
      await generateArticleDraft(db, id, "My topic", async () => article);
      let page = await loadPage(db, "id=$1", [id], { preview: true });
      assert.equal(page.title, "Original title");
      assert.equal(page.ai_status, "completed");
      assert.equal(page.ai_result.title, article.title);
      assert.equal(page.is_published, false);
      const publicShape = await loadPage(db, "id=$1", [id]);
      assert.equal(publicShape.ai_prompt, undefined);
      assert.equal(publicShape.ai_result, undefined);
      await assert.rejects(
        generateArticleDraft(db, id, "topic", async () => {
          throw Error("Model unavailable");
        }),
        /Model unavailable/,
      );
      page = await loadPage(db, "id=$1", [id], { preview: true });
      assert.equal(page.ai_status, "failed");
      assert.equal(page.is_published, false);
    } finally {
      if (id) await db.query("delete from site_pages where id=$1", [id]);
      await db.end();
    }
  },
);
test("article generation requires the configured master guard", async () => {
  const route = articleAdminRouter.stack.find((layer) => layer.route)?.route;
  const guard = route.stack[0].handle;
  let status;
  guard(
    { session: { user: { id: "member", is_master: true } } },
    {
      status(value) {
        status = value;
        return this;
      },
      json() {},
    },
    () => assert.fail("Member was authorized"),
  );
  assert.equal(status, 403);
});
