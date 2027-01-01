import { requireBusinessAdmin } from "../auth/requireBusinessAdmin.js";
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
clientsRouter.post("/", requireBusinessAdmin, createClient);
clientsRouter.post("/merge", requireBusinessAdmin, mergeClients);
clientsRouter.patch("/:id", requireBusinessAdmin, updateClient);
clientsRouter.delete("/:id", requireBusinessAdmin, deleteClient);
