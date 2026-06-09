import { Router } from "express";
import { requireAuth } from "../auth/requireAuth.js";
import {
  createLaborRate,
  deleteLaborRate,
  listLaborRates,
  updateLaborRate,
} from "./laborRates.controller.js";

export const laborRatesRouter = Router();

laborRatesRouter.get("/", requireAuth, listLaborRates);
laborRatesRouter.post("/", requireAuth, createLaborRate);
laborRatesRouter.patch("/:id", requireAuth, updateLaborRate);
laborRatesRouter.delete("/:id", requireAuth, deleteLaborRate);
