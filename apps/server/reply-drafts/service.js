import { createHash } from 'node:crypto';
export const fail = (status, message) => Object.assign(new Error(message), { status });
export function conversationFingerprint(snapshot) {
  return createHash('sha256').update(JSON.stringify([snapshot.channel, snapshot.key, snapshot.recipient,
    snapshot.incomingId, snapshot.historyIncomplete, snapshot.emailSignature || '', snapshot.messages.map(message => [message.id, message.direction, message.sender, message.recipients, message.timestamp, message.text])])).digest('hex');
}
export function draftView(row) {
  if (!row) return null;
  const { id, channel, conversation_key, source_id, incoming_id, recipient, revision, status, body, missing_information, error, provider_message_id, updated_at } = row;
  return { id, channel, conversation_key, source_id, incoming_id, recipient, revision, status, body, missing_information, error, provider_message_id, updated_at };
}
export function validateDraftText(text, channel) {
  if (typeof text !== 'string' || !text.trim() || Buffer.byteLength(text) > (channel === 'instagram' ? 1000 : 12000)) throw fail(400,
    channel === 'instagram' ? 'Reply must contain 1–1,000 UTF-8 bytes.' : 'Reply must contain 1–12,000 UTF-8 bytes.');
  return text;
}
// Read-only adapters and the generator are deliberately the only capabilities here.
// Sending is handled separately by the approval gateway.
export function createDraftService({ store, adapters, generate, enabled = async () => true }) {
  async function snapshot(channel, sourceId, db) {
    if (!adapters[channel]) throw fail(400, 'Unsupported reply channel.');
    return adapters[channel].snapshot(sourceId, db);
  }
  return {
    store, snapshot,
    async observe(channel, sourceId, { regenerate = false, instruction = '', manual = false, actorId = null, expectedRevision } = {}) {
      if (!manual && !await enabled()) return null;
      const initial = await snapshot(channel, sourceId);
      return store.lock(channel, initial.key, async tx => {
        const current = await snapshot(channel, sourceId, tx.db);
        if (current.key !== initial.key) throw fail(409, 'The connected account changed. Refresh the conversation.');
        let row = await tx.get();
        if (row?.status === 'sending') {
          row = await tx.save({ ...row, status: 'unknown', error: 'A previous send was interrupted. Check platform delivery; retries are blocked.' });
          await tx.event(row, 'send_unknown'); return row;
        }
        if (row?.status === 'unknown') return row;
        const fingerprint = conversationFingerprint(current);
        const last = current.messages.at(-1);
        if (!last || last.direction !== 'received' || !current.incomingId) {
          if (row && ['pending','failed','generating'].includes(row.status)) {
            row = await tx.save({ ...row, revision: row.revision + 1, status: 'stale', error: 'The conversation has already been answered or is unavailable.' });
            await tx.event(row, 'invalidated');
          }
          return row || null;
        }
        if (regenerate && row && expectedRevision !== row.revision) throw fail(409, 'Draft changed. Refresh before regenerating.');
        if (row?.fingerprint === fingerprint && !regenerate && !instruction && row.status !== 'generating') return row;
        const revision = (row?.revision || 0) + 1;
        // Retain old content until generation succeeds so a model outage never loses an edit.
        row = await tx.save({ ...row, channel, conversation_key: current.key, source_id: sourceId,
          incoming_id: current.incomingId, recipient: current.recipient, fingerprint, revision,
          status: 'generating', body: row?.body || '', missing_information: [], error: null, provider_message_id: null });
        await tx.event(row, regenerate ? 'regeneration_started' : 'generation_started', actorId);
        try {
          const result = await generate(current, { db: tx.db, instruction });
          validateDraftText(result.body, channel);
          const fresh = await snapshot(channel, sourceId, tx.db);
          if (conversationFingerprint(fresh) !== fingerprint) {
            row = await tx.save({ ...row, status: 'stale', error: 'New conversation activity arrived during generation. Refresh to prepare a current draft.' });
            await tx.event(row, 'invalidated'); return { ...row, retry_generation: true };
          }
          row = await tx.save({ ...row, status: 'pending', body: result.body, missing_information: result.missing_information || [], error: null });
          await tx.event(row, 'generated', actorId);
        } catch {
          row = await tx.save({ ...row, status: 'failed', error: 'Automatic drafting is unavailable. Your saved text is preserved; use manual reply or regenerate.' });
          await tx.event(row, 'generation_failed', actorId);
        }
        return row;
      });
    },
    async edit(id, revision, text, actorId) {
      const row = await store.byId(id);
      if (!row) throw fail(404, 'Draft not found.');
      validateDraftText(text, row.channel);
      return store.lock(row.channel, row.conversation_key, async tx => {
        const current = await tx.get();
        if (current.revision !== revision || !['pending','failed'].includes(current.status)) throw fail(409, 'Draft changed or cannot be edited. Refresh to review it.');
        const fresh = await snapshot(current.channel, current.source_id, tx.db);
        if (conversationFingerprint(fresh) !== current.fingerprint) {
          const stale = await tx.save({ ...current, revision: current.revision + 1, status: 'stale', error: 'New conversation activity invalidated this draft. Refresh to regenerate.' });
          await tx.event(stale, 'invalidated'); throw fail(409, stale.error);
        }
        const saved = await tx.save({ ...current, revision: current.revision + 1, body: text, status: 'pending', error: null });
        await tx.event(saved, 'edited', actorId); return saved;
      });
    },
    async dismiss(id, revision, actorId) {
      const row = await store.byId(id);
      if (!row) throw fail(404, 'Draft not found.');
      return store.lock(row.channel, row.conversation_key, async tx => {
        const current = await tx.get();
        if (revision !== current.revision || ['unknown','sending','sent'].includes(current.status)) throw fail(409, 'Draft changed or delivery needs reconciliation.');
        const saved = await tx.save({ ...current, revision: current.revision + 1, status: 'dismissed' });
        await tx.event(saved, 'dismissed', actorId); return saved;
      });
    },
  };
}
