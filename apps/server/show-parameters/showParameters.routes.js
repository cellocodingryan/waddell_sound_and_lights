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
showParametersRouter.post("/", requireAuth, createShowParameter);
showParametersRouter.patch("/order", requireAuth, reorderShowParameters);
showParametersRouter.patch("/:id", requireAuth, updateShowParameter);
showParametersRouter.delete("/:id", requireAuth, deleteShowParameter);
showParametersRouter.post("/:id/options", requireAuth, createShowParameterOption);
showParametersRouter.patch("/:id/options/:optionId", requireAuth, updateShowParameterOption);
showParametersRouter.delete("/:id/options/:optionId", requireAuth, deleteShowParameterOption);
