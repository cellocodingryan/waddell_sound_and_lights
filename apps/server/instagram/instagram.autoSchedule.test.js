import test from 'node:test';
import assert from 'node:assert/strict';
import { nextAutoSlot, saveAutoSchedule } from './instagram.autoSchedule.js';
import { pool } from '../db/pool.js';

test('weekly slots use elapsed time across daylight saving and never start immediately or in the past', () => {
  const now = Date.parse('2027-03-13T17:00:00Z');
  assert.equal(nextAutoSlot(7, null, now), '2027-03-14T17:00:00.000Z');
  assert.equal(nextAutoSlot(7, '2027-01-01T00:00:00Z', now), '2027-03-14T17:00:00.000Z');
  assert.equal(nextAutoSlot(7, '2027-03-15T17:00:00Z', now), '2027-03-16T17:00:00.000Z');
});

test('invalid schedule changes never access the database', async t => {
  t.mock.method(pool, 'connect', () => { throw new Error('must not access DB'); });
  for (const body of [{ enabled: true, posts_per_week: 0 }, { enabled: true, posts_per_week: 22 }, { enabled: true, posts_per_week: 1.5 }, { enabled: true, posts_per_week: '3' }, { enabled: 'true', posts_per_week: 3 }]) {
    const res = { status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
    await saveAutoSchedule({ body }, res);
    assert.equal(res.code, 400);
  }
  assert.equal(pool.connect.mock.callCount(), 0);
});
