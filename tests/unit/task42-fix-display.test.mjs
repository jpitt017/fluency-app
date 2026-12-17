// Task 42 · Part D: what the learner reads in "Fix these".
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixChangeKey, rankTryTwoFixes } from '../../lib/b1b2/speaking-corrections.mjs';

const fix = (original, corrected_sentence, explanation = 'Use the right form here.') => ({ original, corrected_sentence, explanation });

test('item 13: the change key ignores shared context', () => {
  assert.equal(fixChangeKey('to help she', 'to help her'), fixChangeKey('help she', 'help her'));
  assert.notEqual(fixChangeKey('help she', 'help her'), fixChangeKey('put it in', 'put them in'));
});

test('item 13 (Week 3, F28): one row per change, shortest context kept', () => {
  const ranked = rankTryTwoFixes([
    fix("You don't have come to the kitchen", "You don't have to come to the kitchen"),
    fix("don't have come", "don't have to come"),
    fix('in night', 'at night'),
  ]);
  assert.deepEqual(ranked.map((item) => item.before), ["don't have come", 'in night']);
});

test('item 13 (Week 1, F27): a duplicate never pushes a different fix out of the top three', () => {
  const ranked = rankTryTwoFixes([
    fix('so I want to help she', 'so I want to help her'),
    fix('help she', 'help her'),
    fix('put it', 'put them'),
    fix('wanted that we listen', 'wanted us to listen'),
  ]);
  assert.equal(ranked.length, 3);
  assert.deepEqual(ranked.map((item) => item.before), ['help she', 'put it', 'wanted that we listen']);
});

test('item 13 (Week 4, F30): must to follow is listed once', () => {
  const ranked = rankTryTwoFixes([
    fix('people must to follow the rules', 'people must follow the rules'),
    fix('must to follow', 'must follow'),
    fix('rules is', 'rules are'),
  ]);
  assert.equal(ranked.filter((item) => /must/.test(item.before)).length, 1);
});

test('item 13 (Week 16): the same words changed in two different places stay two fixes', () => {
  const ranked = rankTryTwoFixes([
    fix('My brother go to work', 'My brother goes to work'),
    fix('my sister go home', 'my sister goes home'),
  ]);
  assert.equal(ranked.length, 2);
});
