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

test('partner prefers 120B and falls back to 20B after a failed formatting retry', async () => {
  const { requestPartnerWithFallback } = await import('../../lib/b1b2/partner-completion.mjs');
  const calls = [];
  const output = await requestPartnerWithFallback(async p => {
    calls.push([p.model, p.response_format.type]);
    if (p.model.endsWith('120b')) throw { error: { code: 'tool_use_failed' } };
    return result('The beach is relaxing.');
  }, params);
  assert.equal(output.fallbackUsed, true);
  assert.equal(output.completion.choices[0].message.content, 'The beach is relaxing.');
  assert.deepEqual(calls, [['openai/gpt-oss-120b', 'text'], ['openai/gpt-oss-120b', 'json_object'], ['openai/gpt-oss-20b', 'text']]);
});
test('primary success avoids fallback and fallback failures propagate', async () => {
  const { requestPartnerWithFallback } = await import('../../lib/b1b2/partner-completion.mjs');
  let calls = 0;
  const output = await requestPartnerWithFallback(async p => { calls++; assert.equal(p.model, 'openai/gpt-oss-120b'); return result('Yes.'); }, params);
  assert.equal(output.fallbackUsed, false); assert.equal(calls, 1);
  calls = 0;
  await assert.rejects(requestPartnerWithFallback(async () => { calls++; throw new Error('unavailable'); }, params));
  assert.equal(calls, 2);
});


test('both typed and recorded partner routes use the shared 120B fallback helper', async () => {
  const { readFileSync } = await import('node:fs');
  for (const file of ['src/app/api/speaking/chat/route.ts', 'src/app/api/speaking/part3/turn/route.ts']) {
    const route = readFileSync(file, 'utf8');
    assert.match(route, /requestPartnerWithFallback\(/, file);
    assert.match(route, /PARTNER_MODEL/, file);
    assert.match(route, /PARTNER_FALLBACK_MODEL/, file);
  }
});

test('partner prompt explicitly answers questions first and defers an unsolicited decision', async () => {
  const { buildPartnerSystemPrompt } = await import('../../lib/b1b2/partner-prompt.mjs');
  const prompt = buildPartnerSystemPrompt({ week: 4, scenario: 'Choose a trip', discussOptions: ['beach', 'museum'] });
  assert.match(prompt, /If the learner's last turn contains a question, your first sentence answers it\./);
  // Task 34c (D2) reworded this line to "Never propose …" and added the
  // at-most-twice cap; the old "Don't propose …" wording no longer exists.
  assert.match(prompt, /Never propose a final decision before partner turn 5 unless the learner proposes one/);
  assert.match(prompt, /propose at most twice in the whole conversation/);
});
