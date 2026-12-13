import test from 'node:test';
import assert from 'node:assert/strict';
import { missingRequiredNowPart } from '../../lib/b1b2/writing-feedback-quality.mjs';

const rp = [
  'How life was before the change',
  'What changed and what was difficult',
  'What helped',
  'How things are now (final sentence)',
  'since then or eventually used at least once',
];

test('F5: flags missing final "now" sentence when required point asks for it', () => {
  const text = "I lived in Poland before. I used to live in a small town. Then I moved to Bristol two years ago. It was difficult at first but my family helped me. I got used to the city.";
  const missing = missingRequiredNowPart(text, rp);
  assert.deepEqual(missing, ['How things are now (final sentence)']);
});

test('F5: does not flag when text ends with an explicit now marker', () => {
  const text = "I lived in Poland before. Then I moved to Bristol two years ago. It was difficult at first but my family helped me. Now I feel happy and I have many friends here.";
  assert.deepEqual(missingRequiredNowPart(text, rp), []);
});

test('F5: does not flag when text ends with a present-life closing (conservative)', () => {
  const text = "I lived in Poland before. Then I moved to Bristol two years ago. It was difficult at first. I feel happy and I have many friends here.";
  assert.deepEqual(missingRequiredNowPart(text, rp), []);
});

test('F5: returns empty when there are no required points', () => {
  assert.deepEqual(missingRequiredNowPart('Any text.', []), []);
  assert.deepEqual(missingRequiredNowPart('Any text.', null), []);
});
