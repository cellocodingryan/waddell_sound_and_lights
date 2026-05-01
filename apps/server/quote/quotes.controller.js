// src/api/quotes.controller.js
import { pool } from "../db/pool.js"; // adjust to your pool export
import { logRequestError } from "../utils/logging.js";
import { createMessageFromEmail } from "../contact/createMessage.js";
import { assessGarbageSpam } from "../contact/spamFilter.js";
import { sendAdminNotification } from "../email/adminNotifications.js";

const isEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test((s || "").trim());
const MASTER_USER_ID = process.env.MASTER_USER_ID;

const allowedService = new Set(["sound", "lighting", "both"]);
const allowedPkg = new Set(["essentials", "lights-sound", "showcase", "custom"]);
const allowedShowStatus = new Set(["QUOTE", "CONFIRMED", "CANCELLED"]);

function cleanText(v) {
  if (v == null) return "";
  return String(v).trim();
}

export async function createQuoteRequest(req, res) {
  const body = req.body ?? {};

  const name = cleanText(body.name);
  const email = cleanText(body.email);
  const phone = cleanText(body.phone);
  const date = cleanText(body.date); // expected YYYY-MM-DD from <input type="date">
  const location = cleanText(body.location);
  const service = cleanText(body.service) || "both";
  const pkg = cleanText(body.pkg) || "essentials";
  const audience = cleanText(body.audience);
  const notes = cleanText(body.notes);
  const company = cleanText(body.company); // honeypot
  const quoteSummarySubject = `Quote request from ${name}`;
  const quoteSummaryBody = [
    `Name: ${name}`,
    `Email: ${email}`,
    `Phone: ${phone || "Not provided"}`,
    `Date: ${date}`,
    `Location: ${location}`,
    `Service: ${service}`,
    `Package: ${pkg}`,
    `Audience: ${audience || "Not provided"}`,
    `Notes: ${notes || "None"}`,
  ].join("\n");

  // Honeypot (bot trap)
  if (company) return res.status(204).end();

  // Required fields
  if (!name || !isEmail(email) || !date || !location) {
    return res.status(400).json({ error: "invalid_input" });
  }

  // Validate selects (treat invalid as invalid input)
  if (!allowedService.has(service) || !allowedPkg.has(pkg)) {
    return res.status(400).json({ error: "invalid_input" });
  }

  const client = await pool.connect();
  try {
    await client.query("begin");

    // Create a show record
    const showIns = await client.query(
      `insert into shows default values returning id, created_at`
    );
    const showId = showIns.rows[0].id;
    const createdAt = showIns.rows[0].created_at;

    // Resolve parameter ids by key
    const keys = [
      "name",
      "email",
      "phone",
      "date",
      "location",
      "service",
      "pkg",
      "audience",
      "notes",
    ];

    const defs = await client.query(
      `select id, key from show_parameter_definitions where parent_id is null and key = any($1::text[])`,
      [keys]
    );

    const idByKey = new Map(defs.rows.map((r) => [r.key, r.id]));

    // Ensure schema seed ran
    for (const k of keys) {
      if (!idByKey.has(k)) {
        await client.query("rollback");
        return res.status(500).json({ error: "schema_not_seeded", missing: k });
      }
    }

    // Insert parameter values
    const values = [
      ["name", name],
      ["email", email],
      ["phone", phone], // allow empty string
      ["date", date],
      ["location", location],
      ["service", service],
      ["pkg", pkg],
      ["audience", audience],
      ["notes", notes],
    ];

    // Insert only non-empty optional fields; keep required fields always inserted
    const requiredKeys = new Set(["name", "email", "date", "location", "service", "pkg"]);
    const rowsToInsert = values.filter(([k, v]) => requiredKeys.has(k) || (v && v.length));

    const params = [];
    const placeholders = [];
    let i = 1;

    for (const [k, v] of rowsToInsert) {
      params.push(showId, idByKey.get(k), String(v));
      placeholders.push(`($${i++}, $${i++}, $${i++})`);
    }

    await client.query(
      `insert into show_parameter_values (show_id, parameter_id, value)
       values ${placeholders.join(", ")}`,
      params
    );

    await client.query("commit");

    let quoteMessage = null;
    if (MASTER_USER_ID) {
      const spamAssessment = assessGarbageSpam({
        fromEmail: email,
        fromName: name,
        subject: quoteSummarySubject,
        body: quoteSummaryBody,
      });

      try {
        quoteMessage = await createMessageFromEmail(
          email,
          name,
          MASTER_USER_ID,
          quoteSummarySubject,
          quoteSummaryBody,
          {
            isFiltered: spamAssessment.blocked,
            filterReasons: spamAssessment.reasons,
          }
        );

        sendAdminNotification({
          subject: `New quote request from ${name}`,
          heading: "New quote request received",
          lines: [
            `From: ${name} <${email}>`,
            `Date: ${date}`,
            `Location: ${location}`,
            `Service: ${service}`,
            `Package: ${pkg}`,
            `Filtered: ${spamAssessment.blocked ? "Yes" : "No"}`,
          ],
          messageId: quoteMessage.id,
          showFiltered: spamAssessment.blocked,
        }).catch((error) => {
          logRequestError(req, error, "Sending quote notification failed");
        });
      } catch (messageError) {
        logRequestError(req, messageError, "Creating quote summary message failed");
      }
    }

    return res.status(201).json({
      ok: true,
      show_id: showId,
      created_at: createdAt,
      message_id: quoteMessage?.id ?? null,
    });
  } catch (err) {
    try {
      await client.query("rollback");
    } catch {}
    logRequestError(req, err, "Quote request creation failed");
    return res.status(500).json({ error: "server_error" });
  } finally {
    client.release();
  }
}

