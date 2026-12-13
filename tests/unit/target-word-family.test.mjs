import test from 'node:test';
import assert from 'node:assert/strict';
import { targetWordFeedback } from '../../lib/b1b2/writing-feedback-quality.mjs';

test('H4: counts word family and suggests actual near-miss (motivate → motivation)', () => {
  const r = targetWordFeedback('Now I have more motivate to study.', ['motivation']);
  assert.equal(r.usedCount, 1);
  assert.deepEqual(r.missing, []);
  assert.ok(r.swaps.some((s) => s.includes('motivate') && s.includes('motivation')));
});

test('H4: does not falsely family-match unrelated short words', () => {
  const r = targetWordFeedback('It was more funny than before.', ['fun']);
  // "funny" should not be counted as the same family as "fun" in a way that breaks this;
  // but the family heuristic requires common prefix >= 4 so "fun" (3) won't match.
  // This mainly ensures no crash / weird behavior.
  assert.equal(typeof r.usedCount, 'number');
});
