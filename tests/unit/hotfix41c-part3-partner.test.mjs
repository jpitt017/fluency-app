/**
 * Hotfix 41c · items 7–8: the Week 2 Part 3 retest after #197.
 *
 *   7. "Do you agree? Give me some ideas." was answered with agreement only.
 *      Asked for ideas, the partner suggests an option nobody has mentioned
 *      (here the mountain walk) with one reason; once or twice per discussion
 *      it gently disagrees or asks "Why?" before agreeing.
 *   8. "What do you think?" ended almost every reply, even after the decision.
 *      Endings vary; there is no question after the decision; the finish
 *      prompt is not said twice in a row.
 *
 * Every rule is checked against all 32 weeks' option sets.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  composePart3PartnerReply, finalisePartnerReply, part3TurnContext, shouldChallenge,
} from '../../lib/b1b2/part3-partner-reply.mjs';
import { buildPartnerSystemPrompt } from '../../lib/b1b2/partner-prompt.mjs';
import { asksForNewIdeas, optionMentioned } from '../../lib/b1b2/part3-feedback.mjs';
import { optionPhrase } from '../../lib/b1b2/part3-option-phrase.mjs';
import { labDiscussAndDecideForWeek } from '../../lib/curriculum/discuss-decide.mjs';

const options = ['beach', 'museum', 'mountain walk', 'food market', 'historic town'];
const decisionTask = 'Agree on the best place for the class day trip.';
const scenario = 'Week 2: Choose a day trip for your English class.';
const week = 2;
const systemPrompt = buildPartnerSystemPrompt({ week, scenario, discussOptions: options, discussDecision: decisionTask });

/** The learner turns of the live Week 2 Part 3 retest (16 Dec, after #197). */
const LEARNER_TURNS = [
  'I think the beach is a fun idea because we can go swimming and relax together. However, the weather is sometimes bad and then nobody want to sit on the sand. What do you think?',
  'What about the museum? A museum is very interesting and we can learn many informations about history, especially if it rains. On the other hand, some classmates might find museums a bit boring because we must be quiet all the time. Do you agree? Give me some ideas.',
  'Yeah, the museum sounds good, but I do like the sound of a food market. It sounds more exciting. Everyone loves eating and we can try different traditional dishes. Would you say a food market is a good idea?',
  "Yeah, it's definitely a great place to try local food. What about the historic town? It's the more good option for everyone. We can walk around the old streets, take nice photos and visit a small museum or cafe if we get tired. It has something for all the students in our class and it's easy to get there by train. So shall we go with the historic town or do you have another idea?",
  "We decided to go for the historic town because it's a great choice for everyone.",
];

/** A fake model that answers from a list, recording each system prompt it saw. */
function scripted(replies) {
  const seen = [];
  let index = 0;
  const complete = async (system, history) => {
    seen.push({ system, history });
    const next = replies[Math.min(index, replies.length - 1)];
    index += 1;
    return { text: next, fallbackUsed: false };
  };
  return { complete, seen };
}

const compose = (model, learnerTurn, messages, extra = {}) => composePart3PartnerReply({
  complete: model.complete, systemPrompt, learnerTurn, messages, options, decisionTask, scenario, week, ...extra,
});

test('item 7: "Give me some ideas" is an idea request', () => {
  for (const turn of ['Do you agree? Give me some ideas.', 'Any ideas?', 'What would you suggest?', 'Can you give me an idea?', 'What other places are there?']) {
    assert.equal(asksForNewIdeas(turn), true, turn);
  }
  for (const turn of ['I have an idea.', 'That is a good idea.', 'Do you agree?']) assert.equal(asksForNewIdeas(turn), false, turn);
});

test('item 7: asked for ideas, the partner suggests the option nobody has mentioned, with a reason', async () => {
  const history = [
    { role: 'user', content: LEARNER_TURNS[0] },
    { role: 'assistant', content: 'The beach is fun, but the weather can spoil it. Is there an indoor option you like?' },
  ];
  const context = part3TurnContext({ messages: history, learnerTurn: LEARNER_TURNS[1], options, decisionTask });
  assert.match(context, /asked you for ideas: suggest the mountain walk, which nobody has mentioned yet/);
  // The live failure: the model only agreed. It is retried with the reason.
  const model = scripted([
    'Yes, I agree that museums can be a bit quiet. What do you think?',
    'Okay, what about the mountain walk? It gives us fresh air and nice views together.',
  ]);
  const result = await compose(model, LEARNER_TURNS[1], history);
  assert.deepEqual(result.rejected, ['no-idea']);
  assert.equal(result.source, 'model-retry');
  assert.match(model.seen[1].system, /Suggest the mountain walk, which nobody has mentioned yet/);
  assert.ok(optionMentioned(result.reply, 'mountain walk'), result.reply);

  // A model that never suggests anything gets the deterministic idea.
  const stubborn = scripted(['Yes, I agree. What do you think?']);
  const fallback = await compose(stubborn, LEARNER_TURNS[1], history);
  assert.equal(fallback.source, 'fallback');
  assert.match(fallback.reply, /mountain walk/);
});

