import { Router } from "express";
import { pool } from "../db/pool.js";
import { requireBusinessAdmin } from "../auth/requireBusinessAdmin.js";
import { mappedRows, exportCsv, contactFields } from "./csv.js";
export const statuses = [
  "new",
  "contacted",
  "follow-up required",
  "interested",
  "quote requested",
  "converted",
  "not interested",
];
export const channels = [
  "email",
  "text",
  "phone",
  "instagram",
  "linkedin",
  "in-person",
];
const uuid = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i;
const fail = (message, status = 400) =>
  Object.assign(Error(message), { status });
const text = (value, max = 2000) =>
  typeof value === "string" ? value.trim().slice(0, max) : "";
export function normalizeContact(body) {
  if (!body || typeof body !== "object")
    throw fail("Contact details are required.");
  const contact = Object.fromEntries(
    contactFields
      .filter((field) => field !== "tags")
      .map((field) => [
        field,
        text(body[field], field === "notes" ? 20000 : 2000),
      ]),
  );
  contact.email = contact.email.toLowerCase();
  contact.status ||= "new";
  contact.tags = (
    Array.isArray(body.tags) ? body.tags : text(body.tags).split(/[;,]/)
  )
    .map((tag) => text(tag, 80))
    .filter(Boolean)
    .slice(0, 50);
  if (!contact.company_name && !contact.contact_name)
    throw fail("Company or contact name is required.");
  if (contact.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email))
    throw fail("Invalid email address.");
  if (contact.website && !/^https?:\/\/[^\s]+$/i.test(contact.website))
    throw fail("Website must use http:// or https://.");
  if (!statuses.includes(contact.status))
    throw fail("Invalid prospect status.");
  contact.follow_up_days =
    body.follow_up_days === undefined ? 14 : Number(body.follow_up_days);
  if (
    !Number.isInteger(contact.follow_up_days) ||
    contact.follow_up_days < 1 ||
    contact.follow_up_days > 3650
  )
    throw fail("Follow-up interval must be 1–3,650 days.");
  for (const field of [
    "do_not_contact",
    "opted_out",
    "follow_up_disabled",
    "follow_up_dismissed",
  ]) {
    if (body[field] !== undefined && typeof body[field] !== "boolean")
      throw fail("Contact preferences must be true or false.");
    contact[field] = body[field] === true;
  }
  contact.snoozed_until = body.snoozed_until || null;
  if (
    contact.snoozed_until &&
    !Number.isFinite(Date.parse(contact.snoozed_until))
  )
    throw fail("Invalid reminder date.");
  contact.dedupe_key = contact.email
    ? `email:${contact.email}`
    : contact.phone.replace(/\D/g, "")
      ? `phone:${contact.phone.replace(/\D/g, "")}`
      : `name:${contact.company_name.toLowerCase()}|${contact.contact_name.toLowerCase()}`;
  return contact;
}
const fields = [
  ...contactFields,
  "dedupe_key",
  "follow_up_days",
  "do_not_contact",
  "opted_out",
  "follow_up_disabled",
  "follow_up_dismissed",
  "snoozed_until",
];
export async function writeContact(db, body, id = null) {
  const contact = normalizeContact(body);
  const values = fields.map((field) => contact[field]);
  try {
    const { rows } = id
      ? await db.query(
          `update marketing_contacts set ${fields.map((field, index) => `${field}=$${index + 1}`).join(",")},updated_at=now() where id=$${values.length + 1} returning *`,
          [...values, id],
        )
      : await db.query(
          `insert into marketing_contacts(${fields.join(",")}) values(${values.map((_, index) => `$${index + 1}`).join(",")}) returning *`,
          values,
        );
    if (!rows.length) throw fail("Contact not found.", 404);
    return rows[0];
  } catch (error) {
    if (error.code === "23505")
      throw fail(
        "A contact with the same email, phone or name already exists.",
        409,
      );
    throw error;
  }
}
export async function listContacts(db, filters = {}) {
  for (const key of ["last_contact_before", "last_contact_after"])
    if (filters[key] && !/^\d{4}-\d{2}-\d{2}$/.test(filters[key]))
      throw fail("Use YYYY-MM-DD for last-contact filters.");
  const params = [
    text(filters.search),
    text(filters.status),
    text(filters.industry),
    text(filters.location),
    text(filters.source),
    text(filters.tag),
    text(filters.channel),
    text(filters.type),
    text(filters.last_contact_before),
    text(filters.last_contact_after),
  ];
  const { rows } = await db.query(
    `with contact_summary as (select c.*,
  case when c.snoozed_until is not null then greatest(c.snoozed_until,coalesce(c.last_contact_at,c.created_at)+make_interval(days=>c.follow_up_days)) else coalesce(c.last_contact_at,c.created_at)+make_interval(days=>c.follow_up_days) end as next_follow_up_at,
  exists(select 1 from shows s where s.deleted_at is null and s.status='CONFIRMED' and (s.client_user_id=c.client_user_id or exists(select 1 from show_clients sc where sc.show_id=s.id and sc.client_user_id=c.client_user_id)) and (not exists(select 1 from show_schedule_items si where si.show_id=s.id) or exists(select 1 from show_schedule_items si where si.show_id=s.id and coalesce(si.ends_at,si.starts_at)>=now()))) as has_active_booking
  from marketing_contacts c where c.archived_at is null)
 select *,case when do_not_contact or opted_out or status='not interested' then 'do not contact' when follow_up_disabled or follow_up_dismissed then 'disabled' when has_active_booking then 'active booking' when last_contact_at is null then 'no recorded communication' when next_follow_up_at<=now() then 'overdue' else 'upcoming' end as follow_up_state
 from contact_summary c where ($1='' or concat_ws(' ',company_name,contact_name,email,notes) ilike '%'||$1||'%') and ($2='' or status=$2) and ($3='' or industry ilike '%'||$3||'%') and ($4='' or location ilike '%'||$4||'%') and ($5='' or acquisition_source=$5) and ($6='' or $6=any(tags)) and ($7='' or exists(select 1 from marketing_communications mc where mc.contact_id=c.id and mc.channel=$7)) and ($8='' or ($8='client' and client_user_id is not null) or ($8='prospect' and client_user_id is null)) and ($9='' or c.last_contact_at < nullif($9,'')::date+interval '1 day') and ($10='' or c.last_contact_at>=nullif($10,'')::date) order by next_follow_up_at,id limit 10000`,
    params,
  );
  return rows;
}
export async function syncClientContacts(db, ownerId) {
  await db.query(
    `insert into marketing_tracking_settings(singleton,owner_user_id) values(true,$1) on conflict(singleton) do update set owner_user_id=excluded.owner_user_id`,
    [ownerId],
  );
  await db.query(
    `insert into marketing_contacts(client_user_id,company_name,contact_name,email,phone,acquisition_source,status,dedupe_key,follow_up_days)
 select u.id,coalesce(u.company_name,''),trim(concat_ws(' ',u.first_name,u.last_name)),coalesce(lower(u.email),''),coalesce(u.phone,''),'existing client','converted','client:'||u.id,90 from users u
 where u.id<>$1 and (exists(select 1 from show_clients sc where sc.client_user_id=u.id) or exists(select 1 from shows s where s.client_user_id=u.id) or u.is_created=false) on conflict do nothing`,
    [ownerId],
  );
  await db.query(
    `insert into marketing_communications(contact_id,channel,direction,occurred_at,notes,message_id)
 select c.id,'email',case when m.from_user_id=$1 then 'outgoing' else 'incoming' end,least(coalesce(m.email_sent_at,m.created_at),now()),coalesce(m.subject,''),m.id
 from messages m join users u on u.id=case when m.from_user_id=$1 then m.to_user_id else m.from_user_id end join marketing_contacts c on c.client_user_id=u.id or (c.email<>'' and lower(c.email)=lower(u.email))
 where (m.from_user_id=$1 or m.to_user_id=$1) and not m.is_filtered and m.delivery_channel='email' order by m.created_at on conflict do nothing`,
    [ownerId],
  );
}
export async function convertProspect(db, id) {
  const client = await db.connect();
  try {
    await client.query("begin");
    const contact = (
      await client.query(
        "select * from marketing_contacts where id=$1 for update",
        [id],
      )
    ).rows[0];
    if (!contact) throw fail("Contact not found.", 404);
    if (contact.client_user_id) {
      await client.query("commit");
      return contact.client_user_id;
    }
    let user = contact.email
      ? (
          await client.query("select id from users where lower(email)=$1", [
            contact.email,
          ])
        ).rows[0]
      : null;
    if (!user)
      user = (
        await client.query(
          "insert into users(email,first_name,company_name,phone,is_created) values($1,$2,$3,$4,false) returning id",
          [
            contact.email || null,
            contact.contact_name || null,
            contact.company_name || null,
            contact.phone || null,
          ],
        )
      ).rows[0];
    await client.query(
      "update marketing_contacts set client_user_id=$2,status='converted',follow_up_days=90,updated_at=now() where id=$1",
      [id, user.id],
    );
    await client.query("commit");
    return user.id;
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}
export async function importContacts(db, input, { preview = false } = {}) {
  const { headers, rows } = mappedRows(input.csv, input.mapping);
  if (!["skip", "update"].includes(input.duplicates || "skip"))
    throw fail("Choose skip or update for duplicates.");
  const results = [];
  const seen = new Set();
  const counts = { created: 0, updated: 0, skipped: 0, failed: 0 };
  for (const [index, row] of rows.entries()) {
    try {
      const contact = normalizeContact({
        ...row,
        acquisition_source: input.source || row.acquisition_source,
        tags: [
          ...text(row.tags).split(/[;,]/),
          ...(Array.isArray(input.tags) ? input.tags : []),
        ],
      });
      const existing = (
        await db.query(
          "select * from marketing_contacts where dedupe_key=$1 or (email<>'' and lower(email)=$2)",
          [contact.dedupe_key, contact.email],
        )
      ).rows[0];
      const duplicate = !!existing || seen.has(contact.dedupe_key);
      const action = duplicate
        ? input.duplicates === "update" && existing
          ? "updated"
          : "skipped"
        : "created";
      if (!preview && action !== "skipped")
        await writeContact(
          db,
          action === "updated"
            ? {
                ...existing,
                ...contact,
                do_not_contact: existing.do_not_contact,
                opted_out: existing.opted_out,
                follow_up_disabled: existing.follow_up_disabled,
                follow_up_dismissed: existing.follow_up_dismissed,
                follow_up_days: existing.follow_up_days,
                snoozed_until: existing.snoozed_until,
              }
            : contact,
          action === "updated" ? existing.id : null,
        );
      seen.add(contact.dedupe_key);
      counts[action]++;
      results.push({ row: index + 2, action, contact });
    } catch (error) {
      counts.failed++;
      results.push({ row: index + 2, action: "failed", error: error.message });
    }
  }
  return { headers, counts, rows: results };
}
const wrap = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch((error) =>
    error.status
      ? res.status(error.status).json({ error: error.message })
      : next(error),
  );
export const prospectsRouter = Router();
prospectsRouter.use(requireBusinessAdmin);
prospectsRouter.use((_req, res, next) => {
  res.set({ "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" });
  next();
});
prospectsRouter.get(
  "/contacts",
  wrap(async (req, res) => {
    const contacts = await listContacts(pool, req.query);
    const recent = (
      await pool.query(
        "select mc.*,c.contact_name,c.company_name from marketing_communications mc join marketing_contacts c on c.id=mc.contact_id order by occurred_at desc limit 50",
      )
    ).rows;
    res.json({ contacts, recent, limit: 10000 });
  }),
);
prospectsRouter.post(
  "/sync-clients",
  wrap(async (req, res) => {
    await syncClientContacts(pool, req.session.user.id);
    res.json({ ok: true });
  }),
);
prospectsRouter.get("/template.csv", (_req, res) =>
  res.type("text/csv").attachment("prospect-template.csv").send(exportCsv([])),
);
prospectsRouter.get(
  "/export.csv",
  wrap(async (req, res) =>
    res
      .type("text/csv")
      .attachment("prospects.csv")
      .send(exportCsv(await listContacts(pool, req.query))),
  ),
);
for (const preview of [true, false])
  prospectsRouter.post(
    preview ? "/import/preview" : "/import",
    wrap(async (req, res) => {
      try {
        return res.json(await importContacts(pool, req.body, { preview }));
      } catch (error) {
        if (!error.status) error.status = 400;
        throw error;
      }
    }),
  );
prospectsRouter.post(
  "/contacts",
  wrap(async (req, res) =>
    res.status(201).json({ contact: await writeContact(pool, req.body) }),
  ),
);
prospectsRouter.param("id", (req, res, next, id) =>
  uuid.test(id)
    ? next()
    : res.status(400).json({ error: "Invalid contact ID." }),
);
prospectsRouter.patch(
  "/contacts/:id",
  wrap(async (req, res) => {
    const existing = (
      await pool.query("select * from marketing_contacts where id=$1", [
        req.params.id,
      ])
    ).rows[0];
    if (!existing) throw fail("Contact not found.", 404);
    res.json({
      contact: await writeContact(
        pool,
        { ...existing, ...req.body },
        req.params.id,
      ),
    });
  }),
);
prospectsRouter.delete(
  "/contacts/:id",
  wrap(async (req, res) => {
    const result = await pool.query(
      "update marketing_contacts set archived_at=now() where id=$1 returning id",
      [req.params.id],
    );
    if (!result.rowCount) throw fail("Contact not found.", 404);
    res.json({ ok: true });
  }),
);
prospectsRouter.post(
  "/contacts/:id/convert",
  wrap(async (req, res) =>
    res.json({ client_user_id: await convertProspect(pool, req.params.id) }),
  ),
);
prospectsRouter.get(
  "/contacts/:id/communications",
  wrap(async (req, res) =>
    res.json({
      communications: (
        await pool.query(
          "select * from marketing_communications where contact_id=$1 order by occurred_at desc",
          [req.params.id],
        )
      ).rows,
    }),
  ),
);
prospectsRouter.post(
  "/contacts/:id/communications",
  wrap(async (req, res) => {
    const channel = req.body?.channel;
    const direction = req.body?.direction || "outgoing";
    const occurred = req.body?.occurred_at
      ? new Date(req.body.occurred_at)
      : new Date();
    if (
      !channels.includes(channel) ||
      !["incoming", "outgoing"].includes(direction) ||
      !Number.isFinite(occurred.getTime()) ||
      occurred.getTime() > Date.now() + 300000
    )
      throw fail(
        "Choose a communication channel, direction and valid past date.",
      );
    const result = await pool.query(
      `insert into marketing_communications(contact_id,channel,direction,occurred_at,notes,outcome,created_by) values($1,$2,$3,$4,$5,$6,$7) returning *`,
      [
        req.params.id,
        channel,
        direction,
        occurred,
        text(req.body.notes, 20000),
        text(req.body.outcome),
        req.session.user.id,
      ],
    );
    res.status(201).json({ communication: result.rows[0] });
  }),
);
prospectsRouter.post(
  "/contacts/:id/identities",
  wrap(async (req, res) => {
    const { channel, external_id } = req.body || {};
    if (!["instagram", "linkedin"].includes(channel) || !text(external_id, 200))
      throw fail("Choose a channel and external account ID.");
    const saved = await pool.query(
      "insert into marketing_contact_identities(contact_id,channel,external_id) values($1,$2,$3) on conflict(channel,external_id) do update set contact_id=excluded.contact_id where marketing_contact_identities.contact_id=excluded.contact_id",
      [req.params.id, channel, text(external_id, 200)],
    );
    if (!saved.rowCount)
      throw fail("This identity is already linked to another contact.", 409);
    res.json({ ok: true });
  }),
);
export async function recordInstagramContact(externalId, messages, db = pool) {
  const contact = (
    await db.query(
      "select contact_id from marketing_contact_identities where channel='instagram' and external_id=$1",
      [externalId],
    )
  ).rows[0];
  if (!contact) return;
  for (const message of messages)
    await db.query(
      `insert into marketing_communications(contact_id,channel,direction,occurred_at,notes,external_id) values($1,'instagram',$2,$3,$4,$5) on conflict do nothing`,
      [
        contact.contact_id,
        ["incoming", "received"].includes(message.direction)
          ? "incoming"
          : "outgoing",
        message.created_at || new Date(),
        text(message.text, 20000),
        `instagram:${message.id}`,
      ],
    );
}
export async function startMarketingTracking() {
  if (!process.env.MASTER_USER_ID) return;
  await syncClientContacts(pool, process.env.MASTER_USER_ID);
}
