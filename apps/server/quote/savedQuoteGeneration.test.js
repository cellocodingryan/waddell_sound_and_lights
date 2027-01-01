import test from "node:test";
import assert from "node:assert/strict";
import {
  savedQuoteGeneration,
  recoverSavedQuoteGenerations,
} from "./savedQuoteGeneration.js";
function database(edited = false) {
  const calls = [];
  const client = {
    release() {},
    async query(sql, args) {
      calls.push([sql, args]);
      return {
        rows: [
          {
            id: "draft",
            quote_generation_prompt: "My original prompt",
            created_at: new Date(0),
            updated_at: new Date(edited ? 1 : 0),
          },
        ],
      };
    },
  };
  return {
    calls,
    async connect() {
      return client;
    },
    query: client.query,
  };
}
test("draft and original prompt commit before model invocation; generated quote stays a quote", async () => {
  const db = database();
  const service = savedQuoteGeneration(db);
  assert.equal(await service.create("My original prompt", "owner"), "draft");
  assert.equal(db.calls.at(-1)[0], "commit");
  const result = await service.run("draft", async () => ({
    title: "Concert",
    status: "CONFIRMED",
    schedule_items: [{ starts_at: null }],
  }));
  assert.equal(result.show_id, "draft");
  assert.ok(
    db.calls.some(
      ([sql, args]) => sql.includes("set title=") && args[1] === "Concert",
    ),
  );
  assert.ok(!db.calls.some(([sql]) => sql.includes("status='CONFIRMED'")));
  assert.ok(
    db.calls.some(
      ([sql, args]) =>
        sql.includes("quote_generation_result=") && args[1] === "completed",
    ),
  );
});
test("model failure is saved on original draft", async () => {
  const db = database();
  await assert.rejects(
    savedQuoteGeneration(db).run("draft", async () => {
      throw Error("Model unavailable");
    }),
    /Model unavailable/,
  );
  assert.ok(
    db.calls.some(
      ([sql, args]) =>
        sql.includes("quote_generation_status='failed'") &&
        args[1] === "Model unavailable",
    ),
  );
});
test("manual edits are preserved while generated fields remain available for review", async () => {
  const db = database(true);
  await savedQuoteGeneration(db).run("draft", async () => ({
    title: "Do not overwrite",
  }));
  assert.ok(!db.calls.some(([sql]) => sql.includes("set title=")));
  assert.ok(
    db.calls.some(
      ([sql, args]) =>
        sql.includes("quote_generation_result=") &&
        args[1] === "review_required",
    ),
  );
});

test(
  "PostgreSQL: saved drafts survive a new service instance and protect concurrent edits",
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
    let id, user;
    try {
      user = (
        await db.query(
          "insert into users(email) values('quote-generation-test@example.com') returning id",
        )
      ).rows[0].id;
      id = await savedQuoteGeneration(db).create(
        "Outdoor festival with lighting",
        user,
      );
      let row = (await db.query("select * from shows where id=$1", [id]))
        .rows[0];
      assert.equal(row.status, "QUOTE");
      assert.equal(row.quote_generation_status, "queued");
      await savedQuoteGeneration(db).run(id, async () => ({
        title: "Saved festival",
        notes: "Bring power plan",
        schedule_items: [
          {
            item_type: "show",
            starts_at: "2027-06-01T12:00:00Z",
            ends_at: "2027-06-01T22:00:00Z",
          },
        ],
      }));
      row = (await db.query("select * from shows where id=$1", [id])).rows[0];
      assert.equal(row.title, "Saved festival");
      assert.equal(row.quote_generation_status, "completed");
      assert.equal(
        (
          await db.query("select * from show_schedule_items where show_id=$1", [
            id,
          ])
        ).rowCount,
        1,
      );
      const notes = (
        await db.query(
          "select value from show_parameter_values where show_id=$1",
          [id],
        )
      ).rows[0].value;
      assert.match(notes, /Outdoor festival with lighting/);
      assert.match(notes, /Bring power plan/);
      await db.query(
        "update shows set title='Manual change',updated_at=now() where id=$1",
        [id],
      );
      await savedQuoteGeneration(db).run(id, async () => ({
        title: "Should not replace",
      }));
      row = (await db.query("select * from shows where id=$1", [id])).rows[0];
      assert.equal(row.title, "Manual change");
      assert.equal(row.quote_generation_status, "review_required");
      await db.query(
        "update shows set quote_generation_status='running' where id=$1",
        [id],
      );
      await recoverSavedQuoteGenerations(db);
      row = (await db.query("select * from shows where id=$1", [id])).rows[0];
      assert.equal(row.quote_generation_status, "failed");
      assert.match(row.quote_generation_error, /restart/);
      assert.equal(
        row.quote_generation_prompt,
        "Outdoor festival with lighting",
      );
    } finally {
      if (id) await db.query("delete from shows where id=$1", [id]);
      if (user) await db.query("delete from users where id=$1", [user]);
      await db.end();
    }
  },
);
