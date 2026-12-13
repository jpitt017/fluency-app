import test from 'node:test';
import assert from 'node:assert/strict';
import { applyAllCorrections } from '../../lib/b1b2/speaking-corrections.mjs';
import { isFlaggedByPhraseFinders } from '../../lib/curriculum/phrase-error-finders.mjs';

test('G: who+verb agreement flagged generally (Sitges case, week 4)', () => {
  assert.equal(isFlaggedByPhraseFinders('Sitges is perfect for people who loves history', 4), true);
  assert.equal(isFlaggedByPhraseFinders('for families who enjoys the beach', 4), true);
});

test('G: recommend+to flagged generally (Sitges case, week 4)', () => {
  assert.equal(isFlaggedByPhraseFinders('I recommend to visit the old church', 4), true);
});

test('G: modal + -ing flagged generally (setting off case)', () => {
  assert.equal(isFlaggedByPhraseFinders('you should setting off early', 4), true);
  // General, not only on the triggered week.
  assert.equal(isFlaggedByPhraseFinders('you should setting off early', 10), true);
});

test('G: overlapping corrections deduped (broader span covers smaller)', () => {
  const text = 'a summer festival is hold every August.';
  const result = applyAllCorrections(text, [
    { original: 'festival is hold', corrected_sentence: 'festival is held', explanation: 'passive', error_category: 'tense' },
    { original: 'is hold', corrected_sentence: 'is held', explanation: 'passive', error_category: 'tense' },
  ]);
  assert.equal(result?.text, 'a summer festival is held every August.');
  assert.deepEqual(result?.missing ?? [], []);
  assert.equal((result?.text.match(/is held/g) || []).length, 1);
});
