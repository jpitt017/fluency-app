import test from 'node:test';
import assert from 'node:assert/strict';
import { F7 } from '../fixtures/speaking/task34b.mjs';
import { F9 } from '../fixtures/speaking/task34c-real-model.mjs';
import { falseCorrectionReason, taskTipOnlyReason } from '../../lib/b1b2/false-correction-guard.mjs';
import { taskTips } from '../../lib/b1b2/task-tips.mjs';
import { checkedSpeakingCorrections } from '../../lib/b1b2/speaking-quality.mjs';
import { cleanTranscriptionArtifacts } from '../../lib/b1b2/speaking-feedback.mjs';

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

test('A3: source offsets protect F9 age wording even when the proposal only changes a split fragment', () => {
  assert.equal(taskTipOnlyReason('at 20 years old', 'when she was 20', F9.transcript), 'task_tip_only');
  assert.equal(taskTipOnlyReason('old', 'of age', F9.transcript), 'task_tip_only');
  assert.equal(taskTipOnlyReason('20 years', 'the age of 20 years', F9.transcript), 'task_tip_only');
  assert.equal(taskTipOnlyReason('usually has', 'usually have', F9.transcript), null, 'unrelated grammar in the same transcript remains eligible');
  // Task 42: F9's own real errors ("for they", "they does") are repaired by
  // the shared rules; the split age edit is still never kept.
  const kept = checkedSpeakingCorrections(F9.transcript, [{
    original: 'old', corrected_sentence: 'of age', error_category: 'word_choice',
    explanation: 'Use the more natural age expression.', severity: 'minor',
  }]).find((item) => /\bold\b|of age/.test(`${item.original} ${item.corrected_sentence}`));
  assert.equal(kept, undefined, 'a split age edit must not reach Better');
});

test('A3: F1 first-conditional meaning is protected as a whole and through split edits', () => {
  const source = 'If I have more time, I will practice every day.';
  for (const [before, after] of [
    [source, 'If I had more time, I would practise every day.'],
    ['If I have', 'If I had'],
    ['will practice', 'would practise'],
  ]) assert.equal(falseCorrectionReason(before, after, source), 'meaning_changed', `${before} → ${after}`);
  assert.equal(falseCorrectionReason('every day', 'each day', source), 'meaning_changed', 'the sentence is must-not-change, including lexical rewrites');
  assert.equal(falseCorrectionReason('work out', 'exercise', `${source} I work out every morning.`), null, 'a separate sentence is not blocked by the protected offsets');
  const malformedNegative = 'If I not get a job, I will volunteer at a clinic.';
  assert.equal(falseCorrectionReason('If I not get a job', "If I don't get a job", malformedNegative), null, 'bare not is not a protected first conditional; adding do-support fixes it');
  const wellFormedNegative = "If I don't get a job, I will volunteer at a clinic.";
  assert.equal(falseCorrectionReason("If I don't get a job", 'If I get a job', wellFormedNegative), 'meaning_changed', 'a correct negative first conditional remains protected');
});

test('A2: correct routine clauses and spoken topic markers are not rewritten', () => {
  assert.equal(falseCorrectionReason('finish, I', 'finish, I will', 'When I finish, I take a rest.'), 'meaning_changed');
  assert.equal(falseCorrectionReason('arrive, we', 'arrive, we will', 'When we arrive, we eat together.'), 'meaning_changed');
  assert.equal(falseCorrectionReason('finish, I', 'finish, I rest', 'When I finish, I am rest.'), null, 'a real verb-form repair is still eligible');

  const flatmate = 'Welcome. Erm, a shared job, we must take out the rubbish. It smells and people can use the machine.';
  assert.equal(falseCorrectionReason('a shared job', 'as a shared job', flatmate), 'meaning_changed');
  assert.equal(falseCorrectionReason('and people', 'people', flatmate), 'meaning_changed');
  assert.equal(falseCorrectionReason('people can use', "people can't use", flatmate), null, 'the intended polarity repair remains eligible');
});

test('A2: split intensity and optional day rewrites stay out of Better', () => {
  assert.equal(falseCorrectionReason('practice more', 'practice much', 'I want to practice more better.'), 'meaning_changed');
  assert.equal(falseCorrectionReason('train more better', 'train better', 'I train more better.'), null, 'the minimal comparative repair remains eligible');
  assert.equal(taskTipOnlyReason('on the day', 'on that day', 'I decide on the day.'), 'task_tip_only');
  assert.equal(taskTipOnlyReason('in the day', 'during the day', 'I work in the day.'), null, 'a separate preposition repair remains eligible');
});

test('A2: a grammar fix cannot lower-case the same sentence-opening word', () => {
  const source = 'And they are still finish it today.';
  const [kept] = checkedSpeakingCorrections(source, [{
    original: source,
    corrected_sentence: 'and it is still being finished today.',
    error_category: 'tense',
    explanation: 'Use the passive continuous form.',
    severity: 'moderate',
  }]);
  assert.equal(kept?.corrected_sentence, 'And it is still being finished today.');
});

test('A2: AI transcription repair never replaces a capitalised learner name', () => {
  const source = 'You should see the Graffier neighborhood.';
  assert.equal(
    cleanTranscriptionArtifacts(source, [{ heard: 'Graffier', intended: 'Gràcia' }]).cleanedTranscript,
    source,
  );
});

test('C: F9 natural age wording and F11 British flat wording are deterministic tips', () => {
  assert.deepEqual(taskTips(F9.transcript, { weekNumber: F9.week }), [
    'More natural: “at the age of 20” or “when she was 20”.',
  ]);
  const apartment = 'I live here for two years, in a apartment near the city centre.';
  assert.deepEqual(taskTips(apartment, { weekNumber: 1 }), [
    'British English: “flat” (not “apartment”).',
  ]);
  assert.equal(taskTipOnlyReason('apartment', 'flat', apartment), 'task_tip_only');
  assert.equal(taskTipOnlyReason('a apartment', 'an apartment', apartment), null, 'the real article error remains correctable');
});

test('C: task tips stay outside Better and remain capped at two', () => {
  const text = 'My sister moved at 19 years old to an apartment in the neighborhood. We watched a movie on the weekend.';
  const tips = taskTips(text, { weekNumber: 1 });
  assert.equal(tips.length, 2);
  for (const [before, after] of [['apartment', 'flat'], ['neighborhood', 'neighbourhood'], ['movie', 'film']]) {
    assert.equal(taskTipOnlyReason(before, after, text), 'task_tip_only');
  }
});
