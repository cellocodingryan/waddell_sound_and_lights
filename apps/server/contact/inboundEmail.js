import { pool } from '../db/pool.js';
import { emailConversationKey } from '../reply-drafts/identity.js';
import {
  createMessageFromEmail,
} from "./createMessage.js";
import { logRequestError } from "../utils/logging.js";
import { assessGarbageSpam } from "./spamFilter.js";

const MASTER_USER_ID = process.env.MASTER_USER_ID;

export async function inboundEmail(req, res) {
  try {
    const {
      secret,          // REQUIRED – must match env var
      from_email,
      from_name,
      to_email,
      subject,
      body,
      message_id,
    } = req.body ?? {};
    if (!secret || secret !== process.env.INBOUND_EMAIL_SECRET) {
      return res.status(401).json({ error: "unauthorized" });
    }

    if (!from_email || !to_email || !body) {

      return res.status(400).json({ error: "missing_required_fields" });
    }

    const spamAssessment = assessGarbageSpam({
      fromEmail: from_email,
      fromName: from_name,
      subject,
      body,
    });

    const msg = await storeInboundEmail({ from_email, from_name, subject, body, message_id, spamAssessment });
    if (!spamAssessment.blocked && MASTER_USER_ID && process.env.REPLY_DRAFTS_ENABLED !== "false") {
      void import("../reply-drafts/runtime.js").then(({ scheduleDraft }) => scheduleDraft("email", msg.id)).catch(() => {});
    }

    return res.status(201).json({
      ok: true,
      message: msg,
      filtered: spamAssessment.blocked,
    });

  } catch (e) {
    logRequestError(req, e, "Inbound email handling failed");
    return res.status(500).json({ error: "server_error" });
  }
}

// Serialize inbound persistence with approved sends for this email conversation.
// Provider message IDs deduplicate webhook retries in the same transaction.
async function storeInboundEmail({ from_email, from_name, subject, body, message_id, spamAssessment }) {
  const client = await pool.connect();
  const key = `reply-draft:email:${emailConversationKey(MASTER_USER_ID, from_email, subject)}`;
  let locked = false;
  let broken = false;
  try {
    await client.query('select pg_advisory_lock(hashtext($1))', [key]); locked = true;
    await client.query('begin');
    if (message_id) {
      const existing = await client.query('select message_id as id from inbound_email_events where owner_id=$1 and provider_id=$2', [MASTER_USER_ID, message_id]);
      if (existing.rows[0]) { await client.query('commit'); return existing.rows[0]; }
    }
    const msg = await createMessageFromEmail(from_email, from_name || null, MASTER_USER_ID, subject || null, body,
      { db: client, isFiltered: spamAssessment.blocked, filterReasons: spamAssessment.reasons, emailMessageId: message_id || null });
    if (message_id) await client.query('insert into inbound_email_events(owner_id,provider_id,message_id) values($1,$2,$3)', [MASTER_USER_ID, message_id, msg.id]);
    await client.query('commit'); return msg;
  } catch (error) {
    await client.query('rollback').catch(() => { broken = true; }); throw error;
  } finally {
    if (locked) try { await client.query('select pg_advisory_unlock(hashtext($1))', [key]); } catch { broken = true; }
    client.release(broken);
  }
}
