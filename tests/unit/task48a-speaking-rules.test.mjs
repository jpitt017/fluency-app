// Task 48a: nine spoken errors that the rules used to miss. Every pair is
// checked in weeks 1–32, as written and without the punctuation a transcript
// may lack; the correct sentence beside each error must stay as it is.
import test from 'node:test';
import assert from 'node:assert/strict';
import { learnerErrorRepairs, LEARNER_ERROR_RULES } from '../../lib/curriculum/learner-error-repairs.mjs';
import { checkedSpeakingCorrections } from '../../lib/b1b2/speaking-quality.mjs';
import { applyAllCorrections } from '../../lib/b1b2/speaking-corrections.mjs';
import { verifySelectedEdits } from '../../lib/b1b2/edit-verifier.mjs';
import { finalFixExplanation } from '../../lib/b1b2/feedback-display.mjs';
import { collectWritingEdits } from '../../lib/b1b2/writing-edits.mjs';
import { weekGrammarStructures } from '../../lib/curriculum/week-grammar.mjs';
import { planLinesForWeek } from '../../lib/curriculum/phrase-error-finders.mjs';
import { ALL_CORRECT_ENGLISH } from '../fixtures/correct-english.mjs';

const WEEKS = Array.from({ length: 32 }, (_, index) => index + 1);
const bare = (sentence) => sentence.replace(/[,.?!]/g, '').replace(/\s+/g, ' ').trim();
const variants = (sentence) => [...new Set([sentence, sentence.replace(/,/g, ''), bare(sentence)])];
const corrections = (text, week) => checkedSpeakingCorrections(text, [], { weekNumber: week });
const better = (text, week) => applyAllCorrections(text, corrections(text, week)).text;
const ruleEdits = (text, week) => learnerErrorRepairs(text, { weekNumber: week, structures: weekGrammarStructures(week), planLines: planLinesForWeek(week) })
  .map((item) => `${item.original} → ${item.corrected_sentence} (${item.rule_id})`);

