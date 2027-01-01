// The Week 5 speaking and writing: the texts the teacher approved in
// docs/plans/week-5-speaking-writing.md, the safety notes, the questions before
// Draft 2, the Review hints, and nothing in the browser while Week 5 is a draft.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { auditWeekContent } from '../../scripts/check-week-content.mjs';
import { BROWSER_CONTENT, planPhrases, publishedSpeakingRoutes } from '../../scripts/build-browser-content.mjs';
import { speakingRoutes } from '../../lib/curriculum/content/speaking-routes.mjs';
import { speakingSupport } from '../../lib/curriculum/content/speaking-support.mjs';
import { vocabularyExercises } from '../../lib/curriculum/content/vocabulary-exercises.mjs';
import { vocabularyReview } from '../../lib/curriculum/content/vocabulary-review.mjs';
import { weekDetails } from '../../lib/curriculum/content/week-details.mjs';
import { validDiscussAndDecide } from '../../lib/curriculum/discuss-decide.mjs';
import { getWeekContentStatus } from '../../lib/curriculum/week-content-status.mjs';
import { loadAppModule } from '../helpers/load-app-module.mjs';

const read = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
const plan = read('docs/plans/week-5-speaking-writing.md');
/** A model text between its marks in the approved file. */
const approved = (name) => plan.split(`<!-- ${name} -->`)[1].split(`<!-- /${name} -->`)[0].replace(/^> ?/gm, '').trim();
const wordsIn = (text) => text.split(/\s+/).filter((word) => /[a-z0-9]/i.test(word)).length;

const week = weekDetails.weeks.find(({ number }) => number === 5);
const { speaking, writing, conversation } = week;
const route = speakingRoutes.weeks.find((entry) => entry.week === 5);
const support = speakingSupport.weeks.find((entry) => entry.week === 5);
const plain = (value) => JSON.parse(JSON.stringify(value));

test('the two models are the approved texts, with the agreed length', () => {
  assert.equal(speaking.model, approved('talk'));
  assert.equal(writing.modelAnswer, approved('post'));
  assert.equal(wordsIn(speaking.model), 141);
  assert.equal(wordsIn(writing.modelAnswer), 177);
  assert.equal(writing.modelAnswer.split('\n\n').length, 4);
});

test('the talk: the same task and plan points everywhere, and the model parts are the model', () => {
  assert.equal(route.prompt, speaking.prompt);
  const steps = route.route.map(({ step }) => step);
  assert.equal(steps.length, 5);
  assert.deepEqual(support.planNotes, steps);
  assert.equal(speaking.cueCard, steps.join(' · '));
  assert.equal(support.modelParts.map(({ text }) => text).join(' '), speaking.model);
  assert.deepEqual([...new Set(support.modelParts.flatMap(({ cuePoints }) => cuePoints))], steps);
  for (const phrase of support.noticePhrases) assert.ok(speaking.model.includes(phrase), phrase);
  for (const phrase of support.distractors) assert.ok(!speaking.model.includes(phrase), phrase);
  for (const { chunk } of speaking.shadowingChunks) assert.ok(speaking.model.includes(chunk.replace(/\.$/, '')), chunk);
  assert.equal(support.focusQuestion.options[support.focusQuestion.answerIndex], "The speaker's coat was in her car.");
});

test('"at least" is in every place that says what to include', () => {
  assert.deepEqual(route.checklist.filter((line) => line.startsWith('at least')).length, 3);
  for (const text of ['at least two guesses', 'at least one thing', 'at least two Week 5 words']) {
    assert.ok(speaking.onTarget.includes(text), text);
    assert.ok(route.checklist.some((line) => line.includes(text)), text);
  }
  const must = writing.requiredPoints.join('; ');
  for (const text of [/at least two guesses, each with a reason/i, /at least one thing that someone said or told/i, /one clear question/i, /at first or apparently/i, /at least three Week 5 words/i]) {
    assert.match(must, text);
    assert.match(writing.onTarget, text);
  }
});

test('the discussion is about the aunt, in both places, and the Labs keep the phone', () => {
  const part = speaking.parts.discussAndDecide;
  assert.ok(validDiscussAndDecide(part));
  for (const key of ['topic', 'options', 'decisionTask', 'openingLine']) assert.deepEqual(conversation[key], part[key], key);
  assert.match(JSON.parse(read('supabase-b1-b2/content/curriculum/part3-sets.json')).weeks.find((entry) => entry.week === 5).topic, /phone/i);
});

