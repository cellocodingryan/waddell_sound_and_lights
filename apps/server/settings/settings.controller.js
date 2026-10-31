import { getLlmSettings, listAvailableLlmModels, updateLlmSettings } from "./llmSettings.js";
import { logRequestError } from "../utils/logging.js";
import { getBallparkSettings, updateBallparkSettings, validDayRate } from "./ballparkSettings.js";

export async function getSettings(req, res) {
  try {
    const [llm, ballpark] = await Promise.all([getLlmSettings(), getBallparkSettings()]);
    return res.json({ llm, ballpark });
  } catch (err) {
    logRequestError(req, err, "Fetching settings failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function updateSettings(req, res) {
  const hasBallpark = req.body?.ballpark !== undefined;
  const hasLlm = req.body?.llm !== undefined;
  if (hasBallpark && !validDayRate(req.body.ballpark?.day_rate_cents)) {
    return res.status(400).json({ error: "invalid_day_rate" });
  }
  if (!hasBallpark && !hasLlm) return res.status(400).json({ error: "missing_settings" });
  try {
    const result = {};
    if (hasBallpark) result.ballpark = await updateBallparkSettings(req.body.ballpark.day_rate_cents);
    if (hasLlm) result.llm = await updateLlmSettings(req.body.llm?.models || req.body.llm || {});
    return res.json(result);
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
