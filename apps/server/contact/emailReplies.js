import { DOMParser } from 'linkedom';
import addressparser from 'nodemailer/lib/addressparser/index.js';
import { createHash } from 'node:crypto';
import { decodeTransferText, isHtmlBody } from './emailMime.js';

const clean = value => String(value || '').replace(/\u00a0|\u202f/g, ' ').trim();
export const contentIdentity = value => clean(value).replace(/\s+/g, ' ');
function rootFor(html) {
  return new DOMParser().parseFromString(`<html><body><div data-email-content-root>${html}</div></body></html>`, 'text/html').querySelector('[data-email-content-root]');
}
function nodeText(node) {
  if (node.nodeType === 3) return node.textContent;
  const tag = node.localName;
  if (['script','style','head','template'].includes(tag)) return '';
  if (tag === 'br') return '\n';
  if (tag === 'img') return node.getAttribute('alt') ? `[${node.getAttribute('alt')}]` : '';
  const text = Array.from(node.childNodes || [], nodeText).join('');
  if (tag === 'a') {
    const href = node.getAttribute('href') || '';
    return /^https?:\/\//i.test(href) && !text.includes(href) ? `${text} (${href})` : text;
  }
  if (['td','th'].includes(tag)) return `${text}\t`;
  return ['div','p','tr','table','ul','ol','li','section','article','blockquote','h1','h2','h3','h4'].includes(tag) ? `${text}\n` : text;
}
export function htmlText(html) {
  return nodeText(rootFor(html)).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
function senderAddress(value) {
  const parsed = addressparser(clean(value), { flatten: true });
  return parsed.find(item => /@/.test(item.address || ''))?.address?.toLowerCase() || null;
}
function metadata(fields = {}) {
  const dateLabel = clean(fields.date || fields.sent);
  const date = Date.parse(dateLabel.replace(/\bat\b/i, ' ').replace(/[\u200e\u200f]/g,''));
  return { from_email: senderAddress(fields.from), from_label: clean(fields.from) || null,
    to_email: clean(fields.to) || null, subject: clean(fields.subject) || null,
    sent_at: Number.isFinite(date) ? new Date(date).toISOString() : null, date_label: dateLabel || null };
}
function headerAt(lines, start) {
  const fields = {};
  let cursor = start;
  let previous;
  for (; cursor < lines.length; cursor += 1) {
    const line = lines[cursor].replace(/^\s*(?:>\s*)+/, '').trim();
    const match = /^(from|date|sent|to|cc|subject):\s*(.*)$/i.exec(line);
    if (match) { previous = match[1].toLowerCase(); fields[previous] = match[2]; continue; }
    if (previous && /^\s+\S/.test(lines[cursor]) && line && !/^[-_]{3}/.test(line)) { fields[previous] += ` ${line}`; continue; }
    break;
  }
  if (!senderAddress(fields.from) || !(fields.date || fields.sent) || !(fields.to || fields.subject)) return null;
  while (cursor < lines.length && !lines[cursor].trim()) cursor += 1;
  return { ...metadata(fields), end: cursor };
}
function gmailHeader(value) {
  const header = clean(value).replace(/^On\s+/i,'').replace(/\s*wrote:\s*$/i,'');
  const email = header.match(/[^\s<>]+@[^\s<>]+/u);
  const prefix = email ? header.slice(0,email.index).replace(/<\s*$/,'').trim() : header;
  const date = /^(.+?\d{1,2}:\d{2}(?:\s*[ap]m)?(?:\s*(?:[+-]\d{4}|GMT|UTC))?)/i.exec(prefix)?.[1] || prefix;
  return { ...metadata({ date, from: email?.[0] }), from_label: header };
}
function quoted(body, info, options, depth) {
  const parsed = parseBody(body, options, depth + 1);
  const current = parsed.text || isHtmlBody(parsed.body) && /<img\b/i.test(parsed.body)
    ? [{ ...info, body: parsed.body, text: parsed.text, source: 'embedded_quote' }] : [];
  return [...parsed.quotes, ...current];
}
function parsePlain(input, options, depth) {
  const lines = input.replace(/\r\n?/g, '\n').split('\n');
  const kept = [];
  const quotes = [];
  for (let i = 0; i < lines.length; i += 1) {
    const info = headerAt(lines,i);
    if (info) {
      const rest = lines.slice(info.end).map(line => line.replace(/^\s*> ?/, '')).join('\n');
      quotes.push(...quoted(rest,info,options,depth)); break;
    }
    // Gmail/Thunderbird can fold the attribution across several lines.
    if (/^\s*On\s+/i.test(lines[i])) {
      let attribution = '';
      let end = i;
      for (; end < Math.min(lines.length,i+5); end += 1) {
        attribution += `${lines[end].trim()} `;
        if (/wrote:\s*$/i.test(attribution)) break;
      }
      if (/wrote:\s*$/i.test(attribution)) {
        let cursor = end + 1;
        while (cursor < lines.length && !lines[cursor].trim()) cursor += 1;
        const prefixed = /^\s*>/.test(lines[cursor] || '');
        const history = [];
        for (; cursor < lines.length; cursor += 1) {
          if (prefixed && lines[cursor].trim() && !/^\s*>/.test(lines[cursor])) break;
          history.push(lines[cursor].replace(/^\s*> ?/, ''));
        }
        if (history.some(line=>line.trim())) {
          quotes.push(...quoted(history.join('\n'),gmailHeader(attribution),options,depth));
          i = cursor - 1; continue;
        }
      }
    }
    if (/^\s*[-_]{2,}\s*Original Message\s*[-_]{2,}\s*$/i.test(lines[i])) {
      const tail = lines.slice(i+1).join('\n').trim();
      if ((options.precedingText || []).some(previous => tail.endsWith(previous.trim()) && previous.trim())) {
        quotes.push(...quoted(tail,{},options,depth)); break;
      }
      // A real Outlook header following the separator is parsed next iteration.
      if (headerAt(lines,i+1)) continue;
    }
    if (/^\s*>/.test(lines[i])) {
      const history = [];
      let end = i;
      while (end < lines.length && (!lines[end].trim() || /^\s*>/.test(lines[end]))) history.push(lines[end++].replace(/^\s*> ?/,''));
      quotes.push(...quoted(history.join('\n'),{},options,depth)); i = end - 1; continue;
    }
    kept.push(lines[i]);
  }
  return { body: kept.join('\n').trim(), text: kept.join('\n').trim(), quotes };
}
const quoteSelector = '.gmail_quote, .yahoo_quoted, blockquote, #mail-editor-reference-message-container, #divRplyFwdMsg, .OutlookMessageHeader';
function parseHtml(input, options, depth) {
  const root = rootFor(input);
  const quotes = [];
  for (let count = 0; count < 100; count += 1) {
    const node = root.querySelector(quoteSelector);
    if (!node) break;
    const id = node.getAttribute('id');
    let info = {};
    let body;
    if (id === 'divRplyFwdMsg' || node.classList.contains('OutlookMessageHeader')) {
      info = headerAt(htmlText(node.outerHTML).split('\n'),0) || {};
      const following = [];
      let boundary = node;
      while (!boundary.nextSibling && boundary.parentNode !== root && boundary.parentNode) boundary = boundary.parentNode;
      while (boundary.nextSibling) { following.push(boundary.nextSibling.outerHTML ?? boundary.nextSibling.textContent); boundary.nextSibling.remove(); }
      body = following.join('');
    } else if (id === 'mail-editor-reference-message-container') {
      info = headerAt(htmlText(node.outerHTML).split('\n'),0) || {};
      const content = node.querySelector('[id="mail-editor-reference-message-body"]');
      body = content?.innerHTML || '';
    } else {
      const attribution = node.querySelector('.gmail_attr, .moz-cite-prefix') ||
        (node.previousElementSibling && (/^On .+wrote:\s*$/is.test(htmlText(node.previousElementSibling.outerHTML)) || node.previousElementSibling.matches('.moz-cite-prefix')) ? node.previousElementSibling : null);
      if (attribution) { info = gmailHeader(htmlText(attribution.outerHTML)); attribution.remove(); }
      else {
        const firstText = htmlText(node.innerHTML);
        const firstLines = firstText.split('\n');
        const headers = headerAt(firstLines,0);
        if (headers) info = headers;
        else if (/^On .+wrote:/is.test(firstText)) info = gmailHeader(firstText.split(/wrote:/i)[0]+'wrote:');
      }
      body = node.localName === 'blockquote' ? node.innerHTML : node.querySelector('blockquote')?.innerHTML || node.innerHTML;
    }
    quotes.push(...quoted(body,info,options,depth)); node.remove();
  }
  let body = root.innerHTML.trim();
  let text = htmlText(body);
  // Some clients use plain From/Date/To headers inside HTML rather than a quote
  // container. Parse those headers without passing MIME/source markup to users.
  const plain = parsePlain(text,options,depth);
  if (plain.quotes.length) { body = plain.body; text = plain.text; quotes.push(...plain.quotes); }
  return { body, text, quotes };
}
function parseBody(input, options, depth = 0) {
  const body = decodeTransferText(String(input || ''));
  if (depth >= 15 || options.forwarded || /(?:begin forwarded message|[- ]+forwarded message[- :]+)/i.test(body)) {
    return { body, text: isHtmlBody(body) ? htmlText(body) : body, quotes: [] };
  }
  return isHtmlBody(body) ? parseHtml(body,options,depth) : parsePlain(body,options,depth);
}
export function splitEmailReplies(input, options = {}) {
  const result = parseBody(input,options);
  const seen = new Set();
  const quotes = result.quotes.filter(quote => {
    const identity = contentIdentity(`${quote.from_email || ''}\n${quote.date_label || ''}\n${quote.text}`);
    if (!quote.text || seen.has(identity)) return false; seen.add(identity);
    quote.id = createHash('sha256').update(identity).digest('hex').slice(0,24); return true;
  });
  return { new_text: result.text, display_body: result.body, quoted_messages: quotes, has_quoted_history: result.quotes.length > 0 };
}
