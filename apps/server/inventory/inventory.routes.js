import { Router } from "express";
import { requireAuth } from "../auth/requireAuth.js";
import {
  createInventoryItem,
  deleteInventoryItem,
  listInventoryItems,
  updateInventoryItem,
} from "./inventory.controller.js";

export const inventoryRouter = Router();

inventoryRouter.get("/", requireAuth, listInventoryItems);
inventoryRouter.post("/", requireAuth, createInventoryItem);
inventoryRouter.patch("/:id", requireAuth, updateInventoryItem);
inventoryRouter.delete("/:id", requireAuth, deleteInventoryItem);
