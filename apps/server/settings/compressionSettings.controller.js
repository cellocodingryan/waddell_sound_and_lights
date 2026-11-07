import { DEFAULT_COMPRESSION_SETTINGS, getCompressionSettings, updateCompressionSettings } from "./compressionSettings.js";
import { logRequestError } from "../utils/logging.js";

export async function getMediaCompressionSettings(req, res) {
  try {
    return res.json({ compression: await getCompressionSettings(), defaults: DEFAULT_COMPRESSION_SETTINGS });
  } catch (err) {
    logRequestError(req, err, "Fetching compression settings failed");
    return res.status(500).json({ error: "Could not load compression settings. Please try again." });
  }
}

export async function saveMediaCompressionSettings(req, res) {
  try {
    return res.json({ compression: await updateCompressionSettings(req.body?.compression) });
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ error: err.message });
    logRequestError(req, err, "Saving compression settings failed");
    return res.status(500).json({ error: "Could not save compression settings. Please try again." });
  }
}
