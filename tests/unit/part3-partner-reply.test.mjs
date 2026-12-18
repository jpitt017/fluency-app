/**
 * Task 41 · items 2, 3 and 6: the shared Part 3 partner turn.
 *
 * The model is the normal path: a long reply is trimmed, not replaced; one
 * retry carries the reason; the deterministic fallback is the last resort; and
 * every turn reports its source. The partner answers the learner first, never
 * re-suggests an option the learner says was discussed, closes a proposed
 * decision with the finish prompt, and never repeats a reply. The 16 Dec Week 2
 * conversation is replayed against a scripted model that reproduces the live
 * failures.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  composePart3PartnerReply, fitPartnerReply, part3TurnContext, partnerReplyLogLabel,
} from '../../lib/b1b2/part3-partner-reply.mjs';
import { buildPartnerSystemPrompt } from '../../lib/b1b2/partner-prompt.mjs';
import { inventedOptionForms, optionPhrase } from '../../lib/b1b2/part3-option-phrase.mjs';
import { learnerExcludedOptions, optionMentioned, proposedOptions } from '../../lib/b1b2/part3-feedback.mjs';
import { decisionChangeReply } from '../../lib/b1b2/part3-partner-guard.mjs';
import { WEEK2_16DEC } from '../fixtures/speaking/part3-week2-16dec.mjs';
import { labDiscussAndDecideForWeek } from '../../lib/curriculum/discuss-decide.mjs';

const { options, decisionTask, week, scenario } = WEEK2_16DEC;
const systemPrompt = buildPartnerSystemPrompt({ week, scenario, discussOptions: options, discussDecision: decisionTask });

/** A fake model that answers from a list, recording each system prompt it saw. */
function scripted(replies) {
  const seen = [];
  let index = 0;
  const complete = async (system, history) => {
    seen.push({ system, history });
    const next = replies[Math.min(index, replies.length - 1)];
    index += 1;
    if (next instanceof Error) throw next;
    return { text: next, fallbackUsed: false };
  };
  return { complete, seen, calls: () => index };
}

async function turn(model, learnerTurn, messages = [], extra = {}) {
  return composePart3PartnerReply({
    complete: model.complete, systemPrompt, learnerTurn, messages, options, decisionTask, scenario, week, ...extra,
  });
}

test('item 2: a three-sentence model reply is trimmed and kept, not replaced by the fallback', async () => {
  const model = scripted(['I think the museum is a good choice because it is indoors. The beach is nice too, but busy. What do you think about the museum?']);
  const result = await turn(model, 'Where do you think we should go for the day trip?');
  assert.equal(result.source, 'model');
  assert.equal(result.modelCalls, 1);
  assert.equal(result.reply, 'I think the museum is a good choice because it is indoors. What do you think about the museum?');
});

test('item 2: an over-long Week 1–8 sentence is split at a clause, not thrown away', () => {
  const long = 'I agree that the historic town is lovely because of its old streets, and the food market is close to it so everyone can eat lunch there together. Which do you prefer?';
  const fitted = fitPartnerReply(long, 2);
  assert.ok(fitted.length > 0);
  assert.match(fitted, /\?$/);
  for (const sentence of fitted.split(/(?<=[.!?])\s+/)) assert.ok(sentence.split(/\s+/).length <= 20, sentence);
  // Week 9 and later have no word limit: the sentence is kept whole.
  assert.equal(fitPartnerReply(long, 12), long);
});

test('item 2: an unusable reply is retried once with its reason; the fallback is the last resort and is labelled', async () => {
  const retried = scripted(['', 'I think the food market is fun because we can try local food. Would that work for you?']);
  const ok = await turn(retried, 'Where should we go?');
  assert.equal(ok.source, 'model-retry');
  assert.deepEqual(ok.rejected, ['empty']);
  assert.equal(retried.calls(), 2);

  const broken = scripted(['', '']);
  const last = await turn(broken, 'Where should we go?');
  assert.equal(last.source, 'fallback');
  assert.equal(broken.calls(), 2, 'never more than one retry');
  assert.deepEqual(inventedOptionForms(last.reply, options), []);
});