export async function listShows(req, res) {
  const view = cleanText(req.query.view) || "upcoming";
  const allowedViews = new Set(["quotes", "upcoming", "past", "cancelled"]);

  if (!allowedViews.has(view)) {
    return res.status(400).json({ error: "invalid_view" });
  }

  const whereByView = {
    quotes: `s.status = 'QUOTE'`,
    upcoming: `s.status = 'CONFIRMED'
      and coalesce(params.event_date, s.starts_at::date) >= current_date`,
    past: `s.status = 'CONFIRMED'
      and coalesce(params.event_date, s.starts_at::date) < current_date`,
    cancelled: `s.status = 'CANCELLED'`,
  };

  const orderByView = {
    quotes: `s.created_at desc`,
    upcoming: `coalesce(params.event_date, s.starts_at::date) asc nulls last, s.created_at desc`,
    past: `coalesce(params.event_date, s.starts_at::date) desc nulls last, s.created_at desc`,
    cancelled: `s.updated_at desc, s.created_at desc`,
  };

  try {
    const result = await pool.query(
      `
        with params as (
          select
            spv.show_id,
            max(spv.value) filter (where spd.key = 'name') as contact_name,
            max(spv.value) filter (where spd.key = 'email') as contact_email,
            max(spv.value) filter (where spd.key = 'phone') as contact_phone,
            max(spv.value) filter (where spd.key = 'location') as location,
            max(spv.value) filter (where spd.key = 'notes') as notes,
            max(
              case
                when spd.key = 'date' and spv.value ~ '^\\d{4}-\\d{2}-\\d{2}$'
                  then spv.value::date
                else null
              end
            ) as event_date
          from show_parameter_values spv
          join show_parameter_definitions spd on spd.id = spv.parameter_id
          group by spv.show_id
        )
        select
          s.id,
          s.title,
          s.status,
          s.starts_at,
          s.ends_at,
          s.location_text,
          s.created_at,
          s.updated_at,
          v.name as venue_name,
          params.contact_name,
          params.contact_email,
          params.contact_phone,
          params.location,
          params.notes,
          params.event_date
        from shows s
        left join venues v on v.id = s.venue_id
        left join params on params.show_id = s.id
        where ${whereByView[view]}
        order by ${orderByView[view]}
      `
    );

    return res.json({ shows: result.rows });
  } catch (err) {
    logRequestError(req, err, "Listing shows failed");
    return res.status(500).json({ error: "server_error" });
  }
}

