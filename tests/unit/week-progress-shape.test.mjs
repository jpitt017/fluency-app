import { loadAppModule } from '../helpers/load-app-module.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { weekTaskLeftText, weekTaskStatus } from '../../lib/curriculum/week-tasks.mjs';
import { makeWeekProgress } from '../../lib/curriculum/week-progress-shape.mjs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

test('all six task types report saved counts, completion and estimated minutes', () => {
  const progress = makeWeekProgress({
    grammarItemIds: ['g1', 'g1', 'g2'],
    vocabularyItemIds: ['v1', 'v2'],
    grammarQuestionIds: ['g1', 'g2'],
    vocabularyQuestionIds: ['v1', 'v2'],
    inputSubmissions: [{ skill: 'reading' }],
    inputAnswers: [
      { skill: 'reading', item_id: 'r1' },
      { skill: 'reading', item_id: 'r1' },
      { skill: 'reading', item_id: 'gloss-r1' },
      { skill: 'listening', item_id: 'l1' },
      { skill: 'listening', item_id: 'l2' },
      { skill: 'listening', item_id: 'l3' },
      { skill: 'listening', item_id: 'l4' },
      { skill: 'listening', item_id: 'l5' },
      { skill: 'listening', item_id: 'l6' },
      { skill: 'listening', item_id: 'l7' },
      { skill: 'listening', item_id: 'l8' },
      { skill: 'listening', item_id: 'l9' },
      { skill: 'listening', item_id: 'l10' },
    ],
    outputSubmissions: [{ skill: 'speaking' }],
    speakingPart2: true,
    speakingPart3Finished: true,
    writingDone: true,
    readingQuestionIds: Array.from({ length: 10 }, (_, index) => `r${index + 1}`),
    listeningQuestionIds: Array.from({ length: 10 }, (_, index) => `l${index + 1}`),
    readingTotal: 10,
    listeningTotal: 10,
    grammarTotal: 10,
    vocabularyTotal: 10,
  });
  assert.deepEqual(Object.keys(progress), ['grammar', 'vocabulary', 'reading', 'listening', 'speaking', 'writing']);
  assert.equal(progress.grammar.itemsAnswered, 2, 'repeated attempts count one item');
  assert.equal(progress.grammar.done, false, 'a partial set of grammar answers is not complete');
  assert.equal(progress.vocabulary.itemsAnswered, 2);
  assert.equal(progress.vocabulary.done, false, 'a partial set of vocabulary answers is not complete');
  assert.equal(progress.reading.done, true, 'explicit input completion is recognized');
  assert.equal(progress.reading.itemsAnswered, 1, 'gloss attempts and repeated marks are not counted as task questions');
  assert.equal(progress.listening.done, true, 'all ten persisted answers cover a missing completion marker');
  assert.equal(progress.listening.itemsAnswered, 10);
  assert.equal(progress.speaking.itemsAnswered, 2);
  assert.equal(progress.speaking.done, true);
  assert.equal(progress.writing.done, true);
  assert.equal(progress.writing.minutes, 30);
  assert.equal(progress.listening.minutes, 15);
});

test('grammar and vocabulary become done from every required saved item without a finish snapshot', () => {
  const progress = makeWeekProgress({
    grammarItemIds: ['g1', 'g2', 'g2', 'grammar-gloss', 'optional-rewrite'],
    vocabularyItemIds: ['v1', 'v2', 'v2', 'vocabulary-gloss'],
    grammarQuestionIds: ['g1', 'g2'],
    vocabularyQuestionIds: ['v1', 'v2'],
    grammarTotal: 2,
    vocabularyTotal: 2,
  });
  assert.deepEqual(progress.grammar, { done: true, itemsAnswered: 2, total: 2, minutes: 20 });
  assert.deepEqual(progress.vocabulary, { done: true, itemsAnswered: 2, total: 2, minutes: 15 });

  const partial = makeWeekProgress({
    grammarItemIds: ['g1', 'optional-rewrite'],
    vocabularyItemIds: ['v1'],
    grammarQuestionIds: ['g1', 'g2'],
    vocabularyQuestionIds: ['v1', 'v2'],
    grammarTotal: 2,
    vocabularyTotal: 2,
  });
  assert.equal(partial.grammar.done, false);
  assert.equal(partial.vocabulary.done, false);
});

test('an open task says what is still to do when every question has an answer', () => {
  const all = { grammarItemIds: ['g1', 'g2'], grammarQuestionIds: ['g1', 'g2'], grammarTotal: 2, vocabularyTotal: 1 };
  const mistakes = makeWeekProgress({ ...all, grammarUnfixedMistakes: 2 }).grammar;
  assert.deepEqual(mistakes, { done: false, itemsAnswered: 2, total: 2, minutes: 20, mistakesLeft: 2 });
  assert.equal(weekTaskLeftText(mistakes), 'Fix 2 mistakes to finish');
  assert.equal(weekTaskLeftText({ ...mistakes, mistakesLeft: 1 }), 'Fix 1 mistake to finish');
  assert.equal(weekTaskLeftText(makeWeekProgress(all).grammar), null, 'done');
  const open = makeWeekProgress({ ...all, grammarItemIds: ['g1'], grammarUnfixedMistakes: 1 }).grammar;
  assert.equal(weekTaskLeftText(open), '1 of 2 done', 'questions first, then the mistakes');

  const short = makeWeekProgress({ writingWordsLeft: 56 }).writing;
  assert.equal(short.done, false);
  assert.equal(weekTaskStatus(short).label, 'In progress');
  assert.equal(weekTaskLeftText(short), 'Write 56 more words to finish');
  assert.equal(weekTaskLeftText({ wordsLeft: 1 }), 'Write 1 more word to finish');
});

