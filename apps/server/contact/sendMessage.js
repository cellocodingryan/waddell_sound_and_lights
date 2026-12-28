import { loadEmailConversation, replyHeaders, replySubject, singleAddress, withMailboxLock, invalidateEmailDrafts } from './emailConversations.js';
import crypto from 'node:crypto';
import { pool } from '../db/pool.js';
import { createMessage, createMessageToEmail } from './createMessage.js';
import { logRequestError } from '../utils/logging.js';
import { emailSender } from '../email/sender.js';
import { isBusinessAdmin } from '../auth/requireBusinessAdmin.js';
import { getEmailSignature, withEmailSignature } from '../settings/emailSettings.js';

const cleanString = value => typeof value === 'string' ? value.trim() : '';
function createEmailMessageId() {
  const domain = process.env.MAIL_MESSAGE_ID_DOMAIN || emailSender().address.split('@')[1] || 'waddellsoundandlights.com';
  return `<${crypto.randomUUID()}@${domain}>`;
}
async function sendThreadedEmail(options) {
  const { sendEmail } = await import('../email/sendEmail.js');
  return sendEmail(options);
}
function confirmed(result) {
  if (result?.success !== true || !result.message_ids?.length) throw new Error('unconfirmed_delivery');
}
async function persist(client, affectedIds, record) {
  await client.query('begin');
  try {
    const message = await record();
    if (affectedIds.includes(process.env.MASTER_USER_ID)) await invalidateEmailDrafts(client, process.env.MASTER_USER_ID);
    await client.query('commit');
    return message;
  } catch (error) { await client.query('rollback'); throw error; }
}
function sendFailure(req, res, error, attempted) {
  logRequestError(req, error, 'Sending message failed');
  return res.status(attempted ? 502 : 500).json({ error: 'server_error', ...(attempted ? {
    delivery_unknown: true, message: 'Email delivery is unconfirmed. Check the sent mailbox before retrying. Your text is preserved.',
  } : {}) });
}

export function createSendMessageHandler({ db = pool, send = sendThreadedEmail, record = createMessageToEmail, recordPlatform = createMessage } = {}) {
  return async function sendMessageHandler(req, res) {
    const user = req.session?.user;
    if (!user?.id) return res.status(401).json({ error: 'unauthorized' });
    const toEmail = singleAddress(cleanString(req.body?.to_email));
    const body = typeof req.body?.body === 'string' ? req.body.body : '';
    const subject = cleanString(req.body?.subject);
    if (!toEmail || !body.trim()) return res.status(400).json({ error: 'missing_required_fields' });
    const aiJobId = req.body?.ai_job_id;
    if (aiJobId !== undefined && (typeof aiJobId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(aiJobId))) return res.status(400).json({ error: 'invalid_ai_job' });
    let attempted = false;
    try {
      return await withMailboxLock(db, process.env.MASTER_USER_ID || user.id, async client => {
        if (!isBusinessAdmin(user)) {
          if (req.body?.expected_email_signature !== undefined || req.body?.expected_from_address !== undefined) {
            return res.status(403).json({ error: 'Email delivery is restricted to the business administrator.' });
          }
          const recipient = (await client.query('select id from users where lower(email)=$1 and (is_created=true or id=$2)', [toEmail, process.env.MASTER_USER_ID || null])).rows[0];
          if (!recipient) return res.status(400).json({ error: 'recipient_not_on_platform', message: 'Choose a registered platform user. Email delivery is not enabled for your account.' });
          const message = await persist(client, [user.id, recipient.id], () => recordPlatform(user.id, recipient.id, subject || null, body, { db: client, deliveryChannel: 'platform' }));
          return res.status(201).json({ ok: true, message, delivery_channel: 'platform' });
        }
        const signature = await getEmailSignature(user.id, client);
        if ((req.body?.expected_email_signature !== undefined && req.body.expected_email_signature !== signature)
          || (req.body?.expected_from_address !== undefined && req.body.expected_from_address !== emailSender().address)) {
          return res.status(409).json({ error: 'sender_changed', message: 'Your sender or signature changed. Refresh Messages and review the email before sending.' });
        }
        if (aiJobId) {
          const job = (await client.query("select id from email_ai_jobs where id=$1 and owner_id=$2 and kind='compose' and status in ('completed','failed') and archived_at is null", [aiJobId, user.id])).rows[0];
          if (!job) return res.status(409).json({ error: 'ai_draft_changed', message: 'This saved AI draft is unavailable or was already sent. Review Messages before sending.' });
        }
        const text = withEmailSignature(body, signature);
        const emailMessageId = createEmailMessageId();
        const emailSubject = subject || '(No subject)';
        attempted = true;
        confirmed(await send({ to: toEmail, subject: emailSubject, text, from: emailSender(), messageId: emailMessageId }));
        const message = await persist(client, [user.id], async () => {
          const saved = await record(user.id, toEmail, cleanString(req.body?.to_name) || null,
            emailSubject, text, { db: client, emailMessageId, fromHeader: emailSender().address });
          if (aiJobId) await client.query('update email_ai_jobs set archived_at=now() where id=$1 and owner_id=$2', [aiJobId, user.id]);
          return saved;
        });
        return res.status(201).json({ ok: true, message, delivery_channel: 'email' });
      });
    } catch (error) { return sendFailure(req, res, error, attempted); }
  };
}

