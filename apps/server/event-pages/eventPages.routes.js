import { Router } from "express";
import {
  getPublishedEventPage,
  listPublishedEventPages,
  serveEventPageMedia,
} from "./eventPages.controller.js";

export const eventPagesRouter = Router();

eventPagesRouter.get("/", listPublishedEventPages);
eventPagesRouter.get("/:slug", getPublishedEventPage);
eventPagesRouter.get("/:slug/media/:mediaId/content", serveEventPageMedia);
