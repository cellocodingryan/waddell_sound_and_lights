import { getPromptSettings, updatePromptSetting } from "./promptSettings.js";
import { logRequestError } from "../utils/logging.js";

export async function getAiPrompts(req, res) {
  try {
    return res.json({ prompts: await getPromptSettings() });
  } catch (err) {
    logRequestError(req, err, "Fetching AI prompts failed");
    return res.status(500).json({ error: "Could not load AI prompts. Please try again." });
  }
}

export async function updateAiPrompt(req, res) {
  try {
    return res.json({ prompt: await updatePromptSetting(req.params.key, req.body) });
  } catch (err) {
    if (err.status === 400 || err.status === 404) return res.status(err.status).json({ error: err.message });
    logRequestError(req, err, "Saving AI prompt failed");
    return res.status(500).json({ error: "Could not save this prompt. Please try again." });
  }
}
