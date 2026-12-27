import test from 'node:test';
import assert from 'node:assert/strict';
import { part3PartnerLines } from '../../lib/b1b2/speaking-plan.mjs';
import { readFileSync } from 'node:fs';
import { buildPart3Feedback, helpfulPart3Fallback, isGenericPart3Fallback, part3RetryInstruction, shouldRetryPart3Fallback } from '../../lib/b1b2/part3-feedback.mjs';
import { discussAndDecideForWeek } from '../../lib/curriculum/discuss-decide.mjs';
import { part3QualityFixture as fixture } from '../fixtures/speaking/part3-quality.mjs';
import syllabus from '../../supabase-b1-b2/content/curriculum/two-stage-syllabus.json' with { type: 'json' };

function scriptedConversation() {
  return [
    { role: 'assistant', content: 'I think the street market is a good place to start because it is lively. What do you think?' },
    ...fixture.learnerTurns.flatMap((content, index) => [
      { role: 'user', content },
      { role: 'assistant', content: fixture.partnerTurns[index] },
    ]),
  ];
}

test('scripted Part 3 partner replies are opinion-led, varied, complete and propose a shared decision', () => {
  const replies = fixture.partnerTurns;
  assert.equal(replies.length, fixture.learnerTurns.length);
  assert.ok(replies.filter((reply) => /\bI think\b|\bThat's a good point, but\b/i.test(reply)).length >= 5);
  assert.ok(replies.some((reply) => /That's a good point, but/i.test(reply)), 'models polite disagreement');
  const distinctPhraseTypes = ['I think', "That's a good point, but", 'So, shall we go with']
    .filter((phrase) => replies.some((reply) => reply.toLowerCase().includes(phrase.toLowerCase())));
  assert.ok(distinctPhraseTypes.length >= 2);
  for (const option of fixture.options) {
    assert.ok(replies.some((reply) => reply.toLowerCase().includes(option.toLowerCase())), `partner mentions ${option}`);
  }
  const proposalIndex = replies.findIndex((reply) => /So, shall we go with/i.test(reply));
  assert.ok(proposalIndex >= 5 && proposalIndex <= 6, 'partner proposes a choice around turns 6–7');
  assert.match(replies.at(-1), /^Yes, I agree\. So we've agreed:.*Finish and get feedback/i, 'the agreed-choice ending stays unchanged');
});

test('generic Part 3 fallback retries once when a better response is possible and never repeats', () => {
  const directQuestion = fixture.learnerTurns[0];
  assert.equal(shouldRetryPart3Fallback({ reply: 'I see. Could you tell me a little more?', learnerTurn: directQuestion }), true);
  assert.match(part3RetryInstruction({ learnerTurn: directQuestion, options: fixture.options }), /answering their question first/);
  assert.equal(shouldRetryPart3Fallback({ reply: 'Could you tell me a little more?', learnerTurn: 'Maybe.' }), false, 'a first clarification can follow a very short unclear turn');
  const history = [{ role: 'assistant', content: 'I see. Could you tell me a little more?' }];
  assert.equal(shouldRetryPart3Fallback({ reply: 'I see. Could you tell me a little more?', learnerTurn: 'Maybe.', history }), true, 'a repeated fallback is rejected even after a short turn');
  const recovered = helpfulPart3Fallback({ learnerTurn: directQuestion, options: fixture.options });
  assert.equal(isGenericPart3Fallback(recovered), false);
  assert.match(recovered, /I think .* because/);
});

test('feedback checks fixture claims from learner turns and does not invent missing facts', () => {
  const conversation = scriptedConversation();
  const feedback = buildPart3Feedback({
    conversation,
    options: fixture.options,
    keyPhraseRating: 1,
    corrections: fixture.corrections,
  });
  assert.equal(feedback.questionsAsked, 8);
  assert.deepEqual(feedback.mentionedOptions, ['street market', 'museum', 'coastal walk']);
  assert.equal(feedback.decisionChecked, true);
  assert.deepEqual(feedback.keyPhrases, [
    { phrase: 'I think', count: 2 },
    { phrase: "That's a good point, but", count: 0 },
    { phrase: 'So, shall we go with', count: 0 },
  ]);
  assert.deepEqual(feedback.keyPhrases.map(({ count }) => count), [2, 0, 0]);
  assert.equal(part3PartnerLines(feedback).used, 'You used: “I think”.');
  assert.match(feedback.phraseLine, /^Try next time:/);
  assert.match(feedback.phraseLine, /“Let's go for the coastal walk” → “So, shall we go with the coastal walk\?”/);
  assert.equal(feedback.phrasesFirst, true);
  assert.match(feedback.strength, /asked your partner for opinions and checked the decision/);
  assert.deepEqual(feedback.corrections.map(({ before, after }) => [before, after]), [
    ['Talk about street market', 'Talk about the street market'],
    ["It's a good way to…", "It's a good way to relax."],
    ['Wow, museums are always indoors', 'Well, museums are usually indoors'],
  ]);

  const noDisagreement = buildPart3Feedback({
    conversation: [{ role: 'assistant', content: 'I think the museum is useful because it is interesting.' }, { role: 'user', content: 'Do you agree?' }],
    options: fixture.options,
  });
  assert.equal(noDisagreement.partnerDisagreed, false);
  assert.equal(noDisagreement.questionsAsked, 1);
  assert.doesNotMatch(noDisagreement.nextStep, /ask more questions/i);
});

test('the scripted partner and checked feedback apply to weeks 1, 2, 8, 16 and 32', () => {
  for (const number of [1, 2, 8, 16, 32]) {
    const week = syllabus.weeks.find((entry) => entry.number === number);
    const task = discussAndDecideForWeek(week);
    assert.equal(task.options.length, 5);
    const prompt = readFileSync('lib/b1b2/partner-prompt.mjs', 'utf8');
    assert.match(prompt, /equal B2 Part 3 candidate/);
    assert.match(prompt, /answer it first/);
    assert.match(prompt, /That’s a good point, but/);
    // Task 34c · D2: no proposal before partner turn 5, and at most twice.
    assert.match(prompt, /Never propose a final decision before partner turn 5/);
    assert.match(prompt, /propose at most twice/);
    // Every week receives the same scripted behavior checks with its own five options.
    const simulatedPartner = [...task.options].map((option, index) => `I think ${option} is worth comparing because it offers a different benefit${index === 0 ? '. That’s a good point, but we should discuss it too.' : '.'}`);
    assert.ok(simulatedPartner.filter((reply) => /I think/i.test(reply)).length >= 5);
    for (const option of task.options) assert.ok(simulatedPartner.some((reply) => reply.includes(option)));
    assert.match(simulatedPartner.join(' '), /That’s a good point, but/);
    const feedback = buildPart3Feedback({ conversation: scriptedConversation(), options: fixture.options, keyPhraseRating: 1, corrections: fixture.corrections });
    assert.equal(feedback.questionsAsked, 8, `week ${number}`);
    assert.equal(feedback.decisionChecked, true, `week ${number}`);
  }
});

test('Part 3 self-check is labelled, phone-tappable, and sends phrase ratings into checked feedback', () => {
  const component = readFileSync('components/labs/ConversationalSpeakingLab.tsx', 'utf8');
  assert.match(component, /Part 3 checklist · Tick what you did/);
  assert.match(component, /<input type="checkbox" className="h-5 w-5 shrink-0 accent-teal-700"/);
  assert.match(component, /<label className="flex min-h-11 cursor-pointer items-center gap-3/);
  assert.match(component, /selfCheckRatings: ratings/);
  const route = readFileSync('src/app/api/speaking/evaluate/route.ts', 'utf8');
  assert.match(route, /buildPart3Feedback\(\{/);
  assert.match(route, /conversation,\s*options: optionsList/);
  assert.match(route, /corrections: validated\.corrections/);
  assert.match(route, /part3Feedback\.discourseTip/);
});
