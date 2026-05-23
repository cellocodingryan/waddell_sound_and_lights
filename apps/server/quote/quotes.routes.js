// src/api/quotes.routes.js
import { Router } from "express";
import { requireAuth } from "../auth/requireAuth.js";
import {
  createLaborRate,
  createQuoteRequest,
  deleteLaborRate,
  getShow,
  listLaborRates,
  listShows,
  updateLaborRate,
  updateShow,
} from "./quotes.controller.js";

export const quotesRouter = Router();

// POST /api/quotes
quotesRouter.post("/quotes", createQuoteRequest);

quotesRouter.get("/labor-rates", requireAuth, listLaborRates);
quotesRouter.post("/labor-rates", requireAuth, createLaborRate);
quotesRouter.patch("/labor-rates/:id", requireAuth, updateLaborRate);
quotesRouter.delete("/labor-rates/:id", requireAuth, deleteLaborRate);

quotesRouter.get("/shows", requireAuth, listShows);
quotesRouter.get("/shows/:id", requireAuth, getShow);
quotesRouter.patch("/shows/:id", requireAuth, updateShow);
