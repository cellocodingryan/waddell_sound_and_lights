import { getSavedQuoteGeneration } from "../quote/savedQuoteGeneration.js";
import { Router } from "express";
import { requireAuth } from "../auth/requireAuth.js";
import { requireBusinessAdmin } from '../auth/requireBusinessAdmin.js';
import { listInstagramPublications, publishInstagramPost, cancelScheduledPublication } from "../instagram/instagram.publishing.js";
import { deleteInstagramPublication } from "../instagram/instagram.deletion.js";
import { getShowAutoQueue, queueReadyShow, removeReadyShow } from '../instagram/instagram.autoSchedule.js';
import {
  clockShowLabor,
  createShow,
  deleteShow,
  getShow,
  getShowDocument,
  getLatestQuoteParseLlmJob,
  getQuoteParseLlmJob,
  listShows,
  parseQuoteDescription,
  parseShowUpdateDescription,
  permanentlyDeleteShow,
  restoreShow,
  sendShowDocument,
  updateShow,
  updateShowMarketing,
} from "./shows.controller.js";
import {
  auditDuplicateShowMedia,
  autoMatchShowMediaChunk,
  autoMatchShowMediaFolder,
  autoMatchShowMedia,
  checkAutoMatchMediaDuplicates,
  cleanupShowMedia,
  compressAllShowMedia,
  compressShowMedia,
  compressSingleShowMedia,
  deleteShowMedia,
  downloadShowMediaArchive,
  discardManualReviewShowMedia,
  getShowMediaCompressionJob,
  listShowMedia,
  mediaUpload,
  resolveManualReviewShowMedia,
  removeUncompressedShowMedia,
  serveManualReviewShowMedia,
  serveShowMedia,
  uploadShowMediaChunk,
  uploadShowMedia,
  updateShowMediaPublicApproval,
  updateShowMediaSocialApproval,
} from "./media.controller.js";
import {
  deleteShowEventPage,
  finalizeShowEventPage,
  generateShowEventPage,
  getLatestShowEventPageLlmJob,
  getShowEventPageLlmJob,
  getShowEventPage,
  reviseShowEventPageSocialPost,
  unpublishShowEventPage,
  updateShowEventPage,
} from "../event-pages/eventPages.controller.js";

export const showsRouter = Router();

