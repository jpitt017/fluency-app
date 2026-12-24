/** Task 50: correct English stays as it is; real mistakes of the same kind are
 * still corrected. Run by task50-small-model-test.test.mjs (no AI call). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TASK50_RULES, TASK50_SENTENCE_ENDS } from '../fixtures/task50-rules.mjs';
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

test('task 50 · writing: a fragment is joined, and two sentences still get a full stop', async () => {
  const right = ([text, from, to]) => text.replace(from, to);
  for (const item of TASK50_SENTENCE_ENDS.fragments) assert.equal(await feedbackFor('writing', item[0], [suggestion(item)]), right(item));
  for (const item of TASK50_SENTENCE_ENDS.runOns) for (const suggestions of [[suggestion(item)], []]) assert.equal(await feedbackFor('writing', item[0], suggestions), right(item));
});

test('task 50 · the nouns in the tests are not in the code', () => {
  const code = readFileSync('lib/curriculum/noun-time.mjs', 'utf8').replace(/\/\*\*[\s\S]*?\*\/|\/\/.*|^export const HAVE_ACTION.*$/gm, '');
  for (const noun of ['advert', 'visit', 'lesson', 'interview', 'order', 'delivery', 'appointment', 'talk', 'post', 'offer', 'strike', 'seminar', 'repair', 'picnic', 'blog']) assert.doesNotMatch(code, new RegExp(`\\b${noun}s?\\b`), noun);
});

test('task 50 · our own rules change nothing in any correct sentence', async () => {
  for (const skill of ['speaking', 'writing']) {
    for (const text of ALL_CORRECT_ENGLISH) assert.equal(await feedbackFor(skill, text, []), text, `${skill}: ${text}`);
  }
});
