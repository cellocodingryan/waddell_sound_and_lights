import { decodeEmailMime } from './emailMime.js';
import { pool } from '../db/pool.js';
import { createMessageFromEmail, createMessageToEmail } from './createMessage.js';
import { invalidateEmailDrafts, messageIds, singleAddress, withMailboxLock } from './emailConversations.js';
import { logRequestError } from '../utils/logging.js';
import { assessGarbageSpam } from './spamFilter.js';
import { emailSender } from '../email/sender.js';

function cleanHeader(value) { return typeof value === 'string' ? value.replace(/\r?\n[ \t]*/g, ' ').trim().slice(0, 4000) : null; }
export async function inboundEmail(req, res) {
  try {
    const payload = req.body || {};
    if (!payload.secret || payload.secret !== process.env.INBOUND_EMAIL_SECRET) return res.status(401).json({ error: 'unauthorized' });
    const ownerId = process.env.MASTER_USER_ID;
    const from = singleAddress(cleanHeader(payload.from_email));
    const to = singleAddress(cleanHeader(payload.to_email));
    if (!ownerId || !from || !to || typeof payload.body !== 'string' || !payload.body.trim()) return res.status(400).json({ error: 'missing_required_fields' });
    const owner = (await pool.query('select email from users where id=$1', [ownerId])).rows[0];
    const businessAddresses = [owner?.email, emailSender().address, process.env.MailTrapSendEmail].filter(Boolean).map(singleAddress).filter(Boolean);
    const sent = payload.direction === 'sent';
    if (sent && !businessAddresses.includes(from)) return res.status(400).json({ error: 'sent_message_sender_must_be_business_mailbox' });
    const spam = sent ? { blocked: false, reasons: [] } : assessGarbageSpam({ fromEmail: from, fromName: payload.from_name, subject: payload.subject, body: payload.body });
    const timestamp = payload.sent_at ? Date.parse(payload.sent_at) : NaN;
    if (payload.raw_email_base64 != null && (typeof payload.raw_email_base64 !== 'string' || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(payload.raw_email_base64))) return res.status(400).json({ error: 'invalid_original_email' });
    const metadata = {
      fromHeader: from,
      rawEmail: payload.raw_email_base64 ? Buffer.from(payload.raw_email_base64,'base64') : typeof payload.raw_email === 'string' ? Buffer.from(payload.raw_email,'utf8') : null,
      emailMessageId: messageIds(payload.message_id)[0] || null,
      inReplyTo: messageIds(payload.in_reply_to)[0] || null, references: messageIds(payload.references),
      provider: cleanHeader(payload.provider), threadId: cleanHeader(payload.thread_id),
      sentAt: Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null,
      replyTo: cleanHeader(payload.reply_to), toHeader: cleanHeader(payload.to_header), ccHeader: cleanHeader(payload.cc_header),
      isFiltered: spam.blocked, filterReasons: spam.reasons,
    };
    const decoded = await decodeEmailMime(metadata.rawEmail || payload.body);
    const body = decoded.body || payload.body;
    metadata.emailMessageId ||= messageIds(decoded.messageId)[0] || null;
    metadata.inReplyTo ||= messageIds(decoded.inReplyTo)[0] || null;
    if (!metadata.references.length) metadata.references = messageIds(decoded.references);
    metadata.sentAt ||= decoded.sentAt || null;
    metadata.replyTo ||= decoded.replyTo || null;
    metadata.toHeader ||= decoded.toHeader || to;
    metadata.ccHeader ||= decoded.ccHeader || null;
    const message = await withMailboxLock(pool, ownerId, async client => {
      await client.query('begin');
      try {
        if (metadata.emailMessageId) {
          const receipt = (await client.query('select message_id as id from inbound_email_events where owner_id=$1 and provider_id=$2', [ownerId, metadata.emailMessageId])).rows[0];
          if (receipt) { await client.query('commit'); return receipt; }
          // A sent item synced from a provider may already have been recorded here.
          const existing = (await client.query(`select id from messages where email_message_id=$1 and
            (from_user_id=$2 or to_user_id=$2) order by created_at,id limit 1`, [metadata.emailMessageId, ownerId])).rows[0];
          if (existing) {
            await client.query('insert into inbound_email_events(owner_id,provider_id,message_id) values($1,$2,$3)', [ownerId, metadata.emailMessageId, existing.id]);
            await client.query('commit'); return existing;
          }
        }
        const options = { ...metadata, db: client };
        const saved = sent
          ? await createMessageToEmail(ownerId, to, null, payload.subject || decoded.subject || null, body, options)
          : await createMessageFromEmail(from, payload.from_name || null, ownerId, payload.subject || decoded.subject || null, body, options);
        if (metadata.emailMessageId) await client.query('insert into inbound_email_events(owner_id,provider_id,message_id) values($1,$2,$3)', [ownerId, metadata.emailMessageId, saved.id]);
        await invalidateEmailDrafts(client, ownerId);
        await client.query('commit'); return saved;
      } catch (error) { await client.query('rollback'); throw error; }
    });
    if (!spam.blocked && !sent) void import('../reply-drafts/runtime.js').then(({ scheduleDraft }) => scheduleDraft('email', message.id)).catch(() => {});
    return res.status(201).json({ ok: true, message, filtered: spam.blocked });
  } catch (error) {
    logRequestError(req, error, 'Inbound email handling failed');
    return res.status(500).json({ error: 'server_error' });
  }
}
