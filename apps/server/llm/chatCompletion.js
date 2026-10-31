import { randomUUID } from "node:crypto";

// Emit one complete JSON record per outbound request. Unlike console object
// inspection, JSON.stringify preserves long messages and nested arrays in full.
export async function sendChatCompletion({ baseUrl, workflow, ...payload }) {
  const body = JSON.stringify(payload);
  console.info(JSON.stringify({
    timestamp: new Date().toISOString(),
    event: "ai_prompt",
    request_id: randomUUID(),
    workflow,
    ...JSON.parse(body),
  }));
  return fetch(`${baseUrl.replace(/\/$/, "")}/v1/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  });
}
