/** Task 50: good fixes that the code used to throw away now reach the learner,
 * and correct English of the same kind stays. Run by
 * task50-small-model-test.test.mjs (no AI call). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { TASK50_RECOVERIES } from '../fixtures/task50-recoveries.mjs';
import { feedbackFor } from '../helpers/offline-feedback.mjs';
import { protectedTextChangeKind } from '../../lib/b1b2/protected-text-guard.mjs';
import { becauseOfFix } from '../../lib/curriculum/because-of.mjs';

const suggestion = ([original, corrected_sentence, explanation]) => ({ original, corrected_sentence, explanation, error_category: 'other', severity: 'moderate' });
/** "I've lived" and "I have lived" are the same fix. */
const full = (text) => text.replace(/\b(I|we|they)'ve\b/gi, '$1 have');

for (const group of TASK50_RECOVERIES) for (const skill of ['speaking', 'writing']) {
  test(`task 50 · ${group.id}: the fix reaches the learner (${skill})`, async () => {
    assert.ok(group.fixed.length >= 3);
    for (const [text, suggestions, wanted] of group.fixed) assert.equal(full(await feedbackFor(skill, text, suggestions.map(suggestion))), full(wanted));
  });
  test(`task 50 · ${group.id}: a wrong change of the same kind does not (${skill})`, async () => {
    assert.ok(group.kept.length >= 2);
    for (const [text, original, corrected, reason, wanted = text] of group.kept) {
      assert.equal(await feedbackFor(skill, text, [suggestion([original, corrected, reason])]), wanted);
      assert.equal(await feedbackFor(skill, text, []), wanted);
    }
  });
}

test('task 50 · an if-sentence only opens for a double comparative', () => {
  const text = "If we advertise, we'll get more younger people and better jobs.";
  assert.equal(protectedTextChangeKind('more younger people', 'younger people', text), 'first_conditional');
  assert.equal(protectedTextChangeKind('better jobs', 'good jobs', text), 'first_conditional');
  assert.equal(protectedTextChangeKind('more better', 'better', "If it rains, I'll cook more better."), null);
  assert.equal(protectedTextChangeKind("I'll cook more better", "I'd cook better", "If it rains, I'll cook more better."), 'first_conditional');
});

test('task 50 · because of needs a noun, not a clause', () => {
  const kind = (rest) => becauseOfFix('because', 'because of', `We went home because ${rest}`);
  for (const rest of ['the rain.', 'the cold weather, and we slept.', 'my work and my family.', 'the noise of the street.']) assert.equal(kind(rest), 'noun', rest);
  for (const rest of ['the rain was heavy.', "it's late.", 'people talk to you.', 'buses stopped.', 'my brother needs a rest.']) assert.equal(kind(rest), 'clause', rest);
  assert.equal(becauseOfFix('because the rain', 'because of a storm', 'We went home because the rain.'), null);
});
