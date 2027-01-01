import test from 'node:test';
import assert from 'node:assert/strict';
import { grammarSentences } from '../../lib/curriculum/content/grammar-sentences.mjs';
import { missingTargetMessage } from '../../lib/curriculum/grammar-use-it-guidance.mjs';

const items = grammarSentences.weeks.flatMap((week) => week.items);
const message = (id, answer) => {
  const { targetCheck, starters } = items.find((item) => item.id === id);
  return missingTargetMessage({ targetCheck, starters, answer });
};

test('a missing form is shown with the learner\'s own topic', () => {
  for (const [id, answer, start] of [
    ['W1-U2', 'I start my new job in May. I like it.', 'Since I started my new job, I have…'],
    ['W1-U2', 'I moved to Cardiff last year. It rains.', 'Since I moved to Cardiff, I have…'],
    ['W1-U2', 'I began university and I am tired. I study.', 'Since I began university, I have…'],
    ['W2-U2', 'If I have more free time, I will paint. I like art.', 'If I had more free time, I would…'],
  ]) assert.ok(message(id, answer).endsWith(`For example: “${start}”`), message(id, answer));
});

test('with no clear topic the pattern of the missing part is shown', () => {
  for (const [id, answer, start] of [
    ['W1-U2', 'I like tea. It is hot.', 'Since I started …, I have … .'],
    ['W2-U1', "I'm going to buy a bike. I like bikes.", "I'm meeting … on … ."],
    ['W2-U1', "I'm seeing Omar on Friday. I like him.", "Next month, I'm going to … ."],
    ['W3-U1', "You have to clean. You don't have to cook. I cook.", "You mustn't … ."],
    ['W4-U1', 'The bridge was built in 1900. I like it.', 'Today, it is used for … .'],
    ['W4-U2', 'My town is smaller than York. I like it.', 'It is the … place I know.'],
  ]) assert.ok(message(id, answer).endsWith(`For example: “${start}”`), message(id, answer));
});

test('every task has a start to show, and never a whole answer', () => {
  for (const item of items) {
    const text = missingTargetMessage({ targetCheck: item.targetCheck, starters: item.starters, answer: 'Yes. No.' });
    assert.match(text, /For example: “.*….*”$/, item.id);
    assert.doesNotMatch(text, /_/);
  }
});

test('nothing is added when the form is there or the task has no fixed check', () => {
  assert.equal(message('W1-U2', 'Since I moved here, I have made friends. I am happy.'), '');
  assert.equal(missingTargetMessage({ targetCheck: undefined, answer: 'Hello.', starters: ['I ______ .'] }), '');
});
