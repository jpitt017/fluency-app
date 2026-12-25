import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { grammarAnswerSentence, gapPrefixWords, grammarGapHint, markFixedGrammarAnswer, stripRepeatedGapSubjects } from '../../lib/curriculum/grammar-marking.mjs';
import { fullSentenceFor } from '../../lib/curriculum/answer-feedback.mjs';
import { learnerGrammarPraise } from '../../lib/curriculum/learner-grammar-reasons.mjs';
import { usesOtherForm } from '../../lib/curriculum/open-answer.mjs';
import { nearlyRightGrammarFeedback } from '../../lib/curriculum/learner-grammar-marking.mjs';
import { GENERIC_GRAMMAR_HINT, grammarKeyVariants, typedGrammarContentIssues } from '../../lib/curriculum/grammar-marking-content.mjs';

const details = JSON.parse(readFileSync(new URL('../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json', import.meta.url)));
const item = (id) => details.weeks.flatMap((week) => week.grammar.practice.items).find((entry) => entry.id === id);

function answerWithPrefix(entry) {
  const keys = Array.isArray(entry.key) ? entry.key : [entry.key];
  const parts = keys.map((key, index) => {
    const words = gapPrefixWords(entry, index);
    return words.length ? [...words, key].join(' ') : key;
  });
  return Array.isArray(entry.key) ? parts : parts[0];
}

test('the Week 2 offer accepts a repeated subject, a contraction or a full form on the first try', () => {
  const offer = item('W2-G5');
  for (const answer of ["i'll help", 'I will help', "'ll help", 'will help', '  I   WILL help  ', 'I’ll help']) {
    assert.equal(markFixedGrammarAnswer(offer, answer), true, answer);
  }
  for (const answer of ["i'll help", 'I will help']) {
    assert.equal(learnerGrammarPraise(offer, answer), "You don't need to type 'I' — it's already in the sentence.");
  }
  assert.match(learnerGrammarPraise(offer, "'ll help"), /^You used will for an offer or opinion:/);
  assert.equal(grammarAnswerSentence(offer, "I'll help"), "Wait, I'll help you carry that.");
  assert.equal(markFixedGrammarAnswer(offer, 'am going to help'), false);
  assert.equal(nearlyRightGrammarFeedback(offer, 'am going to help'), 'Going to describes a plan made before. For a quick offer now, use will help.');
  assert.equal(markFixedGrammarAnswer(offer, 'help'), false);
  assert.equal(grammarGapHint(offer), 'This is an offer you decide now. Which future form do we use?');
});

test('repeated subjects are stripped only when they are immediately before a typed gap', () => {
  assert.deepEqual(gapPrefixWords(item('W2-G5')), ['I']);
  assert.deepEqual(gapPrefixWords({ ...item('W2-G5'), prompt: 'Wait, New York ___ (help) us.' }), ['New', 'York']);
  assert.deepEqual(gapPrefixWords({ ...item('W2-G5'), prompt: 'Wait, my friend Alex ___ (help) us.' }), ['Alex']);
  assert.deepEqual(gapPrefixWords(item('W4-G5'), 0), []);
  assert.deepEqual(stripRepeatedGapSubjects(item('W2-G5'), 'I will help'), { answer: 'will help', repeatedWords: ['I'] });
  assert.equal(markFixedGrammarAnswer({ ...item('W2-G5'), prompt: 'Please ___ (help) us.' }, 'Please will help'), false, 'an unrelated earlier word is not stripped');
});

