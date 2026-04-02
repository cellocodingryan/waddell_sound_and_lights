import { createMessageFromEmail } from "./createMessage.js"; // adjust path
import { logRequestError } from "../utils/logging.js";
import { assessGarbageSpam } from "./spamFilter.js";
import { sendAdminNotification } from "../email/adminNotifications.js";
const MASTER_USER_ID = process.env.MASTER_USER_ID;

const isEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s || "");

export async function createQuickQuestion(req, res) {
  const { name = "", email = "", message = "", subject = "", company = "" } = req.body ?? {};

  // Honeypot (bot trap)
  if (company.trim()) return res.status(204).end();

  // Required fields
  if (!isEmail(email) || !message.trim()) {
    return res.status(400).json({ error: "invalid_input" });
  }

  if (!MASTER_USER_ID) {
    console.error("MASTER_USER_ID is not set in environment");
    return res.status(500).json({ error: "server_config_error" });
  }

  try {
    // If you want name stored, add it into user placeholder creation:
    // (createMessageFromEmail already handles placeholder user creation)
    const cleanSubject = subject?.trim() || null;
    const cleanMessage = message.trim();
    const spamAssessment = assessGarbageSpam({
      fromEmail: email,
      fromName: name,
      subject: cleanSubject,
      body: cleanMessage,
    });

    const result = await createMessageFromEmail(
      email,
      name,
      MASTER_USER_ID,
      cleanSubject,
      cleanMessage,
      {
        isFiltered: spamAssessment.blocked,
        filterReasons: spamAssessment.reasons,
      }
    );

    if (spamAssessment.blocked) {
      console.warn("Stored contact form submission as filtered spam", {
        email,
        subject: cleanSubject,
        reasons: spamAssessment.reasons,
      });
    }

    sendAdminNotification({
      subject: `New quick message from ${name || email}`,
      heading: "New quick message received",
      lines: [
        `From: ${name || "Unknown"} <${email}>`,
        `Subject: ${cleanSubject || "(No subject)"}`,
        `Filtered: ${spamAssessment.blocked ? "Yes" : "No"}`,
      ],
      messageId: result.id,
      showFiltered: spamAssessment.blocked,
    }).catch((error) => {
      logRequestError(req, error, "Sending quick message notification failed");
    });

    return res.status(201).json({
      ok: true,
      id: result.id,
      created_at: result.created_at,
      filtered: spamAssessment.blocked,
    });

  } catch (err) {
    logRequestError(req, err, "Quick question creation failed");
    return res.status(500).json({ error: "server_error" });
  }
}
