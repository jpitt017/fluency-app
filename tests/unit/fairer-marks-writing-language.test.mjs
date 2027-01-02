// The writing Language mark is settled after the second AI check. Offline.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { leavesDoubt } from '../../lib/b1b2/possible-mistake.mjs';
import { verifiedWritingFeedback } from '../../lib/b1b2/verify-writing-feedback.ts';
import { consistentWritingLanguageScore, sentenceRanges, sentencesWithMistakes } from '../../lib/b1b2/writing-language-score.mjs';
import { MARKS_ANSWERS } from '../../scripts/real-model-eval/marks-answers.mjs';

const textOf = (id) => MARKS_ANSWERS.find((item) => item.id === id).text;
const KEYS = ['content', 'communicative_achievement', 'organisation', 'language'];
const fix = (original, corrected_sentence, explanation = 'Use the correct word here.', error_category = 'tense') => ({ original, corrected_sentence, explanation, error_category, severity: 'moderate' });
const raw = (language, corrections = [], other = 5) => ({ corrections, areas: Object.fromEntries(KEYS.map((key) => [key, { score: key === 'language' ? language : other, strength: 'Clear.', improvement: '' }])) });

const REAL = { original_correct: 'no', corrected_correct: 'yes', same_meaning: 'yes' };
const FALSE = { original_correct: 'yes', corrected_correct: 'yes', same_meaning: 'yes' };
const DOUBT = { original_correct: 'no', corrected_correct: 'no', same_meaning: 'yes' };
const checker = (verdict) => ({ chat: { completions: { create: async ({ messages }) => {
  if (verdict === 'offline') throw new Error('offline');
  const { edits } = JSON.parse(messages[1].content.slice(messages[1].content.indexOf('\n') + 1));
  return { choices: [{ message: { content: JSON.stringify({ edits: edits.map((edit) => ({ id: edit.id, ...(typeof verdict === 'function' ? verdict(edit) : verdict) })) }) } }], usage: {} };
} } } });
const check = async (text, reply, verdict = REAL, proposalsComplete = true) => {
  const { validated } = await verifiedWritingFeedback(checker(verdict), reply, text, { weekNumber: 1, targetLevel: 'B1' }, { proposalsComplete });
  return { mark: validated.areas.language.score, validated };
};

const STRONG = textOf('writing-strong');
const HARDER = textOf('writing-strong-harder');
const MIDDLE = textOf('writing-middle');
const FALSE_FIX = fix('I swallowed half the pool', 'I swallowed half the water', 'Use water, because you swallow water.', 'other');
const PAST = 'Use would have + past participle for an unreal past result: would have happened.';

test('a correct text goes from 4 to 5, also when the second check removed a false correction', async () => {
  assert.equal((await check(STRONG, raw(4))).mark, 5);
  const { mark, validated } = await check(STRONG, raw(4, [FALSE_FIX, fix('..., and very grateful to Rosa.', '..., and very grateful to Rosa.')]), FALSE);
  assert.equal(validated.allCorrections.length, 0);
  assert.equal(mark, 5);
});

test('a text with an open doubt, or with a correction, stays 4', async () => {
  const doubt = await check(STRONG, raw(4, [FALSE_FIX]), DOUBT);
  assert.equal(doubt.validated.possibleMistake, true);
  assert.equal(doubt.mark, 4);
  const shown = await check(HARDER, raw(4, [fix('none of this would happen', 'none of this would have happened', PAST)]));
  assert.ok(shown.validated.allCorrections.length > 0);
  assert.equal(shown.mark, 4);
});

test('a failed check changes nothing', async () => {
  assert.equal((await check(STRONG, raw(4, [FALSE_FIX]), 'offline')).mark, 4);
  assert.equal((await check(STRONG, raw(4), REAL, false)).mark, 4, 'an earlier check did not finish');
  assert.equal((await check(HARDER, raw(3), REAL, false)).mark, 3);
  // Without news of the earlier checks there is no extra mark.
  const { validated } = await verifiedWritingFeedback(checker(REAL), raw(4), STRONG, { weekNumber: 1 });
  assert.equal(validated.areas.language.score, 4);
});

test('a failed second reading of two refused changes also changes nothing', async () => {
  let calls = 0;
  const groq = { chat: { completions: { create: async (params) => {
    calls += 1;
    if (calls > 1) throw new Error('offline');
    return checker(FALSE).chat.completions.create(params);
  } } } };
  const text = HARDER;
  const reply = raw(3, [fix('none of this would happen', 'none of this would have happened', PAST), fix('the best years of my life', 'the best years in my life', 'Use in with life here: in my life.', 'preposition')]);
  const result = await verifiedWritingFeedback(groq, reply, text, { weekNumber: 1 }, { proposalsComplete: true });
  assert.ok(calls > 1, 'the two changes are read again');
  assert.equal(result.everyCheckFinished, false);
  assert.equal(result.validated.areas.language.score, 3);
});

test('two small mistakes in harder grammar: 3 goes to 4, and never to 5', async () => {
  const two = [fix('asked me if would I consider', 'asked me if I would consider', 'After if in a reported question, the subject comes first: I would consider.', 'word_order'), fix('none of this would happen', 'none of this would have happened', PAST)];
  assert.equal((await check(HARDER, raw(3, two))).mark, 4);
  assert.equal((await check(HARDER, raw(3, two), DOUBT)).mark, 4, 'two doubts in eleven sentences');
  assert.equal((await check(STRONG, raw(3))).mark, 4, 'one mark at most');
});

