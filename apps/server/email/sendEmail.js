import addressparser from "nodemailer/lib/addressparser/index.js";
import { mailTransport } from "./mailtrapClient.js";
import { emailSender } from "./sender.js";

function normalizeRecipients(recipients, seen) {
  const entries = Array.isArray(recipients) ? recipients : [recipients];
  return entries.flatMap((entry) => {
    const addresses = typeof entry === "string"
      ? addressparser(entry, { flatten: true })
      : [entry];
    return addresses.flatMap((recipient) => {
      const address = recipient?.address?.trim();
      if (!address) throw new Error("A recipient email address is required.");
      const key = address.toLowerCase();
      if (seen.has(key)) return [];
      seen.add(key);
      return [{ ...recipient, address }];
    });
  });
}

export async function sendEmail({
  to,
  bcc,
  subject,
  text,
  html,
  attachments,
  category,
  from = emailSender(),
  messageId,
  inReplyTo,
  references,
  unsubscribePostUrl,
}) {
  if (!subject || typeof subject !== "string") {
    throw new Error("Email subject is required.");
  }

  if (!text && !html) {
    throw new Error("Email text or html content is required.");
  }

  // Mailtrap requires unique addresses across all recipient lists. Keep To
  // recipients first so a matching automatic Bcc never prevents delivery.
  const seen = new Set();
  const toRecipients = normalizeRecipients(to, seen);
  if (!toRecipients.length) throw new Error("A recipient email address is required.");
  const bccRecipients = bcc ? normalizeRecipients(bcc, seen) : [];

  // Mailtrap's API transport ignores Nodemailer's top-level threading options.
  // Include explicit headers so the delivered IDs match the stored conversation.
  const headers = {};
  if (unsubscribePostUrl) {
    const url = new URL(unsubscribePostUrl);
    if (url.protocol !== "https:") throw new Error("Unsubscribe URL must use HTTPS.");
    headers["List-Unsubscribe"] = `<${url.href}>`;
    headers["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click";
  }
  if (messageId) headers["Message-ID"] = messageId;
  if (inReplyTo) headers["In-Reply-To"] = inReplyTo;
  if (references?.length) headers.References = Array.isArray(references) ? references.join(" ") : references;

  return mailTransport.sendMail({
    from,
    to: toRecipients,
    bcc: bccRecipients.length ? bccRecipients : undefined,
    subject,
    text,
    html,
    attachments,
    category,
    messageId,
    inReplyTo,
    references,
    headers,
  });
}