test('the content check finds nothing missing in the speaking or the writing', () => {
  const { missing } = auditWeekContent({
    syllabus: { weeks: [{ number: 5 }] },
    statuses: { weeks: [{ week: 5, status: 'draft' }] },
    details: { ...weekDetails, weeks: [week] },
    vocabulary: vocabularyExercises, speakingSupport, speakingRoutes,
  });
  assert.deepEqual(missing.filter(({ section }) => /speak|writ|conversation|starter|support level/i.test(section)), []);
});

test('the safety notes: the talk says "say", the post says "write"', async () => {
  const end = 'real passwords, bank details or other people\'s full names.';
  assert.equal(route.safetyNote, `Don't say ${end}`);
  assert.equal(writing.safetyNote, `Don't write ${end}`);
  const { default: Card } = await loadAppModule('components/b1b2/SpeakingPlanCard.tsx');
  const card = (given) => renderToStaticMarkup(createElement(Card, { part: 'part2', goal: 'x', route: given, supportLevel: 'help' })).replaceAll('&#x27;', "'");
  assert.ok(card(route).includes(route.safetyNote));
  const week4 = speakingRoutes.weeks.find((entry) => entry.week === 4);
  assert.ok(!card(week4).includes('bank details'), 'Weeks 1–4 are unchanged');
});

test('learners get the safety note (Week 5) and two questions before Draft 2 (Weeks 1–5)', async () => {
  const { loadLearnerWeek } = await loadAppModule('lib/curriculum/learner-week.ts', {
    '@/utils/supabase/server': { createServerSupabase: async () => null },
  });
  const five = await loadLearnerWeek(5);
  assert.equal(five.writingSafetyNote, writing.safetyNote);
  assert.deepEqual(plain(five.writingRevisionQuestions), [
    "Does every must, might and can't have a subject? (It must be…, not Must be…)",
    'Did you write "told me" or "said", not "said me"?',
  ]);
  const starts = { 1: ['Does one sentence', 'With a finished time'], 2: ['Did you use the present', 'Did you give a day'], 3: ['Does each rule', "Did you use one of this week's linkers"], 4: ['Did you use the passive', 'Is each comparison'] };
  for (const number of [1, 2, 3, 4]) {
    const shown = await loadLearnerWeek(number);
    const { reviseAndRetryFocus } = weekDetails.weeks.find((entry) => entry.number === number).writing;
    assert.equal(shown.writingSafetyNote, null);
    assert.deepEqual(plain(shown.writingRevisionQuestions), reviseAndRetryFocus);
    assert.equal(reviseAndRetryFocus.length, 2);
    starts[number].forEach((start, index) => assert.ok(reviseAndRetryFocus[index].startsWith(start), `week ${number}: ${start}`));
  }
  // Both pages that show the task give it both.
  for (const page of ['src/app/week/[n]/[task]/page.tsx', 'src/app/labs/[tool]/page.tsx']) {
    assert.match(read(page), /writingSafetyNote/);
    assert.match(read(page), /writingRevisionQuestions/);
  }
});

test('Review: the two one-word gaps show the first letter, and still practise one word', async () => {
  const source = await loadAppModule('lib/curriculum/review-practice-answer.ts', { './open-answer-check': { judgeOpenAnswer: async () => { throw new Error('no AI here'); } } });
  for (const [id, letter, key] of [['VR-W5-virus-2', 'v', 'virus'], ['VR-W5-password-2', 'p', 'password']]) {
    const item = vocabularyReview.items.find((entry) => entry.id === id);
    assert.ok(item.prompt.includes(`___ (1 word, starts with ${letter})`), item.prompt);
    assert.ok(item.key.startsWith(letter));
    const { result } = await source.reviewPracticeAnswer({ client: null, itemId: id, answer: 'code', again: false, marked: { correct: false, nearly: false, feedback: '', correctSentence: '' } });
    assert.deepEqual([result.fixedWord, result.feedback], [true, `The word we practise here is: ${key}.`]);
  }
});

test('Week 5 is a draft, and no list for the browser holds its plan', () => {
  assert.equal(getWeekContentStatus(5), 'draft');
  assert.ok(publishedSpeakingRoutes().weeks.every((entry) => entry.week <= 4));
  // The mixed list of plan phrases has no week numbers, so compare it with and without Week 5.
  const without = { ...speakingRoutes, weeks: speakingRoutes.weeks.filter((entry) => entry.week !== 5) };
  assert.deepEqual(planPhrases(), planPhrases(without));
  const lists = JSON.stringify(Object.values(BROWSER_CONTENT).map((build) => build()));
  for (const text of [speaking.prompt, writing.prompt, writing.safetyNote, 'if this happens to you', ...route.route.map(({ language }) => language)]) assert.ok(!lists.includes(text), text);
});
