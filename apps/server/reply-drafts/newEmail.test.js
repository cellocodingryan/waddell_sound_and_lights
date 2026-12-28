import test from 'node:test';
import assert from 'node:assert/strict';
import { generateNewEmail } from './newEmail.js';

const draft = { subject: 'Sound and lighting for your event', body: 'Could you share the event date and venue?', missing_information: ['Confirm the event details.'] };
const modelResponse = value => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(value) } }] }));

test('a prompt produces an unsent subject and body using the existing message model, without tools or prompt logging', async t => {
  let request;
  const logs = t.mock.method(console, 'info', () => {});
  const result = await generateNewEmail({ prompt: 'Write a friendly introduction.', to_email: 'client@example.test' }, async (_url, options) => {
    request = JSON.parse(options.body);
    return modelResponse({ ...draft, to_email: 'model-chosen@example.test', from: 'model-chosen@example.test' });
  }, async workflow => { assert.equal(workflow, 'message_replies'); return 'configured-message-model'; });
  assert.deepEqual(result, draft);
  assert.equal(request.model, 'configured-message-model');
  assert.equal(request.tools, undefined);
  assert.match(request.messages[0].content, /UNSENT new email/);
  assert.match(request.messages[0].content, /cannot send email/);
  assert.match(request.messages[0].content, /signature/);
  assert.equal(JSON.parse(request.messages[1].content).prompt, 'Write a friendly introduction.');
  assert.equal(logs.mock.callCount(), 0);
});
test('revision instructions include the user prompt and edited draft without changing the chosen recipient', async () => {
  let context;
  await generateNewEmail({ prompt: 'Introduce our services.', instruction: 'Make it shorter.', subject: 'My edited subject', body: 'My edited draft.', to_email: 'Client <client@example.test>' },
    async (_url, options) => { context = JSON.parse(JSON.parse(options.body).messages[1].content); return modelResponse(draft); }, async () => 'test');
  assert.equal(context.instruction, 'Make it shorter.');
  assert.equal(context.body, 'My edited draft.');
  assert.equal(context.subject, 'My edited subject');
  assert.equal(context.recipient, 'client@example.test');
});
test('invalid prompts, recipients and oversized context are rejected before contacting the model', async () => {
  for (const input of [null, [], {}, { prompt: '' }, { prompt: 'x'.repeat(4001) },
    { prompt: 'Draft', to_email: 'one@example.test, two@example.test' }, { prompt: 'Draft', instruction: 'x'.repeat(2001) },
    { prompt: 'Draft', subject: 'Subject\r\nBcc: other@example.test' }, { prompt: 'Draft', body: 'é'.repeat(6001) }]) {
    await assert.rejects(generateNewEmail(input, () => assert.fail('model must not be contacted'), () => assert.fail('model settings must not be queried')), { status: 400 });
  }
});
test('incomplete output, subject injection, oversized drafts and provider failures never become sendable drafts', async () => {
  for (const output of [{ ...draft, subject: '' }, { ...draft, subject: 'Hello\r\nBcc: other@example.test' }, { ...draft, body: '' },
    { ...draft, body: 'é'.repeat(6001) }, { ...draft, missing_information: 'not an array' }]) {
    await assert.rejects(generateNewEmail({ prompt: 'Draft' }, async () => modelResponse(output), async () => 'test'));
  }
  await assert.rejects(generateNewEmail({ prompt: 'Draft' }, async () => new Response('{}', { status: 503 }), async () => 'test'));
  await assert.rejects(generateNewEmail({ prompt: 'Draft' }, async () => new Response(JSON.stringify({ choices: [{ message: { content: 'not JSON' } }] })), async () => 'test'));
});