test('the middle answer with its 8 corrections stays 3, also when the second check is not sure', async () => {
  const eight = [
    fix('I use to spend', 'I used to spend', 'Use used to for a past habit: used to spend.'),
    fix("I didn't saw", "I didn't see", 'Use the base verb after didn\'t: see.'),
    fix('my wife finded', 'my wife found', 'The past simple of find is found.'),
    fix("we didn't knew nobody", "we didn't know anybody", 'Use the base verb after didn\'t: know anybody.'),
    fix('he missed to his friends', 'he missed his friends', 'Use miss without to.', 'preposition'),
    fix('they explained us how', 'they explained to us how', 'Use explain to somebody.', 'preposition'),
    fix('we have make', 'we have made', 'Use have + past participle: have made.'),
    fix('My childrens play', 'My children play', 'The plural of child is children.', 'other'),
  ];
  for (const verdict of [REAL, DOUBT]) assert.equal((await check(MIDDLE, raw(3, eight), verdict)).mark, 3);
});

test('0, 1, 2 and 5 stay, a missing mark stays missing, and a short correct text stays 4', async () => {
  assert.equal((await check(textOf('writing-weak'), raw(2, [], 4))).mark, 2);
  for (const score of [0, 1, 2, 5]) assert.equal((await check(STRONG, raw(score, [], Math.min(5, score + 2)))).mark, score);
  assert.equal((await check(STRONG, raw(null))).mark, null);
  const short = STRONG.split('\n\n').slice(2).join('\n\n');
  assert.ok(short.split(/\s+/).length < 80);
  assert.equal((await check(short, raw(4))).mark, 4);
  assert.equal((await check(short, raw(3))).mark, 3);
});

test('the limit of 2 above the lowest mark still holds', async () => {
  const reply = raw(4);
  reply.areas.content.score = 2;
  assert.equal((await check(STRONG, reply)).mark, 4);
});

const evidence = { text: 'One is here. Two is here. Three is here. Four is here.', wordCount: 80, everyCheckFinished: true, shown: [], doubted: [], refused: [], possibleMistake: false, knownErrorLeft: false, highest: 5 };
const score = (from, change) => consistentWritingLanguageScore(from, { ...evidence, ...change });

test('the limits: 80 words, and one sentence in four', () => {
  assert.equal(score(4, {}), 5);
  assert.equal(score(4, { wordCount: 79 }), 4);
  assert.equal(score(4, { knownErrorLeft: true }), 4);
  const one = [{ original: 'One is' }];
  assert.equal(score(3, { shown: one }), 4);
  assert.equal(score(3, { shown: one, doubted: [{ original: 'is here', at: 4, end: 11 }] }), 4, 'two mistakes in one sentence');
  assert.equal(score(3, { shown: one, doubted: [{ original: 'Two is' }] }), 3);
  assert.equal(score(3, { shown: one, refused: [{ reason: 'unexplained_change', original: 'Two is', corrected: 'Two are' }] }), 3, 'nobody cleared this one');
  assert.equal(score(3, { shown: one, refused: [{ reason: 'not_in_text', original: 'Six is', corrected: 'Six are' }, { reason: 'no_change', original: 'Two is', corrected: 'Two is' }] }), 4);
  assert.equal(score(3, { shown: [{ original: 'not there' }, { original: 'not here' }] }), 3, 'a mistake with no clear place still counts');
});

test('a refused correction leaves a doubt unless it changed nothing or the words are right', () => {
  assert.equal(leavesDoubt({ reason: 'unexplained_change', original: 'a book', corrected: 'the book' }), true);
  assert.equal(leavesDoubt({ reason: 'overlap', original: 'a book', corrected: 'the book' }), true);
  for (const reason of ['not_in_text', 'no_change', 'not_error', 'already_fixed']) assert.equal(leavesDoubt({ reason, original: 'a book', corrected: 'the book' }), false, reason);
  assert.equal(leavesDoubt({ reason: 'unexplained_change', original: 'a book', corrected: 'a book' }), false);
});

test('sentences: a greeting, a name and "Mr." are not sentences', () => {
  assert.equal(sentenceRanges('Dear Ana,\n\nI met Mr. Smith at 9 a.m. today. We talked!\n\nBest wishes,\nLuis').length, 2);
  assert.equal(sentenceRanges(STRONG).length, 11);
  assert.deepEqual(sentencesWithMistakes('He go home and she go home', [{ original: 'He go' }, { original: 'she go' }]), { wrong: 1, total: 1 });
});

test('the learner route uses the rule before the mark is saved and sent', () => {
  const route = readFileSync('src/app/api/writing/correct/route.ts', 'utf8');
  assert.match(route, /proposalsComplete = !proposed\.fallbackUsed && !proposed\.incomplete;/);
  assert.match(route, /if \(proposalsComplete\) await writeEvalCache/);
  const settled = route.indexOf('validationOptions, { proposalsComplete });');
  assert.ok(settled > 0 && settled < route.indexOf('grammar_accuracy: validated.areas.language.score') && settled < route.lastIndexOf('areas: validated.areas'));
});
