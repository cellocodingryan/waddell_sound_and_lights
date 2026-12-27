import { Router } from "express";
import { requireAuth } from "../auth/requireAuth.js";
import { connectInstagram, disconnectInstagram, getInstagramStatus, handleInstagramCallback, selectInstagramAccount } from "./instagram.connection.js";
import { serveInstagramMedia } from "./instagram.publishing.js";

export const instagramRouter = Router();
instagramRouter.get("/status", requireAuth, getInstagramStatus);
instagramRouter.get("/connect", requireAuth, connectInstagram);
instagramRouter.get("/callback", handleInstagramCallback);
instagramRouter.post("/select-account", requireAuth, selectInstagramAccount);
instagramRouter.post("/disconnect", requireAuth, disconnectInstagram);
instagramRouter.get("/media/:publicationId/:mediaId", serveInstagramMedia);
