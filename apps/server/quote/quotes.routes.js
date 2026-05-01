// src/api/quotes.routes.js
import { Router } from "express";
import { requireAuth } from "../auth/requireAuth.js";
import { createQuoteRequest, getShow, listShows, updateShow } from "./quotes.controller.js";

export const quotesRouter = Router();

// POST /api/quotes
quotesRouter.post("/quotes", createQuoteRequest);

quotesRouter.get("/shows", requireAuth, listShows);
quotesRouter.get("/shows/:id", requireAuth, getShow);
quotesRouter.patch("/shows/:id", requireAuth, updateShow);
