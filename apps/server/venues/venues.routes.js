import { requireBusinessAdmin } from "../auth/requireBusinessAdmin.js";
import { Router } from "express";
import { requireAuth } from "../auth/requireAuth.js";
import {
  createVenue,
  deleteVenue,
  listVenues,
  updateVenue,
} from "./venues.controller.js";

export const venuesRouter = Router();

venuesRouter.get("/", requireAuth, listVenues);
venuesRouter.post("/", requireBusinessAdmin, createVenue);
venuesRouter.patch("/:id", requireBusinessAdmin, updateVenue);
venuesRouter.delete("/:id", requireBusinessAdmin, deleteVenue);
