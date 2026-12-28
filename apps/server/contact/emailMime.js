import { simpleParser } from 'mailparser';
import { createHash } from 'node:crypto';

export const isHtmlBody = value => /<(?:!doctype\s+html|html|head|body|div|p|br|table|thead|tbody|tr|td|th|style|blockquote|span|a|ul|ol|li|img|h[1-6])(?:\s|>|\/)/i.test(value);
const base64 = value => {
  const compact = value.replace(/\s/g, '');
  if (!compact || !/^[a-z\d+/]*={0,2}$/i.test(compact) || compact.length % 4 === 1) return null;
  return compact;
};
export function decodeTransferText(value) {
  const decode = (text, encoding, charset = 'utf-8') => {
    let bytes;
    if (encoding === 'base64') {
      const compact = base64(text); if (!compact) return text;
      bytes = Buffer.from(compact, 'base64');
    } else {
      const values = [];
      for (const match of text.replace(/=\r?\n/g, '').matchAll(/=([\da-f]{2})|([\s\S])/giu)) {
        if (match[1]) values.push(parseInt(match[1],16)); else values.push(...Buffer.from(match[2], 'utf8'));
      }
      bytes = new Uint8Array(values);
    }
    try {
      const decoded = new TextDecoder(charset, { fatal: true }).decode(bytes);
      return /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(decoded) ? text : decoded;
    } catch { return text; }
  };
  const part = /^(Content-[\s\S]*?)\r?\n\r?\n([\s\S]*)$/i.exec(value);
  if (part) {
    const headers = part[1].replace(/\r?\n[ \t]+/g, ' ');
    const encoding = /^content-transfer-encoding:\s*(base64|quoted-printable)\s*$/im.exec(headers)?.[1].toLowerCase();
    const charset = /charset\s*=\s*"?([^\s;"\r\n]+)/i.exec(headers)?.[1] || 'utf-8';
    if (encoding) return decode(part[2], encoding, charset);
  }
  const compact = base64(value);
  if (compact?.length >= 32) {
    const decoded = decode(value, 'base64');
    if (/[\s<>]/.test(decoded) && /\p{L}/u.test(decoded)) return decoded;
  }
  if (/(?:=[\da-f]{2}){2,}|=\r?\n|=20(?:\r?\n|$)/i.test(value)) return decode(value, 'quoted-printable');
  return value;
}

// Older workers sometimes saved the first encoded part plus subsequent MIME
// boundaries, without its opening headers/boundary. Rebuild that envelope only;
// MailParser handles the encodings, nested multiparts, charsets and alternatives.
function mimeSource(value) {
  const boundary = /^--([^\r\n]+)\r?$/m.exec(value);
  const transportHeaders = /^(?:content-type|mime-version|message-id|received|content-transfer-encoding):/im.test(value.split(/\r?\n\r?\n/,1)[0]);
  const declaresMultipart = transportHeaders && /content-type:\s*multipart\//i.test(value.split(/\r?\n\r?\n/,1)[0]);
  if (boundary && (declaresMultipart || /^Content-(?:Type|Transfer-Encoding):/im.test(value.slice(boundary.index).split('\n').slice(1,8).join('\n')))) {
    const token = boundary[1].replace(/--$/, '');
    const before = value.slice(0,boundary.index).trim();
    if (/^(?:[a-z][\w-]*:[^\n]*\r?\n)+/i.test(before) && /content-type:\s*multipart\//i.test(before)) return value;
    if (!before) return `MIME-Version: 1.0\r\nContent-Type: multipart/alternative; boundary="${token}"\r\n\r\n${value}`;
    const partHeaders = /^content-type:/i.test(before) ? '' : `Content-Type: text/plain; charset=utf-8\r\n${base64(before) ? 'Content-Transfer-Encoding: base64\r\n' : ''}\r\n`;
    return `MIME-Version: 1.0\r\nContent-Type: multipart/alternative; boundary="${token}"\r\n\r\n--${token}\r\n${partHeaders}${value}`;
  }
  if (transportHeaders && /\r?\n\r?\n/.test(value)) return value;
  return null;
}
const cache = new Map();
let cacheSize = 0;
export async function decodeEmailMime(value) {
  const input = Buffer.isBuffer(value) ? value : String(value || '');
  const key = createHash('sha256').update(input).digest('hex');
  if (cache.has(key)) return cache.get(key).result;
  const source = Buffer.isBuffer(input) ? input : mimeSource(input);
  let result = { body: Buffer.isBuffer(input) ? input.toString('utf8') : decodeTransferText(input) };
  if (source) {
    const parsed = await simpleParser(source, { skipHtmlToText: true, skipTextToHtml: true, skipImageLinks: true });
    if (parsed.html || parsed.text || parsed.attachments?.length) result = { body: parsed.html || parsed.text || '(This email contains attachments but no text body.)', subject: parsed.subject, messageId: parsed.messageId,
      inReplyTo: parsed.inReplyTo, references: parsed.references, sentAt: Number.isFinite(parsed.date?.getTime()) ? parsed.date.toISOString() : undefined,
      replyTo: parsed.replyTo?.text, toHeader: parsed.to?.text, ccHeader: parsed.cc?.text };
  }
  const size = Buffer.byteLength(result.body || '');
  if (size < 4 * 1024 * 1024) {
    while (cache.size && (cache.size >= 200 || cacheSize + size > 16 * 1024 * 1024)) {
      const oldest = cache.keys().next().value; cacheSize -= cache.get(oldest).size; cache.delete(oldest);
    }
    cache.set(key, { result, size }); cacheSize += size;
  }
  return result;
}
export async function normalizeStoredEmail(row) {
  const parsed = await decodeEmailMime(row.body);
  return { ...row, body: parsed.body, subject: row.subject || parsed.subject || null,
    email_message_id: row.email_message_id || parsed.messageId || null,
    email_in_reply_to: row.email_in_reply_to || parsed.inReplyTo || null,
    email_references: row.email_references?.length ? row.email_references : parsed.references || [],
    email_sent_at: row.email_sent_at || parsed.sentAt || null,
    email_reply_to: row.email_reply_to || parsed.replyTo || null,
    email_to_header: row.email_to_header || parsed.toHeader || null,
    email_cc_header: row.email_cc_header || parsed.ccHeader || null };
}
