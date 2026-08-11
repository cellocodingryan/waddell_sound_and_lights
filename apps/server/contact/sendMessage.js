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

function referenceHeader(messageId) {
  return cleanString(messageId) || undefined;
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

export async function replyMessageHandler(req, res) {
  try {
    const user = req.session?.user;
    const parentId = cleanString(req.params?.id);
    const body = cleanString(req.body?.body);

    if (!user?.id) return res.status(401).json({ error: "unauthorized" });
    if (!parentId || !body) return res.status(400).json({ error: "missing_required_fields" });

    const { rows } = await pool.query(
      `select
         m.id,
         m.subject,
         m.email_message_id,
         m.from_user_id,
         m.to_user_id,
         from_user.email as from_email,
         from_user.first_name as from_first_name,
         from_user.last_name as from_last_name,
         to_user.email as to_email,
         to_user.first_name as to_first_name,
         to_user.last_name as to_last_name
       from messages m
       join users from_user on from_user.id = m.from_user_id
       join users to_user on to_user.id = m.to_user_id
       where m.id = $1
         and (m.from_user_id = $2 or m.to_user_id = $2)`,
      [parentId, user.id]
    );

    const parent = rows[0];
    if (!parent) return res.status(404).json({ error: "message_not_found" });

    const replyingToSentMessage = parent.from_user_id === user.id;
    const toEmail = replyingToSentMessage ? parent.to_email : parent.from_email;
    const toName = replyingToSentMessage
      ? [parent.to_first_name, parent.to_last_name].filter(Boolean).join(" ")
      : [parent.from_first_name, parent.from_last_name].filter(Boolean).join(" ");
    const subject = replySubject(parent.subject);
    const emailMessageId = createEmailMessageId();
    const parentEmailMessageId = referenceHeader(parent.email_message_id);

    await sendThreadedEmail({
      to: toEmail,
      subject,
      text: body,
      messageId: emailMessageId,
      inReplyTo: parentEmailMessageId,
      references: parentEmailMessageId,
    });

    const message = await createMessageToEmail(
      user.id,
      toEmail,
      toName || null,
      subject,
      body,
      { emailMessageId }
    );

    return res.status(201).json({ ok: true, message });
  } catch (error) {
    logRequestError(req, error, "Replying to message failed");
    return res.status(500).json({ error: "server_error" });
  }
}
