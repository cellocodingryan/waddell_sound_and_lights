import { normalizeSubject, emailConversationKey } from './identity.js';
import { pool } from '../db/pool.js';
import { loadInstagramDraftThread } from '../instagram/instagram.messaging.js';
import { fail } from './service.js';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export async function emailSnapshot(sourceId, db = pool) {
  if (!uuid.test(sourceId)) throw fail(400, 'Invalid email message ID.');
  const ownerId = process.env.MASTER_USER_ID;
  if (!ownerId) throw fail(503, 'Configure the business administrator before enabling drafts.');
  const parent = (await db.query(`select m.*,f.email as from_email,t.email as to_email from messages m
    join users f on f.id=m.from_user_id join users t on t.id=m.to_user_id
    where m.id=$1 and (m.to_user_id=$2 or m.from_user_id=$2)`, [sourceId, ownerId])).rows[0];
  if (!parent || parent.is_filtered) throw fail(404, 'Unfiltered business conversation not found.');
  const otherId = parent.from_user_id === ownerId ? parent.to_user_id : parent.from_user_id;
  const recipient = parent.from_user_id === ownerId ? parent.to_email : parent.from_email;
  if (!/^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(recipient)) throw fail(400, 'A single valid email recipient is required.');
  const subject = normalizeSubject(parent.subject);
  const key = emailConversationKey(ownerId, recipient, subject);
  const { rows } = await db.query(`select id,body,created_at,email_message_id,subject,from_user_id from messages
    where ((from_user_id=$1 and to_user_id=$2) or (from_user_id=$2 and to_user_id=$1)) and is_filtered=false
      and lower(trim(regexp_replace(coalesce(subject,''),'^(\\s*(re|fw|fwd)\\s*:\\s*)+','','gi')))=$3
    order by created_at desc,id desc limit 20`, [ownerId, otherId, subject]);
  const history = rows.reverse();
  const last = history.at(-1);
  return { channel: 'email', key, recipient, ownerId, otherId, subject: /^re:/i.test(parent.subject || '') ? parent.subject : `Re: ${parent.subject || '(No subject)'}`,
    incomingId: last?.from_user_id !== ownerId ? last?.id : null, emailMessageId: last?.email_message_id,
    messages: history.map(message => ({ id: message.id, direction: message.from_user_id === ownerId ? 'sent' : 'received', text: message.body })) };
}
export async function instagramSnapshot(sourceId) {
  const data = await loadInstagramDraftThread(sourceId);
  const messages = data.messages;
  return { channel: 'instagram', key: `${data.accountId}:${sourceId}`, recipient: data.recipientId, accountId: data.accountId, pageId: data.pageId,
    incomingId: messages.at(-1)?.direction === 'received' ? messages.at(-1).id : null, messages, sourceId };
}
export const draftAdapters = { email: { snapshot: emailSnapshot }, instagram: { snapshot: instagramSnapshot } };
