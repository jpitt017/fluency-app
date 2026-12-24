import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createGroqJsonCompletion } from '../../lib/b1b2/groq-json.ts';
import { hasModelMarks } from '../../lib/b1b2/model-marks.mjs';
import { evaluateSpeakingTranscript } from '../../lib/b1b2/speaking-evaluation.ts';
import { proposeWritingFeedback } from '../../lib/b1b2/writing-evaluation.ts';
const options = { model: 'openai/gpt-oss-120b', fallbackModel: 'openai/gpt-oss-20b', messages: [{ role: 'user', content: 'Fixture' }] };
const reply = content => ({ choices: [{ message: { content } }], usage: { prompt_tokens: 2, completion_tokens: 3 } });
for (const [name, error] of [['HTTP', Object.assign(new Error('provider'), { status: 503 })], ['connection', new Error('Connection reset')]]) {
  test(`${name} provider error falls back to 20B`, async () => {
    const calls = [];
    const client = { chat: { completions: { create: async p => { calls.push(p.model); if (calls.length === 1) throw error; return reply('{"ok":true}'); } } } };
    const result = await createGroqJsonCompletion(client, options);
    assert.deepEqual(calls, ['openai/gpt-oss-120b', 'openai/gpt-oss-20b']);
    assert.equal(result.fallbackUsed, true); assert.equal(result.modelUsed, 'openai/gpt-oss-20b');
  });
}
test('success does not fall back; two failures propagate', async () => {
  let calls = 0;
  const good = { chat: { completions: { create: async () => { calls++; return reply('{"ok":true}'); } } } };
  assert.equal((await createGroqJsonCompletion(good, options)).fallbackUsed, false); assert.equal(calls, 1);
  const bad = { chat: { completions: { create: async () => { throw new Error('unavailable'); } } } };
  await assert.rejects(() => createGroqJsonCompletion(bad, options), /unavailable/);
});

test('an answer with no marks of its own is not feedback', async () => {
  for (const empty of [null, undefined, 'text', {}, { message: 'sorry' }, { corrections: [] }, { areas: {} }, { areas: { content: null } },
    { areas: { content: { strength: 'Good.' } } }, { areas: { content: { score: '' } } }, { areas: { content: { score: null } } }]) {
    assert.equal(hasModelMarks(empty), false, JSON.stringify(empty));
  }
  for (const marked of [{ areas: { language: { score: 0 } } }, { areas: { content: { mark: '4' } } }, { rubric: { style: 3 } }]) {
    assert.equal(hasModelMarks(marked), true, JSON.stringify(marked));
  }
});

test('writing: the route refuses a marking without marks, so nobody reads 3 out of 5 for everything', async () => {
  const client = (marking) => ({ chat: { completions: { create: async ({ messages }) => reply(JSON.stringify(
    messages[1].content.startsWith('Task Prompt:') ? marking : { corrections: [] })) } } });
  const input = { text: 'I moved to a new city last year.', prompt: 'Write about a change.', targetKeywords: [], targetLevel: 'B1' };
  assert.equal((await proposeWritingFeedback(client({}), input)).marked, false);
  assert.equal((await proposeWritingFeedback(client({ corrected: input.text }), input)).marked, false);
  assert.match(readFileSync('src/app/api/writing/correct/route.ts', 'utf8'), /if \(!proposed\.marked\) throw new NoFeedbackError\(\);/);
  const good = await proposeWritingFeedback(client({ areas: { content: { score: 4 } } }), input);
  assert.equal(good.marked, true);
  assert.equal(good.raw.areas.content.score, 4);
});

test('speaking: the routes are told when the marks are not real', async () => {
  const client = (marking) => ({ chat: { completions: { create: async () => reply(JSON.stringify(marking)) } } });
  const ask = (marking) => evaluateSpeakingTranscript({ groq: client(marking), supabase: null, transcript: 'I moved to a new city.', prompt: '', targetPhrase: '', weekNumber: 1, cueLabels: [] });
  assert.equal((await ask({})).marked, false);
  assert.equal((await ask({ areas: { grammar_and_vocabulary: { score: 4 } } })).marked, true);
  // Both routes refuse it, so no learner reads made-up marks.
  for (const route of ['speaking/evaluate', 'week/speaking/check']) {
    assert.match(readFileSync(`src/app/api/${route}/route.ts`, 'utf8'), /if \(evaluation\.marked === false\) throw new NoFeedbackError\(\);/);
  }
});
