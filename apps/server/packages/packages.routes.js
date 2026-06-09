import { Router } from "express";
import { requireAuth } from "../auth/requireAuth.js";
import {
  createPackage,
  deletePackage,
  listPackages,
  updatePackage,
} from "./packages.controller.js";

export const packagesRouter = Router();

packagesRouter.get("/", requireAuth, listPackages);
packagesRouter.post("/", requireAuth, createPackage);
packagesRouter.patch("/:id", requireAuth, updatePackage);
packagesRouter.delete("/:id", requireAuth, deletePackage);
