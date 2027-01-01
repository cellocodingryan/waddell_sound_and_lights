import test from "node:test";
import assert from "node:assert/strict";
import { parseCsv, mappedRows, exportCsv } from "./csv.js";
import {
  writeContact,
  importContacts,
  convertProspect,
  syncClientContacts,
  listContacts,
  prospectsRouter,
  recordInstagramContact,
} from "./prospects.js";
import express from "express";
import { once } from "node:events";
test("CSV handles quotes, commas, CRLF, multiline fields, BOM and mapping", () => {
  const csv =
    '\uFEFFCompany,Mail,Notes\r\n"Example, Inc.",hello@example.com,"A ""quoted"" note\nsecond line"\r\n';
  const parsed = parseCsv(csv);
  assert.equal(parsed.rows[0][0], "Example, Inc.");
  assert.equal(parsed.rows[0][2], 'A "quoted" note\nsecond line');
  assert.equal(
    mappedRows(csv, { company_name: "Company", email: "Mail", notes: "Notes" })
      .rows[0].email,
    "hello@example.com",
  );
  for (const input of [
    "a,a\n1,2",
    "a,b\n1",
    'a\n"unfinished',
    'a\n"closed"junk',
  ])
    assert.throws(() => parseCsv(input));
  assert.match(exportCsv([{ company_name: '=HYPERLINK("x")' }]), /'=HYPERLINK/);
});
test("every prospect route is guarded before database access", async (t) => {
  process.env.MASTER_USER_ID = "owner";
  const app = express();
  app.use((req, _res, next) => {
    if (req.get("x-user"))
      req.session = { user: { id: req.get("x-user"), is_master: true } };
    next();
  });
  app.use(prospectsRouter);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  for (const layer of prospectsRouter.stack) {
    if (!layer.route) continue;
    for (const method of Object.keys(layer.route.methods)) {
      for (const [user, status] of [
        ["", 401],
        ["member", 403],
      ]) {
        const response = await fetch(
          `http://127.0.0.1:${server.address().port}${layer.route.path.replace(":id", "invalid")}`,
          { method: method.toUpperCase(), headers: { "x-user": user } },
        );
        assert.equal(response.status, status);
      }
    }
  }
});
test(
  "PostgreSQL imports, history, conversion, external communication and reminders remain consistent",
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
    let owner, user, contact;
    try {
      owner = (
        await db.query(
          "insert into users(email,is_created) values('crm-owner-test@example.com',true) returning id",
        )
      ).rows[0].id;
      const input = {
        csv: 'Company,Email,Notes\nTest company,crm-contact-test@example.com,"Original, note"\nDuplicate,CRM-CONTACT-TEST@example.com,Duplicate\nInvalid,broken,Error',
        mapping: { company_name: "Company", email: "Email", notes: "Notes" },
        source: "Test import",
        tags: ["venue"],
        duplicates: "skip",
      };
      const preview = await importContacts(db, input, { preview: true });
      assert.deepEqual(preview.counts, {
        created: 1,
        updated: 0,
        skipped: 1,
        failed: 1,
      });
      assert.equal(
        (
          await db.query(
            "select id from marketing_contacts where email='crm-contact-test@example.com'",
          )
        ).rowCount,
        0,
      );
      const result = await importContacts(db, input);
      assert.deepEqual(result.counts, preview.counts);
      contact = (
        await db.query(
          "select * from marketing_contacts where email='crm-contact-test@example.com'",
        )
      ).rows[0];
      assert.equal(contact.client_user_id, null);
      assert.equal(contact.acquisition_source, "Test import");
      assert.deepEqual(contact.tags, ["venue"]);
      await writeContact(
        db,
        { ...contact, do_not_contact: true, opted_out: true },
        contact.id,
      );
      await importContacts(db, {
        ...input,
        csv: "Company,Email,Notes\nUpdated company,crm-contact-test@example.com,Changed",
        duplicates: "update",
      });
      contact = (
        await db.query("select * from marketing_contacts where id=$1", [
          contact.id,
        ])
      ).rows[0];
      assert.equal(contact.opted_out, true);
      assert.equal(contact.do_not_contact, true);
      user = await convertProspect(db, contact.id);
      assert.equal(await convertProspect(db, contact.id), user);
      let converted = (
        await db.query("select * from marketing_contacts where id=$1", [
          contact.id,
        ])
      ).rows[0];
      assert.equal(converted.follow_up_days, 90);
      assert.equal(converted.acquisition_source, "Test import");
      await syncClientContacts(db, owner);
      await db.query(
        "insert into messages(from_user_id,to_user_id,body,subject) values($1,$2,'Reply','Interested in an event')",
        [user, owner],
      );
      let comm = (
        await db.query(
          "select * from marketing_communications where contact_id=$1",
          [contact.id],
        )
      ).rows;
      assert.equal(comm.length, 1);
      assert.equal(comm[0].direction, "incoming");
      await db.query(
        "insert into marketing_communications(contact_id,channel,notes) values($1,'text','Personal phone follow-up')",
        [contact.id],
      );
      converted = (
        await db.query("select * from marketing_contacts where id=$1", [
          contact.id,
        ])
      ).rows[0];
      assert.ok(converted.last_contact_at);
      const identities = "test-instagram-" + contact.id;
      await db.query(
        "insert into marketing_contact_identities(contact_id,channel,external_id) values($1,'instagram',$2)",
        [contact.id, identities],
      );
      for (let i = 0; i < 2; i++)
        await recordInstagramContact(
          identities,
          [
            {
              id: "ig-test-" + contact.id,
              direction: "received",
              text: "Thanks",
              created_at: new Date().toISOString(),
            },
          ],
          db,
        );
      comm = (
        await db.query(
          "select * from marketing_communications where contact_id=$1 and channel='instagram'",
          [contact.id],
        )
      ).rows;
      assert.equal(comm.length, 1);
      assert.equal(comm[0].direction, "incoming");
      let summary = (await listContacts(db, { search: "Updated company" }))[0];
      assert.equal(summary.follow_up_state, "do not contact");
      assert.equal(summary.client_user_id, user);
      await writeContact(
        db,
        {
          ...converted,
          opted_out: false,
          do_not_contact: false,
          snoozed_until: "2099-01-01T00:00:00Z",
        },
        contact.id,
      );
      summary = (await listContacts(db, { search: "Updated company" }))[0];
      assert.equal(new Date(summary.next_follow_up_at).getUTCFullYear(), 2099);
    } finally {
      if (contact)
        await db.query("delete from marketing_contacts where id=$1", [
          contact.id,
        ]);
      if (user) await db.query("delete from users where id=$1", [user]);
      if (owner) await db.query("delete from users where id=$1", [owner]);
      await db.end();
    }
  },
);
