import { requireBusinessAdmin } from "../auth/requireBusinessAdmin.js";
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
packagesRouter.post("/", requireBusinessAdmin, createPackage);
packagesRouter.patch("/:id", requireBusinessAdmin, updatePackage);
packagesRouter.delete("/:id", requireBusinessAdmin, deletePackage);
