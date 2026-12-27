import test from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../db/pool.js';
import { getLlmModelForWorkflow } from '../settings/llmSettings.js';

test('draft model lookup reuses the supplied database client without borrowing another connection', async (t) => {
  t.mock.method(pool, 'query', () => { assert.fail('Model lookup must use the client already holding the conversation lock.'); });
  const db = { query: async sql => ({ rows: sql.includes('select value') ? [{ value: { message_replies: 'saved-draft-model' } }] : [] }) };
  assert.equal(await getLlmModelForWorkflow('message_replies', db), 'saved-draft-model');
  assert.equal(pool.query.mock.callCount(), 0);
});

test('existing model callers continue to use the default pool', async (t) => {
  t.mock.method(pool, 'query', async sql => ({ rows: sql.includes('select value') ? [{ value: { event_pages: 'saved-event-model' } }] : [] }));
  assert.equal(await getLlmModelForWorkflow('event_pages'), 'saved-event-model');
});
