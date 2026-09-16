import { sendEmail } from "./sendEmail.js";

const {
  ADMIN_NOTIFICATION_EMAIL,
  APP_BASE_URL = process.env.PUBLIC_SITE_URL || "https://waddellsoundandlights.com",
} = process.env;

function normalizeBaseUrl(url) {
  return String(url || "").replace(/\/+$/, "");
}

export function buildMessageInboxUrl(messageId, options = {}) {
  if (!messageId) {
    return `${normalizeBaseUrl(APP_BASE_URL)}/messages`;
  }

  const url = new URL("/messages", `${normalizeBaseUrl(APP_BASE_URL)}/`);
  url.searchParams.set("message", String(messageId));

  if (options.showFiltered) {
    url.searchParams.set("showFiltered", "true");
  }

  return url.toString();
}

export async function sendAdminNotification({
  subject,
  heading,
  lines,
  messageId,
  showFiltered = false,
}) {
  if (!ADMIN_NOTIFICATION_EMAIL) {
    return { skipped: true, reason: "ADMIN_NOTIFICATION_EMAIL missing" };
  }

  const inboxUrl = buildMessageInboxUrl(messageId, { showFiltered });
  const textLines = [
    heading,
    "",
    ...lines,
    "",
    `Open in inbox: ${inboxUrl}`,
  ];

  return sendEmail({
    to: ADMIN_NOTIFICATION_EMAIL,
    subject,
    text: textLines.join("\n"),
    html: `
      <div style="font-family: Arial, sans-serif; line-height: 1.5; color: #111;">
        <h2 style="margin-bottom: 12px;">${heading}</h2>
        <p style="white-space: pre-line;">${lines.join("\n")}</p>
        <p style="margin-top: 20px;">
          <a href="${inboxUrl}" style="color: #0f766e;">Open in inbox</a>
        </p>
      </div>
    `,
    category: "Admin Notification",
  });
}
