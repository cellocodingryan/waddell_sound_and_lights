import { Router } from "express";
import { requireMarketingApiKey } from "./marketing.auth.js";
import { listMarketingPlatforms, listMarketingShows, serveMarketingMedia } from "./marketing.controller.js";

export const marketingRouter = Router();

marketingRouter.use(requireMarketingApiKey);
marketingRouter.get("/platforms", listMarketingPlatforms);
marketingRouter.get("/shows", listMarketingShows);
marketingRouter.get("/shows/:showId/media/:mediaId/content", serveMarketingMedia);
