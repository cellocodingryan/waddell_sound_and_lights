import { Router } from "express";
import { requireBusinessAdmin } from "../auth/requireBusinessAdmin.js";
import { requireAuth } from "../auth/requireAuth.js";
import { connectInstagram, disconnectInstagram, getInstagramStatus, handleInstagramCallback, selectInstagramAccount } from "./instagram.connection.js";
import { serveInstagramMedia } from "./instagram.publishing.js";
import { instagramMessaging } from "./instagram.messaging.js";

export const instagramRouter = Router();
instagramRouter.get("/status", requireAuth, getInstagramStatus);
instagramRouter.get("/connect", requireAuth, connectInstagram);
instagramRouter.get("/callback", handleInstagramCallback);
instagramRouter.post("/select-account", requireAuth, selectInstagramAccount);
instagramRouter.post("/disconnect", requireAuth, disconnectInstagram);
instagramRouter.get("/media/:publicationId/:mediaId", serveInstagramMedia);
instagramRouter.get("/conversations", requireBusinessAdmin, instagramMessaging.list);
instagramRouter.get("/conversations/:conversationId/messages", requireBusinessAdmin, instagramMessaging.messages);
instagramRouter.post("/conversations/:conversationId/reply", requireBusinessAdmin, instagramMessaging.reply);
