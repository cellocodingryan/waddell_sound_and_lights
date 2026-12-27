import { createHash } from 'node:crypto';
export const normalizeSubject = subject => String(subject || '').replace(/^(\s*(re|fw|fwd)\s*:\s*)+/gi, '').trim().toLowerCase();
export function emailConversationKey(ownerId, recipient, subject) {
  return `${ownerId}:${recipient.trim().toLowerCase()}:${createHash('sha256').update(normalizeSubject(subject)).digest('hex')}`;
}
