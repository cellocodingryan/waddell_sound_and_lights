import { defaultSender, mailTransport } from "./mailtrapClient.js";

function normalizeRecipients(to) {
  if (Array.isArray(to)) {
    return to;
  }

  if (typeof to === "string" && to.trim().length > 0) {
    return [to.trim()];
  }

  throw new Error("A recipient email address is required.");
}

export async function sendEmail({
  to,
  bcc,
  subject,
  text,
  html,
  attachments,
  category,
  from = defaultSender,
  messageId,
  inReplyTo,
  references,
}) {
  if (!subject || typeof subject !== "string") {
    throw new Error("Email subject is required.");
  }

  if (!text && !html) {
    throw new Error("Email text or html content is required.");
  }

  return mailTransport.sendMail({
    from,
    to: normalizeRecipients(to),
    bcc: bcc ? normalizeRecipients(bcc) : undefined,
    subject,
    text,
    html,
    attachments,
    category,
    messageId,
    inReplyTo,
    references,
  });
}
