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
  // W5-U1 and W5-U2 use the other two (see the end of this file).
  const week5 = ['deduction-with-reason', 'reported-statement'];
  assert.deepEqual([...new Set(authored.map((item) => item.targetCheck)), ...week5].sort(), [...GRAMMAR_USE_IT_TARGET_CHECKS].sort());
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

// ------------------------------------------------------------------ Week 5
// The AI judges every answer too, so a check that is not sure accepts the answer.

// Correct answers to W5-U1. The first six are the teacher's.
const GUESSES = `
A new family might move in today because there is a van outside. They look happy.
They might leave soon because they sold the flat. I saw a sign.
They must all be moving. There are boxes everywhere.
It might actually be a delivery. The van is white.
She may work at night. Her lights are always on.
They could sell the flat because it is empty. I saw a sign.
Someone must be moving house because there are boxes on the stairs. They might be new neighbours.
They might be new neighbours. There are a lot of boxes on the stairs.
Someone must be moving in. I can see a van outside.
My neighbours could be moving out because there is a van outside. They may be going to another city.
It can't be a delivery because there are too many boxes. Someone must be moving house.
It cannot be the postman because the van is too big. It might be a new family.
There must be a new neighbour, because I can see boxes and furniture. The van is very big.
A family might be moving in, since there are big boxes on the stairs. I haven't met them yet.
The boxes must belong to the new family. They were not here yesterday.
They must have a lot of furniture because the van is huge. They might need help.
Somebody might be leaving the building. There are boxes everywhere, so it must be a big flat.
The people upstairs must be moving because their door is open. They can't be on holiday.
My neighbour Marta may be moving to Madrid, because she found a job there. She must be very happy.
A new family might move in today because there is a van outside. The boxes are very big.
Someone might live in the empty flat now. There are boxes on the stairs.
I think that someone must be moving because the stairs are full of boxes. It can't be easy.
They must be painting the flat because I can smell paint. The boxes might have paint in them.
The new neighbours must be arriving today. The reason is that there is a van in front of the door.
My neighbours might be selling their old furniture as they want new things. They must be tired.
The van must be from a removal company because it's very big. My neighbours could want a bigger flat.
Someone must be moving house due to the boxes on the stairs
The van is big and might be for a family. I saw it today.
It couldn't be a delivery because it is Sunday.
We might get new neighbours. I saw a van.
I could be wrong, but someone is moving because there are boxes.
They can't both be moving. There is only one van.
Someone must definitely be moving because there are boxes.
They might not know about the lift. The boxes are on the stairs.
Núria must be moving. I can see her boxes.
They might bring more boxes. The van is still here.
`;

// No guess with a reason. The first five are the teacher's.
const NOT_GUESSES = `
You must move the van because it blocks the door. I am angry.
Everyone must leave because there is a fire. Go now.
They must to be new neighbours. There are boxes.
My neighbour can't sleep because of the noise. He is tired.
I could hear music because the walls are thin. It was loud.
You must move the van. You must take the boxes upstairs.
There is a van outside. There are big boxes on the stairs.
Someone must be moving house.
They must to be new neighbours because there are boxes.
They might moving because there are boxes. I saw them.
They might to move because there are boxes. I saw them.
In May people move house. There are boxes.
I think must be a new family. There are boxes.
He couldn't sleep because of the noise. He was tired.
`;

