export default {
  async email(message, env, ctx) {
    try {
      const from = message.from;
      const to = message.to;
      const subject = message.headers.get("subject") || "";
      const messageId = message.headers.get("message-id") || null;

      const rawText = await streamToString(message.raw);
      const body = extractBody(rawText);

      const res = await fetch(env.INBOUND_EMAIL_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          secret: env.INBOUND_EMAIL_SECRET,
          from_email: from,
          from_name: null,
          to_email: to,
          subject,
          body,
          message_id: messageId,
        }),
      });

      if (!res.ok) {
        console.log("API text:", await res.text());
      }

      console.log("email on website");

      if (env.FORWARD_EMAIL_TO) {
        await message.forward(env.FORWARD_EMAIL_TO);
      }
    } catch (err) {
      console.error("Error in email worker", err);
    }
  },

  async fetch(request, env, ctx) {
    return new Response("Inbound email worker is running.", {
      status: 200,
      headers: { "Content-Type": "text/plain" },
    });
  },
};


async function streamToString(stream) {
  const reader = stream.getReader();
  const chunks = [];

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) chunks.push(value);
  }

  let totalLength = 0;
  for (const chunk of chunks) totalLength += chunk.length;

  const all = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    all.set(chunk, offset);
    offset += chunk.length;
  }

  return new TextDecoder("utf-8").decode(all);
}

/**
 * Extract the first text/plain part from a multipart email.
 * Strategy:
 *   - Find boundary in top-level headers
 *   - Find the first "Content-Type: text/plain" section
 *   - Take everything after its header blank line up to the next boundary
 * If no multipart or no match, fall back to "everything after first blank line".
 */
function extractBody(rawText) {
  // Split out top-level headers and rest
  const [headerBlock, rest = ""] = rawText.split(/\r?\n\r?\n/, 2);

  // Try boundary
  const boundaryMatch = headerBlock.match(/boundary="?([^"\r\n;]+)"?/i);
  const boundary = boundaryMatch ? boundaryMatch[1] : null;

  if (boundary) {
    const boundaryMarker = `--${boundary}`;

    // Find first text/plain part
    const plainIndex = rawText.search(/Content-Type:\s*text\/plain[\s\S]*?\r?\n\r?\n/i);
    if (plainIndex >= 0) {
      // Start of body = after blank line following this part's headers
      const start = rawText.indexOf("\n\n", plainIndex);
      const startCRLF = rawText.indexOf("\r\n\r\n", plainIndex);
      const bodyStart =
        startCRLF >= 0 && (startCRLF < start || start === -1)
          ? startCRLF + 4
          : start + 2;

      // End = next boundary marker
      const boundaryPos = rawText.indexOf(boundaryMarker, bodyStart);
      const bodyEnd = boundaryPos >= 0 ? boundaryPos : rawText.length;

      const body = rawText.slice(bodyStart, bodyEnd).trim();
      if (body) return body;
    }
  }

  // Fallback: non-multipart or we failed to parse – take "rest" as body
  return rest.trim();
}
