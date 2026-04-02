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