showsRouter.get("/", requireAuth, listShows);
showsRouter.post("/parse-quote", requireBusinessAdmin, parseQuoteDescription);
showsRouter.get("/parse-quote/jobs/latest", requireAuth, getLatestQuoteParseLlmJob);
showsRouter.get("/parse-quote/jobs/:jobId", requireAuth, getQuoteParseLlmJob);
showsRouter.post("/parse-update", requireBusinessAdmin, parseShowUpdateDescription);
showsRouter.post("/", requireBusinessAdmin, createShow);
showsRouter.post("/media/auto-match/check-duplicates", requireBusinessAdmin, checkAutoMatchMediaDuplicates);
showsRouter.post("/media/audit-duplicates", requireBusinessAdmin, auditDuplicateShowMedia);
showsRouter.post("/media/cleanup", requireBusinessAdmin, cleanupShowMedia);
showsRouter.post("/media/compress", requireBusinessAdmin, compressAllShowMedia);
showsRouter.get("/media/compress/:jobId", requireAuth, getShowMediaCompressionJob);
showsRouter.post("/media/auto-match", requireBusinessAdmin, mediaUpload.array("media"), autoMatchShowMedia);
showsRouter.post("/media/auto-match/chunk", requireBusinessAdmin, mediaUpload.single("chunk"), autoMatchShowMediaChunk);
showsRouter.post("/media/auto-match/folder", requireBusinessAdmin, autoMatchShowMediaFolder);
showsRouter.post("/media/manual-review/resolve", requireBusinessAdmin, resolveManualReviewShowMedia);
showsRouter.get("/media/manual-review/:pendingUploadId/content", requireAuth, serveManualReviewShowMedia);
showsRouter.delete("/media/manual-review/:pendingUploadId", requireBusinessAdmin, discardManualReviewShowMedia);
showsRouter.get("/:id/generation", requireBusinessAdmin, getSavedQuoteGeneration);
showsRouter.get("/:id", requireAuth, getShow);
showsRouter.get("/:id/document", requireAuth, getShowDocument);
showsRouter.post("/:id/document/send", requireBusinessAdmin, sendShowDocument);
showsRouter.get("/:id/event-page", requireAuth, getShowEventPage);
showsRouter.get("/:id/event-page/llm-jobs/latest", requireAuth, getLatestShowEventPageLlmJob);
showsRouter.get("/:id/event-page/llm-jobs/:jobId", requireAuth, getShowEventPageLlmJob);
showsRouter.post("/:id/event-page/generate", requireBusinessAdmin, generateShowEventPage);
showsRouter.post("/:id/event-page/finalize", requireBusinessAdmin, finalizeShowEventPage);
showsRouter.post("/:id/event-page/unpublish", requireBusinessAdmin, unpublishShowEventPage);
showsRouter.post("/:id/event-page/social-posts/:socialPostId/revise", requireBusinessAdmin, reviseShowEventPageSocialPost);
showsRouter.get("/:id/instagram-publications", requireAuth, listInstagramPublications);
showsRouter.get('/:id/instagram-auto-queue', requireAuth, getShowAutoQueue);
showsRouter.post('/:id/instagram-auto-queue', requireBusinessAdmin, queueReadyShow);
showsRouter.delete('/:id/instagram-auto-queue', requireBusinessAdmin, removeReadyShow);
showsRouter.post("/:id/instagram-publications/:publicationId/cancel", requireBusinessAdmin, cancelScheduledPublication);
showsRouter.delete("/:id/instagram-publications/:publicationId", requireBusinessAdmin, deleteInstagramPublication);
showsRouter.post("/:id/event-page/social-posts/:socialPostId/instagram", requireBusinessAdmin, publishInstagramPost);
showsRouter.put("/:id/event-page", requireBusinessAdmin, updateShowEventPage);
showsRouter.delete("/:id/event-page", requireBusinessAdmin, deleteShowEventPage);
showsRouter.get("/:id/media", requireAuth, listShowMedia);
showsRouter.get("/:id/media/download", requireAuth, downloadShowMediaArchive);
showsRouter.post("/:id/media", requireBusinessAdmin, mediaUpload.array("media"), uploadShowMedia);
showsRouter.post("/:id/media/chunk", requireBusinessAdmin, mediaUpload.single("chunk"), uploadShowMediaChunk);
showsRouter.post("/:id/media/compress", requireBusinessAdmin, compressShowMedia);
showsRouter.delete("/:id/media/uncompressed", requireBusinessAdmin, removeUncompressedShowMedia);
showsRouter.get("/:id/media/:mediaId/content", requireAuth, serveShowMedia);
showsRouter.get("/:id/media/:mediaId/download", requireAuth, serveShowMedia);
showsRouter.post("/:id/media/:mediaId/compress", requireBusinessAdmin, compressSingleShowMedia);
showsRouter.patch("/:id/media/:mediaId/public", requireBusinessAdmin, updateShowMediaPublicApproval);
showsRouter.patch("/:id/media/:mediaId/social", requireBusinessAdmin, updateShowMediaSocialApproval);
showsRouter.delete("/:id/media/:mediaId", requireBusinessAdmin, deleteShowMedia);
showsRouter.post("/:id/labor-clock", requireAuth, clockShowLabor);
showsRouter.patch("/:id/marketing", requireBusinessAdmin, updateShowMarketing);
showsRouter.patch("/:id", requireBusinessAdmin, updateShow);
showsRouter.patch("/:id/restore", requireBusinessAdmin, restoreShow);
showsRouter.delete("/:id/permanent", requireBusinessAdmin, permanentlyDeleteShow);
showsRouter.delete("/:id", requireBusinessAdmin, deleteShow);
