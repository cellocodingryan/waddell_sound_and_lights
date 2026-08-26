import { pool } from "../db/pool.js";
import { logRequestError } from "../utils/logging.js";
import { createMessageFromEmail } from "../contact/createMessage.js";
import { assessGarbageSpam } from "../contact/spamFilter.js";
import { sendAdminNotification } from "../email/adminNotifications.js";
import { recordBotSignal } from "../analytics/analytics.controller.js";
import {
  cleanText,
  getOrCreateClientUser,
  replaceShowClients,
  splitName,
} from "../quote/quotes.controller.js";

const isEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test((s || "").trim());
const MASTER_USER_ID = process.env.MASTER_USER_ID;

function optionValue(parameterKey, optionKey) {
  const prefix = `${parameterKey}:`;
  return optionKey.startsWith(prefix) ? optionKey.slice(prefix.length) : optionKey;
}

async function selectActiveQuoteParameters(client = pool) {
  const result = await client.query(`
    select
      spd.id,
      spd.key,
      spd.label,
      spd.description,
      spd.data_type,
      spd.is_required,
      spd.sort_order,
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
    left join show_parameter_definitions options
      on options.parent_id = spd.id
      and options.is_active = true
    where spd.parent_id is null
      and spd.is_active = true
    group by spd.id
    order by spd.sort_order, spd.label
  `);

  return result.rows;
}

function publicParameter(parameter) {
  return {
    id: parameter.id,
    key: parameter.key,
    label: parameter.label,
    description: parameter.description,
    data_type: parameter.data_type,
    is_required: parameter.is_required,
    sort_order: parameter.sort_order,
    options: (parameter.options ?? []).map((option) => ({
      id: option.id,
      key: option.key,
      value: optionValue(parameter.key, option.key),
      label: option.label,
      sort_order: option.sort_order,
    })),
  };
}

function normalizeParameterValues(body = {}) {
  const source = body.parameters && typeof body.parameters === "object" && !Array.isArray(body.parameters)
    ? body.parameters
    : body;

  return Object.fromEntries(
    Object.entries(source).map(([key, value]) => [key, cleanText(value)])
  );
}

function validateParameterValues(parameters, values) {
  for (const parameter of parameters) {
    const value = cleanText(values[parameter.key]);
    if (parameter.is_required && !value) {
      return { error: "missing_required_parameter", key: parameter.key };
    }

    if (!value || !["select", "multi_select"].includes(parameter.data_type)) continue;

    const allowedValues = new Set(
      (parameter.options ?? []).map((option) => optionValue(parameter.key, option.key))
    );
    const selectedValues = parameter.data_type === "multi_select"
      ? value.split(",").map((item) => item.trim()).filter(Boolean)
      : [value];

    if (selectedValues.some((selectedValue) => !allowedValues.has(selectedValue))) {
      return { error: "invalid_parameter_value", key: parameter.key };
    }
  }

  return { ok: true };
}

export async function listQuoteParameters(_req, res) {
  try {
    const parameters = await selectActiveQuoteParameters();
    return res.json({ parameters: parameters.map(publicParameter) });
  } catch (err) {
    return res.status(500).json({ error: "server_error" });
  }
}

export async function createQuoteRequest(req, res) {
  const body = req.body ?? {};
  const submittedParameters = normalizeParameterValues(body);

  const name = cleanText(submittedParameters.name);
  const email = cleanText(submittedParameters.email);
  const phone = cleanText(submittedParameters.phone);
  const date = cleanText(submittedParameters.date);
  const location = cleanText(submittedParameters.location);
  const service = cleanText(submittedParameters.service);
  const pkg = cleanText(submittedParameters.pkg);
  const company = cleanText(body.company);

  if (company) {
    try {
      await recordBotSignal(req, {
        eventName: "bot_quote_honeypot",
        path: "/request-quote",
        reason: "quote_form_honeypot",
        metadata: { field: "company" },
      });
    } catch (error) {
      logRequestError(req, error, "Recording quote honeypot analytics failed");
    }

    return res.status(204).end();
  }

  if (!name || !isEmail(email)) {
    return res.status(400).json({ error: "invalid_input" });
  }

  const client = await pool.connect();
  try {
    await client.query("begin");

    const parameterDefinitions = await selectActiveQuoteParameters(client);
    const validation = validateParameterValues(parameterDefinitions, submittedParameters);
    if (validation.error) {
      await client.query("rollback");
      return res.status(400).json(validation);
    }

    const quoteSummarySubject = `Quote request from ${name}`;
    const quoteSummaryBody = parameterDefinitions
      .map((parameter) => {
        const value = cleanText(submittedParameters[parameter.key]);
        return `${parameter.label}: ${value || "Not provided"}`;
      })
      .join("\n");

    const showIns = await client.query(
      `insert into shows default values returning id, created_at`
    );
    const showId = showIns.rows[0].id;
    const createdAt = showIns.rows[0].created_at;
    const { firstName, lastName } = splitName(name);
    const clientUserId = await getOrCreateClientUser(client, {
      email,
      firstName,
      lastName,
      phone,
    });
    await replaceShowClients(client, showId, [clientUserId]);

    const rowsToInsert = parameterDefinitions
      .map((parameter) => [parameter.id, cleanText(submittedParameters[parameter.key])])
      .filter(([, value]) => value);

    const params = [];
    const placeholders = [];
    let i = 1;

    for (const [parameterId, value] of rowsToInsert) {
      params.push(showId, parameterId, String(value));
      placeholders.push(`($${i++}, $${i++}, $${i++})`);
    }

    if (placeholders.length > 0) {
      await client.query(
        `insert into show_parameter_values (show_id, parameter_id, value)
         values ${placeholders.join(", ")}`,
        params
      );
    }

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
            ...(date ? [`Date: ${date}`] : []),
            ...(location ? [`Location: ${location}`] : []),
            ...(service ? [`Service: ${service}`] : []),
            ...(pkg ? [`Package: ${pkg}`] : []),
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
