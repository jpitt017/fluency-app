import test from 'node:test';
import assert from 'node:assert/strict';
import {
  agreementReply,
  isAgreementSummary,
  isLikelyNonEnglishTurn,
  recastPartnerReply,
} from '../../lib/b1b2/part3-partner-behaviour.mjs';
import { buildPartnerSystemPrompt } from '../../lib/b1b2/partner-prompt.mjs';
import { safeChatReply } from '../../lib/b1b2/chat-language.mjs';

const WEEK_2_OPTIONS = ['beach', 'museum', 'mountain walk', 'food market', 'historic town'];
const WEEK_3_OPTIONS = ['cleaning rota', 'quiet hours', 'shared food budget', 'guest rules', 'group chat'];

test('Spanish and mixed-language examples get detected for the non-English-answer gate', () => {
  assert.equal(isLikelyNonEnglishTurn('Creo que no es el mejor momento.'), true);
  assert.equal(isLikelyNonEnglishTurn('Vamos a la playa.'), true);
  assert.equal(isLikelyNonEnglishTurn("I don't think it's the best time."), false);
  assert.equal(isLikelyNonEnglishTurn("Let go in junio. It's the best time."), false, 'a mixed turn can still contain an English answer');
});

test('an agreement on one option ends with a recap and no new discussion topic', () => {
  const reply = agreementReply({
    transcript: "Yeah, let's agree on the beach.",
    messages: [{ role: 'assistant', content: 'At the end of June — good idea. Which week suits everyone?' }],
    options: WEEK_2_OPTIONS,
    decisionTask: 'Agree on one.',
  });
  assert.equal(reply, 'Great, we\'ve agreed on the beach, at the end of June. Tap “Finish and get feedback” when you\'re ready.');
  assert.equal(isAgreementSummary(reply), true);
  assert.equal(agreementReply({ transcript: "Let's agree on the beach and museum.", options: WEEK_2_OPTIONS, decisionTask: 'Agree on one.' }), null, 'a goal of one cannot silently become two');
});

test('a two-option goal summarises exactly the two options in the learner’s agreement', () => {
  const reply = agreementReply({
    transcript: "Let's agree on the cleaning rota and quiet hours. Those are our top two.",
    messages: [{ role: 'assistant', content: 'We can talk about the food budget later.' }],
    options: WEEK_3_OPTIONS,
    decisionTask: 'Agree on the two most important.',
  });
  // Task 41 · item 1: option names keep their article ("the cleaning rota").
  assert.equal(reply, 'Great, we\'ve agreed on two: the cleaning rota and the quiet hours. Tap “Finish and get feedback” when you\'re ready.');
  assert.equal((reply.match(/cleaning rota|quiet hours|shared food budget|guest rules|group chat/g) ?? []).length, 2);
  // E2: do not finish before two are named — nudge for the second option.
  const nudge = agreementReply({ transcript: 'Yes, cleaning rota is important.', options: WEEK_3_OPTIONS, decisionTask: 'Agree on the two most important.' });
  assert.match(nudge ?? '', /need two|one more|which other|second/i);
  assert.equal(isAgreementSummary(nudge), false);
});

test('known learner errors receive one natural recast, and unclear wording gets a clarification', () => {
  // Mixed-language speech gets the English word, not a mid-conversation grammar correction.
  assert.equal(recastPartnerReply({ transcript: 'Let go in junio. It\'s the best time.', options: WEEK_2_OPTIONS }), 'In English: June. That sounds like a good time.');
  assert.match(recastPartnerReply({ transcript: 'We can visit in junio.', options: WEEK_2_OPTIONS }), /^In English: June/);
  assert.equal(recastPartnerReply({ transcript: 'Let\'s go in end of June…', options: WEEK_2_OPTIONS }), 'At the end of June — good idea. Which week suits everyone?');
  assert.equal(recastPartnerReply({ transcript: 'one shot every week', options: WEEK_3_OPTIONS }), 'One shop a week — good idea. Would that work for everyone?');
  assert.equal(recastPartnerReply({ transcript: "But that's the case." }), "Sorry, do you mean that's fine?");
  assert.equal(recastPartnerReply({ transcript: 'one shot every week', options: WEEK_2_OPTIONS }), null, 'do not infer shop without food-budget context');
});

test('the shared partner rules apply to every week from 1 through 32', () => {
  for (let week = 1; week <= 32; week += 1) {
    const prompt = buildPartnerSystemPrompt({ week, scenario: `Week ${week}`, discussOptions: ['one', 'two', 'three'], discussDecision: 'Agree on one.' });
    assert.match(prompt, /Can you say that in English/);
    assert.match(prompt, /at most one natural recast/);
    assert.match(prompt, /at most 2 short sentences/);
    assert.match(prompt, /equal B2 Part 3 candidate, not an interviewer/);
    assert.match(prompt, /answer it first/);
    assert.match(prompt, /bring in options from the five that have not yet been discussed/i);
    assert.match(prompt, /summarise exactly the required number/);
  }
});

test('unclear answers do not get treated as agreement and partner lines are capped at two sentences', () => {
  assert.equal(agreementReply({ transcript: "But that's the case.", options: WEEK_2_OPTIONS, decisionTask: 'Agree on one.' }), null);
  assert.equal(safeChatReply('Sorry, do you mean that is fine? What would you like to do?', 2), 'Sorry, do you mean that is fine? What would you like to do?');
  assert.equal(safeChatReply('First sentence. Second sentence. Third sentence.', 2), 'I see. Could you tell me a little more?');
});