test('every Week 1–4 typed gap accepts its key with the printed subject repeated', () => {
  const changed = [];
  for (const week of details.weeks) {
    for (const entry of week.grammar.practice.items.filter((entry) => entry.step === 'Complete' && entry.options.length === 0)) {
      const keys = Array.isArray(entry.key) ? entry.key : [entry.key];
      const prefixes = keys.map((_key, index) => gapPrefixWords(entry, index));
      const answer = answerWithPrefix(entry);
      assert.equal(markFixedGrammarAnswer(entry, answer), true, `${entry.id}: ${JSON.stringify(answer)}`);
      // Task 49 (1.28): Verb forms items are checked by the assertion above;
      // this list pins the original Complete items.
      if (entry.group !== 'Verb forms' && prefixes.some((prefix) => prefix.length)) changed.push({ id: entry.id, prompt: entry.prompt, prefix: prefixes.find((prefix) => prefix.length).join(' ') });
    }
  }
  assert.deepEqual(changed, [
    { id: 'W1-G1', prompt: 'While we ___ (drive) to the coast, it started to rain.', prefix: 'we' },
    { id: 'W1-G3', prompt: 'I ___ (know) Maria since we were at school.', prefix: 'I' },
    { id: 'W1-G4', prompt: 'Last summer I ___ (spend) two weeks in Scotland.', prefix: 'I' },
    { id: 'W1-G5', prompt: 'She was tired because she ___ (not sleep) the night before.', prefix: 'she' },
    { id: 'W2-G1', prompt: "We ___ (move) to Valencia next month. We've already signed the contract.", prefix: 'We' },
    { id: 'W2-G2', prompt: "I'm sure you ___ (enjoy) the course.", prefix: 'you' },
    { id: 'W2-G3', prompt: "Before I ___ (start) my new job, I'm going to take a holiday.", prefix: 'I' },
    { id: 'W2-G4', prompt: "I ___ (not / come) to the meeting on Friday. I've got a dentist's appointment.", prefix: 'I' },
    { id: 'W2-G5', prompt: 'Wait, I ___ (help) you carry that.', prefix: 'I' },
    { id: 'W3-G1', prompt: "I ___ (have to / work) late tomorrow, so I can't come.", prefix: 'I' },
    { id: 'W3-G2', prompt: "You ___ (not / have to / bring) anything. We've got plenty of food.", prefix: 'You' },
    { id: 'W3-G3', prompt: "Sorry, I ___ (can / not / hear) you. Can you speak up?", prefix: 'I' },
    { id: 'W3-G4', prompt: 'I think you ___ (should / talk) to your manager about it.', prefix: 'you' },
    { id: 'W3-G5', prompt: '___ I ___ (can / borrow) your charger?', prefix: 'I' },
    { id: 'W4-G4', prompt: 'Breakfast ___ (not / include) in the price, so you have to pay extra.', prefix: 'Breakfast' },
  ]);
});

test('all authored typed grammar items have their own hint and contraction-equivalent keys', () => {
  assert.deepEqual(typedGrammarContentIssues(details), []);
  const typed = details.weeks.flatMap((week) => week.grammar.practice.items).filter((entry) => entry.options.length === 0 && entry.step !== 'Use it');
  // 57 before Task 49, plus 12 Verb forms items and the typed W1 Light/Remember items.
  assert.equal(typed.length, 72);
  assert.equal(new Set(typed.map((entry) => entry.hint)).size, typed.length, 'every item has distinct guidance');
  for (const entry of typed) {
    assert.notEqual(entry.hint, GENERIC_GRAMMAR_HINT);
    assert.doesNotMatch(entry.hint, /\bP[1-4]:/);
  }
});

