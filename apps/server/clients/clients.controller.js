import { pool } from "../db/pool.js";
import { logRequestError } from "../utils/logging.js";
import {
  cleanText,
  getOrCreateClientUser,
  normalizeClientInput,
} from "../quote/quotes.controller.js";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function listClients(req, res) {
  try {
    const result = await pool.query(
      `
        select
          id,
          email,
          first_name,
          last_name,
          phone,
          is_created,
          created_at
        from users
        order by lower(coalesce(first_name || ' ' || last_name, email)), lower(email)
      `
    );

    return res.json({ clients: result.rows });
  } catch (err) {
    logRequestError(req, err, "Listing clients failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function createClient(req, res) {
  const normalized = normalizeClientInput(req.body ?? {});
  if (normalized.error) return res.status(400).json({ error: normalized.error });

  const input = normalized.client;
  const client = await pool.connect();

  try {
    await client.query("begin");
    const clientUserId = await getOrCreateClientUser(client, input);
    const result = await client.query(
      `
        update users
        set
          email = coalesce($4, email),
          first_name = coalesce($2, first_name),
          last_name = coalesce($3, last_name),
          phone = case when $6 then $5 else phone end
        where id = $1
        returning id, email, first_name, last_name, phone, is_created, created_at
      `,
      [clientUserId, input.firstName, input.lastName, input.email, input.phone, input.hasPhone]
    );

    await client.query("commit");
    return res.status(201).json({ client: result.rows[0] });
  } catch (err) {
    try {
      await client.query("rollback");
    } catch {}
    logRequestError(req, err, "Creating client failed");
    return res.status(500).json({ error: "server_error" });
  } finally {
    client.release();
  }
}

export async function updateClient(req, res) {
  const id = cleanText(req.params.id);
  if (!uuidPattern.test(id)) return res.status(400).json({ error: "invalid_client_id" });

  const normalized = normalizeClientInput(req.body ?? {});
  if (normalized.error) return res.status(400).json({ error: normalized.error });

  const input = normalized.client;

  try {
    const existing = await pool.query(
      `select id from users where id = $1`,
      [id]
    );
    if (existing.rowCount === 0) return res.status(404).json({ error: "not_found" });

    const result = await pool.query(
      `
        update users
        set
          email = $2,
          first_name = $3,
          last_name = $4,
          phone = case when $6 then $5 else phone end
        where id = $1
        returning id, email, first_name, last_name, phone, is_created, created_at
      `,
      [id, input.email, input.firstName, input.lastName, input.phone, input.hasPhone]
    );

    return res.json({ client: result.rows[0] });
  } catch (err) {
    if (err.code === "23505") {
      return res.status(409).json({ error: "email_exists" });
    }
    logRequestError(req, err, "Updating client failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function deleteClient(req, res) {
  const id = cleanText(req.params.id);
  if (!uuidPattern.test(id)) return res.status(400).json({ error: "invalid_client_id" });
  if (id === req.session?.user?.id) return res.status(400).json({ error: "cannot_delete_current_user" });

  try {
    const existing = await pool.query(
      `select is_created from users where id = $1`,
      [id]
    );
    const user = existing.rows[0];
    if (!user) return res.status(404).json({ error: "not_found" });
    if (user.is_created) return res.status(400).json({ error: "cannot_delete_registered_user" });

    await pool.query(`delete from users where id = $1`, [id]);
    return res.json({ ok: true });
  } catch (err) {
    logRequestError(req, err, "Deleting client failed");
    return res.status(500).json({ error: "server_error" });
  }
}
