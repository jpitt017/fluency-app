// Week 5: the AI must not add It to a note. All weeks: words added before a
// sentence do not leave a capital letter in the middle of it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { lowerAfterAddedWords } from '../../lib/b1b2/added-words-case.mjs';
import { withNotesKept } from '../../lib/curriculum/week5-grammar-rules.mjs';
import { speaking, writing } from '../../scripts/real-model-eval/task50.mjs';
import { NOTE_ANSWERS } from '../fixtures/week5-ai-answers.mjs';
import { WEEK5_CERTAIN_WRITING, WEEK5_LEAVE_ALONE } from '../fixtures/week5-limits.mjs';
import { spoken, written } from '../fixtures/checker-results.mjs';

const REASON = 'Add the subject it: It must be.';
/** The learner routes' own code, with these AI suggestions and a second check that agrees. */
async function answered(skill, text, suggestions, week = 5, explanation = REASON) {
  const saved = [console.info, console.warn]; console.info = console.warn = () => {};
  const reply = (content) => ({ choices: [{ message: { content: JSON.stringify(content) }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1 } });
  const client = { chat: { completions: { create: async ({ messages: [system, user] }) => {
    if (!system.content.startsWith('You are an independent English correction verifier')) {
      return reply({ corrections: suggestions.map(([original, corrected_sentence]) => ({ original, corrected_sentence, explanation, error_category: 'word_order', severity: 'moderate' })) });
    }
    const { edits } = JSON.parse(user.content.slice(user.content.indexOf('\n') + 1));
    return reply({ edits: edits.map(({ id }) => ({ id, original_correct: 'no', corrected_correct: 'yes', same_meaning: 'yes' })) });
  } } } };
  try { return (await (skill === 'speaking' ? speaking : writing)(client, text, week)).final; } finally { [console.info, console.warn] = saved; }
}

for (const { skill, text, suggestions, result } of NOTE_ANSWERS) {
  test(`the AI answers of the real test, ${skill}: ${suggestions[0][1]}`, async () => {
    for (const week of [5, 20]) assert.equal(await answered(skill, text, suggestions, week), result);
  });
}

test('no way of adding It or That changes a note, with each modal', async () => {
  for (const [modal, small] of [['Must', 'must'], ['Might', 'might'], ['Could', 'could'], ["Can't", "can't"]]) for (const subject of ['It', 'That', 'This']) {
    const text = `I want to buy a phone. ${modal} be a cheap one.`;
    for (const pair of [[`${modal} be`, `${subject} ${small} be`], [`${modal} be a cheap one.`, `${subject} ${small} be a cheap one.`], [text, `I want to buy a phone. ${subject} ${small} be a cheap one.`],
      [text, `I want to buy a phone, and ${subject.toLowerCase()} ${small} be a cheap one.`]]) {
      assert.equal(await answered('writing', text, [pair]), text);
      assert.equal(await answered('speaking', text, [pair]), text);
    }
  }
});

test('speaking never gets It, also for a clear guess with the sentence before', async () => {
  for (const [text, result] of WEEK5_CERTAIN_WRITING) {
    assert.equal(await answered('speaking', text, [[text, result]]), text);
    assert.equal(await answered('writing', text, [[text, result]]), result);
  }
  assert.equal(await answered('writing', 'Must be a scam.', [['Must be a scam.', 'It must be a scam.']]), 'It must be a scam.');
});

test('another mistake beside a note is still corrected', async () => {
  const text = 'She have a new bag. Must be a blue one.';
  for (const skill of ['writing', 'speaking']) assert.equal(await answered(skill, text, [[text, 'She has a new bag. It must be a blue one.']]), 'She has a new bag. Must be a blue one.');
});

test('other missing subjects are still corrected', async () => {
  for (const week of [3, 5, 20]) for (const skill of ['writing', 'speaking']) {
    assert.equal(await answered(skill, 'Is raining.', [['Is raining.', 'It is raining.']], week, 'Add the subject it: It is raining.'), 'It is raining.');
  }
});

test('typed sentences: a note stays, a clear guess gets It', () => {
  for (const text of WEEK5_LEAVE_ALONE.filter((item) => /\bMust be\b/.test(item))) assert.equal(withNotesKept(text, text.replace('Must be', 'It must be'), 5), text);
  assert.equal(withNotesKept('I need a new bag. Must be a blue one.', 'I need a new bag, and it must be a blue one.', 5), 'I need a new bag. Must be a blue one.');
  assert.equal(withNotesKept('I got a strange message. Must be a scam.', 'I got a strange message. It must be a scam.', 5), 'I got a strange message. It must be a scam.');
  assert.equal(withNotesKept('I need a bag. Must be a blue one.', 'I need a bag. It must be a blue one.', 4), 'I need a bag. It must be a blue one.');
});

test('all weeks: the first word gets a small letter when words are added before it', async () => {
  for (const week of [1, 2, 3, 4, 5, 20]) for (const [text, added, result] of [
    ['A strange message.', ['A strange', 'It is A strange'], 'It is a strange message.'],
    ['Two things to check.', ['Two things', 'There are Two things'], 'There are two things to check.'],
    ['Must be a scam.', ['Must be', 'It Must be'], 'It must be a scam.'],
  ]) {
    assert.equal(written(text, week, [...added, REASON]), result, `week ${week}`);
    assert.equal(written(text, week, [text, result, REASON]), result, `week ${week}`);
    assert.equal(await answered('writing', text, [added], week), result, `week ${week}`);
  }
});

test('a name, or a word that may be a name, keeps its capital', () => {
  for (const [before, after] of [
    ['Maria is here', 'I think Maria is here'], ['London is big', 'I think London is big'], ['Monday is fine', 'I think Monday is fine'], ['May is a nice month', 'I think May is a nice month'],
    ['Spanish is easy', 'I think Spanish is easy'], ['English people are nice', 'The English people are nice'], ['I am here', 'Today I am here'], ["I'm here", "Today I'm here"], ['UK is big', 'The UK is big'], ['TV is boring', 'The TV is boring'],
    ['Will is late', 'I think Will is late'], ['Rose is late', 'I think Rose is late'], ['Mark is late', 'I think Mark is late'], ['Turkey is big', 'I think Turkey is big'], ['Polish is hard', 'I think Polish is hard'], ['Mum is here', 'I think Mum is here'],
    ['Big Ben is old', 'I think Big Ben is old'], ['Xyla is new', 'I think Xyla is new'], ['Apple is rich', 'I think Apple is rich'],
  ]) assert.equal(lowerAfterAddedWords(before, after), after);
});

test('only the capital of a first word can change', () => {
  for (const [before, after, result] of [
    ['Will be late', 'It Will be late', 'It will be late'], ['Students need help', 'Many Students need help', 'Many students need help'], ['The Beatles are good', 'I think The Beatles are good', 'I think the Beatles are good'],
    ['Must be a scam', 'It must be a scam', 'It must be a scam'], ['A dog', 'A big dog', 'A big dog'], ['Is late', 'He said: Is late', 'He said: Is late'], ['Two things', 'Hello. Two things', 'Hello. Two things'],
  ]) assert.equal(lowerAfterAddedWords(before, after), result);
  // In the middle of a sentence the learner's capital is not ours to change.
  assert.equal(lowerAfterAddedWords('Two things', 'the Two things', 'I like Two things.'), 'the Two things');
});

test('Weeks 1–4: a note is treated as before, but for the capital letter', () => {
  assert.equal(written('I want a phone. Must be a cheap one.', 3, ['Must be a cheap one.', 'It must be a cheap one.', REASON]), 'I want a phone. It must be a cheap one.');
  assert.equal(spoken('Is raining.', 3, ['Is raining.', 'It is raining.', 'Add the subject it: It is raining.']), 'It is raining.');
});
