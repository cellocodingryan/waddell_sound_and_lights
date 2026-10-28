import {
  clockShowLabor as clockShowLaborFromLegacyController,
  createShow as createShowFromLegacyController,
  deleteShow as deleteShowFromLegacyController,
  getShow as getShowFromLegacyController,
  getShowDocument as getShowDocumentFromLegacyController,
  getLatestQuoteParseLlmJob as getLatestQuoteParseLlmJobFromLegacyController,
  getQuoteParseLlmJob as getQuoteParseLlmJobFromLegacyController,
  listShows as listShowsFromLegacyController,
  parseQuoteDescription as parseQuoteDescriptionFromLegacyController,
  parseShowUpdateDescription as parseShowUpdateDescriptionFromLegacyController,
  permanentlyDeleteShow as permanentlyDeleteShowFromLegacyController,
  restoreShow as restoreShowFromLegacyController,
  sendShowDocument as sendShowDocumentFromLegacyController,
  updateShow as updateShowFromLegacyController,
  updateShowMarketing as updateShowMarketingFromLegacyController,
} from "../quote/quotes.controller.js";

export async function listShows(req, res) {
  return listShowsFromLegacyController(req, res);
}

export async function parseQuoteDescription(req, res) {
  return parseQuoteDescriptionFromLegacyController(req, res);
}

export async function getQuoteParseLlmJob(req, res) {
  return getQuoteParseLlmJobFromLegacyController(req, res);
}

export async function getLatestQuoteParseLlmJob(req, res) {
  return getLatestQuoteParseLlmJobFromLegacyController(req, res);
}

export async function parseShowUpdateDescription(req, res) {
  return parseShowUpdateDescriptionFromLegacyController(req, res);
}

export async function createShow(req, res) {
  return createShowFromLegacyController(req, res);
}

export async function getShow(req, res) {
  return getShowFromLegacyController(req, res);
}

export async function getShowDocument(req, res) {
  return getShowDocumentFromLegacyController(req, res);
}

export async function sendShowDocument(req, res) {
  return sendShowDocumentFromLegacyController(req, res);
}

export async function clockShowLabor(req, res) {
  return clockShowLaborFromLegacyController(req, res);
}

export async function updateShow(req, res) {
  return updateShowFromLegacyController(req, res);
}

export async function updateShowMarketing(req, res) {
  return updateShowMarketingFromLegacyController(req, res);
}

export async function restoreShow(req, res) {
  return restoreShowFromLegacyController(req, res);
}

export async function permanentlyDeleteShow(req, res) {
  return permanentlyDeleteShowFromLegacyController(req, res);
}

export async function deleteShow(req, res) {
  return deleteShowFromLegacyController(req, res);
}
