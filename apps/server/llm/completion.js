import { sendChatCompletion } from "./chatCompletion.js";

function concise(value, max = 600) {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

function upstreamDetail(data) {
  if (typeof data === "string") return concise(data);
  if (!data || typeof data !== "object") return "";
  if (Array.isArray(data)) return concise(data.map((item) => upstreamDetail(item)).filter(Boolean).join("; "));
  return upstreamDetail(data.error) || concise(data.message) || concise(data.msg) || upstreamDetail(data.detail);
}

function transportDetail(err) {
  const causes = [err, err?.cause, ...(err?.cause?.errors || [])].filter(Boolean);
  return [...new Set(causes.flatMap((cause) => [concise(cause.code), concise(cause.message)]).filter(Boolean))].join("; ");
}

// Preserve actionable errors without returning the prompt, generated copy, or a raw HTML error page.
export async function requestJsonCompletion({ baseUrl, model, stage, workflow = stage, settingLabel = 'Event Pages', ...parameters }) {
  const context = `${stage} (model: ${model})`;
  let response;
  try {
    response = await sendChatCompletion({ baseUrl, workflow, model, ...parameters });
  } catch (err) {
    const detail = transportDetail(err);
    const timedOut = /timeout|timed out|abort/i.test(`${err?.name} ${detail}`);
    throw new Error(`${context}: ${timedOut ? "The AI request timed out" : "Could not reach the AI server"}${detail ? `: ${detail}` : "."} Check that the AI server is running and reachable.`, { cause: err });
  }

  let raw;
  try {
    raw = await response.text();
  } catch (err) {
    throw new Error(`${context}: The AI server response was interrupted${transportDetail(err) ? `: ${transportDetail(err)}` : "."} Please retry.`, { cause: err });
  }
  let data;
  try { data = JSON.parse(raw); } catch { /* Report non-JSON responses below. */ }
  if (!response.ok) {
    const detail = upstreamDetail(data) || (!/^\s*</.test(raw) ? concise(raw) : "");
    throw new Error(`${context}: AI server returned HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ""}${detail ? `: ${detail}` : "."}`);
  }
  if (!data || typeof data !== "object") {
    throw new Error(`${context}: The AI server returned an invalid JSON response (HTTP ${response.status}). Please retry or check the AI server logs.`);
  }
  if (data.error) {
    throw new Error(`${context}: AI server reported an error: ${upstreamDetail(data.error) || "Unspecified server error"}.`);
  }
  const choice = data.choices?.[0];
  const finishReason = choice?.finish_reason;
  const content = choice?.message?.content;
  const hint = finishReason === "length"
    ? " The response reached the output token limit and may be incomplete. Increase the output token limit or use a model that needs fewer reasoning tokens."
    : finishReason === "content_filter"
      ? " The model filtered the response. Review the draft and AI instructions before retrying."
      : finishReason ? ` Finish reason: ${concise(finishReason, 80)}.` : "";
  if (typeof content !== "string" || !content.trim()) {
    const refusal = concise(choice?.message?.refusal);
    throw new Error(`${context}: ${refusal ? `The model refused the request: ${refusal}` : "The AI server returned no generated text."}${hint}`);
  }
  // Some local reasoning models put completed thinking blocks in message.content.
  // Remove only complete blocks; incomplete reasoning must never become a draft.
  const trimmed = content.replace(/<think\b[^>]*>[\s\S]*?<\/think>/gi, '').trim();
  let parsed;
  try { parsed = JSON.parse(trimmed); } catch {
    // Accept JSON wrapped in prose or a markdown fence, matching the event-page editor's existing behavior.
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (!trimmed.startsWith('[') && !/<think\b/i.test(trimmed) && start >= 0 && end > start) {
      try { parsed = JSON.parse(trimmed.slice(start, end + 1)); } catch { /* Report malformed output below. */ }
    }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`${context}: The model returned text that could not be read as the required JSON object.${hint}${finishReason === "length" || finishReason === "content_filter" ? "" : ` Please retry or choose a model that supports JSON output in the ${settingLabel} setting.`}`);
  }
  if (finishReason === 'length' || finishReason === 'content_filter') {
    throw new Error(`${context}: The AI response was incomplete.${hint}`);
  }
  return parsed;
}