/** `pairs` is [what was said, the better version]; `stay` is correct English. */
const RULES = {
  'adverb-before-verb': {
    pairs: [
      ['I go always to the market.', 'I always go to the market.'],
      ['I eat never meat.', 'I never eat meat.'],
      // My own five.
      ['She goes never to the gym.', 'She never goes to the gym.'],
      ['They drink always coffee in the morning.', 'They always drink coffee in the morning.'],
      ['He arrives always late.', 'He always arrives late.'],
      ['I have always breakfast at eight.', 'I always have breakfast at eight.'],
      ['We eat usually at home.', 'We usually eat at home.'],
    ],
    stay: ['I am usually tired.', 'I have always lived here.', "I'll love you always.",
      'I try always to be on time.', 'The food I eat always comes from the market.', 'The people I know never complain.', 'When I travel, usually my mum calls me.', 'He left, never to return.'],
  },
  'weekday-without-the': {
    pairs: [
      ['I need it before the Monday.', 'I need it before Monday.'],
      ['Please call me before the Friday.', 'Please call me before Friday.'],
      ['I have to pay it by the Tuesday.', 'I have to pay it by Tuesday.'],
      ['We are here until the Sunday.', 'We are here until Sunday.'],
      ['I must finish before the Thursday because I am going away.', 'I must finish before Thursday because I am going away.'],
      ['The shop is closed until the Wednesday, so we can wait.', 'The shop is closed until Wednesday, so we can wait.'],
    ],
    stay: ['We met on the Monday after.', 'It was the Monday before Christmas.', 'I hate the Mondays I work.',
      'I saw him before the Monday meeting.', 'We left before the Friday when he arrived.', 'I need it before Monday.', 'It was the Friday, and we left before the Sunday.', 'The shop is closed until the Wednesday after Easter.'],
  },
  'uncountable-with-a': {
    pairs: [
      ['She gave me an advice.', 'She gave me some advice.'],
      ['I have a homework.', 'I have some homework.'],
      ['I need an information.', 'I need some information.'],
      ['I like to cook a food.', 'I like to cook food.'],
      ['He gave me a very good advice.', 'He gave me some very good advice.'],
      ['We need a new furniture for the flat.', 'We need some new furniture for the flat.'],
      ["I don't have an information about it.", "I don't have any information about it."],
      ['I have a luggage with me.', 'I have some luggage with me.'],
      ['A good advice is important.', 'Good advice is important.'],
      ['My mum makes a food for the family.', 'My mum makes food for the family.'],
    ],
    stay: ['It was a piece of advice.', 'It was a homework task.', 'There is an information desk.', 'It is a food I love.',
      'There is an advice service in town.', 'I go to a homework and study club.', 'I want to buy a food processor.', 'We opened an equipment shop.', 'We went to a food and drink festival.'],
  },
  'if-would-have': {
    pairs: [
      ['If I would have known, I would have called you.', 'If I had known, I would have called you.'],
      ['If I would have known.', 'If I had known.'],
      ['If we would have left earlier, we would have caught the train.', 'If we had left earlier, we would have caught the train.'],
      ['I would have come if you would have told me.', 'I would have come if you had told me.'],
      ['If she would have studied, she would have passed.', 'If she had studied, she would have passed.'],
      ["If I wouldn't have gone, I would not have met her.", "If I hadn't gone, I would not have met her."],
      ['If they would have asked, we could have helped.', 'If they had asked, we could have helped.'],
    ],
    stay: ['I would have known if you had told me.',
      "I don't know if I would have gone.", 'I wonder if she would have liked it.', 'I am not sure if we would have won.', 'He asked if I would have done the same.', 'If I had known, I would have called you.'],
  },
  'more-short-adjective': {
    pairs: [
      ['It is more easy.', 'It is easier.'],
      ['The streets are more safe.', 'The streets are safer.'],
      ['The bus is more cheap.', 'The bus is cheaper.'],
      ['The train is more quick.', 'The train is quicker.'],
      ['The train is more quick than the bus.', 'The train is quicker than the bus.'],
      ['This is a more easy way.', 'This is an easier way.'],
      ['Life is more slow in my village.', 'Life is slower in my village.'],
      ['I feel more strong now.', 'I feel stronger now.'],
      ['Going by bike is more fast.', 'Going by bike is faster.'],
      ['I go by train because it is more cheap and more safe.', 'I go by train because it is cheaper and safer.'],
    ],
    stay: ['You can find it more easily.', 'We need more safe places.', 'It is more expensive.',
      'We need more cheap and healthy food.', 'There are more old people here.', 'I want more nice clothes.', 'We need more fast trains.', 'She has more close friends.', 'I need more cold water.'],
  },
  'singular-after-number': {
    pairs: [
      ['I have two suitcase.', 'I have two suitcases.'],
      ['I want to try new thing.', 'I want to try new things.'],
      ['I bought three ticket for the concert.', 'I bought three tickets for the concert.'],
      ['I stayed there five day.', 'I stayed there five days.'],
      ['I speak three language.', 'I speak three languages.'],
      ['We visited different place in the summer.', 'We visited different places in the summer.'],
      ['I like to learn new thing every day.', 'I like to learn new things every day.'],
    ],
    stay: ['I live in a two-bedroom flat.', 'It was a two hour walk.', 'It is a new thing.',
      'It was a three day trip.', 'I bought two train tickets.', 'There are two car parks.', 'I like to try new food.', 'We booked three hotel rooms.', 'My lesson is at two and I am late.'],
  },
  'indirect-question-order': {
    pairs: [
      ['I can tell you where is the supermarket.', 'I can tell you where the supermarket is.'],
      ["I don't know when is the class.", "I don't know when the class is."],
      ['Do you know what time is it?', 'Do you know what time it is?'],
      ['Can you tell me how much is the ticket?', 'Can you tell me how much the ticket is?'],
      ["I don't remember where are my keys.", "I don't remember where my keys are."],
      ['Could you tell me when does the train leave?', 'Could you tell me when the train leaves?'],
      ['I asked him where was the station.', 'I asked him where the station was.'],
      ['Do you know when is the shop open?', 'Do you know when the shop is open?'],
      ['I am not sure how far is the beach.', 'I am not sure how far the beach is.'],
    ],
    stay: ['Where is the supermarket?', 'Can you tell me who is coming?',
      'I know where the bank is.', 'Tell me when you are ready.', 'Do you know who is the teacher?', 'I remember when I was young.', 'Can you show me where is best?', 'How much is the ticket?'],
  },
  'purpose-to-verb': {
    pairs: [
      ['I go to the club for meet people.', 'I go to the club to meet people.'],
      ['I went to London for learn English.', 'I went to London to learn English.'],
      ['We use the app for buy tickets.', 'We use the app to buy tickets.'],
      ['I went to the centre for see my friends.', 'I went to the centre to see my friends.'],
      ['I called her for ask a question.', 'I called her to ask a question.'],
      ['We stopped for eat something.', 'We stopped to eat something.'],
    ],
    stay: ['It is a place for meeting people.', 'It is for me.', 'I need it for work.',
      'We went out for drinks.', 'I went for a walk.', 'This app is good for learning.', 'Thanks for help with my homework.', 'It is a bar for live music.', 'I asked for help.'],
  },
  'verb-subject-ing': {
    pairs: [
      ['I think join a club is a good idea.', 'I think joining a club is a good idea.'],
      ['I think eat healthy food is important.', 'I think eating healthy food is important.'],
      ['I believe learn a language is useful.', 'I believe learning a language is useful.'],
      ['I think meet new people is fun.', 'I think meeting new people is fun.'],
      ['I think live in a big city is stressful.', 'I think living in a big city is stressful.'],
      ['I think travel to other countries is a good idea.', 'I think travelling to other countries is a good idea.'],
    ],
    stay: ['I think clubs are a good idea.',
      'I think joining a club is a good idea.', 'I think travel is fun.', 'I think help with money is important.', 'I think work in the city is stressful.', 'I think you should join a club.', 'I think travelling to other countries is a good idea.'],
  },
};

