import test from 'node:test';
import assert from 'node:assert/strict';
import { deterministicVerifiedPositive } from '../../lib/b1b2/speaking-quality.mjs';

test('F2 fallback: returns a deterministic verified positive quoting a key phrase the learner used', () => {
  const text = "It took me a while to get used to the noise, but since then I feel at home.";
  const result = deterministicVerifiedPositive(text, { keyPhrases: ['since then', 'get used to'] });
  assert.match(result, /You used "/);
  // The quoted phrase must actually appear in the learner text.
  const m = result.match(/"([^"]+)"/);
  assert.ok(m);
  assert.ok(text.toLowerCase().includes(m[1].toLowerCase()));
});

test('F2 fallback: ignores key phrases that were corrected (used wrongly)', () => {
  const text = "I recommend to visit the old town.";
  const result = deterministicVerifiedPositive(text, {
    keyPhrases: ['recommend to visit'],
    corrections: [{ original: 'recommend to visit', corrected_sentence: 'recommend visiting' }],
  });
  assert.equal(result, '');
});

test('F2 fallback: returns empty string when no key phrase appears in the learner text', () => {
  const text = "I moved to Barcelona two years ago.";
  const result = deterministicVerifiedPositive(text, { keyPhrases: ['since then', 'get used to'] });
  assert.equal(result, '');
});

test('F2 fallback: handles ellipsis key phrases by matching the core', () => {
  const text = "It took me a while to get used to the noise in my neighbourhood.";
  const result = deterministicVerifiedPositive(text, { keyPhrases: ['It took me a while to get used to…'] });
  assert.match(result, /You used "It took me a while to get used to"/);
});
