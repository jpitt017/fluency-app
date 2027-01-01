// Task 42 · 32: no grammar errors and a wide B2+ range of words → 5/5.
import test from 'node:test';
import assert from 'node:assert/strict';
import { consistentGrammarVocabularyScore, hasWideVocabulary, wideVocabularyWords } from '../../lib/b1b2/speaking-score.mjs';
import { TASK42_FIXTURES } from '../fixtures/speaking/task42.mjs';

const { F31, F27 } = TASK42_FIXTURES;
const F31_FIXED = F31.transcript.replace('a half an hour', 'half an hour');

test('item 32 (Week 4, F31 fixed): no fixes and a wide range of words is 5/5', () => {
  assert.ok(hasWideVocabulary(F31_FIXED));
  assert.equal(consistentGrammarVocabularyScore(4, { transcript: F31_FIXED, corrections: [], everyCheckFinished: true }), 5);
});

test('item 32: a remaining fix keeps the model score (Week 4 F31 as said, Week 3 F27)', () => {
  assert.equal(consistentGrammarVocabularyScore(4, { transcript: F31.transcript, corrections: [{ original: 'a half an hour' }] }), 4);
  assert.equal(consistentGrammarVocabularyScore(3, { transcript: F27.transcript, corrections: [{ original: 'help she' }] }), 3);
});

test('item 32: plain B1 words, a short answer or names alone are not "wide" (weeks 1, 2, 16)', () => {
  const plain = 'I like my town. It is big and nice. There are many shops and I go there every week with my friends. We eat and we talk. It is good because it is near my house and I like it a lot. My family lives there too and we are happy. On Sundays we visit my grandmother and we have lunch together.';
  assert.equal(hasWideVocabulary(plain), false);
  assert.equal(consistentGrammarVocabularyScore(4, { transcript: plain, corrections: [] }), 4);
  assert.equal(hasWideVocabulary('The bakery sells pastries near the cove, so we unwind.'), false);
  assert.deepEqual(wideVocabularyWords('We visited Sagrada Familia and Gaudi houses.'), []);
});
