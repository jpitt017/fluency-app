/**
 * Hotfix 41c · item 10: F26 (Week 2 Part 3 retest after #197).
 *
 * "nobody want to sit on the sand" was missed live. Indefinite subjects
 * (nobody, everyone, someone …) take a singular verb; "many informations"
 * becomes "a lot of information" (preferred in a positive sentence; "much
 * information" is accepted); "the more good option" becomes "the best option".
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { F26, F26_LEARNER_TURNS, f26Transcript } from '../fixtures/speaking/hotfix41c.mjs';
import { checkedSpeakingCorrections, obviousSpeakingCorrections } from '../../lib/b1b2/speaking-quality.mjs';
import { applyAllCorrections } from '../../lib/b1b2/speaking-corrections.mjs';
import { writingGrammarRuleFor } from '../../lib/curriculum/writing-grammar-rules.mjs';
import { matchExpected, outsideExpectedEdits } from '../../scripts/real-model-eval/matcher.mjs';
import { expectedPairs } from '../fixtures/speaking/task34c-real-model.mjs';

const proposal = (original, corrected_sentence, explanation, error_category = 'other') => ({
  original, corrected_sentence, explanation, error_category, severity: 'moderate',
});

test('F26: spans, protected phrases and learner turns are grounded in the transcript', () => {
  for (const [wrong] of F26.expected) assert.ok(f26Transcript.includes(wrong), wrong);
  for (const phrase of F26.mustNotChange) assert.ok(f26Transcript.includes(phrase), phrase);
  assert.equal(F26_LEARNER_TURNS.join(' '), f26Transcript);
});

test('F26: the missed repairs are found even when the model proposes nothing', () => {
  const fixed = checkedSpeakingCorrections(f26Transcript, []);
  assert.deepEqual(fixed.map((item) => [item.original, item.corrected_sentence]), [
    ['nobody want', 'nobody wants'],
    ['many informations', 'a lot of information'],
    ['the more good option', 'the best option'],
  ]);
  const better = applyAllCorrections(f26Transcript, fixed).text;
  const matched = matchExpected(better, expectedPairs(F26));
  assert.ok(matched.every((item) => item.found), JSON.stringify(matched.filter((item) => !item.found)));
  for (const phrase of F26.mustNotChange) assert.ok(better.includes(phrase), phrase);
  for (const phrase of F26.mustNotProduce) assert.ok(!better.includes(phrase), phrase);
  assert.deepEqual(outsideExpectedEdits(f26Transcript, better, expectedPairs(F26)), []);
});

test('F26: "a lot of information" is preferred, "much information" is accepted', () => {
  // A model's "much information" is replaced by the preferred form.
  const fixed = checkedSpeakingCorrections(f26Transcript, [
    proposal('many informations', 'much information', 'Information is uncountable, so use much, not many.', 'countable_uncountable'),
  ]);
  assert.ok(fixed.some((item) => item.corrected_sentence === 'a lot of information'), JSON.stringify(fixed));
  assert.ok(!fixed.some((item) => item.corrected_sentence === 'much information'), JSON.stringify(fixed));
  // Both are valid rule-backed repairs.
  for (const form of ['a lot of information', 'much information', 'lots of information']) {
    assert.ok(writingGrammarRuleFor('many informations', form, '', f26Transcript), form);
  }
  assert.equal(writingGrammarRuleFor('many informations', 'many information', '', f26Transcript), null);
});

test('indefinite subjects take a singular verb, but not after an auxiliary or let/make', () => {
  const pairs = (text) => obviousSpeakingCorrections(text).map((item) => [item.original, item.corrected_sentence]);
  assert.deepEqual(pairs('Then nobody want to sit on the sand.'), [['nobody want', 'nobody wants']]);
  assert.deepEqual(pairs('I think everyone like it.'), [['everyone like', 'everyone likes']]);
  assert.deepEqual(pairs('Somebody have to pay.'), [['Somebody have', 'Somebody has']]);
  assert.deepEqual(pairs('If anyone go there, tell me.'), [['anyone go', 'anyone goes']]);
  for (const fine of ['Does anyone want coffee?', 'Nobody wants it.', 'Can anyone have it?', 'Let everyone go home.', 'It makes everyone feel happy.', 'Did somebody say that?', 'Everyone loves eating.']) {
    assert.deepEqual(pairs(fine), [], fine);
  }
});

test('"the more good" becomes "the best"; other comparatives are left alone', () => {
  const pairs = (text) => obviousSpeakingCorrections(text).map((item) => [item.original, item.corrected_sentence]);
  assert.deepEqual(pairs("It's the more good option for everyone."), [['the more good option', 'the best option']]);
  assert.deepEqual(pairs('It sounds more exciting.'), []);
  assert.deepEqual(pairs('The museum is more interesting than the beach.'), []);
});

/* ---------------- item 6 follow-up: British weekend and "go shopping" --- */

import { F23, F24 } from '../fixtures/speaking/task34f-clause-scope.mjs';
import { F25, f25Transcript } from '../fixtures/speaking/hotfix41c.mjs';

test('"In the weekend(s)" becomes the British "At the weekend(s)", even when the model says "On the weekends"', () => {
  for (const fixture of [F23, F24]) {
    const fixed = checkedSpeakingCorrections(fixture.transcript, [
      proposal('In the weekends', 'On the weekends', 'Use on with weekends.', 'preposition'),
    ]);
    assert.deepEqual(fixed.filter((item) => /weekend/i.test(item.original)).map((item) => [item.original, item.corrected_sentence]), [['In the weekends', 'At the weekends']]);
  }
  assert.deepEqual(obviousSpeakingCorrections('I relax in the weekend.').map((item) => [item.original, item.corrected_sentence]), [['in the weekend', 'at the weekend']]);
  // Task 42 · item 11 (owner decision, 17 Dec): "on the weekend(s)" also
  // becomes the British "at the weekend".
  assert.deepEqual(obviousSpeakingCorrections('I relax on the weekend.').map((item) => [item.original, item.corrected_sentence]), [['on the weekend', 'at the weekend']]);
});

test('"go to shopping" becomes "go shopping", but "go to shopping malls" is left alone', () => {
  const pairs = (text) => obviousSpeakingCorrections(text).map((item) => [item.original, item.corrected_sentence]);
  assert.deepEqual(pairs(f25Transcript).filter(([before]) => /shopping/.test(before)), [['go to shopping', 'go shopping']]);
  assert.deepEqual(pairs('Last year I went to swimming.'), [['went to swimming', 'went swimming']]);
  for (const fine of ['We go to shopping malls.', 'I go to swimming pool lessons.', 'I go shopping.', 'I want to go to school.']) {
    assert.deepEqual(pairs(fine), [], fine);
  }
  const better = applyAllCorrections(f25Transcript, checkedSpeakingCorrections(f25Transcript, [])).text;
  for (const phrase of F25.mustNotChange) assert.ok(better.includes(phrase), phrase);
  assert.match(better, /I often go shopping with my friends/);
});
