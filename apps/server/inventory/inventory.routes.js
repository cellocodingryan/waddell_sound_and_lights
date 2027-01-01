import { requireBusinessAdmin } from "../auth/requireBusinessAdmin.js";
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
inventoryRouter.post("/", requireBusinessAdmin, createInventoryItem);
inventoryRouter.patch("/:id", requireBusinessAdmin, updateInventoryItem);
inventoryRouter.delete("/:id", requireBusinessAdmin, deleteInventoryItem);
