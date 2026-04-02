import { createMessageFromEmail } from "./createMessage.js"; // adjust path
import { logRequestError } from "../utils/logging.js";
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

    const result = await createMessageFromEmail(
      email,
      name,
      MASTER_USER_ID,
      cleanSubject,
      message.trim()
    );

    return res.status(201).json({
      ok: true,
      id: result.id,
      created_at: result.created_at,
    });

  } catch (err) {
    logRequestError(req, err, "Quick question creation failed");
    return res.status(500).json({ error: "server_error" });
  }
}