// Correct answers to W5-U2. The first six are the teacher's.
const REPORTED = `
My friend Pau said Marta was moving to London. He was sad.
My uncle told me Real Madrid had won. He was happy.
She told her best friend that she was ill. He was sad.
My friend told me yesterday that he was moving. I was sad.
My mum said everything was fine. I was happy.
My boss told me the news was good. I was happy.
My friend told me that she wanted a dog. She said that her flat was too small.
My friend told me she wants a dog. She said her flat is too small.
My sister said she is tired. She told me that she works too much.
My brother told me that he had lost his keys. He said he was very angry.
My mum said that she'd call me on Friday. She told me she couldn't come on Sunday.
My dad told my brother that the car was broken. He said that it would be expensive.
My cousin Laura told me that she's going to have a baby. She said she was very happy.
My grandmother said that prices were too high. She told us that everything was cheaper before.
My best friend said Barcelona was too hot. He told me that he wanted to go to the mountains.
This week my aunt told me that my cousin has a new job. She said that he starts on Monday.
My friend told me about his holiday. He said that the hotel was dirty.
My husband said that he doesn't like his new boss. He told me that he might change jobs.
My daughter told her teacher that she was ill. The teacher said that she could go home.
My mother told me that she didn't sleep well. She said the neighbours were noisy.
My friend Pau said Marta was moving to London. I was very surprised.
My uncle told me Real Madrid had won. He was very happy.
My sister said yesterday that she was going to buy a flat. She told me that it had two bedrooms.
My wife said that nobody liked her cake. She told me that she wouldn't make it again.
My boyfriend told me his boss was ill. He said that he had to work more.
My friend told me that she'd never been to Paris. She said she would go next year.
My friend said nobody came.
My friend said both of them were ill.
My friend told me and my sister that she was ill.
My friend told my little brother that he was funny.
My friend said to me that she was ill.
My friend said last night that she was ill.
My friend said, "I am tired."
My friend told me what happened.
My friend told my mum she works too much.
My friend told her best friend she was ill.
My friend said Marta works a lot.
My friend told me her name was Ana.
My friend told me people hate that film.
My friend told me the neighbours make a lot of noise.
My brother told me his car broke down.
My friend told Marta her dog was lost.
My friend said on the phone that she was ill.
My dad said if it rains he won't come.
My mum told us dinner was ready.
I was told that it was fake.
My cousin said Núria's ill.
My cousin told me that Núria was ill.
My friend said that story was funny.
She said she'd call.
My friend told me my story was good.
My friend told me two days ago that she was ill.
My brother said this week that he needs a car.
My friend told us everyone was tired.
My friend said the bus leaves at six.
My friend told me a man lives in her garden.
My friend told me that in winter it is cold there.
My friend said the shop and the bar were closed.
My friend said it rains a lot in Bilbao.
My friend said hello and that she was ill.
My friend said Ana left.
My friend told Ana the shop was closed.
My friend told Ana that the shop was closed.
My sister said going to the gym was boring.
My friend told me he's ill.
`;

// No reported statement. The first nine are the teacher's.
const NOT_REPORTED = `
My friend told me a story. It was funny.
My friend told me the truth. I was happy.
My brother told me a joke about a dog. I laughed.
My friend told yesterday that she was ill. I was sad.
My friend said me that she was ill. I was sad.
My friend told that she was ill. I was sad.
My friend said hello to me. I was happy.
My friend said Happy birthday to me. I was happy.
My friend told me to call her. I called her.
My friend said me that she was tired. She is always tired.
My friend told that she was tired. She works a lot.
My friend is tired. She wants a holiday.
My friend told me about his job. He was tired.
My friend told me not to worry. I was happy.
My friend told me a very funny story. It was long.
My friend told me a story because I was sad.
My friend told me a story that was funny.
My friend told a story. It was funny.
My friend told his brother to call her because she was ill.
My friend said thank you to me. I was happy.
My friend said it to me. I was happy.
My friend told me her name. It was Ana.
My friend told me a secret about Marta. I was happy.
My friend told me everything. I was sad.
My friend told me how to cook rice. It was good.
My friend told me the price. It was high.
My friend said nothing. I was sad.
She told to me that she was ill.
My friend said yes. I was happy.
My friend told me off because I was late.
My friend said no to me. I was sad.
`;

for (const [id, targetCheck, right, wrong] of [
  ['W5-U1', 'deduction-with-reason', GUESSES, NOT_GUESSES],
  ['W5-U2', 'reported-statement', REPORTED, NOT_REPORTED],
]) {
  const met = (answer) => checkGrammarUseItTarget({ targetCheck, answer }).met;
  const lines = (text) => text.trim().split('\n');

  test(`${id}: a correct answer is never off target`, () => {
    const { items } = JSON.parse(readFileSync('supabase-b1-b2/content/curriculum/grammar-use-it-support-weeks-05-08.json', 'utf8')).weeks[0];
    const item = items.find((entry) => entry.id === id);
    assert.equal(item.targetCheck, targetCheck);
    assert.deepEqual([...lines(right), ...item.examples].filter((answer) => !met(answer)), []);
  });

  test(`${id}: an answer that clearly misses the grammar is off target`, () => {
    assert.deepEqual(lines(wrong).filter(met), []);
  });
}

test('W5-U1: might, may and could go with any verb; must and can\'t only with the verbs of a guess', () => {
  const met = (words) => checkGrammarUseItTarget({ targetCheck: 'deduction-with-reason', answer: `${words} here because there is a van outside.` }).met;
  for (const verb of ['move', 'go', 'leave', 'work', 'bring', 'sell', 'stay']) {
    for (const start of ['They might', 'She may', 'He could', 'They might not', 'They could not']) assert.equal(met(`${start} ${verb}`), true, `${start} ${verb}`);
    for (const start of ['They must', "He can't", 'I could', 'We could']) assert.equal(met(`${start} ${verb}`), false, `${start} ${verb}`);
  }
  for (const verb of ['be', 'need', 'know', 'have', 'want', 'think', 'like', 'live', 'belong', 'come']) {
    for (const start of ['They must', "He can't", 'They must all', 'They must really', 'They must probably']) assert.equal(met(`${start} ${verb}`), true, `${start} ${verb}`);
  }
});
