import test from 'node:test';
import assert from 'node:assert/strict';
import * as f22 from '../fixtures/speaking/task34e_f22_girona.mjs';
import { matchExpected, containsPhrase } from '../../scripts/real-model-eval/matcher.mjs';
import { expectedPairs } from '../fixtures/speaking/task34c-real-model.mjs';

test('F22: every expected wrong span really occurs in the learner text', () => {
  for (const [wrong] of f22.expected) {
    assert.ok(f22.transcript.toLowerCase().includes(String(wrong).toLowerCase()), `"${wrong}" is not in the transcript`);
  }
});

test('F22: every must-not-change phrase and protected name really occurs', () => {
  for (const phrase of [...f22.mustNotChange, ...f22.protectedNames]) {
    assert.ok(containsPhrase(f22.transcript, phrase), `"${phrase}" is not in the transcript`);
  }
});

test('F22: the encoded pairs are the ones the 13 Dec benchmark lists', () => {
  assert.deepEqual(f22.expected, [
    ['walls meets', 'walls meet'],
    ['is hold', 'is held'],
    ['to decorating', 'to decorate'],
    ['was build', 'was built'],
    ['It have', 'It has'],
    ['more quieter', 'quieter'],
    ['most nicest', 'nicest'],
    ['recommend to walk', 'recommend walking'],
    ['views is', 'views are'],
    ['people who loves', 'people who love'],
    ['to avoiding', 'to avoid'],
    ['can to take', 'can take'],
  ]);
  // The benchmark text says 13 but lists 12. If a 13th pair is ever added it
  // must come from the owner, not be inferred here.
  assert.equal(f22.expected.length, 12);
});

test('F22: a fully corrected Better text passes every matcher item and keeps the must-not-change phrases', () => {
  const better = "I'm going to tell you about Girona, a historic town in Catalonia. There's a place where the old stone walls meet the river, and it looks amazing. A big flower festival is held every May. It's a local tradition to decorate the streets and stairs with colourful plants and art. In the past, the famous cathedral was built in the eleventh century. It has one of the widest Gothic spaces in the world. If we compare two areas, the old town is quieter than the modern shopping streets. In fact, it's one of the nicest places in Spain for walking. All in all, if you visit, I'd recommend walking along the city walls because the views are wonderful. It's perfect for people who love history and photography. I'd set off early to avoid the hot sun and the big tour groups, so you can take great photos.";
  const matched = matchExpected(better, expectedPairs(f22));
  assert.ok(matched.every((item) => item.found), JSON.stringify(matched.filter((item) => !item.found)));
  for (const phrase of f22.mustNotChange) assert.ok(containsPhrase(better, phrase), phrase);
});

test('F22: the unnecessary edits ChatGPT made on 13 Dec are outside the expected spans', () => {
  // "the two areas" and "large tour groups" are correct English. A model that
  // makes them must be listed for manual review, not counted as errors found.
  // Both edits happen outside the twelve expected spans, so the same number of
  // pairs is still found; only the must-not-change check notices them.
  const chatGPTish = f22.transcript
    .replace('If we compare two areas', 'If we compare the two areas')
    .replace('big tour groups', 'large tour groups');
  const before = matchExpected(f22.transcript, expectedPairs(f22));
  const after = matchExpected(chatGPTish, expectedPairs(f22));
  assert.deepEqual(after.map((item) => item.found), before.map((item) => item.found));
  assert.equal(containsPhrase(chatGPTish, 'big tour groups'), false);
  assert.ok(f22.mustNotChange.some((phrase) => !containsPhrase(chatGPTish, phrase)));
});
