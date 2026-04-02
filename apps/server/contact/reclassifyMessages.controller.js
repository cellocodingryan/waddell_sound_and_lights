import { logRequestError } from "../utils/logging.js";
import { reclassifyMessages } from "./reclassifyMessages.js";

export async function reclassifyMessagesHandler(req, res) {
  try {
    const result = await reclassifyMessages();

    return res.json({
      ok: true,
      total: result.total,
      filtered: result.filtered,
    });
  } catch (error) {
    logRequestError(req, error, "Reclassifying messages failed");
    return res.status(500).json({ error: "server_error" });
  }
}
