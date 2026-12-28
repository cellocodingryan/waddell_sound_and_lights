export default {
  async email(message, env, ctx) {
    try {
      const from = message.from;
      const to = message.to;
      const subject = message.headers.get("subject") || "";
      const messageId = message.headers.get("message-id") || null;

      const rawBytes = await streamToBytes(message.raw);
      const rawText = new TextDecoder().decode(rawBytes);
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
          in_reply_to: message.headers.get("in-reply-to"),
          references: message.headers.get("references"),
          sent_at: message.headers.get("date"),
          reply_to: message.headers.get("reply-to"),
          to_header: message.headers.get("to"),
          cc_header: message.headers.get("cc"),
          raw_email_base64: bytesToBase64(rawBytes),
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


async function streamToBytes(stream) {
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

  return all;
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
  const separator = /\r?\n\r?\n/.exec(rawText);
  const headerBlock = separator ? rawText.slice(0, separator.index) : "";
  const rest = separator ? rawText.slice(separator.index + separator[0].length) : rawText;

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

function bytesToBase64(bytes) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 8192) binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  return btoa(binary);
}
