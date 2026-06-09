import { Router } from "express";
import { createQuoteRequest } from "./quotes.controller.js";

export const quoteRequestsRouter = Router();

quoteRequestsRouter.post("/", createQuoteRequest);
