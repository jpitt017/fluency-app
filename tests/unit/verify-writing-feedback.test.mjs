import test from 'node:test';
import assert from 'node:assert/strict';
import { verifiedWritingFeedback } from '../../lib/b1b2/verify-writing-feedback.ts';
const text = 'The people who likes music visit the park. I will to visit my family.';
const raw = { corrections: [
  { original: 'people who likes', corrected_sentence: 'people who like', explanation: 'Use like with people.', error_category: 'subject_verb', severity: 'moderate' },
  { original: 'will to visit', corrected_sentence: 'will visit', explanation: 'Use the base verb after will.', error_category: 'modal_verb', severity: 'moderate' },
] };
test('an exact authored modal repair can override original-correct while verified repairs remain', async () => {
  let calls = 0;
  const groq = { chat: { completions: { create: async params => {
    calls++;
    const input = JSON.parse(params.messages[1].content.split('\n').slice(1).join('\n'));
    return { choices: [{ message: { content: JSON.stringify({ edits: input.edits.map((e) => ({ id: e.id, original_correct: e.original.includes('will') ? 'yes' : 'no', corrected_correct: 'yes', same_meaning: 'yes' })) }) } }], usage: {} };
  } } } };
  const { validated, verification } = await verifiedWritingFeedback(groq, raw, text, { weekNumber: 4 });
  assert.equal(calls, 1); assert.equal(verification.counts.original_correct, 0);
  assert.match(validated.corrected, /people who like music/);
  assert.match(validated.corrected, /will visit my family/);
  assert.ok(validated.corrections.some(item => item.original.includes('will')));
});
test('writing verifier outage cannot retain non-listed model edits', async () => {
  const groq = { chat: { completions: { create: async () => { throw new Error('offline'); } } } };
  const { verification } = await verifiedWritingFeedback(groq, raw, text, { weekNumber: 4 });
  assert.equal(verification.failed, true);
  assert.ok(verification.accepted.every(item => /^(people who likes|will to visit)$/i.test(item.original)));
});

test('verified writing keeps paragraphs and a refused full stop is never added', async () => {
  const source = 'the people who likes music visit the park\n\nsecond paragraph stays unfinished';
  const groq = { chat: { completions: { create: async params => {
    const input = JSON.parse(params.messages[1].content.split('\n').slice(1).join('\n'));
    return { choices: [{ message: { content: JSON.stringify({ edits: input.edits.map(e => ({ id: e.id, original_correct: e.original.includes('unfinished') ? 'yes' : 'no', corrected_correct: 'yes', same_meaning: 'yes' })) }) } }], usage: {} };
  } } } };
  const { validated } = await verifiedWritingFeedback(groq, { corrections: [raw.corrections[0]] }, source, { weekNumber: 4 });
  // Task 44: a missing capital at a sentence start is its own certain edit.
  assert.equal(validated.corrected, 'The people who like music visit the park\n\nSecond paragraph stays unfinished');
});
