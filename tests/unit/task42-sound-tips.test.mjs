// Task 42 · 15: sound tips never contradict the week's pronunciation focus.
import test from 'node:test';
import assert from 'node:assert/strict';
// The server's list of key phrases, with every week.
import '../../lib/curriculum/pronunciation-support.mjs';
import { soundTips, soundTipsForWeek, weekPronunciationWords } from '../../lib/b1b2/speaking-feedback.mjs';

const words = (tips) => tips.map((item) => item.word.toLowerCase());

test('Week 3 (F28): no v/b tip on "have" — have to is taught as HAF-tuh', () => {
  const text = "First, we have to clean the bathroom. You don't have to cook. I have a very big room.";
  assert.ok(!words(soundTips(text, { weekNumber: 3 })).includes('have'));
});

test('Week 17 and Week 9: "have" in should have / have a test gets no v/b tip', () => {
  assert.ok(!words(soundTips('I should have called you. I love it.', { weekNumber: 17 })).includes('have'));
  assert.ok(!words(soundTips('We have a test on Monday.', { weekNumber: 9 })).includes('have'));
});

test('Week 10 (the -ed ending): a key-phrase word keeps the tip that teaches the week\'s sound', () => {
  assert.ok(weekPronunciationWords(10).has('opened'));
  assert.ok(words(soundTips('The shop opened at nine.', { weekNumber: 10 })).includes('opened'));
  // Week 23 is about the v sound: a word-stress tip on its key word is not shown.
  assert.ok(!words(soundTips('I bought a vegetable.', { weekNumber: 23 })).includes('vegetable'));
});

test('weeks without a conflict keep their tips; every week 1–32 has key-phrase words', () => {
  assert.ok(words(soundTips('I have a very big flat.', { weekNumber: 1 })).includes('have'));
  for (let week = 1; week <= 32; week += 1) assert.ok(weekPronunciationWords(week).size > 0, `week ${week}`);
});

test('saved feedback: a stored contradicting tip is dropped, others are kept', () => {
  const stored = [
    { word: 'have', label: 'The v and b sounds', tip: "Lower lip on your teeth for v: have = 'hav'." },
    { word: 'very', label: 'The v and b sounds', tip: 'x' },
  ];
  assert.deepEqual(words(soundTipsForWeek(stored, 3)), ['very']);
  assert.deepEqual(words(soundTipsForWeek(stored, 1)), ['have', 'very']);
});

import { visibleSoundTips } from '../../lib/b1b2/speaking-feedback.mjs';
import { scoreWord } from '../../lib/b1b2/feedback-display.mjs';

test('item 23: no usable tip means no "Practise these sounds" section (weeks 2, 3, 12)', () => {
  assert.deepEqual(visibleSoundTips([], 2), []);
  assert.deepEqual(visibleSoundTips([{ word: 'very', label: 'The v and b sounds', tip: '' }], 12), []);
  assert.deepEqual(visibleSoundTips([{ word: ' ', label: 'x', tip: 'y' }], 12), []);
  // Week 3: the only tip contradicts have to = 'HAF-tuh', so nothing is left.
  assert.deepEqual(visibleSoundTips([{ word: 'have', label: 'The v and b sounds', tip: "have = 'hav'" }], 3), []);
  assert.equal(visibleSoundTips([{ word: 'very', label: 'The v and b sounds', tip: 'Lower lip.' }], 3).length, 1);
});

test('item 28: 5/5 reads "excellent"', () => {
  assert.equal(scoreWord(5), 'excellent');
  assert.equal(scoreWord(4), 'good');
  assert.equal(scoreWord(3), 'okay');
  assert.equal(scoreWord(2), 'needs work');
});
