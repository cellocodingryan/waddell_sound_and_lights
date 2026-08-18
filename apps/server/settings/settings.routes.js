import { Router } from "express";
import { requireAuth } from "../auth/requireAuth.js";
import { getLlmModels, getSettings, updateSettings } from "./settings.controller.js";

export const settingsRouter = Router();

settingsRouter.get("/", requireAuth, getSettings);
settingsRouter.get("/llm/models", requireAuth, getLlmModels);
settingsRouter.put("/", requireAuth, updateSettings);
