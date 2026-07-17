import { pool } from "../db/pool.js";
import { cleanText } from "../quote/quotes.controller.js";
import { logRequestError } from "../utils/logging.js";

const allowedDataTypes = new Set(["text", "date", "int", "bool", "json", "select", "multi_select"]);
const integerPattern = /^\d+$/;

function boolValue(value, fallback = true) {
  return typeof value === "boolean" ? value : fallback;
}

function normalizeSortOrder(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.trunc(number) : 0;
}

function normalizeKey(value) {
  return cleanText(value).toLowerCase().replace(/[^a-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "");
}

function normalizeOptionKey(value) {
  return cleanText(value).toLowerCase().replace(/[^a-z0-9_:-]+/g, "_").replace(/^_+|_+$/g, "");
}

function normalizeParameterPayload(body = {}) {
  const key = normalizeKey(body.key);
  const label = cleanText(body.label);
  const dataType = cleanText(body.data_type);

  if (!key) return { error: "key_required" };
  if (!label) return { error: "label_required" };
  if (!allowedDataTypes.has(dataType)) return { error: "invalid_data_type" };

  return {
    parameter: {
      key,
      label,
      description: cleanText(body.description) || null,
      dataType,
      isRequired: boolValue(body.is_required, false),
      isActive: boolValue(body.is_active, true),
      sortOrder: normalizeSortOrder(body.sort_order),
    },
  };
}

function normalizeOptionPayload(body = {}, parentKey = "") {
  const rawKey = normalizeOptionKey(body.key);
  const key = rawKey.includes(":") ? rawKey : `${parentKey}:${rawKey}`;
  const label = cleanText(body.label);

  if (!rawKey) return { error: "key_required" };
  if (!label) return { error: "label_required" };

  return {
    option: {
      key,
      label,
      isActive: boolValue(body.is_active, true),
      sortOrder: normalizeSortOrder(body.sort_order),
    },
  };
}

async function selectParameters(client = pool) {
  const result = await client.query(`
    with parameter_usage as (
      select parameter_id, count(*)::int as usage_count
      from show_parameter_values
      group by parameter_id
    ),
    option_usage as (
      select
        selected_option.id as parameter_id,
        count(spv.id)::int as usage_count
      from show_parameter_values spv
      join show_parameter_definitions parent on parent.id = spv.parameter_id
      join show_parameter_definitions selected_option
        on selected_option.parent_id = parent.id
        and selected_option.key = spv.value
      group by selected_option.id
    )
    select
      spd.id,
      spd.key,
      spd.label,
      spd.description,
      spd.data_type,
      spd.is_active,
      spd.is_required,
      spd.sort_order,
      coalesce(pu.usage_count, 0) as usage_count,
      coalesce(
        json_agg(
          json_build_object(
            'id', options.id,
            'key', options.key,
            'label', options.label,
            'is_active', options.is_active,
            'sort_order', options.sort_order,
            'usage_count', coalesce(ou.usage_count, 0)
          )
          order by options.sort_order, options.label
        ) filter (where options.id is not null),
        '[]'::json
      ) as options
    from show_parameter_definitions spd
    left join parameter_usage pu on pu.parameter_id = spd.id
    left join show_parameter_definitions options on options.parent_id = spd.id
    left join option_usage ou on ou.parameter_id = options.id
    where spd.parent_id is null
    group by spd.id, pu.usage_count
    order by spd.sort_order, spd.label
  `);

  return result.rows;
}

export async function listShowParameters(req, res) {
  try {
    const parameters = await selectParameters();
    return res.json({ parameters });
  } catch (err) {
    logRequestError(req, err, "Listing show parameters failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function createShowParameter(req, res) {
  const normalized = normalizeParameterPayload(req.body ?? {});
  if (normalized.error) return res.status(400).json({ error: normalized.error });

  const parameter = normalized.parameter;

  try {
    const result = await pool.query(
      `
        insert into show_parameter_definitions
          (key, label, description, data_type, is_active, is_required, sort_order)
        values ($1, $2, $3, $4, $5, $6, $7)
        returning id
      `,
      [
        parameter.key,
        parameter.label,
        parameter.description,
        parameter.dataType,
        parameter.isActive,
        parameter.isRequired,
        parameter.sortOrder,
      ]
    );

    const parameters = await selectParameters();
    return res.status(201).json({
      parameter: parameters.find((item) => String(item.id) === String(result.rows[0].id)),
    });
  } catch (err) {
    if (err?.code === "23505") return res.status(409).json({ error: "key_in_use" });
    logRequestError(req, err, "Creating show parameter failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function updateShowParameter(req, res) {
  const id = cleanText(req.params.id);
  if (!integerPattern.test(id)) return res.status(400).json({ error: "invalid_parameter_id" });

  const normalized = normalizeParameterPayload(req.body ?? {});
  if (normalized.error) return res.status(400).json({ error: normalized.error });

  const parameter = normalized.parameter;

  try {
    const result = await pool.query(
      `
        update show_parameter_definitions
        set
          key = $2,
          label = $3,
          description = $4,
          data_type = $5,
          is_active = $6,
          is_required = $7,
          sort_order = $8
        where id = $1
          and parent_id is null
        returning id
      `,
      [
        id,
        parameter.key,
        parameter.label,
        parameter.description,
        parameter.dataType,
        parameter.isActive,
        parameter.isRequired,
        parameter.sortOrder,
      ]
    );

    if (result.rowCount === 0) return res.status(404).json({ error: "not_found" });

    const parameters = await selectParameters();
    return res.json({
      parameter: parameters.find((item) => String(item.id) === id),
    });
  } catch (err) {
    if (err?.code === "23505") return res.status(409).json({ error: "key_in_use" });
    logRequestError(req, err, "Updating show parameter failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function deleteShowParameter(req, res) {
  const id = cleanText(req.params.id);
  if (!integerPattern.test(id)) return res.status(400).json({ error: "invalid_parameter_id" });

  try {
    const usage = await pool.query(
      `select count(*)::int as usage_count from show_parameter_values where parameter_id = $1`,
      [id]
    );

    if ((usage.rows[0]?.usage_count ?? 0) > 0) {
      const result = await pool.query(
        `update show_parameter_definitions set is_active = false where id = $1 and parent_id is null`,
        [id]
      );
      if (result.rowCount === 0) return res.status(404).json({ error: "not_found" });
      return res.json({ ok: true, hidden: true });
    }

    const result = await pool.query(
      `delete from show_parameter_definitions where id = $1 and parent_id is null`,
      [id]
    );
    if (result.rowCount === 0) return res.status(404).json({ error: "not_found" });
    return res.json({ ok: true, deleted: true });
  } catch (err) {
    logRequestError(req, err, "Deleting show parameter failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function reorderShowParameters(req, res) {
  const items = Array.isArray(req.body?.items) ? req.body.items : [];
  if (items.length === 0) return res.status(400).json({ error: "items_required" });

  const client = await pool.connect();

  try {
    await client.query("begin");

    for (const item of items) {
      const id = cleanText(item?.id);
      if (!integerPattern.test(id)) {
        await client.query("rollback");
        return res.status(400).json({ error: "invalid_parameter_id" });
      }

      await client.query(
        `
          update show_parameter_definitions
          set sort_order = $2
          where id = $1
            and parent_id is null
        `,
        [id, normalizeSortOrder(item.sort_order)]
      );
    }

    const parameters = await selectParameters(client);
    await client.query("commit");

    return res.json({ parameters });
  } catch (err) {
    try {
      await client.query("rollback");
    } catch {}
    logRequestError(req, err, "Reordering show parameters failed");
    return res.status(500).json({ error: "server_error" });
  } finally {
    client.release();
  }
}

export async function createShowParameterOption(req, res) {
  const parameterId = cleanText(req.params.id);
  if (!integerPattern.test(parameterId)) return res.status(400).json({ error: "invalid_parameter_id" });

  const parent = await pool.query(
    `select id, key, data_type from show_parameter_definitions where id = $1 and parent_id is null`,
    [parameterId]
  );
  if (parent.rowCount === 0) return res.status(404).json({ error: "not_found" });
  if (!["select", "multi_select"].includes(parent.rows[0].data_type)) {
    return res.status(400).json({ error: "options_not_supported" });
  }

  const normalized = normalizeOptionPayload(req.body ?? {}, parent.rows[0].key);
  if (normalized.error) return res.status(400).json({ error: normalized.error });

  const option = normalized.option;

  try {
    await pool.query(
      `
        insert into show_parameter_definitions
          (parent_id, key, label, data_type, is_active, is_required, sort_order)
        values ($1, $2, $3, null, $4, false, $5)
      `,
      [parameterId, option.key, option.label, option.isActive, option.sortOrder]
    );

    const parameters = await selectParameters();
    return res.status(201).json({
      parameter: parameters.find((item) => String(item.id) === parameterId),
    });
  } catch (err) {
    if (err?.code === "23505") return res.status(409).json({ error: "key_in_use" });
    logRequestError(req, err, "Creating show parameter option failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function updateShowParameterOption(req, res) {
  const parameterId = cleanText(req.params.id);
  const optionId = cleanText(req.params.optionId);
  if (!integerPattern.test(parameterId) || !integerPattern.test(optionId)) {
    return res.status(400).json({ error: "invalid_option_id" });
  }

  const parent = await pool.query(
    `select id, key from show_parameter_definitions where id = $1 and parent_id is null`,
    [parameterId]
  );
  if (parent.rowCount === 0) return res.status(404).json({ error: "not_found" });

  const normalized = normalizeOptionPayload(req.body ?? {}, parent.rows[0].key);
  if (normalized.error) return res.status(400).json({ error: normalized.error });

  const option = normalized.option;

  const client = await pool.connect();

  try {
    await client.query("begin");

    const existing = await client.query(
      `select key from show_parameter_definitions where id = $1 and parent_id = $2`,
      [optionId, parameterId]
    );
    if (existing.rowCount === 0) {
      await client.query("rollback");
      return res.status(404).json({ error: "not_found" });
    }

    const result = await client.query(
      `
        update show_parameter_definitions
        set
          key = $3,
          label = $4,
          is_active = $5,
          sort_order = $6
        where id = $2
          and parent_id = $1
        returning id
      `,
      [parameterId, optionId, option.key, option.label, option.isActive, option.sortOrder]
    );

    if (result.rowCount === 0) {
      await client.query("rollback");
      return res.status(404).json({ error: "not_found" });
    }

    if (existing.rows[0].key !== option.key) {
      await client.query(
        `
          update show_parameter_values
          set value = array_to_string(
            array(
              select case when item = $2 then $3 else item end
              from unnest(string_to_array(value, ',')) as item
            ),
            ','
          )
          where parameter_id = $1
            and $2 = any(string_to_array(value, ','))
        `,
        [parameterId, existing.rows[0].key, option.key]
      );
    }

    const parameters = await selectParameters(client);
    await client.query("commit");
    return res.json({
      parameter: parameters.find((item) => String(item.id) === parameterId),
    });
  } catch (err) {
    try {
      await client.query("rollback");
    } catch {}
    if (err?.code === "23505") return res.status(409).json({ error: "key_in_use" });
    logRequestError(req, err, "Updating show parameter option failed");
    return res.status(500).json({ error: "server_error" });
  } finally {
    client.release();
  }
}

export async function deleteShowParameterOption(req, res) {
  const parameterId = cleanText(req.params.id);
  const optionId = cleanText(req.params.optionId);
  if (!integerPattern.test(parameterId) || !integerPattern.test(optionId)) {
    return res.status(400).json({ error: "invalid_option_id" });
  }

  try {
    const option = await pool.query(
      `select key from show_parameter_definitions where id = $1 and parent_id = $2`,
      [optionId, parameterId]
    );
    if (option.rowCount === 0) return res.status(404).json({ error: "not_found" });

    const usage = await pool.query(
      `
        select count(*)::int as usage_count
        from show_parameter_values
        where parameter_id = $1
          and value = $2
      `,
      [parameterId, option.rows[0].key]
    );

    if ((usage.rows[0]?.usage_count ?? 0) > 0) {
      await pool.query(`update show_parameter_definitions set is_active = false where id = $1`, [optionId]);
      return res.json({ ok: true, hidden: true });
    }

    await pool.query(`delete from show_parameter_definitions where id = $1`, [optionId]);
    return res.json({ ok: true, deleted: true });
  } catch (err) {
    logRequestError(req, err, "Deleting show parameter option failed");
    return res.status(500).json({ error: "server_error" });
  }
}
