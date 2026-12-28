import { buildEmailConversations, mailboxMessages, singleAddress } from './emailConversations.js';
import { logRequestError } from '../utils/logging.js';
import { emailSender } from '../email/sender.js';
import { isBusinessAdmin } from '../auth/requireBusinessAdmin.js';
import { getEmailSignature } from '../settings/emailSettings.js';
export async function messagesInbox(req, res) {
  const user = req.session?.user;
  if (!user?.id) return res.status(401).json({ error: 'unauthorized' });
  res.set('Cache-Control', 'no-store');
  try {
    const emailEnabled = isBusinessAdmin(user);
    const conversations = buildEmailConversations(await mailboxMessages(user.id, undefined, req.query.includeFiltered === 'true'), user.id)
      .map(thread => {
        const incoming = thread.messages.find(message => message.id === thread.latest_incoming_id);
        return { ...thread, can_draft_reply: Boolean(emailEnabled && thread.needs_reply && incoming && !incoming.is_filtered
          && incoming.delivery_channel !== 'platform' && singleAddress(incoming.email_reply_to || incoming.from_email)) };
      });
    if (emailEnabled) {
      void import('../reply-drafts/runtime.js').then(({ scheduleDraft }) => {
        for (const thread of conversations.filter(item => item.can_draft_reply)) scheduleDraft('email', thread.latest_incoming_id);
      }).catch(() => {});
    }
    return res.json({ email_enabled: emailEnabled, sender: emailEnabled ? emailSender() : null,
      email_signature: emailEnabled ? await getEmailSignature(user.id) : '', conversations,
      messages: conversations.flatMap(thread => thread.messages).sort((a,b) => new Date(b.sent_at).getTime()-new Date(a.sent_at).getTime()) });
  } catch (error) {
    logRequestError(req, error, 'Fetching inbox messages failed');
    return res.status(500).json({ error: 'server_error' });
  }
}
