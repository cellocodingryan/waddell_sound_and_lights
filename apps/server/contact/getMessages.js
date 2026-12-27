import { buildEmailConversations, mailboxMessages } from './emailConversations.js';
import { logRequestError } from '../utils/logging.js';
export async function messagesInbox(req, res) {
  const user = req.session?.user;
  if (!user?.id) return res.status(401).json({ error: 'unauthorized' });
  res.set('Cache-Control', 'no-store');
  try {
    const conversations = buildEmailConversations(await mailboxMessages(user.id, undefined, req.query.includeFiltered === 'true'), user.id);
    if (user.id === process.env.MASTER_USER_ID) {
      void import('../reply-drafts/runtime.js').then(({ scheduleDraft }) => {
        for (const thread of conversations.filter(item => item.needs_reply)) scheduleDraft('email', thread.latest_incoming_id);
      }).catch(() => {});
    }
    return res.json({ conversations, messages: conversations.flatMap(thread => thread.messages).sort((a,b) => new Date(b.sent_at).getTime()-new Date(a.sent_at).getTime()) });
  } catch (error) {
    logRequestError(req, error, 'Fetching inbox messages failed');
    return res.status(500).json({ error: 'server_error' });
  }
}
