import { Router } from "express";
import rateLimit from "express-rate-limit";
import { inboundEmail } from "./inboundEmail.js";
import { messagesInbox } from "./getMessages.js";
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
messagesRouter.get('/messages', messagesInbox);