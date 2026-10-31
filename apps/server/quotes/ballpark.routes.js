import { Router } from "express";
import { createBallparkQuote, getBallparkCatalog } from "./ballpark.controller.js";

export const ballparkRouter = Router();
ballparkRouter.get("/", getBallparkCatalog);
ballparkRouter.post("/", createBallparkQuote);
