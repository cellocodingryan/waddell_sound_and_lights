import {
  createMessageFromEmail,
  createMessageToEmail,
} from "./createMessage.js"; // ← update path if needed
import { logRequestError } from "../utils/logging.js";
import { assessGarbageSpam } from "./spamFilter.js";
import { sendAdminNotification } from "../email/adminNotifications.js";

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
    console.log("got inbound email");
    if (!secret || secret !== process.env.INBOUND_EMAIL_SECRET) {
        console.log("no secret");
      return res.status(401).json({ error: "unauthorized" });
    }

    if (!from_email || !to_email || !body) {
        console.log(req.body);
        console.log("missing fields");

      return res.status(400).json({ error: "missing_required_fields" });
    }

    const spamAssessment = assessGarbageSpam({
      fromEmail: from_email,
      fromName: from_name,
      subject,
      body,
    });

    const msg = await createMessageFromEmail(
      from_email,
      from_name ?? null,
      MASTER_USER_ID,
      subject ?? null,
      body,
      {
        isFiltered: spamAssessment.blocked,
        filterReasons: spamAssessment.reasons,
        emailMessageId: message_id || null,
      }
    );

    if (spamAssessment.blocked) {
      console.warn("Stored inbound email as filtered spam", {
        from_email,
        subject,
        reasons: spamAssessment.reasons,
      });
    }

    // sendAdminNotification({
    //   subject: `New inbound email from ${from_name || from_email}`,
    //   heading: "New inbound email received",
    //   lines: [
    //     `From: ${from_name || "Unknown"} <${from_email}>`,
    //     `To: ${to_email}`,
    //     `Subject: ${subject || "(No subject)"}`,
    //     `Filtered: ${spamAssessment.blocked ? "Yes" : "No"}`,
    //   ],
    //   messageId: msg.id,
    //   showFiltered: spamAssessment.blocked,
    // }).catch((error) => {
    //   logRequestError(req, error, "Sending inbound email notification failed");
    // });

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
