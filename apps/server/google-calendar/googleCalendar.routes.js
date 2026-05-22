import { Router } from "express";
import { requireAuth } from "../auth/requireAuth.js";
import {
  connectGoogleCalendar,
  disconnectGoogleCalendar,
  getGoogleCalendarStatus,
  handleGoogleCalendarCallback,
  syncShowsToGoogleCalendar,
} from "./googleCalendar.controller.js";

export const googleCalendarRouter = Router();

googleCalendarRouter.get("/status", requireAuth, getGoogleCalendarStatus);
googleCalendarRouter.get("/connect", requireAuth, connectGoogleCalendar);
googleCalendarRouter.get("/callback", handleGoogleCalendarCallback);
googleCalendarRouter.post("/disconnect", requireAuth, disconnectGoogleCalendar);
googleCalendarRouter.post("/shows/sync-all", requireAuth, syncShowsToGoogleCalendar);
