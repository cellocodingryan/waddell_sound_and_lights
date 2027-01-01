import { Router } from "express";
import { requireAuth } from "../auth/requireAuth.js";
import { requireBusinessAdmin } from '../auth/requireBusinessAdmin.js';
import { getAutoSchedule, saveAutoSchedule } from '../instagram/instagram.autoSchedule.js';
import { getLlmModels, getSettings, updateSettings } from "./settings.controller.js";
import { getAiPrompts, updateAiPrompt } from "./promptSettings.controller.js";
import { getMediaCompressionSettings, saveMediaCompressionSettings } from "./compressionSettings.controller.js";
import { getEmailSettings, updateEmailSettings } from './emailSettings.controller.js';

export const settingsRouter = Router();

settingsRouter.get("/", requireAuth, getSettings);
settingsRouter.get('/social-schedule', requireAuth, getAutoSchedule);
settingsRouter.put('/social-schedule', requireBusinessAdmin, saveAutoSchedule);
settingsRouter.get('/email', requireAuth, getEmailSettings);
settingsRouter.put('/email', requireAuth, updateEmailSettings);
settingsRouter.get("/llm/models", requireAuth, getLlmModels);
settingsRouter.get("/llm/prompts", requireAuth, getAiPrompts);
settingsRouter.put("/llm/prompts/:key", requireBusinessAdmin, updateAiPrompt);
settingsRouter.get("/compression", requireAuth, getMediaCompressionSettings);
settingsRouter.put("/compression", requireBusinessAdmin, saveMediaCompressionSettings);
settingsRouter.put("/", requireBusinessAdmin, updateSettings);
