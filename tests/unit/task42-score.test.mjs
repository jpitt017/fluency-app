// Task 42 · 32: no grammar errors → 5/5. Since the fairer marks the rule is the
// one for writing: 80 words and no mistake left, not a wide range of words.
import test from 'node:test';
import assert from 'node:assert/strict';
import { consistentGrammarVocabularyScore } from '../../lib/b1b2/speaking-score.mjs';
import { TASK42_FIXTURES } from '../fixtures/speaking/task42.mjs';

const { F31, F27 } = TASK42_FIXTURES;
const F31_FIXED = F31.transcript.replace('a half an hour', 'half an hour');
const score = (from, transcript, shown = []) => consistentGrammarVocabularyScore(from, { transcript, shown, everyCheckFinished: true });

test('item 32 (Week 4, F31 fixed): a talk with no fixes is 5/5', () => {
  assert.equal(score(4, F31_FIXED), 5);
});

test('item 32: a remaining fix keeps a 4 (Week 4 F31 as said)', () => {
  assert.equal(score(4, F31.transcript, [{ original: 'a half an hour', corrected_sentence: 'half an hour' }]), 4);
});

test('item 32: a 3 with many fixes stays 3 (Week 3 F27), and so does a short answer', () => {
  const fixes = F27.transcript.split(/(?<=[.!?])\s+/).map((original) => ({ original, corrected_sentence: 'other words' }));
  assert.equal(score(3, F27.transcript, fixes), 3);
  assert.equal(score(4, 'The bakery sells pastries near the cove, so we unwind.'), 4);
});
