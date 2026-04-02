import { pool } from "../db/pool.js";
import { logRequestError } from "../utils/logging.js";
/**
 * Express handler: returns all messages sent TO the current user.
 *
 * @param {import("express").Request} req 
 * @param {import("express").Response} res
 */
export async function messagesInbox(req, res) {
  try {
    const user = req.session?.user;
    const includeFiltered = req.query.includeFiltered === "true";

    console.log(user);


    if (!user?.id) {
      return res.status(401).json({ error: "unauthorized" });
    }

    const sql = `
      SELECT
        m.id,
        m.subject,
        m.body,
        m.is_filtered,
        m.filter_reasons,
        m.created_at,
        u.email AS from_email,
        u.first_name as first_name,
        u.last_name as last_name
      FROM messages m
      JOIN users u ON u.id = m.from_user_id
      WHERE m.to_user_id = $1
      ${includeFiltered ? "" : "AND m.is_filtered = false"}
      ORDER BY m.created_at DESC
    `;

    const { rows } = await pool.query(sql, [user.id]);

    return res.json({ messages: rows });

  } catch (err) {
    logRequestError(req, err, "Fetching inbox messages failed");
    return res.status(500).json({ error: "server_error" });
  }
}
