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
showsRouter.post("/parse-quote", requireAuth, parseQuoteDescription);
showsRouter.get("/parse-quote/jobs/latest", requireAuth, getLatestQuoteParseLlmJob);
showsRouter.get("/parse-quote/jobs/:jobId", requireAuth, getQuoteParseLlmJob);
showsRouter.post("/parse-update", requireAuth, parseShowUpdateDescription);
showsRouter.post("/", requireAuth, createShow);
showsRouter.post("/media/auto-match/check-duplicates", requireAuth, checkAutoMatchMediaDuplicates);
showsRouter.post("/media/audit-duplicates", requireAuth, auditDuplicateShowMedia);
showsRouter.post("/media/cleanup", requireAuth, cleanupShowMedia);
showsRouter.post("/media/compress", requireAuth, compressAllShowMedia);
showsRouter.get("/media/compress/:jobId", requireAuth, getShowMediaCompressionJob);
showsRouter.post("/media/auto-match", requireAuth, mediaUpload.array("media"), autoMatchShowMedia);
showsRouter.post("/media/auto-match/chunk", requireAuth, mediaUpload.single("chunk"), autoMatchShowMediaChunk);
showsRouter.post("/media/auto-match/folder", requireAuth, autoMatchShowMediaFolder);
showsRouter.post("/media/manual-review/resolve", requireAuth, resolveManualReviewShowMedia);
showsRouter.get("/media/manual-review/:pendingUploadId/content", requireAuth, serveManualReviewShowMedia);
showsRouter.delete("/media/manual-review/:pendingUploadId", requireAuth, discardManualReviewShowMedia);
showsRouter.get("/:id", requireAuth, getShow);
showsRouter.get("/:id/document", requireAuth, getShowDocument);
showsRouter.post("/:id/document/send", requireBusinessAdmin, sendShowDocument);
showsRouter.get("/:id/event-page", requireAuth, getShowEventPage);
showsRouter.get("/:id/event-page/llm-jobs/latest", requireAuth, getLatestShowEventPageLlmJob);
showsRouter.get("/:id/event-page/llm-jobs/:jobId", requireAuth, getShowEventPageLlmJob);
showsRouter.post("/:id/event-page/generate", requireAuth, generateShowEventPage);
showsRouter.post("/:id/event-page/finalize", requireAuth, finalizeShowEventPage);
showsRouter.post("/:id/event-page/unpublish", requireAuth, unpublishShowEventPage);
showsRouter.post("/:id/event-page/social-posts/:socialPostId/revise", requireAuth, reviseShowEventPageSocialPost);
showsRouter.get("/:id/instagram-publications", requireAuth, listInstagramPublications);
showsRouter.get('/:id/instagram-auto-queue', requireAuth, getShowAutoQueue);
showsRouter.post('/:id/instagram-auto-queue', requireBusinessAdmin, queueReadyShow);
showsRouter.delete('/:id/instagram-auto-queue', requireBusinessAdmin, removeReadyShow);
showsRouter.post("/:id/instagram-publications/:publicationId/cancel", requireAuth, cancelScheduledPublication);
showsRouter.delete("/:id/instagram-publications/:publicationId", requireAuth, deleteInstagramPublication);
showsRouter.post("/:id/event-page/social-posts/:socialPostId/instagram", requireAuth, publishInstagramPost);
showsRouter.put("/:id/event-page", requireAuth, updateShowEventPage);
showsRouter.delete("/:id/event-page", requireAuth, deleteShowEventPage);
showsRouter.get("/:id/media", requireAuth, listShowMedia);
showsRouter.get("/:id/media/download", requireAuth, downloadShowMediaArchive);
showsRouter.post("/:id/media", requireAuth, mediaUpload.array("media"), uploadShowMedia);
showsRouter.post("/:id/media/chunk", requireAuth, mediaUpload.single("chunk"), uploadShowMediaChunk);
showsRouter.post("/:id/media/compress", requireAuth, compressShowMedia);
showsRouter.delete("/:id/media/uncompressed", requireAuth, removeUncompressedShowMedia);
showsRouter.get("/:id/media/:mediaId/content", requireAuth, serveShowMedia);
showsRouter.get("/:id/media/:mediaId/download", requireAuth, serveShowMedia);
showsRouter.post("/:id/media/:mediaId/compress", requireAuth, compressSingleShowMedia);
showsRouter.patch("/:id/media/:mediaId/public", requireAuth, updateShowMediaPublicApproval);
showsRouter.patch("/:id/media/:mediaId/social", requireAuth, updateShowMediaSocialApproval);
showsRouter.delete("/:id/media/:mediaId", requireAuth, deleteShowMedia);
showsRouter.post("/:id/labor-clock", requireAuth, clockShowLabor);
showsRouter.patch("/:id/marketing", requireAuth, updateShowMarketing);
showsRouter.patch("/:id", requireAuth, updateShow);
showsRouter.patch("/:id/restore", requireAuth, restoreShow);
showsRouter.delete("/:id/permanent", requireAuth, permanentlyDeleteShow);
showsRouter.delete("/:id", requireAuth, deleteShow);
