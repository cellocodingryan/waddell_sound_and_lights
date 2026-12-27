function unfoldHeader(value) {
  return value.replace(/\r?\n[ \t]+/g, " ").trim();
}

function decodeUtf8Base64(value) {
  const bytes = Uint8Array.from(atob(value.replace(/\s/g, "")), (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function decodeQuotedPrintable(value) {
  const withoutSoftBreaks = value.replace(/=\r?\n/g, "");
  const bytes = [];

  for (let index = 0; index < withoutSoftBreaks.length; index += 1) {
    const char = withoutSoftBreaks[index];
    const hex = withoutSoftBreaks.slice(index + 1, index + 3);

    if (char === "=" && /^[0-9a-fA-F]{2}$/.test(hex)) {
      bytes.push(parseInt(hex, 16));
      index += 2;
    } else {
      bytes.push(char.charCodeAt(0));
    }
  }

  return new TextDecoder().decode(Uint8Array.from(bytes));
}

function decodeMimeWords(value) {
  return value.replace(/=\?([^?]+)\?([bqBQ])\?([^?]+)\?=/g, (_match, charset, encoding, encoded) => {
    const normalizedCharset = String(charset).toLowerCase();
    if (normalizedCharset !== "utf-8" && normalizedCharset !== "us-ascii") return encoded;

    if (String(encoding).toLowerCase() === "b") {
      return decodeUtf8Base64(encoded);
    }

    return decodeQuotedPrintable(String(encoded).replace(/_/g, " "));
  });
}

function parseAddress(value) {
  const text = decodeMimeWords(unfoldHeader(value));
  const match = text.match(/^(.*)<([^>]+)>$/);

  if (!match) {
    return {
      name: null,
      email: text.trim(),
    };
  }

  const name = match[1].trim().replace(/^"|"$/g, "");
  return {
    name: name || null,
    email: match[2].trim(),
  };
}

async function streamToBytes(stream) {
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function headerValue(headers, name) {
  return decodeMimeWords(unfoldHeader(headers.get(name) || ""));
}

function contentTypeBoundary(contentType) {
  const match = contentType.match(/boundary="?([^";]+)"?/i);
  return match?.[1] || null;
}

function contentTransferEncoding(partHeaders) {
  const match = partHeaders.match(/^content-transfer-encoding:\s*([^\r\n]+)/im);
  return match?.[1]?.trim().toLowerCase() || "";
}

function partContentType(partHeaders) {
  const match = partHeaders.match(/^content-type:\s*([^\r\n;]+)/im);
  return match?.[1]?.trim().toLowerCase() || "text/plain";
}

function splitHeadersAndBody(raw) {
  const separator = raw.includes("\r\n\r\n") ? "\r\n\r\n" : "\n\n";
  const separatorIndex = raw.indexOf(separator);

  if (separatorIndex === -1) {
    return { headers: "", body: raw };
  }

  return {
    headers: raw.slice(0, separatorIndex),
    body: raw.slice(separatorIndex + separator.length),
  };
}

function decodePartBody(body, encoding) {
  if (encoding === "base64") return decodeUtf8Base64(body);
  if (encoding === "quoted-printable") return decodeQuotedPrintable(body);
  return body.trim();
}

function extractTextBody(rawEmail, contentType) {
  const { body } = splitHeadersAndBody(rawEmail);
  const boundary = contentTypeBoundary(contentType);

  if (!boundary) return body.trim();

  const parts = body.split(`--${boundary}`);
  let htmlFallback = "";

  for (const part of parts) {
    if (!part.trim() || part.trim() === "--") continue;

    const { headers: partHeaders, body: partBody } = splitHeadersAndBody(part.trim());
    const type = partContentType(partHeaders);
    const encoding = contentTransferEncoding(partHeaders);
    const decoded = decodePartBody(partBody, encoding);

    if (type === "text/plain") return decoded.trim();
    if (type === "text/html" && !htmlFallback) {
      htmlFallback = decoded
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<\/p>/gi, "\n\n")
        .replace(/<[^>]+>/g, "")
        .trim();
    }
  }

  return htmlFallback || body.trim();
}

addEventListener("fetch", (event) => {
  event.respondWith(new Response("Waddell inbound email worker is running.", {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
    },
  }));
});

addEventListener("email", (event) => {
  event.waitUntil(forwardInboundEmail(event.message));
});

async function forwardInboundEmail(message) {
  if (!INBOUND_EMAIL_ENDPOINT || !INBOUND_EMAIL_SECRET) {
    message.setReject("Inbound email forwarding is not configured.");
    return;
  }

  const rawBytes = await streamToBytes(message.raw);
  const rawEmail = new TextDecoder().decode(rawBytes);
  const from = parseAddress(headerValue(message.headers, "from") || message.from);
  const subject = headerValue(message.headers, "subject");
  const messageId = headerValue(message.headers, "message-id");
  const contentType = headerValue(message.headers, "content-type");
  const body = extractTextBody(rawEmail, contentType);

  const response = await fetch(INBOUND_EMAIL_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      secret: INBOUND_EMAIL_SECRET,
      from_email: from.email,
      from_name: from.name,
      to_email: message.to,
      subject,
      body,
      message_id: messageId || null,
      in_reply_to: headerValue(message.headers, "in-reply-to"),
      references: headerValue(message.headers, "references"),
      sent_at: headerValue(message.headers, "date"),
      reply_to: headerValue(message.headers, "reply-to"),
      to_header: headerValue(message.headers, "to"),
      cc_header: headerValue(message.headers, "cc"),
      raw_email_base64: bytesToBase64(rawBytes),
    }),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(`Inbound email forward failed: ${response.status} ${text}`);
  }
}

function bytesToBase64(bytes) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 8192) binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  return btoa(binary);
}
