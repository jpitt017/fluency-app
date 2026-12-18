// Task 42 · Part E (items 16–18, 20–22): the Part 3 partner.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decisionChoiceCount } from '../../lib/b1b2/part3-option-phrase.mjs';
import { agreedSentence, agreementReply, isAgreementSummary } from '../../lib/b1b2/part3-partner-behaviour.mjs';
import { composePart3PartnerReply, misattributesToLearner, proposesTooManyOptions } from '../../lib/b1b2/part3-partner-reply.mjs';
import { buildPartnerSystemPrompt } from '../../lib/b1b2/partner-prompt.mjs';
import { buildPart3Feedback, helpfulPart3Fallback } from '../../lib/b1b2/part3-feedback.mjs';

const sets = JSON.parse(readFileSync(new URL('../../supabase-b1-b2/content/curriculum/part3-sets.json', import.meta.url), 'utf8')).weeks;
const TWO_CHOICE_WEEKS = [1, 2, 3, 4, 8, 26];

test('item 20: every week 1–32 follows its own decision goal (two reasons are not two choices)', () => {
  assert.equal(sets.length, 32);
  for (const set of sets) {
    const expected = TWO_CHOICE_WEEKS.includes(set.week) ? 2 : 1;
    assert.equal(decisionChoiceCount(set.decisionTask), expected, `week ${set.week}: ${set.decisionTask}`);
    const prompt = buildPartnerSystemPrompt({ week: set.week, scenario: set.topic, discussOptions: set.options, discussDecision: set.decisionTask });
    assert.match(prompt, expected === 2 ? /choose TWO options/ : /choose ONE option/, `week ${set.week}`);
    if (expected === 1) assert.doesNotMatch(prompt, /our two ideas/, `week ${set.week}`);
  }
});

test('item 16: a one-choice goal rejects a proposal naming two options; a two-choice goal allows two', () => {
  const week5 = sets.find((set) => set.week === 5);
  const [a, b] = week5.options;
  assert.equal(proposesTooManyOptions(`So, shall we go with ${a} or ${b}?`, { options: week5.options, decisionTask: week5.decisionTask }), true);
  assert.equal(proposesTooManyOptions(`So, shall we go with ${a}?`, { options: week5.options, decisionTask: week5.decisionTask }), false);
  const week3 = sets.find((set) => set.week === 3);
  assert.equal(proposesTooManyOptions(`So, shall we go with ${week3.options[0]} and ${week3.options[1]}?`, { options: week3.options, decisionTask: week3.decisionTask }), false);
});

function scripted(replies) {
  let index = 0;
  return async () => ({ text: replies[Math.min(index++, replies.length - 1)], fallbackUsed: false });
}

test('item 16 (weeks 9, 11, 21): a two-option proposal is retried, and the retry names one option', async () => {
  for (const weekNumber of [9, 11, 21]) {
    const set = sets.find((item) => item.week === weekNumber);
    const [a, b] = set.options;
    const systemPrompt = buildPartnerSystemPrompt({ week: weekNumber, scenario: set.topic, discussOptions: set.options, discussDecision: set.decisionTask });
    const result = await composePart3PartnerReply({
      complete: scripted([`How about ${a} or ${b}? Both are good.`, `How about ${a}, because it suits everyone? What do you think?`]),
      systemPrompt, learnerTurn: 'I am not sure yet. Which one do you like?', messages: [], options: set.options,
      decisionTask: set.decisionTask, scenario: set.topic, week: weekNumber,
    });
    assert.deepEqual(result.rejected, ['too-many-options'], `week ${weekNumber}`);
    assert.equal(proposesTooManyOptions(result.reply, { options: set.options, decisionTask: set.decisionTask }), false);
  }
});

test('item 17: the partner never says the learner said something they did not', () => {
  const options = ['the beach', 'the museum', 'the food market'];
  const messages = [{ role: 'user', content: 'I like the beach.' }, { role: 'assistant', content: 'The beach is fun.' }];
  assert.equal(misattributesToLearner('You said the museum is boring, so the beach is better.', { learnerTurn: 'Yes.', messages, options }), true);
  assert.equal(misattributesToLearner('You said the beach is fun, and I agree.', { learnerTurn: 'Yes.', messages, options }), false);
  assert.equal(misattributesToLearner('What do you think about the museum?', { learnerTurn: 'Yes.', messages, options }), false);
});

test('item 21: endings are full friendly sentences naming the agreed choice(s), never "We need two."', () => {
  assert.match(agreedSentence(['cleaning rota', 'quiet hours']), /^Great, we've agreed on two: the cleaning rota and (?:the )?quiet hours\. Tap “Finish and get feedback” when you're ready\.$/);
  const week3 = sets.find((set) => set.week === 3);
  const reply = agreementReply({ transcript: `Yes, let's agree on ${week3.options[0]}.`, options: week3.options, decisionTask: week3.decisionTask });
  assert.doesNotMatch(reply, /We need two/);
  assert.match(reply, /\?$/);
  assert.match(reply, /^Let's keep /);
  // Old saved conversations still end the discussion.
  assert.equal(isAgreementSummary("So we've agreed: the beach. Tap “Finish and get feedback”."), true);
  assert.equal(isAgreementSummary(agreedSentence(['the beach'])), true);
  const fallback = helpfulPart3Fallback({ learnerTurn: `So, shall we go with ${week3.options[0]}?`, options: week3.options, decisionTask: week3.decisionTask });
  assert.doesNotMatch(fallback, /We need two/);
});

test('item 21 (week 5, one choice): an agreement names the one choice and the finish button', () => {
  const week5 = sets.find((set) => set.week === 5);
  const reply = agreementReply({ transcript: `Yes, let's go with ${week5.options[0]}.`, options: week5.options, decisionTask: week5.decisionTask });
  assert.match(reply, /^Great, we've agreed on .+\. Tap “Finish and get feedback” when you're ready\.$/);
});

test('item 22: Try next time uses a turn that reacts to the partner, with corrected wording', () => {
  const conversation = [
    { role: 'user', content: 'I think the beach is good for everyone.' },
    { role: 'assistant', content: 'I prefer the museum, because it is indoors. What do you think?' },
    { role: 'user', content: 'The museum is interesting, but it are very expensive for students.' },
    { role: 'assistant', content: 'Fair enough. Shall we go with the beach?' },
    { role: 'user', content: "Yes, let's go with the beach." },
  ];
  const feedback = buildPart3Feedback({
    conversation, options: ['beach', 'museum'], keyPhrases: ['I think', "That's a good point, but", "let's go with"],
    corrections: [{ original: 'it are', corrected_sentence: 'it is', explanation: 'Use is with it.' }],
  });
  const rewrite = feedback.phraseLine.split('Try next time:')[1].trim();
  assert.match(rewrite, /^“The museum is interesting, but it are very expensive for students” → “That's a good point, but it is very expensive for students\.”$/);
});
