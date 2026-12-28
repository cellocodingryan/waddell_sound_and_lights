import { normalizeStoredEmail } from './emailMime.js';
import { splitEmailReplies, contentIdentity } from './emailReplies.js';
import { createHash } from 'node:crypto';
import addressparser from 'nodemailer/lib/addressparser/index.js';
import { pool } from '../db/pool.js';
import { emailSender } from '../email/sender.js';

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
export function messageContent(body, options = {}) {
  return splitEmailReplies(body, options);
}
const time = row => new Date(row.email_sent_at || row.created_at).getTime() || 0;
const isReply = subject => /^\s*re\s*:/i.test(subject || '');
function legacyThreadKey(rows, ownerId) {
  if (rows.some(row => row.delivery_channel === 'platform')) return null;
  const subjects = new Set(rows.map(row => String(row.subject || '').replace(/^(?:\s*re\s*:)+/i, '').trim().toLowerCase()));
  const participants = new Set(rows.map(row => singleAddress(row.from_user_id === ownerId ? row.to_email : row.from_email)));
  const subject = [...subjects][0];
  const participant = [...participants][0];
  if (subjects.size !== 1 || participants.size !== 1 || !participant || !subject || subject === '(no subject)' || /^\s*(fw|fwd):/i.test(subject)) return null;
  return JSON.stringify([participant, subject]);
}
export function buildEmailConversations(rows, ownerId) {
  const parents = rows.map((_, i) => i);
  const root = i => parents[i] === i ? i : (parents[i] = root(parents[i]));
  const tokens = new Map();
  for (const [i, row] of rows.entries()) {
    const ids = [...messageIds(row.email_message_id), ...messageIds(row.email_in_reply_to), ...messageIds(row.email_references)].map(id => `id:${id}`);
    ids.push(`local:${row.id}`);
    if (row.reply_to_message_id) ids.push(`local:${row.reply_to_message_id}`);
    if (row.email_thread_id && row.email_provider) ids.push(`provider:${row.email_provider}:${row.email_thread_id}`);
    for (const token of ids) { if (tokens.has(token)) parents[root(i)] = root(tokens.get(token)); else tokens.set(token, i); }
  }
  // Older sends/forwarders discarded or replaced reply IDs. Recover only an
  // explicit Re: with one earlier conversation for this subject and participant.
  const headerGroups = new Map();
  for (const [i, row] of rows.entries()) {
    const key = root(i);
    if (!headerGroups.has(key)) headerGroups.set(key, []);
    headerGroups.get(key).push(row);
  }
  const candidates = [...headerGroups].map(([index, messages]) => ({ index, messages,
    first: [...messages].sort((a, b) => time(a) - time(b) || String(a.id).localeCompare(String(b.id)))[0],
    key: legacyThreadKey(messages, ownerId) })).sort((a, b) => time(a.first) - time(b.first) || String(a.first.id).localeCompare(String(b.first.id)));
  const originals = new Map();
  for (const candidate of candidates) {
    if (!candidate.key || isReply(candidate.first.subject)) continue;
    if (!originals.has(candidate.key)) originals.set(candidate.key, []);
    originals.get(candidate.key).push(candidate);
  }
  const recovered = new Set();
  for (const reply of candidates) {
    if (!reply.key || !isReply(reply.first.subject)) continue;
    const matches = (originals.get(reply.key) || []).filter(original => original.messages.some(message => time(message) <= time(reply.first)
        && (message.from_user_id === ownerId) !== (reply.first.from_user_id === ownerId))
      && !original.messages.some(a => reply.messages.some(b => a.email_provider && a.email_provider === b.email_provider
        && a.email_thread_id && b.email_thread_id && a.email_thread_id !== b.email_thread_id)));
    if (matches.length !== 1) continue;
    parents[root(reply.index)] = root(matches[0].index);
    matches[0].messages.push(...reply.messages);
    for (const message of reply.messages) recovered.add(message.id);
  }
  const groups = new Map();
  for (const [i, row] of rows.entries()) { const key = root(i); if (!groups.has(key)) groups.set(key, []); groups.get(key).push(row); }
  return [...groups.values()].map(group => {
    const byId = new Map(group.flatMap(row => messageIds(row.email_message_id).map(id => [id, row])));
    const byLocalId = new Map(group.map(row => [row.id, row]));
    const depths = new Map();
    const depth = (row, visiting = new Set()) => {
      if (depths.has(row.id)) return depths.get(row.id);
      if (visiting.has(row.id)) return 0;
      const next = new Set([...visiting, row.id]);
      const parent = byLocalId.get(row.reply_to_message_id) || byId.get(messageIds(row.email_in_reply_to)[0] || messageIds(row.email_references).at(-1));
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
      const content = row.delivery_channel === 'platform'
        ? { new_text: row.body, display_body: row.body, quoted_messages: [], has_quoted_history: false }
        : messageContent(row.body, { forwarded: /^\s*(fw|fwd):/i.test(row.subject || ''), precedingText });
      precedingText.push(content.new_text);
      return { ...row, ...content, direction: row.from_user_id === ownerId ? 'sent' : 'received', sent_at: row.email_sent_at || row.created_at };
    });
    // Embedded headers are quoted evidence, not separately received messages.
    // Hide quote copies only when an actual synced message has the same content.
    const actualCopies = messages.map(message => ({ text: contentIdentity(message.new_text), sender: message.from_email,
      providerId: messageIds(message.email_message_id)[0], timestamp: time(message) }));
    const shownQuotes = new Set();
    for (const message of [...messages].reverse()) {
      const references = new Set([...messageIds(message.email_in_reply_to), ...messageIds(message.email_references)]);
      message.quoted_messages = message.quoted_messages.filter(quote => {
        const text = contentIdentity(quote.text);
        const matchesActual = actualCopies.some(actual => actual.text === text &&
          (references.has(actual.providerId) && (!quote.from_email || quote.from_email === actual.sender)
            || quote.from_email === actual.sender && quote.sent_at && Math.abs(new Date(quote.sent_at).getTime() - actual.timestamp) < 60000));
        if (matchesActual || shownQuotes.has(quote.id)) return false;
        shownQuotes.add(quote.id); return true;
      });
    }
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
      history_incomplete: group.some(row => recovered.has(row.id)) || missing.length > 0 || messages.some(row => row.delivery_channel !== 'platform' && (row.quoted_messages.length > 0 || !row.email_message_id || row.has_quoted_history && !row.email_in_reply_to && !row.email_references?.length)),
      missing_message_ids: missing, updated_at: messages.at(-1)?.sent_at };
  }).sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime() || a.key.localeCompare(b.key));
}
export async function mailboxMessages(ownerId, db = pool, includeFiltered = false) {
  const rows = (await db.query(`select m.id,m.from_user_id,m.to_user_id,m.body,m.subject,m.is_filtered,m.filter_reasons,m.created_at,m.delivery_channel,m.reply_to_message_id,
    m.email_message_id,m.email_in_reply_to,m.email_references,m.email_provider,m.email_thread_id,m.email_sent_at,
    m.email_reply_to,m.email_from_header,m.email_to_header,m.email_cc_header,m.email_raw is not null as has_raw_email,
    coalesce(m.email_from_header,case when m.delivery_channel='email' and m.from_user_id=$3 then $2 else f.email end) as from_email, f.first_name, f.last_name, t.email as to_email
    from messages m join users f on f.id=m.from_user_id join users t on t.id=m.to_user_id
    where (m.from_user_id=$1 or m.to_user_id=$1) ${includeFiltered ? '' : 'and (m.from_user_id=$1 or m.is_filtered=false)'}
    order by coalesce(m.email_sent_at,m.created_at),m.id`, [ownerId, emailSender().address, process.env.MASTER_USER_ID || null])).rows;
  // Bound MIME parsing concurrency for large legacy inboxes.
  const normalized = new Array(rows.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(4, rows.length) }, async () => {
    while (next < rows.length) {
      const index = next++;
      normalized[index] = rows[index].delivery_channel === 'platform' ? rows[index] : await normalizeStoredEmail(rows[index]);
    }
  }));
  return normalized;
}
export async function loadEmailConversation(sourceId, ownerId, db = pool, { includeFiltered = false } = {}) {
  const rows = await mailboxMessages(ownerId, db, includeFiltered);
  return buildEmailConversations(rows, ownerId).find(thread => thread.message_ids.includes(sourceId));
}
export function replyHeaders(parent) {
  const inReplyTo = messageIds(parent.email_message_id)[0] || null;
  return { inReplyTo, references: [...new Set([...messageIds(parent.email_references), ...messageIds(parent.email_in_reply_to), ...(inReplyTo ? [inReplyTo] : [])])].slice(-100) };
}
export function replySubject(parent, messages = []) {
  const clean = value => typeof value === 'string' ? value.trim() : '';
  const subject = clean(parent.subject) || messages.map(message => clean(message.subject)).findLast(Boolean) || '(No subject)';
  return /^re:/i.test(subject) ? subject : `Re: ${subject}`;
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