export function createReplyMessageHandler({ db = pool, send = sendThreadedEmail, record = createMessageToEmail, recordPlatform = createMessage } = {}) {
  return async function replyMessageHandler(req, res) {
    const user = req.session?.user;
    if (!user?.id) return res.status(401).json({ error: 'unauthorized' });
    const parentId = cleanString(req.params?.id);
    const body = cleanString(req.body?.body);
    if (!/^[0-9a-f-]{36}$/i.test(parentId) || !body) return res.status(400).json({ error: 'missing_required_fields' });
    let attempted = false;
    try {
      return await withMailboxLock(db, process.env.MASTER_USER_ID || user.id, async client => {
        const thread = await loadEmailConversation(parentId, user.id, client)
          || await loadEmailConversation(parentId, user.id, client, { includeFiltered: true });
        if (!thread) return res.status(404).json({ error: 'message_not_found' });
        const parent = thread.messages.find(message => message.id === thread.latest_incoming_id) || thread.messages.at(-1);
        const subject = replySubject(parent, thread.messages);
        // Replies to platform messages stay on the platform, including admin replies.
        if (!isBusinessAdmin(user) || parent.delivery_channel === 'platform') {
          const recipientId = parent.from_user_id === user.id ? parent.to_user_id : parent.from_user_id;
          const message = await persist(client, [user.id, recipientId], () => recordPlatform(user.id, recipientId, subject, body,
            { db: client, deliveryChannel: 'platform', parentId: parent.id }));
          return res.status(201).json({ ok: true, message, delivery_channel: 'platform' });
        }
        const toEmail = singleAddress(parent.email_reply_to || (parent.direction === 'sent' ? parent.to_email : parent.from_email));
        if (!toEmail) return res.status(400).json({ error: 'Use a single valid Reply-To recipient.', message: 'This message needs a multi-recipient reply. Compose a new email with the intended recipient.' });
        const text = withEmailSignature(body, await getEmailSignature(user.id, client));
        const emailMessageId = createEmailMessageId();
        const headers = replyHeaders(parent);
        attempted = true;
        confirmed(await send({ to: toEmail, subject, text, from: emailSender(), messageId: emailMessageId,
          inReplyTo: headers.inReplyTo || undefined, references: headers.references.join(' ') || undefined }));
        const message = await persist(client, [user.id], () => record(user.id, toEmail, null, subject, text,
          { db: client, emailMessageId, parentId: parent.id, fromHeader: emailSender().address,
            inReplyTo: headers.inReplyTo, references: headers.references, provider: parent.email_provider, threadId: parent.email_thread_id }));
        return res.status(201).json({ ok: true, message, delivery_channel: 'email' });
      });
    } catch (error) { return sendFailure(req, res, error, attempted); }
  };
}
export const sendMessageHandler = createSendMessageHandler();
export const replyMessageHandler = createReplyMessageHandler();
