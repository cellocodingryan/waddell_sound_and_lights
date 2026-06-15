import { Router } from "express";
import { requireAuth } from "../auth/requireAuth.js";
import {
  createClient,
  deleteClient,
  listClients,
  mergeClients,
  updateClient,
} from "./clients.controller.js";

export const clientsRouter = Router();

clientsRouter.get("/", requireAuth, listClients);
clientsRouter.post("/", requireAuth, createClient);
clientsRouter.post("/merge", requireAuth, mergeClients);
clientsRouter.patch("/:id", requireAuth, updateClient);
clientsRouter.delete("/:id", requireAuth, deleteClient);
