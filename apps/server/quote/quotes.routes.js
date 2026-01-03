// src/api/quotes.routes.js
import { Router } from "express";
import { createQuoteRequest } from "./quotes.controller.js";

export const quotesRouter = Router();

// POST /api/quotes
quotesRouter.post("/quotes", createQuoteRequest);