async function selectShowById(showId) {
  const [showResult, parametersResult] = await Promise.all([
    pool.query(
      `
        with params as (
          select
            spv.show_id,
            max(spv.value) filter (where spd.key = 'name') as contact_name,
            max(spv.value) filter (where spd.key = 'email') as contact_email,
            max(spv.value) filter (where spd.key = 'phone') as contact_phone,
            max(spv.value) filter (where spd.key = 'location') as location,
            max(spv.value) filter (where spd.key = 'notes') as notes,
            max(
              case
                when spd.key = 'date' and spv.value ~ '^\\d{4}-\\d{2}-\\d{2}$'
                  then spv.value::date
                else null
              end
            ) as event_date
          from show_parameter_values spv
          join show_parameter_definitions spd on spd.id = spv.parameter_id
          group by spv.show_id
        )
        select
          s.id,
          s.title,
          s.status,
          s.starts_at,
          s.ends_at,
          s.location_text,
          s.created_at,
          s.updated_at,
          v.name as venue_name,
          params.contact_name,
          params.contact_email,
          params.contact_phone,
          params.location,
          params.notes,
          params.event_date
        from shows s
        left join venues v on v.id = s.venue_id
        left join params on params.show_id = s.id
        where s.id = $1
      `,
      [showId]
    ),
    pool.query(
      `
        select
          spd.id,
          spd.key,
          spd.label,
          spd.description,
          spd.data_type,
          spd.is_required,
          spd.sort_order,
          coalesce(spv.value, '') as value,
          coalesce(
            json_agg(
              json_build_object(
                'id', options.id,
                'key', options.key,
                'label', options.label,
                'sort_order', options.sort_order
              )
              order by options.sort_order, options.label
            ) filter (where options.id is not null),
            '[]'::json
          ) as options
        from show_parameter_definitions spd
        left join show_parameter_values spv
          on spv.parameter_id = spd.id
          and spv.show_id = $1
        left join show_parameter_definitions options
          on options.parent_id = spd.id
        where spd.parent_id is null
        group by spd.id, spv.value
        order by spd.sort_order, spd.label
      `,
      [showId]
    ),
  ]);

  const show = showResult.rows[0] ?? null;
  if (!show) return null;

  return {
    ...show,
    parameters: parametersResult.rows,
  };
}

export async function getShow(req, res) {
  try {
    const show = await selectShowById(req.params.id);
    if (!show) return res.status(404).json({ error: "not_found" });
    return res.json({ show });
  } catch (err) {
    logRequestError(req, err, "Fetching show failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function updateShow(req, res) {
  const showId = req.params.id;
  const body = req.body ?? {};
  const title = cleanText(body.title) || null;
  const status = cleanText(body.status);
  const startsAt = cleanText(body.starts_at) || null;
  const endsAt = cleanText(body.ends_at) || null;
  const locationText = cleanText(body.location_text) || null;

  if (!allowedShowStatus.has(status)) {
    return res.status(400).json({ error: "invalid_status" });
  }

  const parameterValues =
    body.parameters && typeof body.parameters === "object" && !Array.isArray(body.parameters)
      ? body.parameters
      : {};

  const client = await pool.connect();
  try {
    await client.query("begin");

    const updateResult = await client.query(
      `
        update shows
        set
          title = $2,
          status = $3,
          starts_at = $4::timestamptz,
          ends_at = $5::timestamptz,
          location_text = $6,
          updated_at = now()
        where id = $1
        returning id
      `,
      [showId, title, status, startsAt, endsAt, locationText]
    );

    if (updateResult.rowCount === 0) {
      await client.query("rollback");
      return res.status(404).json({ error: "not_found" });
    }

    const defs = await client.query(
      `select id, key from show_parameter_definitions where parent_id is null`
    );

    for (const definition of defs.rows) {
      const value = cleanText(parameterValues[definition.key]);
      if (value) {
        await client.query(
          `
            insert into show_parameter_values (show_id, parameter_id, value)
            values ($1, $2, $3)
            on conflict (show_id, parameter_id)
            do update set value = excluded.value
          `,
          [showId, definition.id, value]
        );
      } else {
        await client.query(
          `delete from show_parameter_values where show_id = $1 and parameter_id = $2`,
          [showId, definition.id]
        );
      }
    }

    await client.query("commit");

    const show = await selectShowById(showId);
    return res.json({ show });
  } catch (err) {
    try {
      await client.query("rollback");
    } catch {}
    logRequestError(req, err, "Updating show failed");
    return res.status(500).json({ error: "server_error" });
  } finally {
    client.release();
  }
}
