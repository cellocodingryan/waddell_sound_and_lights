import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  validateCampaign,
  renderTemplate,
  inSendingWindow,
  enrollContacts,
  approveEmail,
  runOutreachOnce,
  suppressEmail,
  recoverOutreach,
} from "./outreach.js";
import { writeContact } from "../prospects/prospects.js";
test("campaign defaults, personalization and sending windows are deterministic", () => {
  assert.deepEqual(
    validateCampaign({
      name: "Prospects",
      kind: "cold",
      subject_template: "Hello",
      body_template: "Message",
    }).follow_up_days,
    [14, 30],
  );
  assert.equal(
    validateCampaign({
      name: "Clients",
      kind: "existing",
      subject_template: "Hello",
      body_template: "Message",
    }).recurrence_days,
    90,
  );
  assert.equal(
    renderTemplate("Hi {{contact_name}} at {{company_name}}", {
      contact_name: "Ryan",
      company_name: "Company",
    }),
    "Hi Ryan at Company",
  );
  const settings = {
    timezone: "America/New_York",
    weekdays: [1, 2, 3, 4, 5],
    start_hour: 9,
    end_hour: 17,
  };
  assert.equal(
    inSendingWindow(new Date("2027-01-04T15:00:00Z"), settings),
    true,
  );
  assert.equal(
    inSendingWindow(new Date("2027-01-03T15:00:00Z"), settings),
    false,
  );
  assert.equal(
    inSendingWindow(new Date("2027-01-04T23:00:00Z"), settings),
    false,
  );
  assert.throws(() =>
    validateCampaign({
      name: "Bad",
      kind: "cold",
      subject_template: "Header\ninjection",
      body_template: "text",
    }),
  );
});
test(
  "PostgreSQL campaign delivery requires enrollment, approval, eligibility and confirmed outcomes",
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
    const token = randomUUID();
    const campaignIds = [];
    const contactIds = [];
    let owner;
    const now = new Date();
    const oldSettings = (
      await db.query("select * from outreach_settings where singleton")
    ).rows[0];
    async function campaign(kind = "cold", days = [14, 30]) {
      const row = (
        await db.query(
          "insert into outreach_campaigns(name,kind,subject_template,body_template,follow_up_days,starts_at,created_by,status) values($1,$2,'Hi {{company_name}}','Hello {{contact_name}}',$3,now()-interval '1 minute',$4,'active') returning *",
          ["Test " + token, kind, days, owner],
        )
      ).rows[0];
      campaignIds.push(row.id);
      return row;
    }
    async function contact(label) {
      const result = await writeContact(db, {
        company_name: label,
        email: `outreach-test-${label}-${token}@example.test`,
      });
      contactIds.push(result.id);
      return result;
    }
    async function firstEmail(c, person) {
      await enrollContacts(db, c.id, [person.id]);
      return (
        await db.query(
          "select m.* from outreach_emails m join outreach_enrollments e on e.id=m.enrollment_id where e.campaign_id=$1 and e.contact_id=$2 order by sequence_index limit 1",
          [c.id, person.id],
        )
      ).rows[0];
    }
    const run = (send) =>
      runOutreachOnce({
        db,
        send,
        ownerId: owner,
        siteUrl: "https://example.test",
        now,
      });
    try {
      owner = (
        await db.query(
          "insert into users(email,is_created) values($1,true) returning id",
          [`outreach-test-owner-${token}@example.test`],
        )
      ).rows[0].id;
      await db.query(
        "insert into marketing_tracking_settings(singleton,owner_user_id) values(true,$1) on conflict(singleton) do update set owner_user_id=$1",
        [owner],
      );
      await db.query(
        "update outreach_settings set enabled=true,daily_limit=100,mailing_address='123 Test Street, Test City, NY 10001',timezone='UTC',start_hour=0,end_hour=24,weekdays='{0,1,2,3,4,5,6}' where singleton",
      );
      const c = await campaign();
      const person = await contact("first");
      const email = await firstEmail(c, person);
      assert.equal(email.status, "draft");
      assert.equal(
        (
          await db.query(
            "select count(*) from outreach_emails where enrollment_id=$1",
            [email.enrollment_id],
          )
        ).rows[0].count,
        "3",
      );
      let attempts = 0;
      const send = async (options) => {
        attempts++;
        assert.match(options.text, /123 Test Street/);
        assert.match(
          options.text,
          /Unsubscribe: https:\/\/example.test\/unsubscribe\/[a-f0-9]{64}/,
        );
        assert.match(options.unsubscribePostUrl, /api\/outreach\/unsubscribe/);
        return { success: true, message_ids: ["provider-" + attempts] };
      };
      assert.equal((await run(send)).sent, 0);
      assert.equal(attempts, 0);
      await approveEmail(db, email.id, owner, {
        subject: email.subject,
        body: email.body,
      });
      assert.equal((await run(send)).sent, 1);
      assert.equal(attempts, 1);
      assert.equal((await run(send)).sent, 0);
      assert.equal(attempts, 1);
      const sent = (
        await db.query("select * from outreach_emails where id=$1", [email.id])
      ).rows[0];
      assert.equal(sent.status, "sent");
      assert.equal(
        (
          await db.query(
            "select * from marketing_communications where outreach_email_id=$1",
            [email.id],
          )
        ).rowCount,
        1,
      );
      const follow = (
        await db.query(
          "select * from outreach_emails where enrollment_id=$1 and sequence_index=1",
          [email.enrollment_id],
        )
      ).rows[0];
      assert.equal(Math.round((new Date(follow.due_at) - now) / 86400000), 14);
      const other = await campaign();
      const overlap = await firstEmail(other, person);
      await approveEmail(db, overlap.id, owner, {
        subject: overlap.subject,
        body: overlap.body,
      });
      assert.equal((await run(send)).sent, 0);
      assert.equal(attempts, 1);
      assert.ok(
        new Date(
          (
            await db.query("select due_at from outreach_emails where id=$1", [
              overlap.id,
            ])
          ).rows[0].due_at,
        ) > now,
      );
      const recipient = (
        await db.query("select id from users where email=$1", [person.email])
      ).rows[0];
      await db.query(
        "insert into messages(from_user_id,to_user_id,body,subject) values($1,$2,'Interested','Reply')",
        [recipient.id, owner],
      );
      assert.equal(
        (
          await db.query(
            "select * from outreach_emails m join outreach_enrollments e on e.id=m.enrollment_id where e.contact_id=$1 and m.status in ('draft','approved')",
            [person.id],
          )
        ).rowCount,
        0,
      );
      assert.equal(
        (
          await db.query(
            "select * from outreach_enrollments where contact_id=$1 and state='active'",
            [person.id],
          )
        ).rowCount,
        0,
      );
      const uncertainPerson = await contact("unknown");
      const uncertain = await firstEmail(
        await campaign("cold", []),
        uncertainPerson,
      );
      await approveEmail(db, uncertain.id, owner, {
        subject: uncertain.subject,
        body: uncertain.body,
      });
      let unknownCalls = 0;
      await run(async () => {
        unknownCalls++;
        throw Error("Connection lost");
      });
      await run(async () => {
        unknownCalls++;
        return { success: true, message_ids: ["should-not-send"] };
      });
      assert.equal(unknownCalls, 1);
      assert.equal(
        (
          await db.query("select status from outreach_emails where id=$1", [
            uncertain.id,
          ])
        ).rows[0].status,
        "unknown",
      );
      await db.query(
        "update outreach_emails set status='sending',generation_status='running' where id=$1",
        [uncertain.id],
      );
      await recoverOutreach(db);
      const recovered = (
        await db.query(
          "select status,generation_status from outreach_emails where id=$1",
          [uncertain.id],
        )
      ).rows[0];
      assert.equal(recovered.status, "unknown");
      assert.equal(recovered.generation_status, "failed");
      const invalidPerson = await contact("invalid");
      const invalid = await firstEmail(
        await campaign("cold", []),
        invalidPerson,
      );
      await approveEmail(db, invalid.id, owner, {
        subject: invalid.subject,
        body: invalid.body,
      });
      await run(async () => {
        throw Object.assign(Error("Rejected"), { responseCode: 550 });
      });
      assert.equal(
        (
          await db.query("select status from outreach_emails where id=$1", [
            invalid.id,
          ])
        ).rows[0].status,
        "failed",
      );
      assert.equal(
        (
          await db.query(
            "select email from email_suppressions where email=$1",
            [invalidPerson.email],
          )
        ).rowCount,
        1,
      );
      const changedPerson = await contact("changed");
      const changed = await firstEmail(
        await campaign("cold", []),
        changedPerson,
      );
      await approveEmail(db, changed.id, owner, {
        subject: changed.subject,
        body: changed.body,
      });
      await db.query(
        "insert into marketing_communications(contact_id,channel,notes) values($1,'text','External conversation')",
        [changedPerson.id],
      );
      assert.equal(
        (
          await db.query("select status from outreach_emails where id=$1", [
            changed.id,
          ])
        ).rows[0].status,
        "draft",
      );
      assert.equal((await run(send)).sent, 0);
      await suppressEmail(db, changedPerson.email, "unsubscribe");
      assert.equal(
        (
          await db.query(
            "select opted_out from marketing_contacts where id=$1",
            [changedPerson.id],
          )
        ).rows[0].opted_out,
        true,
      );
      assert.equal(
        (await enrollContacts(db, (await campaign()).id, [changedPerson.id]))[0]
          .action,
        "skipped",
      );
      const limitedPerson = await contact("limited");
      const limited = await firstEmail(
        await campaign("cold", []),
        limitedPerson,
      );
      await approveEmail(db, limited.id, owner, {
        subject: limited.subject,
        body: limited.body,
      });
      await db.query(
        "update outreach_settings set daily_limit=1 where singleton",
      );
      assert.equal((await run(send)).sent, 0);
      assert.equal(attempts, 1);
      assert.ok(
        Number(
          (
            await db.query(
              "select count(*) from outreach_audit where campaign_id=any($1::uuid[])",
              [campaignIds],
            )
          ).rows[0].count,
        ) > 5,
      );
    } finally {
      await db.query(
        "delete from outreach_campaigns where id=any($1::uuid[])",
        [campaignIds],
      );
      await db.query(
        "delete from marketing_contacts where id=any($1::uuid[])",
        [contactIds],
      );
      await db.query("delete from email_suppressions where email like $1", [
        `outreach-test-%-${token}@example.test`,
      ]);
      await db.query("delete from users where email like $1", [
        `outreach-test-%-${token}@example.test`,
      ]);
      await db.query(
        "update outreach_settings set enabled=$1,daily_limit=$2,cooldown_days=$3,mailing_address=$4,timezone=$5,start_hour=$6,end_hour=$7,weekdays=$8 where singleton",
        [
          oldSettings.enabled,
          oldSettings.daily_limit,
          oldSettings.cooldown_days,
          oldSettings.mailing_address,
          oldSettings.timezone,
          oldSettings.start_hour,
          oldSettings.end_hour,
          oldSettings.weekdays,
        ],
      );
      await db.end();
    }
  },
);
