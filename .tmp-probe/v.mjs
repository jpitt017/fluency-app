import { verifySelectedEdits } from '../lib/b1b2/edit-verifier.mjs';

const edits = [{ id: 'e1', original: 'is hold', corrected_sentence: 'is held', error_category: 'tense', explanation: 'Use the past participle in the passive.' }];
const seen = [];
function clientFor(content) {
  return { chat: { completions: { create: async (params) => {
    seen.push(params);
    return { choices: [{ message: { content } }], usage: { prompt_tokens: 1, completion_tokens: 1 } };
  } } } };
}
// What Anthropic/OpenAI-style models commonly return when the caller asked for
// json_object without a schema.
const shapes = {
  fenced: '```json\n{"edits":[{"id":"e1","original_correct":"no","corrected_correct":"yes","same_meaning":"yes"}]}\n```',
  bare: '{"edits":[{"id":"e1","original_correct":"no","corrected_correct":"yes","same_meaning":"yes"}]}',
  prose: 'Here is my verdict: {"edits":[{"id":"e1","original_correct":"no","corrected_correct":"yes","same_meaning":"yes"}]}',
};
for (const [name, content] of Object.entries(shapes)) {
  try {
    const out = await verifySelectedEdits(clientFor(content), 'The festival is hold every May.', edits);
    console.log(name, '->', JSON.stringify(out.counts), 'accepted', out.accepted.length);
  } catch (e) { console.log(name, 'THREW', e.message); }
}
console.log('system prompt head:', String(seen[0]?.messages?.[0]?.content).slice(0, 80));
