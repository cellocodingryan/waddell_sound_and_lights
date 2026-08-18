import { getLlmSettings, listAvailableLlmModels, updateLlmSettings } from "./llmSettings.js";
import { logRequestError } from "../utils/logging.js";

export async function getSettings(req, res) {
  try {
    return res.json({ llm: await getLlmSettings() });
  } catch (err) {
    logRequestError(req, err, "Fetching settings failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function updateSettings(req, res) {
  try {
    const llm = await updateLlmSettings(req.body?.llm?.models || req.body?.llm || {});
    return res.json({ llm });
  } catch (err) {
    logRequestError(req, err, "Updating settings failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function getLlmModels(req, res) {
  try {
    return res.json({ llm_models: await listAvailableLlmModels() });
  } catch (err) {
    logRequestError(req, err, "Fetching local LLM models failed");
    return res.status(502).json({
      error: "llm_models_unavailable",
      detail: err?.message,
    });
  }
}
