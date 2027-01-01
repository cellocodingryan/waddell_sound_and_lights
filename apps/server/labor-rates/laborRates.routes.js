import { requireBusinessAdmin } from "../auth/requireBusinessAdmin.js";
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
laborRatesRouter.post("/", requireBusinessAdmin, createLaborRate);
laborRatesRouter.patch("/:id", requireBusinessAdmin, updateLaborRate);
laborRatesRouter.delete("/:id", requireBusinessAdmin, deleteLaborRate);
