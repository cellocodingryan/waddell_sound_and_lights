import { Router } from "express";
import { createQuoteRequest, listQuoteParameters } from "./quotes.controller.js";

export const quoteRequestsRouter = Router();

quoteRequestsRouter.get("/parameters", listQuoteParameters);
quoteRequestsRouter.post("/", createQuoteRequest);
