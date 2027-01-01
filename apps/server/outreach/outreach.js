import { pool } from "../db/pool.js";
import { emailSender } from "../email/sender.js";
import {
  getEmailSignature,
  withEmailSignature,
} from "../settings/emailSettings.js";
import { listContacts } from "../prospects/prospects.js";
export const fail = (message, status = 400) =>
  Object.assign(Error(message), { status });
export const validEmail = (value) =>
  typeof value === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
export function renderTemplate(template, contact) {
  const fields = {
    contact_name: contact.contact_name || "there",
    company_name: contact.company_name || "your team",
    location: contact.location || "your area",
    previous_event: contact.previous_event || "your event plans",
  };
  return template.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (_match, key) =>
    Object.hasOwn(fields, key) ? fields[key] : "",
  );
}
export function validateCampaign(body) {
  if (
    !body ||
    typeof body.name !== "string" ||
    !body.name.trim() ||
    body.name.length > 200 ||
    !["cold", "existing", "general"].includes(body.kind) ||
    typeof body.subject_template !== "string" ||
    !body.subject_template.trim() ||
    body.subject_template.length > 500 ||
    /[\r\n]/.test(body.subject_template) ||
    typeof body.body_template !== "string" ||
    !body.body_template.trim() ||
    body.body_template.length > 20000
  )
    throw fail("Provide a name, campaign type, subject and message.");
  const days = body.follow_up_days ?? (body.kind === "cold" ? [14, 30] : []);
  if (
    !Array.isArray(days) ||
    days.length > 10 ||
    days.some((day) => !Number.isInteger(day) || day < 1 || day > 3650) ||
    new Set(days).size !== days.length
  )
    throw fail("Follow-up offsets must be unique whole days.");
  const recurrence =
    body.recurrence_days === undefined
      ? body.kind === "existing"
        ? 90
        : null
      : body.recurrence_days;
  if (
    recurrence !== null &&
    (!Number.isInteger(recurrence) || recurrence < 1 || recurrence > 3650)
  )
    throw fail("Invalid recurring interval.");
  const daily = body.daily_limit ?? 20;
  if (!Number.isInteger(daily) || daily < 1 || daily > 1000)
    throw fail("Daily limit must be 1–1,000.");
  const starts = body.starts_at ? new Date(body.starts_at) : new Date();
  if (!Number.isFinite(starts.getTime()))
    throw fail("Choose a valid campaign start date.");
  return {
    ...body,
    follow_up_days: [...days].sort((a, b) => a - b),
    recurrence_days: recurrence,
    daily_limit: daily,
    starts_at: starts,
  };
}
export async function senderSnapshot(db, owner, settings) {
  return {
    from: emailSender().address,
    name: emailSender().name,
    signature: await getEmailSignature(owner, db),
    mailing_address: settings.mailing_address,
  };
}
export async function audit(
  db,
  action,
  { campaignId = null, emailId = null, details = {} } = {},
) {
  await db.query(
    "insert into outreach_audit(campaign_id,email_id,action,details) values($1,$2,$3,$4::jsonb)",
    [campaignId, emailId, action, JSON.stringify(details)],
  );
}
export async function suppressEmail(db, email, reason) {
  await db.query(
    "insert into email_suppressions(email,reason) values(lower($1),$2) on conflict(email) do update set reason=excluded.reason",
    [email, reason],
  );
  await db.query(
    "update marketing_contacts set opted_out=true,updated_at=now() where lower(email)=lower($1)",
    [email],
  );
  await db.query(
    `update outreach_emails m set status='cancelled',error=$2 from outreach_enrollments e join marketing_contacts c on c.id=e.contact_id where m.enrollment_id=e.id and lower(c.email)=lower($1) and m.status in ('draft','approved')`,
    [email, reason],
  );
}
export async function enrollContacts(db, campaignId, ids) {
  if (
    !Array.isArray(ids) ||
    !ids.length ||
    ids.length > 500 ||
    ids.some((id) => !/^[0-9a-f-]{36}$/i.test(id))
  )
    throw fail("Explicitly select 1–500 contacts.");
  const client = await db.connect();
  try {
    await client.query("begin");
    const campaign = (
      await client.query(
        "select * from outreach_campaigns where id=$1 for update",
        [campaignId],
      )
    ).rows[0];
    if (!campaign || ["cancelled", "completed"].includes(campaign.status))
      throw fail("Campaign is unavailable.", 409);
    const all = await listContacts(client, {});
    const results = [];
    for (const id of [...new Set(ids)]) {
      const contact = all.find((item) => item.id === id);
      let reason = !contact
        ? "Contact unavailable"
        : !validEmail(contact.email)
          ? "Missing email"
          : contact.opted_out ||
              contact.do_not_contact ||
              contact.status === "not interested"
            ? "Suppressed"
            : campaign.kind === "cold" && contact.client_user_id
              ? "Choose a prospect for cold outreach"
              : campaign.kind === "existing" && !contact.client_user_id
                ? "Choose an existing client"
                : null;
      if (
        !reason &&
        (
          await client.query(
            "select email from email_suppressions where email=$1",
            [contact.email],
          )
        ).rowCount
      )
        reason = "Suppressed";
      if (reason) {
        results.push({ id, action: "skipped", reason });
        continue;
      }
      const enrollment = (
        await client.query(
          "insert into outreach_enrollments(campaign_id,contact_id) values($1,$2) on conflict do nothing returning id",
          [campaignId, id],
        )
      ).rows[0];
      if (!enrollment) {
        results.push({ id, action: "skipped", reason: "Already enrolled" });
        continue;
      }
      const previous = (
        await client.query(
          `select s.title from shows s where s.deleted_at is null and exists(select 1 from show_schedule_items si where si.show_id=s.id and coalesce(si.ends_at,si.starts_at)<=now()) and (s.client_user_id=$1 or exists(select 1 from show_clients sc where sc.show_id=s.id and sc.client_user_id=$1)) order by s.created_at desc limit 1`,
          [contact.client_user_id],
        )
      ).rows[0];
      contact.previous_event = previous?.title;
      const contactDue = contact.last_contact_at
        ? new Date(
            new Date(contact.last_contact_at).getTime() +
              contact.follow_up_days * 86400000,
          )
        : new Date(campaign.starts_at);
      const initialDue = new Date(
        Math.max(new Date(campaign.starts_at).getTime(), contactDue.getTime()),
      );
      const offsets = [0, ...campaign.follow_up_days];
      for (const [index, days] of offsets.entries())
        await client.query(
          `insert into outreach_emails(enrollment_id,sequence_index,subject,body,due_at) values($1,$2,$3,$4,$5::timestamptz+make_interval(days=>$6))`,
          [
            enrollment.id,
            index,
            renderTemplate(campaign.subject_template, contact),
            renderTemplate(campaign.body_template, contact),
            initialDue,
            days,
          ],
        );
      results.push({ id, action: "enrolled" });
    }
    await audit(client, "enrolled", { campaignId, details: { results } });
    await client.query("commit");
    return results;
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}
export function inSendingWindow(now, settings) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: settings.timezone,
    weekday: "short",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const hour = Number(parts.find((part) => part.type === "hour")?.value);
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(
    parts.find((part) => part.type === "weekday")?.value,
  );
  return (
    settings.weekdays.includes(weekday) &&
    hour >= settings.start_hour &&
    hour < settings.end_hour
  );
}
export async function approveEmail(
  db,
  id,
  owner,
  body,
  { approve = true } = {},
) {
  if (
    typeof body?.subject !== "string" ||
    !body.subject.trim() ||
    body.subject.length > 500 ||
    /[\r\n]/.test(body.subject) ||
    typeof body.body !== "string" ||
    !body.body.trim() ||
    body.body.length > 20000
  )
    throw fail("Provide an email subject and message.");
  const due = body.due_at ? new Date(body.due_at) : null;
  if (due && !Number.isFinite(due.getTime())) throw fail("Invalid send date.");
  const client = await db.connect();
  try {
    await client.query("begin");
    const email = (
      await client.query(
        `select m.*,e.state,c.opted_out,c.do_not_contact,c.email as recipient from outreach_emails m join outreach_enrollments e on e.id=m.enrollment_id join marketing_contacts c on c.id=e.contact_id where m.id=$1 for update of m`,
        [id],
      )
    ).rows[0];
    if (
      !email ||
      !["draft", "approved"].includes(email.status) ||
      email.state !== "active"
    )
      throw fail("This email cannot be edited or approved.", 409);
    const settings = (
      await client.query("select * from outreach_settings where singleton")
    ).rows[0];
    if (
      approve &&
      (!settings.mailing_address.trim() ||
        email.opted_out ||
        email.do_not_contact ||
        (
          await client.query(
            "select email from email_suppressions where email=lower($1)",
            [email.recipient],
          )
        ).rowCount)
    )
      throw fail(
        "Set the business mailing address and check recipient suppression before approving.",
        409,
      );
    const snapshot = approve
      ? {
          ...(await senderSnapshot(client, owner, settings)),
          recipient: email.recipient,
        }
      : null;
    await client.query(
      `update outreach_emails set subject=$2,body=$3,due_at=coalesce($4,due_at),status=$5,approved_at=case when $5='approved' then now() else null end,approved_by=$6,approved_sender=$7::jsonb,error=null where id=$1`,
      [
        id,
        body.subject.trim(),
        body.body,
        due,
        approve ? "approved" : "draft",
        approve ? owner : null,
        JSON.stringify(snapshot),
      ],
    );
    await audit(client, approve ? "approved" : "draft_saved", { emailId: id });
    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}
export async function runOutreachOnce({
  db = pool,
  send,
  ownerId = process.env.MASTER_USER_ID,
  siteUrl = process.env.PUBLIC_SITE_URL,
  now = new Date(),
} = {}) {
  if (!ownerId) return { sent: 0 };
  const client = await db.connect();
  let locked = false;
  try {
    locked = (
      await client.query("select pg_try_advisory_lock(80450001) as locked")
    ).rows[0].locked;
    if (!locked) return { sent: 0 };
    const settings = (
      await client.query("select * from outreach_settings where singleton")
    ).rows[0];
    if (!settings?.enabled || !inSendingWindow(now, settings))
      return { sent: 0 };
    const origin = new URL(siteUrl);
    if (origin.protocol !== "https:") return { sent: 0 };
    const owner = (
      await client.query("select id from users where id=$1", [ownerId])
    ).rows[0];
    if (!owner) return { sent: 0 };
    const used = Number(
      (
        await client.query(
          `select count(*) as count from outreach_emails where attempted_at is not null and (attempted_at at time zone $1)::date=($2::timestamptz at time zone $1)::date`,
          [settings.timezone, now],
        )
      ).rows[0].count,
    );
    if (used >= settings.daily_limit) return { sent: 0 };
    const candidates = (
      await client.query(
        `select m.id from outreach_emails m join outreach_enrollments e on e.id=m.enrollment_id join outreach_campaigns c on c.id=e.campaign_id where m.status='approved' and m.due_at<=$1 and e.state='active' and c.status='active' and c.starts_at<=$1 order by m.due_at,m.id limit 100`,
        [now],
      )
    ).rows;
    for (const candidate of candidates) {
      await client.query("begin");
      const row = (
        await client.query(
          `select m.*,e.contact_id,e.campaign_id,e.unsubscribe_token,e.state as enrollment_state,e.first_sent_at,c.status as campaign_status,c.daily_limit as campaign_limit,c.follow_up_days,c.recurrence_days,c.subject_template,c.body_template,
    p.email as recipient,p.contact_name,p.company_name,p.opted_out,p.do_not_contact,p.archived_at,p.status as contact_status,p.last_contact_at,p.client_user_id,p.location
    from outreach_emails m join outreach_enrollments e on e.id=m.enrollment_id join outreach_campaigns c on c.id=e.campaign_id join marketing_contacts p on p.id=e.contact_id where m.id=$1 for update of m,e,c,p`,
          [candidate.id],
        )
      ).rows[0];
      if (
        !row ||
        row.status !== "approved" ||
        row.enrollment_state !== "active" ||
        row.campaign_status !== "active"
      ) {
        await client.query("rollback");
        continue;
      }
      const suppressed =
        row.opted_out ||
        row.do_not_contact ||
        row.archived_at ||
        row.contact_status === "not interested" ||
        !validEmail(row.recipient) ||
        (
          await client.query(
            "select email from email_suppressions where email=lower($1)",
            [row.recipient],
          )
        ).rowCount;
      if (suppressed) {
        await client.query(
          "update outreach_emails set status='cancelled',error='Recipient suppressed or unavailable.' where id=$1",
          [row.id],
        );
        await audit(client, "suppressed", {
          emailId: row.id,
          campaignId: row.campaign_id,
        });
        await client.query("commit");
        continue;
      }
      const snapshot = {
        ...(await senderSnapshot(client, ownerId, settings)),
        recipient: row.recipient,
      };
      if (
        row.approved_by !== ownerId ||
        Object.keys(snapshot).some(
          (key) => snapshot[key] !== row.approved_sender?.[key],
        )
      ) {
        await client.query(
          "update outreach_emails set status='draft',approved_at=null,error='Sender details changed; review again.' where id=$1",
          [row.id],
        );
        await client.query("commit");
        continue;
      }
      const campaignsUsed = Number(
        (
          await client.query(
            `select count(*) as count from outreach_emails m join outreach_enrollments e on e.id=m.enrollment_id where e.campaign_id=$1 and m.attempted_at is not null and (m.attempted_at at time zone $2)::date=($3::timestamptz at time zone $2)::date`,
            [row.campaign_id, settings.timezone, now],
          )
        ).rows[0].count,
      );
      if (campaignsUsed >= row.campaign_limit) {
        await client.query("rollback");
        continue;
      }
      if (
        (
          await client.query(
            "select id from outreach_emails where enrollment_id=$1 and cycle=$2 and sequence_index<$3 and status<>'sent' limit 1",
            [row.enrollment_id, row.cycle, row.sequence_index],
          )
        ).rowCount
      ) {
        await client.query("rollback");
        continue;
      }
      const contact = (
        await listContacts(client, { search: row.recipient })
      ).find((item) => item.id === row.contact_id);
      if (contact?.has_active_booking) {
        await client.query(
          "update outreach_emails set status='draft',approved_at=null,error='Active booking: review outreach timing.' where id=$1",
          [row.id],
        );
        await client.query("commit");
        continue;
      }
      const last = row.last_contact_at ? new Date(row.last_contact_at) : null;
      const cooldownUntil = last
        ? new Date(last.getTime() + settings.cooldown_days * 86400000)
        : null;
      if (cooldownUntil && cooldownUntil > now) {
        await client.query(
          "update outreach_emails set due_at=greatest(due_at,$2) where id=$1",
          [row.id, cooldownUntil],
        );
        await client.query("commit");
        continue;
      }
      await client.query(
        "update outreach_emails set status='sending',attempted_at=$2,error=null where id=$1",
        [row.id, now],
      );
      await audit(client, "send_attempted", {
        emailId: row.id,
        campaignId: row.campaign_id,
      });
      await client.query("commit");
      const unsubscribeUrl = `${origin.origin}/unsubscribe/${row.unsubscribe_token}`;
      const unsubscribePostUrl = `${origin.origin}/api/outreach/unsubscribe/${row.unsubscribe_token}`;
      const text = [
        withEmailSignature(row.body, snapshot.signature),
        `${snapshot.name || "Waddell Sound & Lights"}\n${settings.mailing_address}\nUnsubscribe: ${unsubscribeUrl}`,
      ].join("\n\n");
      try {
        const deliver =
          send || (await import("../email/sendEmail.js")).sendEmail;
        const response = await deliver({
          to: row.recipient,
          subject: row.subject,
          text,
          from: emailSender(),
          messageId: `<outreach-${row.id}@waddellsoundandlights.com>`,
          unsubscribePostUrl,
        });
        if (response?.success !== true || !response.message_ids?.length)
          throw Error("Delivery unconfirmed.");
        await client.query("begin");
        const recipient = (
          await client.query(
            `insert into users(email,first_name,company_name,is_created) values($1,$2,$3,false) on conflict(email) do update set email=excluded.email returning id`,
            [row.recipient, row.contact_name || null, row.company_name || null],
          )
        ).rows[0];
        await client.query(
          `insert into messages(from_user_id,to_user_id,subject,body,email_message_id,email_from_header,delivery_channel,outreach_email_id) values($1,$2,$3,$4,$5,$6,'email',$7)`,
          [
            ownerId,
            recipient.id,
            row.subject,
            text,
            `<outreach-${row.id}@waddellsoundandlights.com>`,
            snapshot.from,
            row.id,
          ],
        );
        await client.query(
          "update outreach_emails set status='sent',sent_at=$2,provider_message_id=$3 where id=$1",
          [row.id, now, response.message_ids[0]],
        );
        await client.query(
          "update outreach_enrollments set first_sent_at=coalesce(first_sent_at,$2),last_sent_at=$2 where id=$1",
          [row.enrollment_id, now],
        );
        if (row.sequence_index === 0)
          for (const [index, days] of row.follow_up_days.entries())
            await client.query(
              "update outreach_emails set due_at=$4::timestamptz+make_interval(days=>$5) where enrollment_id=$1 and cycle=$2 and sequence_index=$3 and status in ('draft','approved')",
              [row.enrollment_id, row.cycle, index + 1, now, days],
            );
        if (
          row.sequence_index === row.follow_up_days.length &&
          row.recurrence_days
        ) {
          const nextCycle = row.cycle + 1;
          for (const [index, days] of [0, ...row.follow_up_days].entries())
            await client.query(
              `insert into outreach_emails(enrollment_id,cycle,sequence_index,subject,body,due_at) values($1,$2,$3,$4,$5,$6::timestamptz+make_interval(days=>$7)) on conflict do nothing`,
              [
                row.enrollment_id,
                nextCycle,
                index,
                renderTemplate(row.subject_template, row),
                renderTemplate(row.body_template, row),
                now,
                row.recurrence_days + days,
              ],
            );
        }
        await audit(client, "sent", {
          emailId: row.id,
          campaignId: row.campaign_id,
        });
        await client.query("commit");
        return { sent: 1, id: row.id };
      } catch (error) {
        await client.query("rollback");
        const rejected =
          error.definitelyRejected === true ||
          [550, 551, 553].includes(error.responseCode);
        await client.query(
          "update outreach_emails set status=$2,error=$3 where id=$1",
          [
            row.id,
            rejected ? "failed" : "unknown",
            rejected
              ? "Provider rejected this email."
              : "Delivery is unconfirmed. Check the sent mailbox; automatic retry is blocked.",
          ],
        );
        if ([550, 551, 553].includes(error.responseCode))
          await suppressEmail(client, row.recipient, "hard_bounce");
        await audit(client, rejected ? "failed" : "delivery_unknown", {
          emailId: row.id,
          campaignId: row.campaign_id,
        });
        return { sent: 0, unknown: !rejected };
      }
    }
    return { sent: 0 };
  } catch (error) {
    await client.query("rollback").catch(() => {});
    throw error;
  } finally {
    if (locked) await client.query("select pg_advisory_unlock(80450001)");
    client.release();
  }
}
let timer;
let running = false;
export async function recoverOutreach(db = pool) {
  await db.query(
    "update outreach_emails set generation_status='failed',error='Generation interrupted by server restart. Generate again.' where generation_status in ('queued','running')",
  );
  await db.query(
    "update outreach_emails set status='unknown',error='Server restarted during delivery. Verify the sent mailbox before taking action.' where status='sending'",
  );
}
export async function startOutreachWorker() {
  await recoverOutreach();
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await runOutreachOnce();
    } catch (error) {
      console.error("Outreach worker failed", error);
    } finally {
      running = false;
    }
  };
  void tick();
  timer = setInterval(tick, 60000);
  timer.unref();
}
