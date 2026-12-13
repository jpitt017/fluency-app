import test from 'node:test';
import assert from 'node:assert/strict';
import { specificSpeakingComment } from '../../lib/b1b2/speaking-quality.mjs';

/**
 * F2 (34e writing live retest): every "Good:" must quote words that exist in
 * the learner's text (verified by normalised string match). Invented praise is
 * dropped.
 */

test('F2: accepts praise that quotes words present in the learner text', () => {
  const transcript = "I live in Barcelona. I like the weather and I usually go to the park.";
  assert.equal(specificSpeakingComment('Good use of "I usually go to the park"', transcript), true);
  assert.equal(specificSpeakingComment("Nice: 'I live in Barcelona'", transcript), true);
});

test("F2: rejects praise that quotes words NOT in the learner text (invented)", () => {
  const transcript = "I moved to Barcelona two years ago. I like the weather.";
  // "I live" is not in the transcript.
  assert.equal(specificSpeakingComment("You use 'I live' correctly.", transcript), false);
});

test('F2: rejects praise with no quoted words (not verifiable)', () => {
  const transcript = "I live in Barcelona. I like the weather.";
  assert.equal(specificSpeakingComment('Good use of the present simple.', transcript), false);
  assert.equal(specificSpeakingComment('Well done.', transcript), false);
});
