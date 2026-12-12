import test from 'node:test';
import assert from 'node:assert/strict';
import { requestPartnerCompletion } from '../../lib/b1b2/partner-completion.mjs';
const params = { model: 'openai/gpt-oss-20b', messages: [{ role: 'system', content: 'You are a partner.' }, { role: 'user', content: 'Which?' }] };
const result = text => ({ choices: [{ message: { content: text } }], usage: { prompt_tokens: 1 } });

test('plain partner responses explicitly request text and are not retried', async () => {
  const calls = [];
  const out = await requestPartnerCompletion(async p => { calls.push(p); return result('I choose the beach.'); }, params);
  assert.equal(out.choices[0].message.content, 'I choose the beach.');
  assert.deepEqual(calls.map(p => p.response_format), [{ type: 'text' }]);
});

test('tool_use_failed retries exactly once in JSON mode and unwraps reply', async () => {
  const calls = [];
  const out = await requestPartnerCompletion(async p => { calls.push(p); if (calls.length === 1) throw { status: 400, error: { code: 'tool_use_failed' } }; return result('{"reply":"The museum is a good choice."}'); }, params);
  assert.equal(out.choices[0].message.content, 'The museum is a good choice.');
  assert.deepEqual(calls.map(p => p.response_format), [{ type: 'text' }, { type: 'json_object' }]);
  assert.match(calls[1].messages[0].content, /JSON object/);
});

test('malformed JSON retries once, and other errors are not retried', async () => {
  let calls = 0;
  const out = await requestPartnerCompletion(async () => ++calls === 1 ? result('{ broken') : result('{"reply":"Yes."}'), params);
  assert.equal(calls, 2); assert.equal(out.choices[0].message.content, 'Yes.');
  calls = 0;
  await assert.rejects(requestPartnerCompletion(async () => { calls++; throw Object.assign(new Error('quota'), { status: 429 }); }, params));
  assert.equal(calls, 1);
});

test('a failed retry is not retried a second time', async () => {
  let calls = 0;
  await assert.rejects(requestPartnerCompletion(async () => { calls++; throw { error: { code: 'tool_use_failed' } }; }, params));
  assert.equal(calls, 2);
});
