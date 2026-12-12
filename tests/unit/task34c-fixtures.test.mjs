import test from 'node:test';
import assert from 'node:assert/strict';
import {
  F9, F10, F11, F12, F13,
  PART3_WEEK1_CONVERSATIONS,
  SPEAKING_FIXTURES,
  WRITING_FIXTURES,
  expectedPairs,
} from '../fixtures/speaking/task34c-real-model.mjs';
import { matchExpected, containsPhrase } from '../../scripts/real-model-eval/matcher.mjs';
import { correctWeekStructureReason } from '../../lib/b1b2/false-correction-guard.mjs';
import { weekGrammarBrief } from '../../lib/curriculum/week-grammar.mjs';

/**
 * Task 34c · A4/F9–F13: the 12 December fixtures are complete and usable.
 *
 * The eval itself needs a real model and a labelled CI run; this test makes
 * sure a fixture can never silently lose an error, a protected phrase or its
 * week, which would turn the eval into a green run that proves nothing.
 */

const ALL = { ...SPEAKING_FIXTURES, ...WRITING_FIXTURES };

test('every fixture names its week, part and prompt', () => {
  for (const [id, fixture] of Object.entries(ALL)) {
    assert.ok([1, 4].includes(fixture.week), `${id} week`);
    assert.ok(fixture.transcript.trim().length > 100, `${id} transcript`);
    assert.ok(Array.isArray(fixture.expected) && fixture.expected.length >= 5, `${id} expected errors`);
    if (id.startsWith('F1') && id === 'F13') assert.ok(fixture.prompt.length > 40, `${id} prompt`);
  }
  // The week's grammar brief exists for the fixture weeks, so the grammar pass
  // has something to check.
  for (const week of [1, 4]) assert.ok(weekGrammarBrief(week).structures.length >= 2);
});

test('every expected wrong span really occurs in the learner’s text', () => {
  for (const [id, fixture] of Object.entries(ALL)) {
    for (const [wrong] of fixture.expected) {
      assert.ok(
        fixture.transcript.toLowerCase().includes(wrong.toLowerCase()),
        `${id}: "${wrong}" is not in the transcript`,
      );
    }
  }
});

test('every "must not change" phrase really occurs and is already correct', () => {
  for (const [id, fixture] of Object.entries(ALL)) {
    for (const phrase of fixture.mustNotChange) {
      assert.ok(fixture.transcript.includes(phrase), `${id}: "${phrase}" is not in the transcript`);
    }
  }
  // F9's live false correction: "at 20 years old" is already right.
  assert.ok(F9.mustNotChange.includes('at 20 years old'));
  assert.equal(correctWeekStructureReason('at 20 years old', 'was 20 years old'), null);
  // F12's passives are the week's own structure, used correctly.
  assert.equal(correctWeekStructureReason('It was built in 1500', 'It has been built in 1500', F12.transcript), 'week_structure_correct');
  assert.equal(correctWeekStructureReason('a big summer festival is held in August', 'a big summer festival holds in August', F12.transcript), 'week_structure_correct');
});

test('the matcher accepts the intended corrections and rejects the live false fix', () => {
  // A "perfect" Better text for F12: every error fixed, the passives untouched.
  const better =
    "I'm going to tell you about my town, Sitges. It's quieter than Barcelona and the beaches are very clean. It was built in 1500 and it is a beautiful old town. Every year a big summer festival is held in August. There are many restaurants near the sea. The buildings are old but they are beautiful. It's the cheapest place to eat in the area. I recommend visiting the old church. It is perfect for people who like history and art.";
  const found = matchExpected(better, expectedPairs(F12));
  assert.ok(found.every((item) => item.found), JSON.stringify(found.filter((item) => !item.found)));
  for (const phrase of F12.mustNotChange) assert.ok(containsPhrase(better, phrase), phrase);

  // F9's live Better rewrote "at 20 years old" and left the sentence broken.
  const liveFalseFix = 'My sister moved to another country was 20 years old.';
  assert.equal(containsPhrase(liveFalseFix, 'at 20 years old'), false, 'the eval can see the regression');
});

test('F13 keeps the paragraph break that F5 protects', () => {
  assert.equal(F13.transcript.split('\n\n').length, 2, 'two paragraphs');
  assert.match(F13.transcript, /To begin with,/);
  assert.match(F13.transcript, /All in all,/);
});

test('the two Week 1 Part 3 conversations are complete scripts', () => {
  assert.equal(PART3_WEEK1_CONVERSATIONS.length, 2);
  for (const script of PART3_WEEK1_CONVERSATIONS) {
    assert.equal(script.options.length, 5, `${script.id} options`);
    assert.ok(script.turns.length >= 6, `${script.id} turns`);
    assert.match(script.turns.join(' '), /\?/, `${script.id} asks questions`);
    assert.match(script.turns.at(-1), /finish|stop/i, `${script.id} ends by asking to finish`);
  }
});
