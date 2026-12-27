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
        from_user.email AS from_email,
        from_user.first_name as first_name,
        from_user.last_name as last_name,
        to_user.email AS to_email,
        case when m.from_user_id = $1 then 'sent' else 'received' end as direction
      FROM messages m
      JOIN users from_user ON from_user.id = m.from_user_id
      JOIN users to_user ON to_user.id = m.to_user_id
      WHERE (m.to_user_id = $1 OR m.from_user_id = $1)
      ${includeFiltered ? "" : "AND (m.from_user_id = $1 OR m.is_filtered = false)"}
      ORDER BY m.created_at DESC
    `;

    const { rows } = await pool.query(sql, [user.id]);

    if (user.id === process.env.MASTER_USER_ID && process.env.REPLY_DRAFTS_ENABLED !== "false") {
      void import("../reply-drafts/runtime.js").then(({ scheduleDraft }) => {
        for (const message of rows.filter(item => item.direction === "received" && !item.is_filtered)) scheduleDraft("email", message.id);
      }).catch(() => {});
    }
    return res.json({ messages: rows });

  } catch (err) {
    logRequestError(req, err, "Fetching inbox messages failed");
    return res.status(500).json({ error: "server_error" });
  }
}