test('item 2: deterministic rule turns are labelled "rule" and need no model call', async () => {
  const model = scripted(['unused']);
  const agreed = await turn(model, "Yes, let's agree on the historic town.");
  assert.equal(agreed.source, 'rule');
  assert.match(agreed.reply, /^Great, we've agreed on the historic town\./);
  assert.equal(model.calls(), 0);
  const finished = await turn(model, "Let's finish.", [{ role: 'user', content: 'I like the museum.' }, { role: 'assistant', content: 'The museum is good.' }]);
  assert.equal(finished.source, 'rule');
  assert.match(finished.reply, /the museum came up most\. Tap “Finish and get feedback”\.$/);
});

test('item 2: the log label carries the source and no learner text', () => {
  assert.equal(partnerReplyLogLabel('openai/gpt-oss-120b', 'model'), 'openai/gpt-oss-120b;reply=model');
  assert.equal(partnerReplyLogLabel('whisper-large-v3-turbo,openai/gpt-oss-20b', 'fallback'), 'whisper-large-v3-turbo,openai/gpt-oss-20b;reply=fallback');
  assert.equal(partnerReplyLogLabel('openai/gpt-oss-120b', null), 'openai/gpt-oss-120b');
  for (const file of ['src/app/api/speaking/part3/turn/route.ts', 'src/app/api/speaking/chat/route.ts']) {
    assert.match(readFileSync(file, 'utf8'), /partnerReplyLogLabel\(/, file);
  }
});

test('item 3: the partner answers the learner question first (turn context and retry)', async () => {
  const context = part3TurnContext({ learnerTurn: 'Which one do you prefer?', options, decisionTask });
  assert.match(context, /your first sentence answers it/);
  const generic = scripted(['I see. Could you tell me a little more?', 'I prefer the museum because it is interesting. What do you think about it?']);
  const result = await turn(generic, 'Which one do you prefer, the museum or the beach?');
  assert.equal(result.source, 'model-retry');
  assert.match(generic.seen[1].system, /answering their question first/);
  assert.match(result.reply, /^I prefer the museum/);
});

test('item 3: an option the learner says was already discussed is never suggested again', async () => {
  const history = [
    { role: 'user', content: 'I think the beach is nice, but it is very busy in summer.' },
    { role: 'assistant', content: 'The beach is relaxing because we can swim. What do you think about the museum?' },
  ];
  const learnerTurn = 'We already spoke about the beach. Can you add some ideas?';
  assert.deepEqual(learnerExcludedOptions({ history, learnerTurn, options }), ['beach']);
  const model = scripted([
    'I think the beach is still the best because we can swim. What do you think?',
    'I think the beach is lovely in summer. Do you agree?',
  ]);
  const result = await turn(model, learnerTurn, history);
  assert.equal(result.source, 'fallback');
  assert.deepEqual(result.rejected, ['resuggested', 'resuggested']);
  assert.equal(optionMentioned(result.reply, 'beach'), false, result.reply);
  assert.match(model.seen[0].system, /already discussed the beach\. Do not suggest it again/);
  assert.match(model.seen[1].system, /Do not suggest it again; suggest the mountain walk instead/);

  // When the model complies, its own reply is used.
  const good = scripted(['What about the mountain walk? It would be good exercise. Do you like walking?']);
  const kept = await turn(good, learnerTurn, history);
  assert.equal(kept.source, 'model');
  assert.match(kept.reply, /mountain walk/);
});

test('item 3: a learner proposal gets agreement or polite disagreement with a reason, then the finish prompt', async () => {
  const model = scripted(['Yes, the historic town is a great choice because it has interesting old streets. Shall we also visit the museum?']);
  const result = await turn(model, 'So shall we go with the historic town?', [
    { role: 'user', content: 'I like the historic town.' }, { role: 'assistant', content: 'The historic town has old streets.' },
  ]);
  assert.equal(result.source, 'model');
  assert.equal(result.reply, 'Yes, the historic town is a great choice because it has interesting old streets. Tap “Finish and get feedback”.');
  assert.match(model.seen[0].system, /The learner proposed the decision: the historic town\. In ONE sentence, agree with a reason, or politely disagree/);

  const disagree = scripted(["I'd prefer the museum because it's indoors, but the historic town is fine with me."]);
  const polite = await turn(disagree, 'So shall we go with the historic town?');
  assert.equal(polite.reply, "I'd prefer the museum because it's indoors, but the historic town is fine with me. Tap “Finish and get feedback”.");

  // The live failure: "Yes, we can. I think mountaining walk…" can no longer be the answer.
  const fallback = await turn(scripted(['', '']), 'So shall we go with the historic town?');
  assert.equal(fallback.source, 'fallback');
  assert.match(fallback.reply, /^Yes, let's go with the historic town, because .+\. Tap “Finish and get feedback”\.$/);
  assert.doesNotMatch(fallback.reply, /\?/);
});

test('item 3: a two-option goal with one proposed option asks for the second instead of finishing', async () => {
  const result = await composePart3PartnerReply({
    complete: scripted(['', '']).complete, systemPrompt, learnerTurn: "Let's choose the museum.", messages: [], options,
    decisionTask: 'Choose two places for the trip.', week,
  });
  assert.doesNotMatch(result.reply, /Finish and get feedback/);
  assert.match(result.reply, /Shall we also choose/);
  assert.doesNotMatch(result.reply, /We need two/);
});

test('item 3: the partner never repeats the same reply', async () => {
  const history = [
    { role: 'user', content: 'Where should we go?' },
    { role: 'assistant', content: 'I think the museum is interesting because there is a lot to see. What do you think?' },
  ];
  const model = scripted([
    'I think the museum is interesting because there is a lot to see. What do you think?',
    'I think the museum is interesting because there is a lot to see. What do you think?',
  ]);
  const result = await turn(model, 'Hmm, I am not sure.', history);
  assert.deepEqual(result.rejected, ['repeat', 'repeat']);
  assert.notEqual(result.reply, history[1].content);
  // The fallback itself varies rather than repeating.
  const again = await turn(scripted(['', '']), 'Hmm, I am not sure.', [...history, { role: 'user', content: 'Hmm, I am not sure.' }, { role: 'assistant', content: result.reply }]);
  assert.notEqual(again.reply, result.reply);
});

test('item 3: behaviour holds for every week’s option set (all 32 weeks)', async () => {
  for (let n = 1; n <= 32; n++) {
    const part = labDiscussAndDecideForWeek(n);
    const weekPrompt = buildPartnerSystemPrompt({ week: n, scenario: part.topic, discussOptions: part.options, discussDecision: part.decisionTask });
    const [first, second, third] = part.options;
    const history = [
      { role: 'user', content: `I think ${first} is a good idea.` },
      { role: 'assistant', content: `Maybe ${first} works. What about ${second}?` },
    ];
    const learnerTurn = `We already talked about ${first}. Can you add some ideas?`;
    const replies = [];
    for (const text of ['', `I still think ${first} is best. Do you agree?`]) {
      const result = await composePart3PartnerReply({
        complete: scripted([text, text]).complete, systemPrompt: weekPrompt, learnerTurn, messages: history,
        options: part.options, decisionTask: part.decisionTask, week: n,
      });
      replies.push(result.reply);
      assert.equal(optionMentioned(result.reply, first), false, `week ${n}: ${result.reply}`);
      assert.deepEqual(inventedOptionForms(result.reply, part.options), [], `week ${n}`);
    }
    const proposal = await composePart3PartnerReply({
      complete: scripted(['', '']).complete, systemPrompt: weekPrompt, learnerTurn: `So shall we go with ${third}?`, messages: history,
      options: part.options, decisionTask: part.decisionTask, week: n,
    });
    const needsTwo = /\btwo\b/i.test(part.decisionTask);
    if (!needsTwo) assert.match(proposal.reply, /Tap “Finish and get feedback”\.$/, `week ${n}: ${proposal.reply}`);
    assert.deepEqual(inventedOptionForms(proposal.reply, part.options), [], `week ${n}`);
  }
});

/* ---------------------------------------------------------- item 6 --- */

test('item 6: the 16 Dec Week 2 conversation, replayed against a model that repeats the live failures', async () => {
  // The scripted model makes every live mistake: invented -ing forms, the
  // beach after it was ruled out, a template, three sentences, and a repeat.
  const badModel = [
    'I think museuming is a good option because there is plenty to see. The beach is also nice. What do you think about museuming?',
    'The beach is good, but it can be crowded in summer. What do you think about the food market?',
    'I think beaching is a good option because it is relaxing. What do you think?',
    'I think beaching is a good option because it is relaxing. What do you think?',
    "That's a good point, but museums can be fun with a guide. Have you thought about the mountain walk?",
    'I think the beach is still best. Do you agree?',
    'I think the beach is still best. Do you agree?',
    'Old streets are lovely to walk around. Shall we compare it with the food market?',
    'Yes, we can. I think mountaining walk would be a good idea. Which one do you think is best for us?',
  ];
  const model = scripted(badModel);
  const history = [];
  const results = [];
  for (const learnerTurn of WEEK2_16DEC.turns) {
    if (results.at(-1)?.reply.endsWith('Tap “Finish and get feedback”.') && results.at(-1).source === 'rule') break;
    const result = await turn(model, learnerTurn, [...history]);
    results.push(result);
    history.push({ role: 'user', content: learnerTurn }, { role: 'assistant', content: result.reply });
  }
  const replies = results.map((result) => result.reply);

  // No invented words anywhere.
  for (const reply of replies) assert.deepEqual(inventedOptionForms(reply, options), [], reply);
  // After "We already spoke about the beach", the beach is never suggested again.
  for (const index of [2, 3, 4, 5]) assert.equal(optionMentioned(replies[index], 'beach'), false, `turn ${index + 1}: ${replies[index]}`);
  // The proposal is answered and closed.
  assert.match(replies[6], /historic town/);
  assert.match(replies[6], /Tap “Finish and get feedback”\.$/);
  assert.doesNotMatch(replies[6], /\?|mountain/);
  // The conversation ends, and no reply is ever repeated.
  assert.equal(results.at(-1).source, 'rule');
  // Hotfix 41c · 8: the finish prompt is not said twice in a row; after the
  // closing turn the summary is short.
  assert.match(replies.at(-1), /Tap “Finish and get feedback”\.$|^Great, we've agreed on the historic town\.$/);
  assert.equal(new Set(replies.map((reply) => reply.toLowerCase())).size, replies.length);
  // The model stays the normal path even with this badly behaved model.
  const counts = results.reduce((acc, result) => ({ ...acc, [result.source]: (acc[result.source] ?? 0) + 1 }), {});
  assert.ok((counts.model ?? 0) + (counts['model-retry'] ?? 0) > (counts.fallback ?? 0), JSON.stringify(counts));
});

test('item 6: the history a learner browser sends back with live invented forms is repaired before the model sees it', async () => {
  const history = WEEK2_16DEC.turns.slice(0, 2).flatMap((learner, index) => [
    { role: 'user', content: learner }, { role: 'assistant', content: WEEK2_16DEC.livePartnerReplies[index] },
  ]);
  const model = scripted(['What about the food market? We could try local food there. Would you like that?']);
  await turn(model, 'Can you add some ideas?', history);
  for (const message of model.seen[0].history) assert.deepEqual(inventedOptionForms(message.content, options), [], message.content);
  assert.match(model.seen[0].history[1].content, /I think the museum is a good option/);
});

test('item 2–3: an all-fallback conversation still keeps an opinion, the word limit and no repeats (all 32 weeks)', async () => {
  const turns = ['Which one do you like?', 'Why?', 'Hmm.', 'OK. And the others?', 'I am not sure.', 'Do you think it is expensive?', 'Maybe.', 'What else?', 'Can we compare them?', 'Right.'];
  for (let n = 1; n <= 32; n++) {
    const part = labDiscussAndDecideForWeek(n);
    const weekPrompt = buildPartnerSystemPrompt({ week: n, scenario: part.topic, discussOptions: part.options, discussDecision: part.decisionTask });
    const history = [];
    for (const learnerTurn of turns) {
      const result = await composePart3PartnerReply({
        complete: scripted(['', '']).complete, systemPrompt: weekPrompt, learnerTurn, messages: [...history],
        options: part.options, decisionTask: part.decisionTask, week: n,
      });
      assert.equal(result.source, 'fallback');
      const sentences = result.reply.split(/(?<=[.!?])\s+/);
      assert.ok(sentences.length === 2, `week ${n}: ${result.reply}`);
      assert.ok(sentences.some((sentence) => !sentence.endsWith('?')), `week ${n}: no opinion in "${result.reply}"`);
      if (n <= 8) for (const sentence of sentences) assert.ok(sentence.split(/\s+/).length <= 20, `week ${n}: ${sentence}`);
      assert.ok(!history.some((message) => message.role === 'assistant' && message.content === result.reply), `week ${n} repeats: ${result.reply}`);
      history.push({ role: 'user', content: learnerTurn }, { role: 'assistant', content: result.reply });
    }
  }
});

test('eval run 49906062746: an unanswered partner proposal is not a decision, so the learner’s own proposal is answered', async () => {
  const opts = ['beach', 'museum', 'coastal walk', 'street market', 'historic town'];
  const history = [
    { role: 'user', content: 'Wow, museums are always indoors. Would you prefer the museum? Why?' },
    { role: 'assistant', content: 'I think the museum is nice because we can stay dry. So, shall we go with the museum or the beach?' },
  ];
  const model = scripted(['Yes, the coastal walk is a lovely idea because of the sea views. What do you think?']);
  const result = await composePart3PartnerReply({
    complete: model.complete, systemPrompt, learnerTurn: "Let's go for the coastal walk. What do you think?", messages: history,
    options: opts, decisionTask: 'Agree on one.', week: 2,
  });
  assert.equal(result.source, 'model');
  assert.doesNotMatch(result.reply, /^Earlier we chose/);
  assert.match(result.reply, /coastal walk.*Tap “Finish and get feedback”\.$/);

  // An accepted proposal is still a decision, and a question naming another
  // option does not silently change it.
  const agreed = [{ role: 'assistant', content: 'So, shall we go with the museum?' }, { role: 'user', content: 'Yes, fine.' }];
  const changed = await composePart3PartnerReply({
    complete: scripted(['unused']).complete, systemPrompt, learnerTurn: 'Actually, I prefer the beach now.', messages: agreed, options: opts, decisionTask: 'Agree on one.', week: 2,
  });
  assert.equal(changed.reply, 'Earlier we chose the museum. Shall we change to the beach?');
  const asked = await composePart3PartnerReply({
    complete: scripted(['The street market is lively, but the museum is calmer. Which matters more to you?']).complete, systemPrompt,
    learnerTurn: 'Talk about street market. Could you compare it with the museum?',
    messages: [...agreed, { role: 'user', content: 'Actually, I prefer the beach now.' }, { role: 'assistant', content: changed.reply }],
    options: opts, decisionTask: 'Agree on one.', week: 2,
  });
  assert.doesNotMatch(asked.reply, /So we'll change to/);
});

test('eval run 49906062746: “Ok, let’s stop now.” with a curly apostrophe ends the conversation', async () => {
  const result = await turn(scripted(['unused']), 'Ok, let’s stop now.', [{ role: 'user', content: 'I like the museum.' }, { role: 'assistant', content: 'The museum is calm.' }]);
  assert.equal(result.source, 'rule');
  assert.match(result.reply, /Tap “Finish and get feedback”\.$/);
});

// ── Confirming eval run 49908102832 (eea1e9b) ───────────────────────────────
// Week 1 B: "Maybe we should choose the group." names "Do it in person with a
// group" by one word, so it was not seen as a proposal; the model then claimed
// "Earlier we chose …" although nothing was agreed, and the next turn's change
// confirmation said "the new choice".
const WEEK1_B_OPTIONS = [
  'Do it online from home',
  'Do it in person with a group',
  'Do it alone with a good guide',
  'Do it with a teacher or coach',
  'Combine two of these ways',
];
const WEEK1_B_HISTORY = [
  ['Hello. I would start online because it is cheap. Do you agree?', 'I think starting online is sensible, as it saves money. How do you feel about doing it with a teacher or coach?'],
  ['Why do you prefer a group?', 'I prefer a group because we can motivate each other. So, shall we also consider doing it alone with a good guide?'],
  ['That sounds expensive. What is the price?', 'I don’t know the exact price. So, shall we go with the teacher option and also online from home?'],
].flatMap(([user, assistant]) => [{ role: 'user', content: user }, { role: 'assistant', content: assistant }]);

const week1Turn = (model, learnerTurn, messages) => composePart3PartnerReply({
  complete: model.complete, systemPrompt: 'partner', learnerTurn, messages, options: WEEK1_B_OPTIONS,
  decisionTask: 'Choose the best way to practise and explain your choice.', scenario: '', week: 1,
});

test('eval 49908102832: a proposal naming an option by one distinctive word is answered and closed', async () => {
  assert.deepEqual(proposedOptions('Maybe we should choose the group.', WEEK1_B_OPTIONS), ['Do it in person with a group']);
  const model = scripted([
    'Earlier we chose the teacher option and online from home. Shall we change to the group and perhaps combine it with online learning?',
    'I think a group is a great choice because we can motivate each other. So, shall we go with the group?',
  ]);
  const reply = await week1Turn(model, 'Maybe we should choose the group.', WEEK1_B_HISTORY);
  assert.equal(reply.source, 'model-retry');
  assert.doesNotMatch(reply.reply, /earlier we chose|\?/i);
  assert.match(reply.reply, /group.*Tap “Finish and get feedback”\.$/);

  const after = [...WEEK1_B_HISTORY, { role: 'user', content: 'Maybe we should choose the group.' }, { role: 'assistant', content: reply.reply }];
  const stop = await week1Turn(scripted(['unused']), 'Ok, let’s stop now.', after);
  assert.equal(stop.source, 'rule');
  // Hotfix 41c · 8: the previous turn already said the finish prompt.
  assert.equal(stop.reply, "Great, we've agreed on doing it in person with a group.");
});

test('eval 49908102832: a reply may not claim a decision that was never agreed', async () => {
  const model = scripted([
    'Earlier we chose the teacher option. Do you want to change?',
    'A teacher gives clear feedback, but a group is cheaper. Which matters more to you?',
  ]);
  const reply = await week1Turn(model, 'Can you tell me about the teacher option?', WEEK1_B_HISTORY);
  assert.deepEqual(reply.rejected, ['false-decision']);
  assert.equal(reply.source, 'model-retry');
  assert.match(model.seen[1].system, /Nothing has been agreed yet/);
});

test('eval 49908102832: a change confirmation never says "the new choice"', () => {
  const messages = [
    { role: 'user', content: 'Maybe we should choose the group.' },
    { role: 'assistant', content: 'Earlier we chose the teacher option. Shall we change to the group and perhaps combine it?' },
  ];
  const reply = decisionChangeReply({ transcript: 'Ok, let’s stop now.', messages, options: WEEK1_B_OPTIONS });
  assert.ok(reply === null || !/new choice/.test(reply), reply);
});

test('eval 49908102832: "Are you happy with X?" is a proposal and is closed', async () => {
  assert.deepEqual(proposedOptions('Are you happy with the mountain walk? We should decide now.', options), ['mountain walk'].map((name) => options.find((o) => o.toLowerCase().includes(name))));
  const model = scripted(['Yes, I’m happy with the mountain walk because the views are great. What do you think?']);
  const reply = await turn(model, 'Are you happy with the mountain walk? We should decide now.');
  assert.match(reply.reply, /^Yes, I’m happy with the mountain walk because the views are great\. Tap “Finish and get feedback”\.$/);
});

test('eval 49908102832: a one-word option reference picks one option, in every week', () => {
  for (let n = 1; n <= 32; n += 1) {
    const set = labDiscussAndDecideForWeek(n);
    if (!set) continue;
    for (const option of set.options) {
      const found = proposedOptions(`Let's choose ${optionPhrase(option)}.`, set.options);
      assert.ok(found.includes(option), `week ${n}: "${option}" not found in its own proposal (${found.join(' | ')})`);
      for (const other of found) {
        assert.ok(other === option || optionMentioned(optionPhrase(option), other), `week ${n}: "${option}" proposal also picked "${other}"`);
      }
    }
  }
});
