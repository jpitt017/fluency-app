import test from 'node:test';
import assert from 'node:assert/strict';
import { F17, F18, LIVE_RETEST_FIXTURES } from '../fixtures/speaking/task34e-live-retest.mjs';
import { matchExpected, containsPhrase } from '../../scripts/real-model-eval/matcher.mjs';
import { F11, F12, expectedPairs } from '../fixtures/speaking/task34c-real-model.mjs';
import { expected } from '../fixtures/speaking/task34b-expected.mjs';
import { F15, F16 } from '../fixtures/speaking/task34d-generalisation.mjs';
import { F23 } from '../fixtures/speaking/task34f-clause-scope.mjs';
import { F28, F33 } from '../fixtures/speaking/task42.mjs';
import { F25 } from '../fixtures/speaking/hotfix41c.mjs';

const ALL = LIVE_RETEST_FIXTURES;

test('F17/F18: every expected wrong span really occurs in the learner text', () => {
  for (const [id, fixture] of Object.entries(ALL)) {
    for (const [wrong] of fixture.expected) {
      assert.ok(
        fixture.transcript.toLowerCase().includes(String(wrong).toLowerCase()),
        `${id}: "${wrong}" is not in the transcript`,
      );
    }
  }
});

test('F17/F18: every "must not change" phrase really occurs', () => {
  for (const [id, fixture] of Object.entries(ALL)) {
    for (const phrase of fixture.mustNotChange ?? []) {
      assert.ok(fixture.transcript.includes(phrase), `${id}: "${phrase}" is not in the transcript`);
    }
  }
});

test('F17: the whole since/for verb phrase is the expected span (no half-fix)', () => {
  const [first] = F17.expected;
  assert.equal(first[0], 'I live in Barcelona since two years');
  assert.ok(first.includes("I've lived in Barcelona for two years"));
  // A half-fix that only swaps since→for must NOT count as the error found.
  const halfFixed = F17.transcript.replace('since two years', 'for two years');
  const found = matchExpected(halfFixed, expectedPairs(F17));
  const whole = found.find((item) => item.wrong === 'I live in Barcelona since two years');
  assert.equal(whole?.found, false, 'half-fix (only since→for) must not count as fixed');
  // The fully corrected phrase does count.
  const fullyFixed = F17.transcript.replace(
    'I live in Barcelona since two years',
    "I've lived in Barcelona for two years",
  );
  const foundFull = matchExpected(fullyFixed, expectedPairs(F17));
  const wholeFull = foundFull.find((item) => item.wrong === 'I live in Barcelona since two years');
  assert.equal(wholeFull?.found, true);
});

test('F18: expected pairs cover the reported errors', () => {
  assert.deepEqual(F18.expected.map((item) => item[0]), [
    'used to living',
    'never had lived',
    'It take me a long time to getting used to',
    'I make some new friends',
    'I am living here for one year',
  ]);
});

test('F17/F18: a fully corrected Better text is accepted by the matcher', () => {
  const f17Better = "I've lived in Barcelona for two years. I live in a flat near the beach. I like it because the weather is very warm and sunny, so I can walk outside every day. At weekends, I usually go to the park with my friends. We play football or we eat tapas in a small bar. I like weekends because I can relax and I know have work. This is good for me because my job is sometimes tiring and I need to rest.";
  const f17 = matchExpected(f17Better, expectedPairs(F17));
  assert.ok(f17.every((item) => item.found), JSON.stringify(f17.filter((item) => !item.found)));

  const f18Better = "Before, I used to live in a small town, and I know have many friends there. I used to stay at home most evenings, and life was very quiet. Then, last year, I moved to a big city for a new job. I had never lived alone before, so everything felt new and fast. The biggest challenge I faced was the noise and the crowds. It took me a long time to get used to the busy streets. Talking to my neighbours helped me a lot. Gradually, I made some new friends at work. Since then, I've been living here for a year and I feel much more confident now.";
  const f18 = matchExpected(f18Better, expectedPairs(F18));
  assert.ok(f18.every((item) => item.found), JSON.stringify(f18.filter((item) => !item.found)));
  for (const phrase of F18.mustNotChange ?? []) assert.ok(containsPhrase(f18Better, phrase), phrase);
});

/** Does the eval count the learner's text as fixed, with `better` in place of the wrong words? */
function fixedWith(fixture, wrong, better) {
  const result = matchExpected(fixture.transcript.replace(wrong, better), expectedPairs(fixture));
  return result.find((item) => item.wrong === wrong)?.found;
}

test('"how long" answers: every correct present perfect form counts', () => {
  const cases = [
    [F18, 'I am living here for one year', ['here for a year', 'here for one year']],
    [F17, 'I live in Barcelona since two years', ['in Barcelona for two years']],
    [F11, 'I live here for two years', ['here for two years']],
    [F15, 'I live in this neighbourhood since then', ['in this neighbourhood since then']],
    [F23, 'I live here since three years', ['here for three years']],
    [F25, 'I lived there since three years', ['there for three years']],
  ];
  for (const [fixture, wrong, endings] of cases) {
    for (const ending of endings) {
      for (const verb of ["I've lived", 'I have lived', "I've been living", 'I have been living']) {
        assert.equal(fixedWith(fixture, wrong, `${verb} ${ending}`), true, `${verb} ${ending}`);
      }
      for (const verb of ['I live', 'I am living', 'I have been live', 'I have living']) {
        assert.equal(fixedWith(fixture, wrong, `${verb} ${ending}`), false, `${verb} ${ending}`);
      }
    }
  }
  const clubFixed = (better) => matchExpected(better, expected.F19.filter((item) => item.wrong.includes('that club')))[0].found;
  for (const length of ['a year', 'one year']) {
    assert.equal(clubFixed(`I've been going to that club for ${length}.`), true, length);
    assert.equal(clubFixed(`I have been going to that club since ${length}.`), false, length);
  }
  assert.equal(clubFixed('I am going to that club since one year.'), false);
});

test('F18: wrong "how long" answers still do not count', () => {
  for (const wrong of [
    'I am living here for a year', "I've been living here since one year", 'I have been living here since a year',
    "I've been living here for one years", 'I have been living here one year ago', 'I lived here for one year',
  ]) {
    assert.equal(fixedWith(F18, 'I am living here for one year', wrong), false, wrong);
  }
});

test('the other widened answers accept correct English only', () => {
  const cases = [
    [F12, 'recommend visit', ['recommend you visit', 'recommend that you visit'], ['recommend you to visit', 'recommend to visit']],
    [F15, "I don't know nothing", ['I know nothing'], ["I don't know nothing"]],
    [F16, 'There was much people', ['There were a lot of people', 'There were lots of people'], ['There was a lot of people', 'There were much people']],
    [F25, 'I like relax and preparing', ['I like to relax and prepare'], ['I like to relax and preparing', 'I like relax and prepare']],
    [F28, 'on weekends', ['at weekends'], ['in weekends', 'at weekend']],
    [F33, 'there is always a lot of tourists', ['there are always lots of tourists', 'there are always many tourists'], ['there is always lots of tourists', 'there are always much tourists']],
  ];
  for (const [fixture, wrong, right, stillWrong] of cases) {
    for (const better of right) assert.equal(fixedWith(fixture, wrong, better), true, better);
    for (const better of stillWrong) assert.equal(fixedWith(fixture, wrong, better), false, better);
  }
});
