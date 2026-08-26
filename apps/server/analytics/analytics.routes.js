import { Router } from "express";
import rateLimit from "express-rate-limit";
import { requireAuth } from "../auth/requireAuth.js";
import { getAnalyticsSummary, recordAnalyticsEvent, recordHoneypotHit } from "./analytics.controller.js";

export const analyticsRouter = Router();

analyticsRouter.post(
  "/events",
  rateLimit({
    windowMs: 60 * 1000,
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
    validate: {
      xForwardedForHeader: false,
    },
  }),
  recordAnalyticsEvent
);

analyticsRouter.get("/summary", requireAuth, getAnalyticsSummary);
analyticsRouter.get("/honeypot", recordHoneypotHit);
