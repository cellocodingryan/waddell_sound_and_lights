import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { once } from "node:events";
import { pool } from "../db/pool.js";
import { outreachRouter } from "./routes.js";
import { enrollContacts } from "./outreach.js";
import { writeContact } from "../prospects/prospects.js";
import { randomUUID } from "node:crypto";
async function serverFor(t) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    if (req.get("x-user"))
      req.session = { user: { id: req.get("x-user"), is_master: true } };
    next();
  });
  app.use(outreachRouter);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return `http://127.0.0.1:${server.address().port}`;
}
test("all outreach administration routes reject forged member capabilities", async (t) => {
  process.env.MASTER_USER_ID = "owner";
  const origin = await serverFor(t);
  for (const layer of outreachRouter.stack) {
    if (
      !layer.route ||
      layer.route.path.startsWith("/unsubscribe") ||
      layer.route.path === "/delivery"
    )
      continue;
    for (const method of Object.keys(layer.route.methods)) {
      for (const [user, status] of [
        ["", 401],
        ["member", 403],
      ]) {
        const response = await fetch(
          origin + layer.route.path.replace(":id", "invalid"),
          { method: method.toUpperCase(), headers: { "x-user": user } },
        );
        assert.equal(response.status, status, layer.route.path);
      }
    }
  }
});
test(
  "public unsubscribe GET is harmless and POST suppresses all pending outreach",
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
    const origin = await serverFor(t);
    t.mock.method(pool, "query", (...args) => db.query(...args));
    t.mock.method(pool, "connect", () => db.connect());
    let owner, contact, campaign;
    const key = randomUUID();
    try {
      owner = (
        await db.query("insert into users(email) values($1) returning id", [
          `unsubscribe-owner-${key}@example.test`,
        ])
      ).rows[0].id;
      contact = await writeContact(db, {
        company_name: "Unsubscribe test",
        email: `unsubscribe-${key}@example.test`,
      });
      campaign = (
        await db.query(
          "insert into outreach_campaigns(name,kind,subject_template,body_template,created_by) values('Unsubscribe test','cold','Hello','Body',$1) returning id",
          [owner],
        )
      ).rows[0].id;
      await enrollContacts(db, campaign, [contact.id]);
      const token = (
        await db.query(
          "select unsubscribe_token from outreach_enrollments where campaign_id=$1",
          [campaign],
        )
      ).rows[0].unsubscribe_token;
      const get = await fetch(origin + "/unsubscribe/" + token);
      assert.equal(get.status, 200);
      assert.ok(!(await get.text()).includes(contact.email));
      assert.equal(
        (
          await db.query("select * from email_suppressions where email=$1", [
            contact.email,
          ])
        ).rowCount,
        0,
      );
      assert.equal(
        (await fetch(origin + "/unsubscribe/" + token, { method: "POST" }))
          .status,
        200,
      );
      assert.equal(
        (
          await db.query("select * from email_suppressions where email=$1", [
            contact.email,
          ])
        ).rowCount,
        1,
      );
      assert.equal(
        (
          await db.query(
            "select * from outreach_emails m join outreach_enrollments e on e.id=m.enrollment_id where e.campaign_id=$1 and m.status in ('draft','approved')",
            [campaign],
          )
        ).rowCount,
        0,
      );
      assert.equal(
        (await fetch(origin + "/unsubscribe/" + token, { method: "POST" }))
          .status,
        200,
      );
      assert.equal(
        (await fetch(origin + "/unsubscribe/" + "0".repeat(64))).status,
        404,
      );
      process.env.OUTREACH_WEBHOOK_SECRET = "test-webhook-secret";
      assert.equal(
        (
          await fetch(origin + "/delivery", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              email: contact.email,
              status: "hard_bounce",
              event_id: key,
            }),
          })
        ).status,
        401,
      );
    } finally {
      delete process.env.OUTREACH_WEBHOOK_SECRET;
      if (campaign)
        await db.query("delete from outreach_campaigns where id=$1", [
          campaign,
        ]);
      if (contact) {
        await db.query("delete from marketing_contacts where id=$1", [
          contact.id,
        ]);
        await db.query("delete from email_suppressions where email=$1", [
          contact.email,
        ]);
      }
      if (owner) await db.query("delete from users where id=$1", [owner]);
      await db.end();
    }
  },
);
