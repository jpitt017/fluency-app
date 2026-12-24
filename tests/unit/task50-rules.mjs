/** Task 50: correct English stays as it is; real mistakes of the same kind are
 * still corrected. Run by task50-small-model-test.test.mjs (no AI call). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { TASK50_RULES } from '../fixtures/task50-rules.mjs';
import { ALL_CORRECT_ENGLISH } from '../fixtures/correct-english.mjs';
import { feedbackFor } from '../helpers/offline-feedback.mjs';

const suggestion = ([, original, corrected_sentence, explanation]) => ({ original, corrected_sentence, explanation, error_category: 'tense', severity: 'moderate' });

for (const rule of TASK50_RULES) {
  test(`task 50 · ${rule.id}: correct sentences stay, even when the model and the second opinion want the change`, async () => {
    assert.ok(new Set(rule.correct.map(([text]) => text)).size >= 5);
    for (const item of rule.correct) for (const skill of ['speaking', 'writing']) for (const suggestions of [[suggestion(item)], []]) {
      assert.equal(await feedbackFor(skill, item[0], suggestions), item[0], `${skill}: ${item[0]}`);
    }
  });
  test(`task 50 · ${rule.id}: real mistakes are still corrected`, async () => {
    assert.ok(rule.mistakes.length >= 3);
    for (const item of rule.mistakes) for (const skill of ['speaking', 'writing']) {
      assert.equal(await feedbackFor(skill, item[0], [suggestion(item)]), item[0].replace(item[1], item[2]), `${skill}: ${item[0]}`);
    }
  });
}

test('task 50 · our own rules change no words in any correct sentence', async () => {
  // Words only: writing still puts a full stop after "Ever since I moved to
  // Lleida" (the sentence-end check, not one of the Task 50 rules).
  const words = (value) => value.toLowerCase().replace(/[.,!?]/g, '');
  for (const skill of ['speaking', 'writing']) {
    for (const text of ALL_CORRECT_ENGLISH) assert.equal(words(await feedbackFor(skill, text, [])), words(text), `${skill}: ${text}`);
  }
});