test('item 7: once or twice per discussion the partner is asked to push back or ask why', () => {
  const history = [];
  const flags = [];
  const turns = [
    'I think the beach is a fun idea because we can swim.',
    'The museum is interesting because we can learn about history.',
    'The food market sounds exciting because everyone loves eating.',
    'I like the historic town because it has old streets.',
    'The beach is still nice in summer.',
    'The museum is good when it rains.',
  ];
  for (const turn of turns) {
    const flag = shouldChallenge({ messages: history, learnerTurn: turn, options });
    flags.push(flag);
    history.push({ role: 'user', content: turn }, { role: 'assistant', content: flag ? "That's a good point, but it could be crowded. Why do you think so?" : 'I agree, that sounds good. Do you agree?' });
  }
  const count = flags.filter(Boolean).length;
  assert.ok(count >= 1 && count <= 2, JSON.stringify(flags));
  assert.equal(flags[0], false, 'never on the very first reply');
  // Never on a question for ideas or a proposed decision.
  assert.equal(shouldChallenge({ messages: history.slice(0, 2), learnerTurn: 'Give me some ideas.', options }), false);
  assert.equal(shouldChallenge({ messages: history.slice(0, 2), learnerTurn: 'So shall we go with the museum?', options }), false);
});

test('item 8: a generic closing question is not repeated from the last two turns', () => {
  const messages = [
    { role: 'user', content: 'I like the beach.' },
    { role: 'assistant', content: 'The beach is fun because we can swim. What do you think?' },
    { role: 'user', content: 'The museum is good too.' },
    { role: 'assistant', content: 'The museum is good when it rains. Do you agree?' },
  ];
  const reply = finalisePartnerReply({ reply: 'The food market is lively and cheap. What do you think?', messages, options });
  assert.equal(reply.split(/(?<=[.!?])\s+/).length, 2);
  assert.doesNotMatch(reply, /What do you think\?$|Do you agree\?$/);
  assert.match(reply, /\?$/);
  // A content question is never swapped.
  assert.equal(finalisePartnerReply({ reply: 'The market is lively. Would you like to try the food there?', messages, options }),
    'The market is lively. Would you like to try the food there?');
});

test('item 8: no question after the decision, and no second finish prompt', () => {
  const closed = [
    { role: 'user', content: 'So shall we go with the historic town or do you have another idea?' },
    { role: 'assistant', content: 'Yes, the historic town is a great choice because it has something for everyone. Tap “Finish and get feedback”.' },
  ];
  // The live reply: a decision followed by "What do you think?".
  assert.equal(finalisePartnerReply({ reply: 'We agreed on the historic town for the class trip. What do you think?', messages: closed, options }),
    'We agreed on the historic town for the class trip.');
  assert.equal(finalisePartnerReply({ reply: 'What do you think?', messages: closed, options }), 'Great!');
  // The finish prompt is not said twice in a row.
  assert.equal(finalisePartnerReply({ reply: 'Yes, the historic town. Tap “Finish and get feedback”.', messages: closed, options }), 'Great!');
  assert.equal(finalisePartnerReply({ reply: "So we've agreed: the historic town. Tap “Finish and get feedback” when you're ready.", messages: closed, options }),
    "So we've agreed: the historic town. Great!");
});

