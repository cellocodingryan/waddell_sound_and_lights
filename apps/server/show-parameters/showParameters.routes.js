import { requireBusinessAdmin } from "../auth/requireBusinessAdmin.js";
import { Router } from "express";
import { requireAuth } from "../auth/requireAuth.js";
import {
  createShowParameter,
  createShowParameterOption,
  deleteShowParameter,
  deleteShowParameterOption,
  listShowParameters,
  reorderShowParameters,
  updateShowParameter,
  updateShowParameterOption,
} from "./showParameters.controller.js";

export const showParametersRouter = Router();

showParametersRouter.get("/", requireAuth, listShowParameters);
showParametersRouter.post("/", requireBusinessAdmin, createShowParameter);
showParametersRouter.patch("/order", requireBusinessAdmin, reorderShowParameters);
showParametersRouter.patch("/:id", requireBusinessAdmin, updateShowParameter);
showParametersRouter.delete("/:id", requireBusinessAdmin, deleteShowParameter);
showParametersRouter.post("/:id/options", requireBusinessAdmin, createShowParameterOption);
showParametersRouter.patch("/:id/options/:optionId", requireBusinessAdmin, updateShowParameterOption);
showParametersRouter.delete("/:id/options/:optionId", requireBusinessAdmin, deleteShowParameterOption);