for (const [id, { pairs, stay }] of Object.entries(RULES)) {
  test(`48a · ${id}: the errors are corrected in every week, with or without punctuation`, () => {
    for (const [said, fixed] of pairs) {
      for (const [text, wanted] of [[said, fixed], [bare(said), bare(fixed)]]) {
        for (const week of WEEKS) assert.equal(better(text, week), wanted, `week ${week}`);
      }
    }
  });
  test(`48a · ${id}: correct English stays in every week, with or without punctuation`, () => {
    for (const sentence of [...stay, ...pairs.map(([, fixed]) => fixed)]) {
      for (const text of variants(sentence)) {
        for (const week of WEEKS) {
          assert.deepEqual(ruleEdits(text, week), [], `week ${week}: ${text}`);
          assert.deepEqual(corrections(text, week).map((item) => item.corrected_sentence), [], `week ${week}: ${text}`);
        }
      }
    }
  });
  test(`48a · ${id}: the explanation is a sentence learners can read, and writing is untouched`, () => {
    const rule = LEARNER_ERROR_RULES.find((item) => item.id === id);
    assert.equal(rule.channel, 'speaking');
    for (const [said] of pairs) {
      for (const hit of rule.find(said, { channel: 'speaking' })) {
        assert.equal(finalFixExplanation(hit.explanation, said.slice(hit.start, hit.end), hit.replacement), hit.explanation);
      }
      assert.ok(collectWritingEdits(said, [], { weekNumber: 1 }).accepted.every((edit) => edit.ruleId !== id));
    }
  });
}

test('48a · the correct sentences (Task 44b, Task 50) get no rule edit, in speaking or in writing', () => {
  assert.ok(ALL_CORRECT_ENGLISH.length >= 147);
  for (const sentence of ALL_CORRECT_ENGLISH) {
    for (const week of WEEKS) {
      assert.deepEqual(ruleEdits(sentence, week), [], `week ${week}: ${sentence}`);
      assert.deepEqual(corrections(sentence, week).map((item) => item.corrected_sentence), [], `week ${week}: ${sentence}`);
    }
    for (const week of [1, 3, 8, 16, 24, 32]) assert.deepEqual(collectWritingEdits(sentence, [], { weekNumber: week }).accepted.map((edit) => edit.corrected_sentence), [], sentence);
  }
});

/** A verifier that says the learner's own words are already correct. */
const alreadyCorrect = async (params) => {
  const { edits } = JSON.parse(params.messages[1].content.split('\n').slice(1).join('\n'));
  return { choices: [{ message: { content: JSON.stringify({ edits: edits.map(({ id }) => ({ id, original_correct: 'yes', corrected_correct: 'yes', same_meaning: 'yes' })) }) } }] };
};
const keptAgainstVerifier = async (text) => (await verifySelectedEdits(alreadyCorrect, text, corrections(text, 5))).accepted.length;

test('48a · an edit the text cannot prove can be stopped by the verifier; a proven one cannot', async () => {
  for (const text of ['I need it before the Monday.', 'I like to cook a food.', 'We eat usually at home.', 'If I would have known.', 'We visited different place in the summer.']) {
    assert.deepEqual(corrections(text, 5).map((item) => Boolean(item.contextual)), [true], text);
    assert.equal(await keptAgainstVerifier(text), 0, text);
  }
  for (const text of ['I eat never meat.', 'She gave me an advice.', 'It is more easy.', 'I go to the club for meet people.']) {
    assert.deepEqual(corrections(text, 5).map((item) => Boolean(item.contextual)), [false], text);
    assert.equal(await keptAgainstVerifier(text), 1, text);
  }
});

test('48a · an activity with a plural noun is still a singular subject', () => {
  for (const text of ['I think travelling to other countries is a good idea.', 'Travelling to big cities is expensive.']) {
    for (const week of WEEKS) assert.deepEqual(ruleEdits(text, week), [], text);
  }
  assert.equal(better('My friends likes football.', 1), 'My friends like football.');
  assert.equal(better('People living in big cities has less space.', 1), 'People living in big cities have less space.');
});