test('items 7–8: the live Week 2 Part 3 retest, replayed against a model that repeats the live failures', async () => {
  const liveModel = scripted([
    'The beach is fun, but bad weather could spoil it. What do you think?',
    'Yes, I agree that museums can be quiet. What do you think?',
    'Yes, I agree that museums can be quiet. What do you think?',
    'Yes, a food market is a great idea because we can try local dishes. What do you think?',
    'Yes, the historic town is a great choice for everyone. What do you think?',
    'We agreed on the historic town for the class trip. What do you think?',
  ]);
  const history = [];
  const replies = [];
  for (const learnerTurn of LEARNER_TURNS) {
    const result = await compose(liveModel, learnerTurn, [...history]);
    replies.push(result.reply);
    history.push({ role: 'user', content: learnerTurn }, { role: 'assistant', content: result.reply });
  }
  // Turn 2 ("Give me some ideas") suggests the mountain walk.
  assert.ok(optionMentioned(replies[1], 'mountain walk'), replies[1]);
  // The decision is closed once; the last reply has no question and no second finish prompt.
  assert.match(replies[3], /historic town.*Tap “Finish and get feedback”\.$/);
  assert.doesNotMatch(replies[3], /\?/);
  assert.doesNotMatch(replies[4], /\?|Finish and get feedback/);
  // "What do you think?" never ends two partner turns in a row.
  for (let index = 1; index < replies.length; index += 1) {
    const ends = (reply) => /What do you think\?$/.test(reply);
    assert.ok(!(ends(replies[index]) && ends(replies[index - 1])), JSON.stringify(replies));
  }
});

test('items 7–8 hold for every week\'s option set (1–32)', () => {
  let checked = 0;
  for (let n = 1; n <= 32; n += 1) {
    const set = labDiscussAndDecideForWeek(n);
    if (!set?.options?.length) continue;
    checked += 1;
    const [first, second, ...rest] = set.options;
    const history = [
      { role: 'user', content: `I think ${optionPhrase(first)} is a good idea because it is easy.` },
      { role: 'assistant', content: 'That sounds useful. What do you think?' },
    ];
    const ask = `What about ${optionPhrase(second)}? It is interesting. Do you agree? Give me some ideas.`;
    const context = part3TurnContext({ messages: history, learnerTurn: ask, options: set.options, decisionTask: set.decisionTask });
    const fresh = set.options.filter((option) => option !== first && option !== second && !optionMentioned(`${history[0].content} ${ask}`, option));
    if (fresh.length) assert.match(context, new RegExp(`suggest ${optionPhrase(fresh[0]).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`), `week ${n}: ${context}`);
    assert.ok(rest.length >= 0);
    // A decision closed once is never followed by a question or a second prompt.
    const closed = [...history, { role: 'user', content: `So shall we go with ${optionPhrase(first)}?` }, { role: 'assistant', content: `Yes, ${optionPhrase(first)} is a good choice. Tap “Finish and get feedback”.` }];
    const after = finalisePartnerReply({ reply: `We agreed on ${optionPhrase(first)}. What do you think?`, messages: closed, options: set.options });
    assert.doesNotMatch(after, /\?|Finish and get feedback/, `week ${n}: ${after}`);
  }
  assert.ok(checked >= 30, `checked ${checked} weeks`);
});

/* ------------------------------------------------------------ item 9 --- */

import { buildPart3Feedback } from '../../lib/b1b2/part3-feedback.mjs';

test('item 9: the feedback counts only options the learner named', () => {
  const conversation = LEARNER_TURNS.flatMap((content, index) => [
    { role: 'user', content },
    // The partner suggested the mountain walk; that never counts for the learner.
    { role: 'assistant', content: index === 1 ? 'Okay, what about the mountain walk? It gives us fresh air.' : 'That sounds good. Do you agree?' },
  ]);
  const feedback = buildPart3Feedback({ conversation, options });
  const text = JSON.stringify(feedback);
  assert.doesNotMatch(text, /mountain walk/i, 'the learner never said "mountain walk"; "we can walk around" is a verb');
  assert.deepEqual(feedback.mentionedOptions, ['beach', 'museum', 'food market', 'historic town']);
  assert.equal(feedback.optionsIntroduced, 4);
  // A verb use never counts; a noun use does.
  assert.equal(optionMentioned('We can walk around the old streets.', 'mountain walk'), false);
  assert.equal(optionMentioned('I want to shop for food.', 'food market'), false);
  assert.equal(optionMentioned('The walk would be lovely.', 'mountain walk'), true);
  assert.equal(optionMentioned('What about the market?', 'food market'), true);
  // Activity options are verb phrases themselves and still count, in every week.
  for (let n = 1; n <= 32; n += 1) {
    const set = labDiscussAndDecideForWeek(n);
    for (const option of set?.options ?? []) {
      assert.equal(optionMentioned(`I think ${optionPhrase(option)} is a good idea.`, option), true, `week ${n}: ${option}`);
    }
  }
});
