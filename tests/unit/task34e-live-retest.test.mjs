import test from 'node:test';
import assert from 'node:assert/strict';
import { F17, F18, LIVE_RETEST_FIXTURES } from '../fixtures/speaking/task34e-live-retest.mjs';
import { matchExpected, containsPhrase } from '../../scripts/real-model-eval/matcher.mjs';
import { expectedPairs } from '../fixtures/speaking/task34c-real-model.mjs';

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
    'know have',
    'went to stay',
    'never had lived',
    'It take me a long time to getting used to',
    'I make some new friends',
    'I am living here for one year',
  ]);
});

test('F17/F18: a fully corrected Better text is accepted by the matcher', () => {
  const f17Better = "I've lived in Barcelona for two years. I live in a flat near the beach. I like it because the weather is very warm and sunny, so I can walk outside every day. At weekends, I usually go to the park with my friends. We play football or we eat tapas in a small bar. I like weekends because I can relax and I don't have to work. This is good for me because my job is sometimes tiring and I need to rest.";
  const f17 = matchExpected(f17Better, expectedPairs(F17));
  assert.ok(f17.every((item) => item.found), JSON.stringify(f17.filter((item) => !item.found)));

  const f18Better = "Before, I used to live in a small town, and now I have many friends there. I used to stay at home most evenings, and life was very quiet. Then, last year, I moved to a big city for a new job. I had never lived alone before, so everything felt new and fast. The biggest challenge I faced was the noise and the crowds. It took me a long time to get used to the busy streets. Talking to my neighbours helped me a lot. Gradually, I made some new friends at work. Since then, I've been living here for a year and I feel much more confident now.";
  const f18 = matchExpected(f18Better, expectedPairs(F18));
  assert.ok(f18.every((item) => item.found), JSON.stringify(f18.filter((item) => !item.found)));
  for (const phrase of F18.mustNotChange ?? []) assert.ok(containsPhrase(f18Better, phrase), phrase);
});
