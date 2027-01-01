import { createMessageToEmail } from '../contact/createMessage.js';
import { getInstagramConnection } from '../instagram/instagram.connection.js';
import { getInstagramMessagingConnection } from '../instagram/instagram.messaging.js';
import { createInstagramApi } from '../instagram/instagram.api.js';
import { fail } from './service.js';
import { isBusinessAdmin } from '../auth/requireBusinessAdmin.js';
import { withEmailSignature } from '../settings/emailSettings.js';
import { emailSender } from '../email/sender.js';
export function createDraftSenders({ loadEmail = () => import('../email/sendEmail.js'), recordEmail = createMessageToEmail,
  getConnection = getInstagramConnection, messagingConnection = getInstagramMessagingConnection, makeApi = createInstagramApi, trackInstagram = async () => {} } = {}) {
return {
  email: {
    async prepare(snapshot, draft, { db } = {}) {
      if (!isBusinessAdmin({ id: snapshot.ownerId })) throw fail(403, 'Email delivery is restricted to the business administrator.');
      const { sendEmail } = await loadEmail();
      const domain = process.env.MAIL_MESSAGE_ID_DOMAIN || 'waddellsoundandlights.com';
      const messageId = `<draft-${draft.id}-${draft.revision}@${domain}>`;
      return async () => {
        if (!isBusinessAdmin({ id: snapshot.ownerId })) throw fail(403, 'Email delivery is restricted to the business administrator.');
        const text = withEmailSignature(draft.body, snapshot.emailSignature);
        // SMTP has no reliable delivery-status query here. Lost responses remain unknown.
        const accepted = await sendEmail({ to: snapshot.recipient, subject: snapshot.subject, text, from: emailSender(),
          messageId, inReplyTo: snapshot.emailMessageId || undefined, references: snapshot.references?.join(' ') || snapshot.emailMessageId || undefined });
        if (accepted?.success !== true || !Array.isArray(accepted.message_ids) || !accepted.message_ids[0]) throw new Error('unconfirmed_delivery');
        await recordEmail(snapshot.ownerId, snapshot.recipient, null, snapshot.subject, text, { emailMessageId: messageId, parentId: snapshot.incomingId, fromHeader: emailSender().address, inReplyTo: snapshot.emailMessageId, references: snapshot.references || [snapshot.emailMessageId].filter(Boolean), provider: snapshot.provider, threadId: snapshot.threadId, db });
        return { messageId: accepted.message_ids[0] };
      };
    },
  },
  instagram: {
    async prepare(snapshot, draft, { db } = {}) {
      const connection = await messagingConnection(await getConnection(db));
      if (connection.accountId !== snapshot.accountId || connection.pageId !== snapshot.pageId) throw fail(409, 'Instagram account changed. Refresh the conversation.');
      const api = makeApi(connection);
      return async () => {
        try {
          // Meta still enforces messaging grants, account access and the reply window.
          const sent = await api(`${connection.pageId}/messages`, { recipient: { id: snapshot.recipient }, message: { text: draft.body } });
          if (!sent.message_id || sent.recipient_id !== snapshot.recipient) throw new Error('unconfirmed_delivery');
          await trackInstagram(snapshot.recipient,[{id:sent.message_id,text:draft.body,direction:"sent",created_at:new Date().toISOString()}],db).catch(error=>console.error("Tracking approved Instagram reply failed",error));
          return { messageId: sent.message_id };
        } catch (error) {
          error.definitelyRejected = error.metaRejected === true;
          throw error;
        }
      };
    },
  },
};

}
export const draftSenders = createDraftSenders({trackInstagram:async (recipient,messages,db)=>{const {recordInstagramContact}=await import("../prospects/prospects.js");await recordInstagramContact(recipient,messages,db);}});
