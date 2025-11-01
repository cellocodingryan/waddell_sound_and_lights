import { Router } from "express";
import rateLimit from "express-rate-limit";
import { createQuickQuestion } from "./quick.controller.js";

export const quickRouter = Router();

quickRouter.use(
  rateLimit({
    windowMs: 10 * 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
  })
);

// POST /api/contact/quick[?utm_source=...&utm_medium=...]
quickRouter.post("/quick", createQuickQuestion);
