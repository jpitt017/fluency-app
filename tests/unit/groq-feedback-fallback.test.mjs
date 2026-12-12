import test from 'node:test';
import assert from 'node:assert/strict';
import { createGroqJsonCompletion } from '../../lib/b1b2/groq-json.ts';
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
