import { messageIds } from './emailConversations.js';
import { pool } from "../db/pool.js";
import { emailSender } from '../email/sender.js';

/**
 * Create a message between two users.
 *
 * @param {string|null} from_user_id - UUID of sender (nullable)
 * @param {string|null} to_user_id   - UUID of recipient (required unless using to_email)
 * @param {string|null} subject      - Message subject
 * @param {string} body              - Message body (required)
 *
 * @param {{ isFiltered?: boolean, filterReasons?: string[] }} [options]
 *
 * @returns {Promise<{id:string, created_at:string}>}
 */
export async function createMessage(from_user_id, to_user_id, subject, body, options = {}) {
  if (!body || typeof body !== "string") {
    throw new Error("Message body is required.");
  }

  if (!to_user_id) {
    throw new Error("to_user_id is required.");
  }

  const { isFiltered = false, filterReasons = [], emailMessageId = null } = options;

  const { rows } = await (options.db || pool).query(
    `insert into messages (from_user_id, to_user_id, subject, body, is_filtered, filter_reasons, email_message_id, email_in_reply_to, email_references, email_provider, email_thread_id, email_sent_at, email_reply_to, email_to_header, email_cc_header, email_raw, email_from_header, delivery_channel, reply_to_message_id)
     values ($1, $2, $3, $4, $5, $6::text[], $7, $8, $9::text[], $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
     returning id, created_at`,
    [
      from_user_id || null,
      to_user_id,
      subject || null,
      body,
      isFiltered,
      filterReasons,
      messageIds(emailMessageId)[0] || null,
      messageIds(options.inReplyTo)[0] || null,
      messageIds(options.references),
      options.provider || null,
      options.threadId || null,
      options.sentAt || null,
      options.replyTo || null,
      options.toHeader || null,
      options.ccHeader || null,
      options.rawEmail || null,
      options.fromHeader || null,
      options.deliveryChannel || 'email',
      options.parentId || null,
    ]
  );

  return rows[0];
}
async function getOrCreateUserByEmailAndName(email, name, db = pool) {
  const cleanEmail = email.trim().toLowerCase();

  // Try to find existing user
  const { rows } = await db.query(
    `select id, first_name, last_name, is_created
     from users
     where email = $1`,
    [cleanEmail]
  );

  if (rows.length > 0) {
    // User exists — return it without overwriting names
    return rows[0].id;
  }

  // --- Parse name into first + last ---
  let first_name = null;
  let last_name = null;

  if (name && name.trim().length > 0) {
    const parts = name.trim().split(/\s+/);
    first_name = parts[0];
    if (parts.length > 1) {
      last_name = parts.slice(1).join(" "); // supports multi-word last names
    }
  }

  // Create placeholder user
  const { rows: inserted } = await db.query(
    `insert into users (email, first_name, last_name, is_created, created_at)
     values ($1, $2, $3, false, null)
     on conflict(email) do update set email=excluded.email
     returning id`,
    [cleanEmail, first_name, last_name]
  );

  return inserted[0].id;
}
export async function createMessageFromEmail(from_email, name, to_user_id, subject, body, options = {}) {
  if (!from_email) throw new Error("from_email is required");
  if (!to_user_id) throw new Error("to_user_id is required");
  if (!body) throw new Error("body is required");

  // Convert email → user_id (create placeholder if needed, with name)
  const from_user_id = await getOrCreateUserByEmailAndName(from_email, name, options.db || pool);

  // Insert the message
  return await createMessage(from_user_id, to_user_id, subject, body, { ...options, fromHeader: options.fromHeader || from_email });
}
export async function createMessageToEmail(from_user_id, to_email, name, subject, body, options = {}) {
  if (!from_user_id) throw new Error("from_user_id is required");
  if (!to_email) throw new Error("to_email is required");
  if (!body) throw new Error("body is required");

  // Convert email → placeholder user (with name)
  const to_user_id = await getOrCreateUserByEmailAndName(to_email, name, options.db || pool);

  // Insert the message
  return await createMessage(from_user_id, to_user_id, subject, body, { ...options, fromHeader: options.fromHeader || emailSender().address });
}
