import test from 'node:test';
import assert from 'node:assert/strict';
import { closeOpenQuote, isGoodExplanation, normaliseExplanation } from '../../lib/b1b2/feedback-display.mjs';
import { splitSentences, simplifyToB1B2 } from '../../lib/b1b2/level-guard.mjs';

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

/* ------------------------------------------------ unclosed quotes -------- */

test('a quoted example inside an explanation keeps its closing quote', () => {
  // Live evaluation F16 run 3: the sentence splitter cut inside the quoted
  // example, so the learner read "…: 'If I had known." with no closing quote.
  const raw = "Use the past perfect in the if\u2011clause for unreal past conditions: 'If I had known...'.";
  assert.deepEqual(splitSentences(raw), [raw]);
  const simplified = simplifyToB1B2(raw, { weekNumber: 4, maxSentenceWords: 20 });
  assert.equal(simplified, raw);
  assert.match(simplified, /'If I had known\.\.\.'\.$/);
});

test('an explanation that arrives with an open quote has it closed', () => {
  const truncated = "Use the past perfect in the if\u2011clause for unreal past conditions: 'If I had known.";
  const fixed = normaliseExplanation(truncated);
  assert.equal(closeOpenQuote("Don't change it"), "Don't change it", 'an apostrophe in a word is not a quote');
  assert.match(fixed, /^Use the past perfect/);
  assert.match(fixed, /'If I had known'\.$/, fixed);
  assert.equal(fixed.split("'").length % 2, 1, `unbalanced quotes: ${fixed}`);
  // A balanced double quote is not touched either.
  assert.equal(closeOpenQuote('After "enjoy", use -ing.'), 'After "enjoy", use -ing.');
});

test('a quote never splits a sentence, and the word limit never cuts inside one', () => {
  const long = "Use the present perfect continuous 'have/has been + -ing' after 'since then' to show an action started in the past and continues now.";
  assert.deepEqual(splitSentences(long), [long]);
  const simplified = simplifyToB1B2(long, { weekNumber: 1, maxSentenceWords: 20 });
  assert.doesNotMatch(simplified, /since\. Then|after\. 'since|'since then\./, simplified);
  assert.match(simplified, /'have\/has been \+ -ing'/, 'the quoted form stays whole');
  // Ordinary text still splits, and \"2.5\" stays inside its sentence.
  assert.deepEqual(splitSentences('It cost 2.5 euros. Then I left.'), ['It cost 2.5 euros.', 'Then I left.']);
  assert.deepEqual(splitSentences('"Come in." She did.'), ['"Come in."', 'She did.']);
});
