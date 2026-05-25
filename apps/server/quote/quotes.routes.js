// src/api/quotes.routes.js
import { Router } from "express";
import { requireAuth } from "../auth/requireAuth.js";
import {
  createLaborRate,
  createInventoryItem,
  createClient,
  clockShowLabor,
  createQuoteRequest,
  createShow,
  createPackage,
  deleteInventoryItem,
  createVenue,
  deleteClient,
  deleteLaborRate,
  deletePackage,
  deleteShow,
  deleteVenue,
  getShow,
  getShowDocument,
  listInventoryItems,
  listClients,
  listLaborRates,
  listPackages,
  listShows,
  listVenues,
  permanentlyDeleteShow,
  restoreShow,
  updateClient,
  updateVenue,
  updateInventoryItem,
  updateLaborRate,
  updatePackage,
  updateShow,
} from "./quotes.controller.js";

export const quotesRouter = Router();

// POST /api/quotes
quotesRouter.post("/quotes", createQuoteRequest);

quotesRouter.get("/labor-rates", requireAuth, listLaborRates);
quotesRouter.post("/labor-rates", requireAuth, createLaborRate);
quotesRouter.patch("/labor-rates/:id", requireAuth, updateLaborRate);
quotesRouter.delete("/labor-rates/:id", requireAuth, deleteLaborRate);

quotesRouter.get("/inventory-items", requireAuth, listInventoryItems);
quotesRouter.post("/inventory-items", requireAuth, createInventoryItem);
quotesRouter.patch("/inventory-items/:id", requireAuth, updateInventoryItem);
quotesRouter.delete("/inventory-items/:id", requireAuth, deleteInventoryItem);

quotesRouter.get("/clients", requireAuth, listClients);
quotesRouter.post("/clients", requireAuth, createClient);
quotesRouter.patch("/clients/:id", requireAuth, updateClient);
quotesRouter.delete("/clients/:id", requireAuth, deleteClient);

quotesRouter.get("/venues", requireAuth, listVenues);
quotesRouter.post("/venues", requireAuth, createVenue);
quotesRouter.patch("/venues/:id", requireAuth, updateVenue);
quotesRouter.delete("/venues/:id", requireAuth, deleteVenue);

quotesRouter.get("/packages", requireAuth, listPackages);
quotesRouter.post("/packages", requireAuth, createPackage);
quotesRouter.patch("/packages/:id", requireAuth, updatePackage);
quotesRouter.delete("/packages/:id", requireAuth, deletePackage);

quotesRouter.get("/shows", requireAuth, listShows);
quotesRouter.post("/shows", requireAuth, createShow);
quotesRouter.get("/shows/:id", requireAuth, getShow);
quotesRouter.get("/shows/:id/document", requireAuth, getShowDocument);
quotesRouter.post("/shows/:id/labor-clock", requireAuth, clockShowLabor);
quotesRouter.patch("/shows/:id", requireAuth, updateShow);
quotesRouter.patch("/shows/:id/restore", requireAuth, restoreShow);
quotesRouter.delete("/shows/:id/permanent", requireAuth, permanentlyDeleteShow);
quotesRouter.delete("/shows/:id", requireAuth, deleteShow);
