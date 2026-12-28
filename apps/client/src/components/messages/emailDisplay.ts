function decodeBytes(bytes: Uint8Array, charset = "utf-8") {
  return new TextDecoder(charset.split("*")[0], { fatal: true }).decode(bytes);
}

function base64Bytes(value: string) {
  const compact = value.replace(/\s/g, "");
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(compact)) {
    throw new Error("Invalid Base64");
  }
  return Uint8Array.from(atob(compact), (character) => character.charCodeAt(0));
}

function quotedPrintableBytes(value: string) {
  const bytes: number[] = [];
  const unfolded = value.replace(/=\r?\n/g, "");
  for (const match of unfolded.matchAll(/=([\da-f]{2})|([\s\S])/giu)) {
    if (match[1]) bytes.push(parseInt(match[1], 16));
    else bytes.push(...new TextEncoder().encode(match[2]));
  }
  return Uint8Array.from(bytes);
}

export function decodeEmailHeader(value: string | null | undefined) {
  if (!value) return "";
  // Whitespace separating adjacent RFC 2047 encoded words is folding, not text.
  return value.replace(/(=\?[^?\s]+\?[bq]\?[^?]*\?=)\s+(?==\?[^?\s]+\?[bq]\?)/gi, "$1")
    .replace(/=\?([^?\s]+)\?([bq])\?([^?]*)\?=/gi, (original, charset: string, encoding: string, content: string) => {
      try {
        return decodeBytes(encoding.toLowerCase() === "b"
          ? base64Bytes(content)
          : quotedPrintableBytes(content.replace(/_/g, " ")), charset);
      } catch {
        return original;
      }
    });
}

function isReadableText(value: string) {
  return value.length > 0 && !Array.from(value).some((char) => {
    const code = char.charCodeAt(0);
    return (code < 32 && ![9, 10, 13].includes(code)) || code === 127;
  }) && /\p{L}/u.test(value);
}

export function decodeEmailBody(value: string) {
  // Some older records retained a part's transfer headers along with its body.
  const part = /^(Content-[\s\S]*?)\r?\n\r?\n([\s\S]*)$/i.exec(value);
  if (part) {
    const headers = part[1].replace(/\r?\n[ \t]+/g, " ");
    const encoding = /^content-transfer-encoding:\s*(base64|quoted-printable)\s*$/im.exec(headers)?.[1].toLowerCase();
    const charset = /charset\s*=\s*"?([^\s;"\r\n]+)/i.exec(headers)?.[1] || "utf-8";
    if (encoding) {
      try {
        const decoded = decodeBytes(encoding === "base64" ? base64Bytes(part[2]) : quotedPrintableBytes(part[2]), charset);
        if (isReadableText(decoded)) return decoded;
      } catch { /* Preserve the stored body when decoding is uncertain. */ }
      return value;
    }
  }

  // The current API returns a body without transfer metadata. Only decode a
  // complete Base64 block when it produces valid, readable UTF-8 text.
  const compact = value.replace(/\s/g, "");
  if (compact.length >= 32 && /^[A-Za-z0-9+/\s]*={0,2}\s*$/.test(value.trim())) {
    try {
      const decoded = decodeBytes(base64Bytes(value));
      if (isReadableText(decoded) && /[\s<>]/.test(decoded)) return decoded;
    } catch { /* Ordinary text and binary data stay unchanged. */ }
  }
  if (/(?:=[\da-f]{2}){2,}|=\r?\n|=20(?:\r?\n|$)/i.test(value)) {
    try {
      const decoded = decodeBytes(quotedPrintableBytes(value));
      if (isReadableText(decoded)) return decoded;
    } catch { /* Keep malformed or unsupported encodings readable as-is. */ }
  }
  return value;
}

export function isHtmlEmail(body: string) {
  return /<(?:!doctype\s+html|html|head|body|div|p|br|table|thead|tbody|tr|td|th|style|blockquote|span|a|ul|ol|li|img|h[1-6])(?:\s|>|\/)/i.test(body);
}

export function emailLinks(body: string) {
  const urls = isHtmlEmail(body)
    ? Array.from(new DOMParser().parseFromString(body, "text/html").querySelectorAll("a[href]"), (anchor) => anchor.getAttribute("href") || "")
    : Array.from(body.matchAll(/https?:\/\/[^\s<>"']+/gi), (match) => match[0].replace(/[.,;!?)\]]+$/, ""));
  return [...new Set(urls)].filter((value) => /^https?:\/\//i.test(value));
}
