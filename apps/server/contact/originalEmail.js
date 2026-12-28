import { pool } from '../db/pool.js';
import { logRequestError } from '../utils/logging.js';
export async function originalEmail(req, res) {
  if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) return res.status(400).json({ error: 'invalid_message_id' });
  try {
    const row = (await pool.query(`select email_raw from messages where id=$1
      and (from_user_id=$2 or to_user_id=$2)`, [req.params.id, req.session.user.id])).rows[0];
    if (!row?.email_raw) return res.status(404).json({ error: 'original_email_unavailable' });
    res.set('Cache-Control', 'no-store');
    res.set('Content-Type', 'message/rfc822');
    res.set('Content-Disposition', 'attachment; filename="original-email.eml"');
    res.set('X-Content-Type-Options', 'nosniff');
    return res.send(row.email_raw);
  } catch (error) { logRequestError(req, error, 'Downloading original email failed'); return res.status(500).json({ error: 'server_error' }); }
}
