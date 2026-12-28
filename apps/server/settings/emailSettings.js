import { pool } from '../db/pool.js';

export const MAX_EMAIL_SIGNATURE_LENGTH = 4000;

export async function getEmailSignature(userId, db = pool) {
  return (await db.query('select email_signature from users where id=$1', [userId])).rows[0]?.email_signature || '';
}

export function withEmailSignature(body, signature = '') {
  const footer = signature.trim();
  return !footer || body.trimEnd().endsWith(footer) ? body : `${body}\n\n-- \n${footer}`;
}
