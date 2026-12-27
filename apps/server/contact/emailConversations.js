import { createHash } from 'node:crypto';
import addressparser from 'nodemailer/lib/addressparser/index.js';
import { pool } from '../db/pool.js';

export function messageIds(value) {
  const input = Array.isArray(value) ? value.join(' ') : String(value || '');
  return [...new Set(input.match(/<[^<>\s\x00-\x1f]+@[^<>\s\x00-\x1f]+>/g) || [])].slice(-100);
}
export function singleAddress(value) {
  if (typeof value !== 'string' || /[\r\n]/.test(value)) return null;
  const parsed = addressparser(value, { flatten: true });
  return parsed.length === 1 && /^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(parsed[0].address || '') ? parsed[0].address.toLowerCase() : null;
}
export const mailboxLockKey = ownerId => `reply-draft:email-mailbox:${ownerId}`;
export async function withMailboxLock(db, ownerId, run) {
  const client = await db.connect();
  let broken = false;
  let locked = false;
  try {
    await client.query('select pg_advisory_lock(hashtext($1))', [mailboxLockKey(ownerId)]); locked = true;
    return await run(client);
  } finally {
    if (locked) try { await client.query('select pg_advisory_unlock(hashtext($1))', [mailboxLockKey(ownerId)]); } catch { broken = true; }
    client.release(broken);
  }
}
function plainHtml(value) {
  return value.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<(?:br|\/p|\/div|\/tr|\/li)\b[^>]*>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&(?:amp|lt|gt|quot|apos|nbsp);|&#(x[0-9a-f]+|\d+);/gi, (token, numeric) => {
      if (numeric) { const point = numeric[0].toLowerCase() === 'x' ? parseInt(numeric.slice(1), 16) : Number(numeric); return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : token; }
      return ({ '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'", '&nbsp;': ' ' })[token.toLowerCase()] || token;
    });
}
function decodeStoredBody(value) {
  const quotedPrintable = text => {
    const bytes = [];
    for (const match of text.replace(/=\r?\n/g, '').matchAll(/=([\da-f]{2})|([\s\S])/giu)) {
      if (match[1]) bytes.push(parseInt(match[1],16)); else bytes.push(...Buffer.from(match[2],'utf8'));
    }
    return new Uint8Array(bytes);
  };
  const readable = text => text && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ufffd]/.test(text) && /\p{L}/u.test(text);
  const decode = (text,encoding,charset='utf-8') => new TextDecoder(charset,{fatal:true}).decode(encoding==='base64' ? Buffer.from(text.replace(/\s/g,''),'base64') : quotedPrintable(text));
  const part = /^(Content-[\s\S]*?)\r?\n\r?\n([\s\S]*)$/i.exec(value);
  if (part) {
    const headers = part[1].replace(/\r?\n[ \t]+/g,' ');
    const encoding = /^content-transfer-encoding:\s*(base64|quoted-printable)\s*$/im.exec(headers)?.[1].toLowerCase();
    const charset = /charset\s*=\s*"?([^\s;"\r\n]+)/i.exec(headers)?.[1] || 'utf-8';
    if (encoding) { try { const text=decode(part[2],encoding,charset); if(readable(text)) return text; } catch { /* Keep undecodable originals. */ } return value; }
  }
  const encoded=value.replace(/\s/g,'');
  if(encoded.length>=32 && /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) {
    try { const text=decode(encoded,'base64'); if(readable(text) && /[\s<>]/.test(text)) return text; } catch { /* Keep ordinary text. */ }
  }
  if(/(?:=[\da-f]{2}){2,}|=\r?\n|=20(?:\r?\n|$)/i.test(value)) {
    try { const text=decode(value,'quoted-printable'); if(readable(text)) return text; } catch { /* Preserve malformed encodings. */ }
  }
  return value;
}
// Conservative removal: retain inline answers, signatures and forwarded content.
// The complete stored body is always returned separately for expansion.
export function messageContent(body, { forwarded = false, precedingText = [] } = {}) {
  const original = decodeStoredBody(String(body || ''));
  const keepForwarded = forwarded || /(?:begin forwarded message|[- ]+forwarded message[- :]+)/i.test(original);
  const html = /<(?:html|body|div|p|br|blockquote)\b/i.test(original);
  let withoutQuotes = original;
  if (html && !keepForwarded) {
    // Remove balanced blockquotes, preserving content after them and nested quotes.
    let depth = 0; let cursor = 0; let result = '';
    for (const match of original.matchAll(/<\/?blockquote\b[^>]*>/gi)) {
      if (depth === 0) result += original.slice(cursor, match.index);
      if (/^<\//.test(match[0])) depth = Math.max(0, depth - 1); else depth += 1;
      cursor = match.index + match[0].length;
    }
    if (cursor && depth === 0) withoutQuotes = result + original.slice(cursor);
  }
  const text = (html ? plainHtml(withoutQuotes) : withoutQuotes).replace(/\r\n/g, '\n');
  const lines = text.split('\n');
  const kept = [];
  let originalHistory = false;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!keepForwarded && /^\s*-{2,}\s*Original Message\s*-{2,}\s*$/i.test(line)) {
      const tail = lines.slice(i + 1).join('\n').trim();
      // Remove Outlook's unprefixed history only when its trailing body exactly
      // matches a real earlier message. Ambiguous/inline/forwarded content stays.
      const known = precedingText.some(previous => {
        const content = previous.trim();
        if (!content || !tail.endsWith(content)) return false;
        const headers = tail.slice(0, -content.length).trim();
        return headers.split('\n').every(header => !header.trim() || /^(from|sent|date|to|cc|subject):/i.test(header.trim()));
      });
      if (known) { originalHistory = true; break; }
    }
    if (!keepForwarded && /^\s*>/.test(line)) { originalHistory = true; continue; }
    if (!keepForwarded && /^\s*On .+wrote:\s*$/i.test(line) && lines.slice(i + 1).find(item => item.trim())?.trim().startsWith('>')) { originalHistory = true; continue; }
    kept.push(line);
  }
  return { new_text: kept.join('\n').trim(), has_quoted_history: originalHistory || withoutQuotes !== original };
}
const time = row => new Date(row.email_sent_at || row.created_at).getTime() || 0;
export function buildEmailConversations(rows, ownerId) {
  const parents = rows.map((_, i) => i);
  const root = i => parents[i] === i ? i : (parents[i] = root(parents[i]));
  const tokens = new Map();
  for (const [i, row] of rows.entries()) {
    const ids = [...messageIds(row.email_message_id), ...messageIds(row.email_in_reply_to), ...messageIds(row.email_references)].map(id => `id:${id}`);
    if (row.email_thread_id && row.email_provider) ids.push(`provider:${row.email_provider}:${row.email_thread_id}`);
    for (const token of ids) { if (tokens.has(token)) parents[root(i)] = root(tokens.get(token)); else tokens.set(token, i); }
  }
  const groups = new Map();
  for (const [i, row] of rows.entries()) { const key = root(i); if (!groups.has(key)) groups.set(key, []); groups.get(key).push(row); }
  return [...groups.values()].map(group => {
    const byId = new Map(group.flatMap(row => messageIds(row.email_message_id).map(id => [id, row])));
    const depths = new Map();
    const depth = (row, visiting = new Set()) => {
      if (depths.has(row.id)) return depths.get(row.id);
      if (visiting.has(row.id)) return 0;
      const next = new Set([...visiting, row.id]);
      const parent = byId.get(messageIds(row.email_in_reply_to)[0] || messageIds(row.email_references).at(-1));
      const value = parent && parent !== row ? depth(parent, next) + 1 : 0;
      depths.set(row.id, value); return value;
    };
    group.sort((a, b) => time(a) - time(b) || depth(a) - depth(b) || String(a.id).localeCompare(String(b.id)));
    // Only provider/message identities deduplicate; equal bodies or subjects never do.
    const seen = new Set();
    const ordered = group.filter(row => {
      const id = messageIds(row.email_message_id)[0];
      const identity = id ? `${row.from_user_id || row.from_email}:${id}` : `local:${row.id}`;
      if (seen.has(identity)) return false; seen.add(identity); return true;
    });
    const precedingText = [];
    const messages = ordered.map(row => {
      const content = messageContent(row.body, { forwarded: /^\s*(fw|fwd):/i.test(row.subject || ''), precedingText });
      precedingText.push(content.new_text);
      return { ...row, ...content, direction: row.from_user_id === ownerId ? 'sent' : 'received', sent_at: row.email_sent_at || row.created_at };
    });
    const first = messages[0];
    const providerThread = messages.find(row => row.email_thread_id && row.email_provider);
    const identity = providerThread ? `${providerThread.email_provider}:${providerThread.email_thread_id}`
      : messageIds(first.email_references)[0] || messageIds(first.email_in_reply_to)[0] || messageIds(first.email_message_id)[0] || `local:${first.id}`;
    const key = `email-thread:${ownerId}:${createHash('sha256').update(identity).digest('hex')}`;
    const incoming = messages.findLast(row => row.direction === 'received');
    const known = new Set(messages.flatMap(row => messageIds(row.email_message_id)));
    const missing = [...new Set(messages.flatMap(row => [...messageIds(row.email_in_reply_to), ...messageIds(row.email_references)]).filter(id => !known.has(id)))];
    return { key, messages, message_ids: group.map(row => row.id), latest_incoming_id: incoming?.id || null,
      needs_reply: Boolean(incoming && messages.at(-1)?.direction === 'received'),
      history_incomplete: missing.length > 0 || messages.some(row => !row.email_message_id || row.has_quoted_history && !row.email_in_reply_to && !row.email_references?.length),
      missing_message_ids: missing, updated_at: messages.at(-1)?.sent_at };
  }).sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime() || a.key.localeCompare(b.key));
}
export async function mailboxMessages(ownerId, db = pool, includeFiltered = false) {
  return (await db.query(`select m.id,m.from_user_id,m.to_user_id,m.body,m.subject,m.is_filtered,m.filter_reasons,m.created_at,
    m.email_message_id,m.email_in_reply_to,m.email_references,m.email_provider,m.email_thread_id,m.email_sent_at,
    m.email_reply_to,m.email_to_header,m.email_cc_header,m.email_raw is not null as has_raw_email, f.email as from_email, f.first_name, f.last_name, t.email as to_email
    from messages m join users f on f.id=m.from_user_id join users t on t.id=m.to_user_id
    where (m.from_user_id=$1 or m.to_user_id=$1) ${includeFiltered ? '' : 'and (m.from_user_id=$1 or m.is_filtered=false)'}
    order by coalesce(m.email_sent_at,m.created_at),m.id`, [ownerId])).rows;
}
export async function loadEmailConversation(sourceId, ownerId, db = pool, { includeFiltered = false } = {}) {
  const rows = await mailboxMessages(ownerId, db, includeFiltered);
  return buildEmailConversations(rows, ownerId).find(thread => thread.message_ids.includes(sourceId));
}
export function replyHeaders(parent) {
  const inReplyTo = messageIds(parent.email_message_id)[0] || null;
  return { inReplyTo, references: [...new Set([...messageIds(parent.email_references), ...messageIds(parent.email_in_reply_to), ...(inReplyTo ? [inReplyTo] : [])])].slice(-100) };
}
export async function invalidateEmailDrafts(db, ownerId) {
  if (ownerId !== process.env.MASTER_USER_ID) return;
  // All persistence paths hold the same mailbox lock as approved sends.
  const rows = (await db.query("select * from reply_drafts where channel='email' and status in ('pending','failed','generating')")).rows;
  if (!rows.length) return;
  const { emailSnapshot } = await import('../reply-drafts/adapters.js');
  const { conversationFingerprint } = await import('../reply-drafts/service.js');
  for (const row of rows) {
    try {
      const snapshot = await emailSnapshot(row.source_id, db);
      if (conversationFingerprint(snapshot) === row.fingerprint) continue;
    } catch (error) { if (![400,404].includes(error.status)) throw error; }
    const changed = (await db.query(`update reply_drafts set status='stale', revision=revision+1,
      error='New email activity changed this conversation. Generate and review a fresh draft.', updated_at=now() where id=$1 returning *`, [row.id])).rows[0];
    await db.query("insert into reply_draft_events(draft_id,action,revision) values($1,'invalidated',$2)", [changed.id, changed.revision]);
  }
}