test('shared contraction equivalence covers future weeks and every auxiliary pair', () => {
  const samples = [
    ["'ll help", 'will help'], ["I'll help", 'I will help'], ["'m going", 'am going'],
    ["she's ready", 'she is ready'], ["she's finished", 'she has finished'],
    ["they're here", 'they are here'], ["I've finished", 'I have finished'],
    ["I'd left", 'I had left'], ["I'd go", 'I would go'],
    ["don't go", 'do not go'], ["can't go", 'cannot go'],
  ];
  for (const week of Array.from({ length: 32 }, (_value, index) => index + 1)) {
    const synthetic = { id: `W${week}-future`, step: 'Complete', prompt: 'I ___ (help) you.', key: "'ll help", accepted: ['will help'], options: [], hint: 'This is an offer now. Which future form do we use?' };
    for (const [contracted, full] of samples) {
      assert.equal(markFixedGrammarAnswer({ ...synthetic, key: contracted, accepted: [full] }, contracted.toUpperCase().replace(/'/g, '’')), true, `Week ${week}: ${contracted}`);
      assert.equal(markFixedGrammarAnswer({ ...synthetic, key: full, accepted: [contracted] }, contracted), true, `Week ${week}: ${full}`);
    }
  }
  assert.ok(grammarKeyVariants('I will help').includes("I'll help"));
});

test('a missing hint fails the content gate instead of falling back to generic guidance', () => {
  const broken = structuredClone(details);
  const offer = broken.weeks[1].grammar.practice.items.find((entry) => entry.id === 'W2-G5');
  delete offer.hint;
  assert.deepEqual(typedGrammarContentIssues(broken), [{ week: 2, id: 'W2-G5', message: 'missing an item-specific first-try hint' }]);
  assert.throws(() => grammarGapHint(offer), /Missing item-specific grammar hint/);
});

test('every apostrophe-initial key joins its contraction to the previous word', () => {
  const typed = details.weeks.flatMap((week) => week.grammar.practice.items);
  let checked = 0;
  for (const entry of typed) {
    for (const key of Array.isArray(entry.key) ? entry.key : [entry.key]) {
      if (!/^['’]/.test(key)) continue;
      checked += 1;
      const sentence = fullSentenceFor(entry.prompt, entry.key);
      assert.doesNotMatch(sentence, /\s['’](?:ll|re|ve|m|s|d)\b/u, `${entry.id}: ${sentence}`);
      assert.equal(grammarAnswerSentence(entry, entry.key), sentence, entry.id);
    }
  }
  assert.ok(checked >= 10, 'the authored bank contains apostrophe-initial keys');
  for (let week = 1; week <= 32; week += 1) {
    const future = { id: `W${week}-future`, step: 'Complete', prompt: 'I think it ___ (be) sunny.', key: "'ll be", accepted: ['will be'], options: [], hint: 'Choose the future form.' };
    assert.equal(fullSentenceFor(future.prompt, future.key), "I think it'll be sunny.", `Week ${week}`);
    assert.equal(grammarAnswerSentence(future, "'ll be"), "I think it'll be sunny.", `Week ${week}`);
  }
});

test('Week 2 opinion feedback keeps the learner form, gives a non-corrective tip and shows their sentence', () => {
  const opinion = item('W2-E2');
  const accepted = markFixedGrammarAnswer(opinion, 'is going to be');
  assert.equal(accepted, true);
  assert.equal(
    learnerGrammarPraise(opinion, 'is going to be'),
    "You used going to: is going to be. Tip: with I think, we usually use will for an opinion: I think it'll be sunny.",
  );
  assert.equal(learnerGrammarPraise(opinion, 'Is going to be'), learnerGrammarPraise(opinion, 'is going to be'));
  assert.equal(grammarAnswerSentence(opinion, "'ll be"), "I think it'll be sunny at the weekend.");
  assert.equal(grammarAnswerSentence(opinion, 'will be'), 'I think it will be sunny at the weekend.');
  assert.equal(grammarAnswerSentence(opinion, 'is going to be'), 'I think it is going to be sunny at the weekend.');
  for (const answer of ["'ll be", 'will be', 'is going to be']) assert.equal(markFixedGrammarAnswer(opinion, answer), true, answer);
});

test('Week 2 time-clause feedback explains the accepted present perfect without correcting it', () => {
  const timeClause = item('W2-E3');
  assert.equal(markFixedGrammarAnswer(timeClause, 'have landed'), true);
  assert.equal(
    learnerGrammarPraise(timeClause, 'have landed'),
    'You used the present perfect: have landed. It shows the landing is finished first. Tip: we often use the present simple after after, when and as soon as: Call me after you land.',
  );
  assert.equal(grammarAnswerSentence(timeClause, 'have landed'), 'Call me after you have landed.');
  assert.equal(grammarAnswerSentence(timeClause, "'ve landed"), "Call me after you've landed.");
  assert.equal(learnerGrammarPraise(timeClause, 'Have landed'), learnerGrammarPraise(timeClause, 'have landed'));
});

test('typed grammar feedback keeps the lowercase correct code and exact Full sentence label', () => {
  const source = readFileSync(new URL('../../components/b1b2/GrammarPractice.tsx', import.meta.url), 'utf8');
  assert.ok(source.includes("data-verdict={marked.correct ? 'correct' : marked.nearly ? 'nearly' : 'not-quite'}"));
  assert.ok(source.includes('<p>Full sentence: {correctText}</p>'));
});

test('correct answers of Weeks 1–4 that used to be rejected are accepted; near misses are not', () => {
  const by = new Map(details.weeks.flatMap((week) => week.grammar.practice.items).map((entry) => [entry.id, entry]));
  const right = {
    'W1-VF3': ['went'], 'W1-G1': ['drove'], 'W1-G5': ["didn't sleep", 'did not sleep'],
    'W2-VF1': ["'m not going to tell", 'am not going to tell'],
    'W2-VF2': ['will meet', "'ll meet", 'will be meeting', 'meet'], 'W2-G1': ['will move', "'ll be moving", 'move'],
    'W2-G4': ["won't be coming", 'will not be coming'], 'W2-E1': ['will see', 'will be seeing', 'see'],
    'W2-F2': ["I'm going to visit my parents on Saturday because we arranged it last week."],
    'W2-F3': ["We're going to go to the cinema tonight."],
    'W3-G1': ["'m going to have to work"], 'W3-G2': ["won't have to bring", "didn't have to bring"], 'W3-G3': ["couldn't hear"],
    'W3-F2': ['She speaks three languages.'], 'W3-F3': ['Could I leave early today?', 'May I leave early today?'],
    'W3-G5': [['Can', 'borrow'], ['can', 'borrow']], 'W3-E3': [['Could', 'ask']],
    'W4-F3': ["Thousands of tourists visit the castle every year, so it's always busy."],
  };
  const wrong = {
    'W1-G1': ['drive'], 'W2-G1': ['moved'], 'W3-F2': ['She speak three languages.'],
    'W3-G5': [['Can', 'to borrow'], ['borrow', 'can']], 'W3-E1': ["mustn't", "didn't have to"], 'W3-VF2': ['have to', 'had to'],
    'W4-VF1': ['were spoken'], 'W4-VF3': ['were made'], 'W4-G1': ['was held'], 'W4-E1': ['was grown'], 'W4-E2': ['is directed'],
  };
  for (const [id, answers] of Object.entries(right)) for (const answer of answers) assert.equal(markFixedGrammarAnswer(by.get(id), answer), true, `${id}: ${answer}`);
  for (const [id, answers] of Object.entries(wrong)) for (const answer of answers) assert.equal(markFixedGrammarAnswer(by.get(id), answer), false, `${id}: ${answer}`);
});

test('pilot: five more correct answers are accepted, in the short and the full form', () => {
  for (const [id, answers] of Object.entries({
    'W2-VF1': ["won't ever tell", 'will not ever tell', "I won't ever tell"],
    'W4-VF1': ['are both spoken'],
    'W4-VF3': ['are still being made'],
    'W4-G1': ['is still held', "'s still held"],
    'W4-G3': ['were all taken'],
  })) {
    for (const answer of answers) assert.equal(markFixedGrammarAnswer(item(id), answer), true, `${id}: ${answer}`);
    assert.match(learnerGrammarPraise(item(id), answers[0]), /is also correct/, id);
  }
  assert.equal(markFixedGrammarAnswer(item('W4-G1'), 'is still hold'), false);
});

test('pilot: another correct form is not right and not a mistake; a real mistake still is', () => {
  const other = {
    'W1-G2': ['were going'], 'W2-G2': ['would enjoy', "'d enjoy", "you'd enjoy"], 'W3-VF1': ['used to have to'],
    'W3-VF2': ['has got to', "'s got to"], 'W3-G1': ["'ve got to work", 'have got to work', "I've got to work"],
    'W3-G2': ["needn't bring", 'need not bring', "don't need to bring", 'do not need to bring', "You needn't bring anything. We've got plenty of food."],
    'W3-G4': ['ought to talk'], 'W4-VF2': ['got stolen'], 'W4-G2': ['got delivered'],
  };
  for (const [id, answers] of Object.entries(other)) for (const answer of answers) {
    assert.equal(markFixedGrammarAnswer(item(id), answer), false, `${id}: ${answer}`);
    assert.equal(usesOtherForm(item(id), answer), true, `${id}: ${answer}`);
  }
  for (const [id, answer] of [['W1-G2', 'was going'], ['W3-G1', "'ve got work"], ['W3-G4', 'ought talk'], ['W4-VF2', 'got stole'], ['W4-G3', 'got taken'], ['W3-G2', "don't need bring"], ['W3-G2', "needn't to bring"]]) {
    assert.equal(usesOtherForm(item(id), answer), false, `${id}: ${answer}`);
  }
});

test('pilot: the W2-G3 hint says that before is about the future here', () => {
  assert.equal(grammarGapHint(item('W2-G3')), 'This is about the future, but it comes after before. Which tense do we use?');
});

test('pilot: the W1-C5 question has an answer that needs the present perfect, and no line calls "Did you ever live" wrong English', () => {
  const question = item('W1-C5');
  assert.equal(question.prompt, '"___ you ever ___ in another country?" "No, not yet."');
  assert.equal(fullSentenceFor(question.prompt, question.key), '"Have you ever lived in another country?" "No, not yet."');
  for (const line of [question.reason, question.whyNot['Did ... live'], learnerGrammarPraise(question, 'Have ... lived'), nearlyRightGrammarFeedback(question, 'Did ... live')]) {
    assert.match(line, /not yet/i);
    assert.doesNotMatch(line, /"ever"/i);
  }
});
