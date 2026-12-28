import { originalEmail } from './originalEmail.js';
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { inboundEmail } from "./inboundEmail.js";
import { messagesInbox } from "./getMessages.js";
import { replyMessageHandler, sendMessageHandler } from "./sendMessage.js";
import { requireAuth } from "../auth/requireAuth.js";
import { requireBusinessAdmin } from '../auth/requireBusinessAdmin.js';
import { reclassifyMessagesHandler } from "./reclassifyMessages.controller.js";
export const messagesRouter = Router();

messagesRouter.use(
  rateLimit({
    windowMs: 10 * 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    validate: {
      xForwardedForHeader: false,
    }
  })
);

messagesRouter.post("/inbound", inboundEmail);
messagesRouter.get('/messages', requireAuth, messagesInbox);
messagesRouter.post('/messages', requireAuth, sendMessageHandler);
messagesRouter.get('/messages/:id/original', requireAuth, originalEmail);
messagesRouter.post('/messages/:id/reply', requireAuth, replyMessageHandler);
messagesRouter.post("/messages/reclassify", requireBusinessAdmin, reclassifyMessagesHandler);
