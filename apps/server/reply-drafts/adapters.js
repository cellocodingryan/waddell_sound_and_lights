import { loadEmailConversation, replyHeaders, replySubject, singleAddress } from '../contact/emailConversations.js';
import { pool } from '../db/pool.js';
import { loadInstagramDraftThread } from '../instagram/instagram.messaging.js';
import { fail } from './service.js';
import { getEmailSignature } from '../settings/emailSettings.js';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export async function emailSnapshot(sourceId, db = pool) {
  if (!uuid.test(sourceId)) throw fail(400, 'Invalid email message ID.');
  const ownerId = process.env.MASTER_USER_ID;
  if (!ownerId) throw fail(503, 'Configure the business administrator before enabling drafts.');
  const thread = await loadEmailConversation(sourceId, ownerId, db);
  if (!thread) throw fail(404, 'Unfiltered business conversation not found.');
  const incoming = thread.messages.find(message => message.id === thread.latest_incoming_id);
  const parent = incoming || thread.messages.at(-1);
  if (parent.delivery_channel === 'platform') throw fail(404, 'This conversation uses platform messaging.');
  const recipient = singleAddress(parent.email_reply_to || (parent.direction === 'received' ? parent.from_email : parent.to_email));
  if (!recipient) throw fail(400, 'A single valid reply recipient is required. Use manual email for multi-recipient replies.');
  const headers = replyHeaders(parent);
  return { channel: 'email', key: thread.key, recipient, ownerId, emailSignature: await getEmailSignature(ownerId, db),
    subject: replySubject(parent, thread.messages),
    incomingId: thread.needs_reply ? thread.latest_incoming_id : null, emailMessageId: headers.inReplyTo,
    references: headers.references, provider: parent.email_provider, threadId: parent.email_thread_id,
    historyIncomplete: thread.history_incomplete, missingMessageIds: thread.missing_message_ids,
    messages: thread.messages.flatMap(message => [...(message.quoted_messages || []).map(quote => ({
      id: `quote:${message.id}:${quote.id}`, direction: 'quoted', sender: quote.from_email || quote.from_label,
      recipients: quote.to_email, timestamp: quote.sent_at || quote.date_label, text: quote.text, source: 'embedded_quote',
    })), { id: message.id, direction: message.direction, sender: message.from_email,
      recipients: message.email_to_header || message.to_email, cc: message.email_cc_header || null, timestamp: message.sent_at,
      text: message.new_text, quotedHistoryOmitted: message.has_quoted_history }]) };
}
export async function instagramSnapshot(sourceId) {
  const data = await loadInstagramDraftThread(sourceId);
  const messages = data.messages;
  return { channel: 'instagram', key: `${data.accountId}:${sourceId}`, recipient: data.recipientId, accountId: data.accountId, pageId: data.pageId,
    incomingId: messages.at(-1)?.direction === 'received' ? messages.at(-1).id : null, messages, sourceId };
}
export const draftAdapters = { email: { snapshot: emailSnapshot }, instagram: { snapshot: instagramSnapshot } };
