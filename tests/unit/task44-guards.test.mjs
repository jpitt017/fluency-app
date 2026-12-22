import test from 'node:test';
import assert from 'node:assert/strict';
import { falseCorrectionReason, taskTipOnlyReason } from '../../lib/b1b2/false-correction-guard.mjs';
import { learnerErrorRepairs } from '../../lib/curriculum/learner-error-repairs.mjs';

const MOVE = "We're thrilled that you're moving in this Saturday and can't wait to meet you.";

test('item 16: this/next/last/every + time never takes "on"', () => {
  for (const [before, after, context] of [
    ["moving in this Saturday", 'moving in on Saturday', MOVE],
    ["moving in this Saturday", 'moving in on this Saturday', MOVE],
    ['in this', 'in on this', MOVE],
    ['this', 'on', MOVE],
    ['meet next week', 'meet on next week', "Let's meet next week."],
    ['I train every Monday', 'I train on every Monday', 'I train every Monday.'],
    ['last month', 'in last month', 'We met last month.'],
  ]) assert.equal(falseCorrectionReason(before, after, context), 'time_phrase_no_preposition', `${before} → ${after}`);
});

test('item 16: a wrong preposition can still be taken out, and other "on" fixes stay', () => {
  assert.equal(falseCorrectionReason('on last Saturday', 'last Saturday', 'I met him on last Saturday.'), null);
  assert.equal(falseCorrectionReason('in Saturday', 'on Saturday', 'We met in Saturday.'), null);
  assert.equal(falseCorrectionReason('depends of this week', 'depends on this week', 'It depends of this week.'), null);
});

test('item 9: a group of people may take a plural or a singular verb', () => {
  const family = 'I felt lonely because my family were far away.';
  for (const [before, after] of [['my family were', 'my family was'], ['were far away', 'was far away'], ['were', 'was'], ['because my family were far away', 'because my family was far away']]) {
    assert.equal(falseCorrectionReason(before, after, family), 'group_noun_verb', `${before} → ${after}`);
  }
  for (const noun of ['team', 'staff', 'class', 'government', 'police']) {
    assert.equal(falseCorrectionReason(`the ${noun} are`, `the ${noun} is`, `I think the ${noun} are ready.`), 'group_noun_verb', noun);
  }
  assert.equal(falseCorrectionReason('my family is', 'my family are', 'I think my family is big.'), 'group_noun_verb');
  // A thing is not a group of people, and "the police is" is still an error.
  assert.equal(falseCorrectionReason('the flats was', 'the flats were', 'I think the flats was big.'), null);
  assert.equal(falseCorrectionReason('the police is', 'the police are', 'The police is here.'), null);
});

test('item 21: rota, list, plan, schedule, budget and idea are singular; people nouns are left alone', () => {
  for (const channel of ['speaking', 'writing']) {
    const fixes = (text) => learnerErrorRepairs(text, { channel }).map((item) => `${item.original} → ${item.corrected_sentence}`);
    assert.deepEqual(fixes('The cleaning rota are on the fridge.'), ['rota are → rota is']);
    assert.deepEqual(fixes('Our budget were small.'), ['budget were → budget was']);
    for (const noun of ['family', 'team', 'staff', 'class', 'government', 'police']) assert.deepEqual(fixes(`My ${noun} were very kind.`), []);
    assert.deepEqual(fixes('The people on the list are nice.'), []);
    assert.deepEqual(fixes('The rota and the list are on the fridge.'), []);
  }
});

test('item 23: American words are a tip, never a correction', () => {
  for (const [us, uk] of [['color', 'colour'], ['center', 'centre'], ['apartment', 'flat'], ['movie', 'film']]) {
    assert.equal(taskTipOnlyReason(`the ${us}`, `the ${uk}`, `I like the ${us}.`), 'task_tip_only', us);
  }
});

test('a correct "by three" or "love it" keeps its own meaning', () => {
  assert.equal(falseCorrectionReason('by three', 'at three', "Do you ever feel tired by three o'clock?"), 'meaning_changed');
  assert.equal(falseCorrectionReason('love it', 'love them', 'The people here are kind and I am sure you will love it.'), 'meaning_changed');
  assert.equal(falseCorrectionReason('by car park', 'in car park', 'We met by car park.'), null);
  assert.equal(falseCorrectionReason('wear it', 'wear them', 'I bought new shoes and I wear it every day.'), null);
});

const writingFix = (text) => learnerErrorRepairs(text, { channel: 'writing' }).map((item) => `${item.original} → ${item.corrected_sentence}`);

test('writing rules: a named finished time, would after if, and "three of them"', () => {
  for (const [text, fix] of [
    ['Last year I have stopped using social media.', 'I stopped'],
    ['In 2019, we have moved to Bristol.', 'we moved'],
    ['Two years ago she has bought a flat.', 'she bought'],
    ['If we would think before we post, we would avoid many problems.', 'we thought before we posted'],
    ['Three of them comes with me.', 'Three of them come'],
  ]) assert.ok(writingFix(text).some((pair) => pair.endsWith(`→ ${fix}`)), `${text} ${writingFix(text)}`);
  for (const correct of [
    'Since last year I have stopped using social media.',
    'I have stopped using social media.',
    'If you would like to join us, we would be happy to meet you.',
    'If we thought first, we would avoid problems.',
    'I asked if they would help, and they said they would.',
    'One of them comes with me and three of them come later.',
    'In the last year I have changed jobs twice.',
  ]) assert.deepEqual(writingFix(correct), [], correct);
});
