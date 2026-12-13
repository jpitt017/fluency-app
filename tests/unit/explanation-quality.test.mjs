import test from 'node:test';
import assert from 'node:assert/strict';
import { isGoodExplanation, normaliseExplanation } from '../../lib/b1b2/feedback-display.mjs';

/**
 * B2 (2026-12-13 retest): fix explanations are full, short B1 sentences,
 * not fragments. The lint rule: each explanation starts with a capital
 * letter, has a verb, ends with a full stop, and contains no internal codes.
 */

test('B2: the reported fragment becomes a full B1 sentence', () => {
  const fixed = normaliseExplanation('past simple for past narrative events.');
  assert.equal(isGoodExplanation(fixed), true, fixed);
  assert.match(fixed, /^Use /);
  assert.match(fixed, /past simple/);
  assert.match(fixed, /\.$/);
});

test('B2: normaliseExplanation enforces capital, verb, full stop, no internal codes', () => {
  const cases = [
    ['past simple for past narrative events.', /^Use the past simple/],
    ['Present perfect for a life experience.', /^Use the present perfect/],
    ['a / the before singular countable nouns', /^Use /],
    ['  was/were + past participle  ', /^Use /],
    ['  ', ''],
    ['Use the past simple for finished events in a story.', /^Use the past simple for finished events in a story\.$/],
    ['After "enjoy", use -ing.', /^After "enjoy", use -ing\.$/],
  ];
  for (const [input, expected] of cases) {
    const out = normaliseExplanation(input);
    if (expected === '') {
      assert.equal(out, '');
      continue;
    }
    assert.match(out, expected, `input: ${input}`);
    assert.equal(isGoodExplanation(out), true, `not good: ${out}`);
  }
});

test('B2: internal codes are stripped from explanations', () => {
  const out = normaliseExplanation('task_tip_only');
  assert.equal(out, '');
  const mixed = normaliseExplanation('Use the past tense. week_structure_correct');
  assert.equal(isGoodExplanation(mixed), true, mixed);
  assert.doesNotMatch(mixed, /week_structure_correct/);
});

test('B2: good explanations already in full form are preserved', () => {
  const good = [
    'Use the past simple for finished events in a story.',
    'Use the past simple for a finished past action.',
    'Use the present perfect with for or since for a state continuing until now.',
    'After "enjoy", use -ing: I enjoy swimming.',
    'Use a capital letter at the start of a sentence.',
  ];
  for (const text of good) {
    assert.equal(isGoodExplanation(text), true, text);
    assert.equal(normaliseExplanation(text), text);
  }
});
