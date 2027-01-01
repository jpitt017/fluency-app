// More mistakes that a Week 1 talk showed (items 6–13), in weeks 1–32, in
// speaking and in writing. All sentences are invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import { atomicGrammarRepairs } from '../../lib/curriculum/atomic-grammar-repairs.mjs';
import { cleanSpokenVersion } from '../../lib/b1b2/speaking-quality.mjs';
import { displayBetter } from '../../lib/b1b2/spoken-display.mjs';
import { validateSpeakingFeedback } from '../../lib/b1b2/feedback-schema.ts';
import { WEEKS, better, checkRule, fixes, spoken, written } from '../fixtures/missed-fixes.mjs';

checkRule('past-event-when', {
  pairs: [
    ['The trouble started when I have moved house.', 'The trouble started when I moved house.'],
    ['My life changed when we have had a baby.', 'My life changed when we had a baby.'],
    ['I was nervous when I have met her parents.', 'I was nervous when I met her parents.'],
    ['I felt sad when she has gone home.', 'I felt sad when she went home.'],
    ['It all began when they have opened a café.', 'It all began when they opened a café.'],
    ["My back pain started when I've been ill.", 'My back pain started when I was ill.'],
  ],
  stay: ['Call me when I have finished.', 'I feel better when I have slept well.', 'I will rest when I have finished my exams.', 'The trouble started when I moved house.', 'He said I can go when I have finished.',
    'My plan was to stop when I have saved enough.', 'The film I started ends when he has gone.', 'It is easier when you have practised.', 'I was happy when I had finished.', 'I started a list of things to do when I have finished.'],
});

checkRule('uncountable-plural', {
  pairs: [
    ['My aunt gave me many good advices.', 'My aunt gave me a lot of good advice.'],
    ['I need more informations about the trip.', 'I need more information about the trip.'],
    ['We bought new furnitures for the kitchen.', 'We bought new furniture for the kitchen.'],
    ['The teacher gives us too many homeworks.', 'The teacher gives us too much homework.'],
    ['My luggages were very heavy.', 'My luggage was very heavy.'],
    ['I spend too many money on clothes.', 'I spend too much money on clothes.'],
    ["I don't have many money.", "I don't have much money."],
    ['How many money do you need?', 'How much money do you need?'],
  ],
  stay: ['I saw many works of art.', 'I have too many money problems.', 'There are many information desks at the airport.', 'Many furniture shops are closed.', 'I have a lot of homework.', 'She gave me some good advice.',
    'I have many jobs and not much money.', 'We have too many bags.', 'My bags and luggage were heavy.', 'If the luggage were lost, I would cry.', 'There is too much furniture in this room.'],
});

checkRule('help-person-verb', {
  pairs: [
    ['The new bus helped me saving time.', 'The new bus helped me save time.'],
    ['This app helps me improving my English.', 'This app helps me improve my English.'],
    ['The course helped us understanding the rules and finding a job.', 'The course helped us understand the rules and find a job.'],
    ['Music helps me feeling calm.', 'Music helps me feel calm.'],
  ],
  stay: ['It helped me, saving me an hour.', 'It helped me save time.', 'It helps me talking to my friends.', 'They help people finding a home.', 'It helps me knowing you are near.', 'He helped me with saving money.', 'She helped us working all night.'],
});

checkRule('since-then-become', {
  pairs: [
    ['I moved out in May. Since then, I am becoming more independent.', "I moved out in May. Since then, I've become more independent."],
    ['Since then, she is becoming stronger.', 'Since then, she has become stronger.'],
    ['Since then, I am becoming becoming more patient.', "Since then, I've become more patient."],
  ],
  stay: ["Since then, I've become more independent.", 'I am becoming more independent.', 'These days, I am becoming more patient.', "Since then, I've been working at home."],
});