test('dashboard and week overview share the new loader instead of legacy lesson progress', () => {
  const dashboard = read('src/app/dashboard/page.tsx');
  const week = read('src/app/week/[n]/page.tsx');
  const home = read('src/app/page.tsx');
  const data = read('lib/b1b2/data.ts');
  const progressLoader = read('lib/curriculum/week-progress.ts');
  assert.match(dashboard, /loadWeekProgress\(data\.userId, weekNumber\)/);
  assert.match(week, /loadWeekProgress\(viewer\.user\?\.id \?\? null, number\)/);
  // Task 49 (7.69): one home screen, so / sends a signed-in learner to the dashboard.
  assert.match(home, /if \(viewer\.signedIn\) redirect\('\/dashboard'\)/);
  assert.doesNotMatch(progressLoader, /week_skill_completions/, 'task done is independent of the Finish summary snapshot');
  for (const source of [dashboard, home, data]) {
    assert.doesNotMatch(source, /get_learner_dashboard|lesson_progress|skill_levels|weekly_reports/);
  }
  assert.match(dashboard, /reviewCountLine\(review\.queue\.shown, review\.queue\.remaining\)/);
  assert.match(dashboard, /reviewed today/);
});

test('partial progress is not marked complete and minutes are prorated estimates', () => {
  const progress = makeWeekProgress({
    inputAnswers: [{ skill: 'listening', item_id: 'l1' }, { skill: 'listening', item_id: 'l2' }],
    listeningQuestionIds: Array.from({ length: 10 }, (_, index) => `l${index + 1}`),
    listeningTotal: 10,
  });
  assert.deepEqual(progress.listening, { done: false, itemsAnswered: 2, total: 10, minutes: 3 });
  assert.deepEqual(progress.writing, { done: false, itemsAnswered: 0, total: 1, minutes: 0 });
});

test('speaking needs both the long turn and a finished discussion, in either order', () => {
  assert.deepEqual(makeWeekProgress({}).speaking, { done: false, itemsAnswered: 0, total: 2, minutes: 0 });
  assert.deepEqual(makeWeekProgress({ speakingPart2: true }).speaking, { done: false, itemsAnswered: 1, total: 2, minutes: 8 });
  assert.deepEqual(makeWeekProgress({ speakingPart3Finished: true }).speaking, { done: false, itemsAnswered: 1, total: 2, minutes: 8 });
  assert.deepEqual(makeWeekProgress({ speakingPart2: true, speakingPart3Finished: true }).speaking, { done: true, itemsAnswered: 2, total: 2, minutes: 15 });
  assert.equal(makeWeekProgress({ outputSubmissions: [{ skill: 'speaking' }] }).speaking.done, false, 'a stale marker alone cannot complete speaking');
});

test('the dashboard counts an unchecked Fix as answered and never as a mistake', async () => {
  const details = JSON.parse(readFileSync('supabase-b1-b2/content/curriculum/weeks-01-04-details.json', 'utf8'));
  const items = details.weeks[0].grammar.practice.items.filter((item) => item.step !== 'Use it');
  const right = items.filter((item) => item.id !== 'W1-F1').map((item, index) => ({ item_id: item.id, answer: item.key, correct: true, created_at: new Date(index).toISOString() }));
  const load = async (rows) => {
    const query = (data) => {
      const chain = new Proxy({}, { get: (_target, key) => (key === 'then' ? (resolve) => resolve({ data, error: null }) : () => chain) });
      return chain;
    };
    const client = {
      auth: { getUser: async () => ({ data: { user: { id: 'learner' } } }) },
      from: (table) => query(table === 'week_grammar_attempts' ? [...right, ...rows] : []),
    };
    const { loadWeekProgress } = await loadAppModule('lib/curriculum/week-progress.ts', {
      '@/utils/supabase/server': { createServerSupabase: async () => client },
    });
    return (await loadWeekProgress('learner', 1)).grammar;
  };
  const row = (item_id, correct = true, answer = 'I went to live in Leeds in 2023.') => ({ item_id, answer, correct, created_at: new Date(1e6).toISOString() });
  const open = await load([]);
  assert.equal(open.done, false);
  const unchecked = await load([row('unchecked:W1-F1')]);
  assert.deepEqual([unchecked.done, unchecked.itemsAnswered], [true, unchecked.total]);
  assert.equal((await load([row('other:W1-F1')])).done, false, 'one more try is offered first');
  // A real mistake is still open until it goes through "Fix your mistakes", checked or not.
  const wrong = [row('W1-F1', false, 'I moved at Leeds.'), row('W1-F1', false, 'I moved at Leeds.')];
  assert.equal((await load(wrong)).done, false);
  assert.equal((await load([...wrong, row('unchecked:fix:W1-F1')])).done, true);
});
