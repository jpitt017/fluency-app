import test from 'node:test';
import assert from 'node:assert/strict';
import { F7 } from '../fixtures/speaking/task34b.mjs';
import { F9 } from '../fixtures/speaking/task34c-real-model.mjs';
import { falseCorrectionReason, taskTipOnlyReason } from '../../lib/b1b2/false-correction-guard.mjs';
import { speakingCorrectionDropReason } from '../../lib/b1b2/speaking-quality.mjs';

const proposal = (original, corrected_sentence) => ({
  original, corrected_sentence, error_category: 'grammar', explanation: 'Use the correct form.', severity: 'moderate',
});

test('A1: F7 passive is a must-find correction while F9 age wording stays out of Better', () => {
  const [wrong, ...accepted] = F7.expected.find(([source]) => source === 'It started in 1882 by');
  assert.ok(accepted.includes('It was started in 1882 by'));
  assert.equal(taskTipOnlyReason(wrong, accepted[0], F7.transcript), null);

  const age = 'at 20 years old';
  assert.ok(F9.mustNotChange.includes(age));
  assert.equal(taskTipOnlyReason(age, 'when she was 20', F9.transcript), 'task_tip_only');
});

test('A2: purpose, clock-time and pronoun guards generalise beyond their fixtures', () => {
  const protectedCases = [
    ['I am training for the race.', 'training for the race', 'training the race'],
    ['The café closes at 6.30.', 'closes at', 'closes by'],
    ['Because it is useful, we kept it.', 'Because it is', 'Because they are'],
  ];
  for (const [context, before, after] of protectedCases) {
    assert.equal(falseCorrectionReason(before, after, context), 'meaning_changed', `${before} → ${after}`);
  }
  // Nearby genuine grammar repairs are not blocked.
  for (const [context, before, after] of [
    ['I train for race day.', 'train for race day', 'trained for race day'],
    ['The café close at 6.30.', 'café close', 'café closes'],
    ['Because they is useful, we kept them.', 'they is', 'they are'],
  ]) assert.equal(falseCorrectionReason(before, after, context), null, `${before} → ${after}`);
});

test('A2: an article is not added before a bare action verb after was/were', () => {
  for (const [context, before, after] of [
    ['She was clean for the family.', 'clean', 'a clean'],
    ['They were drive for the hotel.', 'were drive', 'were the drive'],
  ]) assert.equal(falseCorrectionReason(before, after, context), 'meaning_changed');

  for (const [context, before, after] of [
    ['She was clean for the family.', 'was clean', 'was cleaning'],
    ['They were drive for the hotel.', 'were drive', 'were driving'],
  ]) assert.equal(falseCorrectionReason(before, after, context), null);
});

test('A2: general age expression guard protects new ages but permits real repairs', () => {
  assert.equal(taskTipOnlyReason('He moved abroad at 18 years old', 'He moved abroad when he was 18', 'He moved abroad at 18 years old.'), 'task_tip_only');
  assert.equal(taskTipOnlyReason('She began university at twenty-one years old', 'She began university at the age of twenty-one', 'She began university at twenty-one years old.'), 'task_tip_only');
  assert.equal(taskTipOnlyReason('He moved abroad in 18 years old', 'He moved abroad at 18 years old', 'He moved abroad in 18 years old.'), null);
  assert.equal(taskTipOnlyReason('She was 21 year old', 'She was 21 years old', 'She was 21 year old.'), null);
});
