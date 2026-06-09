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
venuesRouter.post("/", requireAuth, createVenue);
venuesRouter.patch("/:id", requireAuth, updateVenue);
venuesRouter.delete("/:id", requireAuth, deleteVenue);
