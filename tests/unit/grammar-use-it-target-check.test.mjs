import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  checkGrammarUseItTarget,
  GRAMMAR_USE_IT_TARGET_CHECKS,
} from '../../lib/curriculum/grammar-use-it-target-check.mjs';

const grammar = JSON.parse(readFileSync('supabase-b1-b2/content/curriculum/grammar-use-it-support-weeks-01-04.json', 'utf8'));
const authored = grammar.weeks.flatMap((week) => week.items);

const correct = {
  'used-to-contrast': 'When I was a child, I used to ride my bike. Now I walk to work.',
  'present-perfect-since': 'Since I started my course, I have met new people. I feel more confident now.',
  'plans-arrangements': "I'm going to learn to cook. I'm meeting my cousin on Saturday.",
  'second-conditional': 'If I had more time, I would learn to bake. I would also travel.',
  'flat-rules': "You have to wash the dishes. You mustn't leave the door open. You don't have to cook for everyone.",
  'subject-and-preposition-questions': 'Who takes the bins out? Who do you usually cook with?',
  'past-present-passive': 'The old market was built in 1900. Fresh bread is sold there every morning.',
  'comparative-superlative': 'My town is quieter than the city. It is the friendliest place I know.',
};

const missing = {
  'used-to-contrast': 'I would like to travel next year. I would love it.',
  'present-perfect-since': 'Since I started my course, I made some good friends. I feel happier now.',
  'plans-arrangements': "I'm going to learn to cook. I'm going to meet my cousin on Saturday.",
  'second-conditional': 'If I have more time, I will learn to bake. I will travel too.',
  'flat-rules': "You have to wash the dishes. You mustn't leave the door open. You can cook for everyone.",
  'subject-and-preposition-questions': 'Who does take the bins out? What time do you get up?',
  'past-present-passive': 'The old market was built in 1900. People sell fresh bread there every morning.',
  'comparative-superlative': 'My town is quieter than the city. I like it very much.',
};

test('the eight authored Weeks 1–4 Use it targets are all covered exactly once', () => {
  // The Week 5 checks wait for the Week 5 items (tests/unit/week5-support.test.mjs).
  const waiting = ['deduction-with-reason', 'reported-statement'];
  assert.deepEqual([...new Set(authored.map((item) => item.targetCheck)), ...waiting].sort(), [...GRAMMAR_USE_IT_TARGET_CHECKS].sort());
  assert.equal(authored.length, 8);
  for (const item of authored) {
    const result = checkGrammarUseItTarget({ targetCheck: item.targetCheck, answer: correct[item.targetCheck] });
    assert.deepEqual(result, { checked: true, met: true, message: result.message }, item.id);
    assert.ok(result.message.length > 0, item.id);
  }
});

test('a missing or malformed authored target cannot be treated as a positive deterministic check', () => {
  for (const targetCheck of [undefined, 'not-authored']) {
    assert.deepEqual(checkGrammarUseItTarget({ targetCheck, answer: 'A. B.' }), {
      checked: false,
      met: true,
      message: '',
    });
  }
  assert.deepEqual(checkGrammarUseItTarget({ targetCheck: 'used-to-contrast', answer: '' }), {
    checked: false,
    met: true,
    message: '',
  });
});

test('observable checks reject the missing authored forms before an AI verdict can override them', () => {
  for (const item of authored) {
    const result = checkGrammarUseItTarget({ targetCheck: item.targetCheck, answer: missing[item.targetCheck] });
    assert.equal(result.checked, true, item.id);
    assert.equal(result.met, false, `${item.id} should reject: ${missing[item.targetCheck]}`);
  }
});

test('past-habit detection does not confuse would like or get used to with used to', () => {
  for (const answer of [
    'I would like to travel next year. I would love to go.',
    'I got used to working from home. I go to the office now.',
    'I used to working from home. Now I go to the office.',
  ]) {
    assert.equal(checkGrammarUseItTarget({ targetCheck: 'used-to-contrast', answer }).met, false, answer);
  }
  for (const answer of [
    'I used to play football. Now I go swimming.',
    'When we were children, we would play outside after school. Now we stay in.',
    'We would often walk home together. These days, we take the bus.',
    "I didn't use to go out. Now I stay home.",
  ]) {
    assert.equal(checkGrammarUseItTarget({ targetCheck: 'used-to-contrast', answer }).met, true, answer);
  }
});

test('be/not used to is not mistaken for the past-habit target', () => {
  for (const answer of [
    'I am not used to cook dinner. Now I order food.',
    "I didn't used to go out. Now I stay home.",
  ]) {
    assert.equal(checkGrammarUseItTarget({ targetCheck: 'used-to-contrast', answer }).met, false, answer);
  }
});

test('going to plans do not count as a present-continuous arrangement', () => {
  assert.equal(checkGrammarUseItTarget({
    targetCheck: 'plans-arrangements',
    answer: "I'm going to study next month. I'm going to meet Ana on Saturday.",
  }).met, false);
  assert.equal(checkGrammarUseItTarget({
    targetCheck: 'plans-arrangements',
    answer: "I'm going to study next month. I'm meeting Ana on Saturday.",
  }).met, true);
});