test('since-then-become: the tip is about become, and "I\'ve been becoming" is never a correction', () => {
  const text = 'Since then, I am becoming more patient.';
  for (const week of WEEKS) {
    const model = [['I am becoming', "I've been becoming"]];
    assert.deepEqual(fixes(text, model, week), ["I am becoming → I've become"]);
    assert.ok(written(text, week, model).every((edit) => !/been/.test(edit.corrected_sentence)));
    assert.equal(spoken(text, week, model)[0].explanation, "Since then means from that time until now, so use the present perfect: I've become.");
    assert.deepEqual(spoken('I am becoming more patient.', week, model), []);
  }
});

checkRule('quiet-not-quite', {
  pairs: [
    ['The house felt strange and quite at first.', 'The house felt strange and quiet at first.'],
    ['My village is very quite.', 'My village is very quiet.'],
    ['The beach was empty and quite.', 'The beach was empty and quiet.'],
  ],
  stay: ['It was cold and quite dark.', 'The film was strange and quite long.', 'He is quite good.', 'It was a strange and quite a sad story.', 'It was nice and quite, um, big.', 'The room is quiet.', 'I quite like it.', 'They were strange and quite at home here.'],
});

test('quiet-not-quite: in speaking the better version changes, but it is no fix to practise', () => {
  const text = 'The house felt strange and quite at first.';
  for (const week of WEEKS) {
    assert.equal(better(text, week), 'The house felt strange and quiet at first.');
    assert.deepEqual(fixes(text, [], week), []);
  }
});

test('a word said twice by mistake appears once in the corrected version', () => {
  for (const [said, wanted] of [
    ['I am becoming becoming more patient.', 'I am becoming more patient.'],
    ['I I think the the bus is late.', 'I think the bus is late.'],
    ['We were waiting waiting for a taxi.', 'We were waiting for a taxi.'],
    ['I like tea, tea with milk.', 'I like tea with milk.'],
  ]) assert.equal(cleanSpokenVersion(said), wanted);
  for (const stay of ['He had had a long day.', 'I know that that is true.', 'It was very, very good.', 'It was very very cold.', 'The woman I talked to to get help was kind.', 'The bag I had, had a hole.', 'No, no, it is fine.', 'The help I need need not be expensive.', 'What it is is a problem.']) {
    assert.equal(cleanSpokenVersion(stay), stay);
  }
});

test('a start that breaks off is removed from the corrected version', () => {
  for (const [said, wanted] of [
    ['At night it was loan- feeling lonely in the flat.', 'At night it was feeling lonely in the flat.'],
    ['We ate in a restau- restaurant.', 'We ate in a restaurant.'],
    ['I want- wanted to go.', 'I wanted to go.'],
  ]) assert.equal(cleanSpokenVersion(said), wanted);
  for (const stay of ['I was tired- so I left.', 'I like it- it is nice.', 'We did two- and three-day trips.', 'I love pre- and post-war art.', 'That is what I like- looking at the sea.', 'It is a well-known place.', 'I have a part-time job.']) {
    assert.equal(cleanSpokenVersion(stay), stay);
  }
});

test('the transcript stays as spoken, and each highlighted change is still in the corrected version', () => {
  const said = 'Last year it was loan- feeling lonely and I was becoming becoming sad. I feel relax now.';
  const result = validateSpeakingFeedback({ corrections: [] }, said, { weekNumber: 1 });
  assert.match(result.cleanedTranscript, /loan- feeling lonely/);
  assert.match(result.cleanedTranscript, /becoming becoming/);
  assert.equal(result.wordsToBetter.text, 'Last year it was feeling lonely and I was becoming sad. I feel relaxed now.');
  const shown = displayBetter({ text: 'I am becoming calm.', changes: [{ before: 'I becoming becoming', after: 'I am becoming becoming', reason: '' }] });
  assert.ok(shown.text.includes(shown.changes[0].after));
});

test("the had + past participle tip uses the learner's own verb", () => {
  for (const verb of ['lived', 'travelled', 'cooked']) {
    const [item] = atomicGrammarRepairs(`I never ${verb} alone before`, `I had never ${verb} alone before`, `I never ${verb} alone before.`);
    assert.equal(item.explanation, `Use had plus the past participle (had ${verb}) for an earlier past experience.`);
  }
});
