import { Router } from "express";
import { requireAuth } from "../auth/requireAuth.js";
import {
  clockShowLabor,
  createShow,
  deleteShow,
  getShow,
  getShowDocument,
  listShows,
  permanentlyDeleteShow,
  restoreShow,
  updateShow,
} from "./shows.controller.js";

export const showsRouter = Router();

showsRouter.get("/", requireAuth, listShows);
showsRouter.post("/", requireAuth, createShow);
showsRouter.get("/:id", requireAuth, getShow);
showsRouter.get("/:id/document", requireAuth, getShowDocument);
showsRouter.post("/:id/labor-clock", requireAuth, clockShowLabor);
showsRouter.patch("/:id", requireAuth, updateShow);
showsRouter.patch("/:id/restore", requireAuth, restoreShow);
showsRouter.delete("/:id/permanent", requireAuth, permanentlyDeleteShow);
showsRouter.delete("/:id", requireAuth, deleteShow);
