import { Router } from "express";
import { requireAuth } from "../auth/requireAuth.js";
import { getLlmModels, getSettings, updateSettings } from "./settings.controller.js";
import { getAiPrompts, updateAiPrompt } from "./promptSettings.controller.js";
import { getMediaCompressionSettings, saveMediaCompressionSettings } from "./compressionSettings.controller.js";
import { getEmailSettings, updateEmailSettings } from './emailSettings.controller.js';

export const settingsRouter = Router();

settingsRouter.get("/", requireAuth, getSettings);
settingsRouter.get('/email', requireAuth, getEmailSettings);
settingsRouter.put('/email', requireAuth, updateEmailSettings);
settingsRouter.get("/llm/models", requireAuth, getLlmModels);
settingsRouter.get("/llm/prompts", requireAuth, getAiPrompts);
settingsRouter.put("/llm/prompts/:key", requireAuth, updateAiPrompt);
settingsRouter.get("/compression", requireAuth, getMediaCompressionSettings);
settingsRouter.put("/compression", requireAuth, saveMediaCompressionSettings);
settingsRouter.put("/", requireAuth, updateSettings);
