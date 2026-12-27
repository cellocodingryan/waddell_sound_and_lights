import { conversationFingerprint, validateDraftText, fail } from './service.js';
import { isBusinessAdmin } from '../auth/requireBusinessAdmin.js';
export function createApprovalGateway({ service, senders }) {
  return async function approveAndSend(user, approval) {
    if (!isBusinessAdmin(user)) throw fail(user?.id ? 403 : 401, 'Business administrator approval required.');
    const row = await service.store.byId(approval?.id);
    if (!row) throw fail(404, 'Draft not found.');
    return service.store.lock(row.channel, row.conversation_key, async tx => {
      let current = await tx.get();
      if (current.status !== 'pending') throw fail(409, 'This draft is not pending review. Refresh its status.');
      const exact = approval.confirm === true && approval.revision === current.revision && approval.body === current.body
        && approval.recipient === current.recipient && approval.channel === current.channel && approval.conversation_key === current.conversation_key
        && approval.incoming_id === current.incoming_id;
      if (!exact) throw fail(409, 'Approval must match the exact current reply, recipient, channel, conversation and incoming message.');
      validateDraftText(current.body, current.channel);
      const snapshot = await service.snapshot(current.channel, current.source_id, tx.db);
      if (conversationFingerprint(snapshot) !== current.fingerprint || snapshot.messages.at(-1)?.direction !== 'received') {
        current = await tx.save({ ...current, revision: current.revision + 1, status: 'stale', error: 'New conversation activity invalidated approval. Refresh and review a new draft.' });
        await tx.event(current, 'invalidated', user.id); throw fail(409, current.error);
      }
      // Check current connection, ownership and local channel requirements before recording send intent.
      const sender = senders[current.channel];
      if (!sender) throw fail(503, 'Sending is unavailable for this channel.');
      const send = await sender.prepare(snapshot, current, { db: tx.db });
      const latest = await service.snapshot(current.channel, current.source_id, tx.db);
      if (conversationFingerprint(latest) !== current.fingerprint) throw fail(409, 'Conversation changed during review. Refresh before approving.');
      await tx.event(current, 'approved', user.id);
      current = await tx.save({ ...current, status: 'sending', error: null });
      try {
        const result = await send();
        if (!result?.messageId) throw new Error('unconfirmed_delivery');
        current = await tx.save({ ...current, status: 'sent', provider_message_id: result.messageId, error: null });
        await tx.event(current, 'sent', user.id);
      } catch (error) {
        const rejected = error.definitelyRejected === true;
        current = await tx.save({ ...current, status: rejected ? 'pending' : 'unknown',
          error: rejected ? 'The platform rejected the reply. Check access and reply-window restrictions before approving again.' : 'Delivery is uncertain. Check the conversation and provider delivery status. Automatic resend is blocked.' });
        await tx.event(current, rejected ? 'send_rejected' : 'send_unknown', user.id);
      }
      return current;
    });
  };
}
