// Three wrong corrections that the checker made in every week (Week 5 plan, A–C).
import assert from 'node:assert/strict';
import test from 'node:test';
import { findWeekGrammarCandidates } from '../../lib/b1b2/week-grammar-candidates.mjs';
import { atomicGrammarRepairs } from '../../lib/curriculum/atomic-grammar-repairs.mjs';
import { PAST_RULES } from '../fixtures/week5-grammar.mjs';
import { spoken, written } from '../fixtures/checker-results.mjs';

const PAST = 'Use the past simple here, because the action is finished.';
const WEEKS = [1, 3, 5, 6, 20, 32, null];
const same = (text, ...suggestions) => WEEKS.forEach((week) => {
  assert.equal(written(text, week, ...suggestions), text, `writing, week ${week}`);
  assert.equal(spoken(text, week, ...suggestions), text, `speaking, week ${week}`);
});

test('A: after said or told, the present stays when an AI wants the past', () => {
  for (const [text, from, to] of [
    ['She said she is ill.', 'is', 'was'],
    ['She said she is ill.', 'She said she is ill.', 'She said she was ill.'],
    ['She said she is tired.', 'she is tired', 'she was tired'],
    ["She said she's ill.", "she's ill", 'she was ill'],
    ['She said that she’s ill.', 'she’s ill', 'she was ill'],
    ['She said that she is tired.', 'she is', 'she was'],
    ['She said her brother is ill.', 'is ill', 'was ill'],
    ['He told Marta he lives near the station.', 'he lives', 'he lived'],
    ["They said they don't know him.", "don't know", "didn't know"],
    ['She said she will help us.', 'she will', 'she would'],
    ['I was told that it is fake.', 'it is', 'it was'],
  ]) same(text, [from, to]);
});

test('A: a past time that says when somebody said it changes nothing', () => {
  for (const [text, from, to] of [
    ['Yesterday she said she is ill.', 'she is ill', 'she was ill'],
    ['She said yesterday that she is ill.', 'she is ill', 'she was ill'],
    ['He told me yesterday that the train is late.', 'the train is', 'the train was'],
    ['She said she is happy because she passed her exam last week.', 'she is happy', 'she was happy'],
    ['She said she is better than last week.', 'she is', 'she was'],
  ]) same(text, [from, to]);
  // Our own rule for the past did this without an AI.
  for (const text of ['Yesterday my friend said she is moving to Leeds.', "Yesterday he said he can't come.", 'Last night my sister said she needs help.', 'Yesterday she told me she must work late.']) same(text);
});

test('A: the past is right when the past time belongs to the fact', () => {
  for (const [text, from, to, result] of [
    ['She said she is at the cinema last night.', 'she is at', 'she was at', 'She said she was at the cinema last night.'],
    ['She said that last night she is at the cinema.', 'she is', 'she was', 'She said that last night she was at the cinema.'],
  ]) for (const week of WEEKS) {
    assert.equal(written(text, week, [from, to]), result);
    assert.equal(spoken(text, week, [from, to]), result);
  }
});

test('A: other tense mistakes near said or told are still corrected', () => {
  for (const [text, from, to, result] of [
    ['Yesterday she said hello and I go home.', 'I go', 'I went', 'Yesterday she said hello and I went home.'],
    ['She said it was cold, so we go home.', 'we go', 'we went', 'She said it was cold, so we went home.'],
    ['He said he go to the bank last week.', 'he go', 'he went', 'He said he went to the bank last week.'],
    ['Last week she say that she is ill.', 'she say', 'she said', 'Last week she said that she is ill.'],
  ]) for (const week of WEEKS) {
    assert.equal(written(text, week, [from, to, PAST]), result);
    assert.equal(spoken(text, week, [from, to, PAST]), result);
  }
});

test('B: need after must or might is not sent to the AI as a possible mistake', () => {
  for (const week of WEEKS) for (const text of ['It must need a new battery.', 'It might need a new battery.', 'You will need a ticket.']) {
    assert.deepEqual(findWeekGrammarCandidates(text, week), [], `${text} week ${week}`);
  }
  assert.deepEqual(atomicGrammarRepairs('must need', 'must nee', 'It must need a new battery.'), []);
  // A real -ed form after must is still found.
  assert.equal(findWeekGrammarCandidates('It must needed a new battery.', 1).length, 1);
  assert.equal(findWeekGrammarCandidates('I must worked late.', 1).length, 1);
});

test('C: must for a guess stays in a story about the past, with no other form', () => {
  const text = 'Last night I got a message and then it must know my name.';
  same(text);
  same(text, ['it must know', 'it had to know']);
  same(text, ['it must know', 'it must have known']);
  same(text, ['must know', 'knew']);
  same('Last night he must think that I was a thief.');
});

test('C: must for a rule in the past is still corrected', () => {
  for (const [text, result] of [...PAST_RULES, ['Yesterday he must work all day.', 'Yesterday he had to work all day.']]) for (const week of WEEKS) {
    assert.equal(written(text, week), result);
    assert.equal(spoken(text, week), result);
  }
});
