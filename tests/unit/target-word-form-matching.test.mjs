import test from 'node:test';
import assert from 'node:assert/strict';
import { targetWordFeedback } from '../../lib/b1b2/writing-feedback-quality.mjs';

test('F3: counts inflected target-word forms as used', () => {
  const r = targetWordFeedback(
    'I faced a challenge when I moved here and I got used to the noise.',
    ['face a challenge', 'get used to'],
  );
  assert.equal(r.usedCount, 2);
  assert.deepEqual(r.missing, []);
  assert.deepEqual(r.used, ['face a challenge', 'get used to']);
});

test('F3: counts -ing forms as used', () => {
  const r = targetWordFeedback(
    'I am getting used to it and facing a challenge every day.',
    ['face a challenge', 'get used to'],
  );
  assert.equal(r.usedCount, 2);
  assert.deepEqual(r.missing, []);
});

test('F3: still reports genuinely missing target words', () => {
  const r = targetWordFeedback(
    'I moved here two years ago and I like it.',
    ['face a challenge', 'get used to'],
  );
  assert.equal(r.usedCount, 0);
  assert.deepEqual(r.missing, ['face a challenge', 'get used to']);
});
