import { loadEmailConversation, replyHeaders, singleAddress, withMailboxLock, invalidateEmailDrafts } from './emailConversations.js';
import crypto from "crypto";
import { pool } from "../db/pool.js";
import { createMessageToEmail } from "./createMessage.js";
import { logRequestError } from "../utils/logging.js";

function cleanString(value) {
  return typeof value === "string" ? value.trim() : "";
}

function messageIdDomain() {
  const fromAddress = process.env.MAIL_FROM_ADDRESS || process.env.MailTrapSendEmail || "hello@waddellsoundandlights.com";
  return process.env.MAIL_MESSAGE_ID_DOMAIN || fromAddress.split("@")[1] || "waddellsoundandlights.com";
}

async function sendThreadedEmail(options) {
  const { sendEmail } = await import("../email/sendEmail.js");
  return sendEmail(options);
}

function createEmailMessageId() {
  return `<${crypto.randomUUID()}@${messageIdDomain()}>`;
}

function replySubject(subject) {
  const cleanSubject = cleanString(subject) || "(No subject)";
  return /^re:/i.test(cleanSubject) ? cleanSubject : `Re: ${cleanSubject}`;
}

export async function sendMessageHandler(req, res) {
  try {
    const user = req.session?.user;
    const toEmail = cleanString(req.body?.to_email).toLowerCase();
    const toName = cleanString(req.body?.to_name) || null;
    const subject = cleanString(req.body?.subject);
    const body = cleanString(req.body?.body);

    if (!user?.id) return res.status(401).json({ error: "unauthorized" });
    if (!toEmail || !body) return res.status(400).json({ error: "missing_required_fields" });

    const emailMessageId = createEmailMessageId();

    await sendThreadedEmail({
      to: toEmail,
      subject: subject || "(No subject)",
      text: body,
      messageId: emailMessageId,
    });

    const message = await createMessageToEmail(
      user.id,
      toEmail,
      toName,
      subject || null,
      body,
      { emailMessageId }
    );

    return res.status(201).json({ ok: true, message });
  } catch (error) {
    logRequestError(req, error, "Sending message failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export function createReplyMessageHandler({ db = pool, send = sendThreadedEmail, record = createMessageToEmail } = {}) {
  return async function replyMessageHandler(req, res) {
    const user = req.session?.user;
    if (!user?.id) return res.status(401).json({ error: 'unauthorized' });
    const parentId = cleanString(req.params?.id);
    const body = cleanString(req.body?.body);
    if (!/^[0-9a-f-]{36}$/i.test(parentId) || !body) return res.status(400).json({ error: 'missing_required_fields' });
    let attempted = false;
    try {
      return await withMailboxLock(db, user.id, async client => {
        const thread = await loadEmailConversation(parentId, user.id, client)
          || await loadEmailConversation(parentId, user.id, client, { includeFiltered: true });
        if (!thread) return res.status(404).json({ error: 'message_not_found' });
        const parent = thread.messages.find(message => message.id === thread.latest_incoming_id) || thread.messages.at(-1);
        const toEmail = singleAddress(parent.email_reply_to || (parent.direction === 'sent' ? parent.to_email : parent.from_email));
        if (!toEmail) return res.status(400).json({ error: 'Use a single valid Reply-To recipient.', message: 'This message needs a multi-recipient reply. Compose a new email with the intended recipient.' });
        const subject = replySubject(parent.subject);
        const emailMessageId = createEmailMessageId();
        const headers = replyHeaders(parent);
        attempted = true;
        const accepted = await send({ to: toEmail, subject, text: body, messageId: emailMessageId,
          inReplyTo: headers.inReplyTo || undefined, references: headers.references.join(' ') || undefined });
        if (accepted?.success !== true || !accepted.message_ids?.length) throw new Error('unconfirmed_delivery');
        await client.query('begin');
        try {
          const message = await record(user.id, toEmail, null, subject, body, { db: client, emailMessageId,
            inReplyTo: headers.inReplyTo, references: headers.references, provider: parent.email_provider, threadId: parent.email_thread_id });
          await invalidateEmailDrafts(client, user.id);
          await client.query('commit');
          return res.status(201).json({ ok: true, message });
        } catch (error) { await client.query('rollback'); throw error; }
      });
    } catch (error) {
      logRequestError(req, error, 'Replying to message failed');
      return res.status(attempted ? 502 : 500).json({ error: 'server_error', ...(attempted ? {
        delivery_unknown: true, message: 'Email delivery is unconfirmed. Check the sent mailbox before retrying. Your text is preserved.',
      } : {}) });
    }
  };
}
export const replyMessageHandler = createReplyMessageHandler();
