import { pool } from '../db/pool.js';
import { isBusinessAdmin } from '../auth/requireBusinessAdmin.js';
import { emailSender } from '../email/sender.js';
import { getEmailSignature, MAX_EMAIL_SIGNATURE_LENGTH } from './emailSettings.js';
import { logRequestError } from '../utils/logging.js';
import { withMailboxLock } from '../contact/emailConversations.js';

function settings(user, signature) {
  const enabled = isBusinessAdmin(user);
  return { email_signature: signature, email_enabled: enabled, sender: enabled ? emailSender() : null };
}

export async function getEmailSettings(req, res) {
  try {
    res.set('Cache-Control', 'no-store');
    return res.json(settings(req.session.user, await getEmailSignature(req.session.user.id)));
  } catch (error) {
    logRequestError(req, error, 'Loading email settings failed');
    return res.status(500).json({ error: 'Could not load your email signature.' });
  }
}

export async function updateEmailSettings(req, res) {
  const signature = req.body?.email_signature;
  if (typeof signature !== 'string' || signature.length > MAX_EMAIL_SIGNATURE_LENGTH) {
    return res.status(400).json({ error: `Email signature must be text of at most ${MAX_EMAIL_SIGNATURE_LENGTH} characters.` });
  }
  try {
    const normalized = signature.replace(/\r\n?/g, '\n').trim();
    const result = await withMailboxLock(pool, req.session.user.id, client => client.query('update users set email_signature=$1 where id=$2 returning email_signature', [normalized, req.session.user.id]));
    if (!result.rows.length) return res.status(404).json({ error: 'User not found.' });
    return res.json(settings(req.session.user, result.rows[0].email_signature));
  } catch (error) {
    logRequestError(req, error, 'Saving email settings failed');
    return res.status(500).json({ error: 'Could not save your email signature.' });
  }
}
