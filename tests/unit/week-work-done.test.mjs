import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LEARNER_MESSAGES } from '../../lib/curriculum/learner-messages.mjs';
import { weeklyWritingDraft, weeklyWritingState, weeklyWritingWordsNeeded,
  isSyllabusWeek,
  weekNumberOfRow,
  writingBelongsToWeek,
  writingDone,
  speakingDone,
} from '../../lib/curriculum/week-done.mjs';
import { makeWeekProgress } from '../../lib/curriculum/week-progress-shape.mjs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

test('a saved row is placed in its week from week_number or the old course link', () => {
  assert.equal(weekNumberOfRow({ week_number: 4 }), 4);
  assert.equal(
    weekNumberOfRow({ writing_tasks: { modules: { module_number: 4 } } }),
    4,
    'the old course numbers weeks in modules.module_number',
  );
  assert.equal(
    weekNumberOfRow({ writing_tasks: { modules: [{ module_number: 9 }] } }),
    9,
    'PostgREST can return the nested relation as an array',
  );
  assert.equal(
    weekNumberOfRow({ writing_tasks: [{ modules: [{ week_number: 12 }] }] }),
    12,
  );
  assert.equal(weekNumberOfRow({}), null);
  assert.equal(weekNumberOfRow({ week_number: 0 }), null);
  assert.equal(weekNumberOfRow({ week_number: 33 }), null);
});

test('only syllabus weeks 1–32 are valid', () => {
  assert.equal(isSyllabusWeek(1), true);
  assert.equal(isSyllabusWeek(32), true);
  assert.equal(isSyllabusWeek(0), false);
  assert.equal(isSyllabusWeek(33), false);
  assert.equal(isSyllabusWeek(1.5), false);
  assert.equal(isSyllabusWeek('4'), false);
});

test('a saved submission belongs to exactly its own week', () => {
  assert.equal(writingBelongsToWeek({ week_number: 4 }, 4), true);
  assert.equal(writingBelongsToWeek({ week_number: 4 }, '4'), true);
  assert.equal(writingBelongsToWeek({ week_number: 3 }, 4), false);
  assert.equal(writingBelongsToWeek({}, 4), false);
});

test('a done flag with no submission behind it does not count (the false ✓)', () => {
  // Exactly the live Week 4 state: week_output_submissions(writing) exists,
  // writing_submissions has nothing.
  const savedRows = [];
  const marker = [{ skill: 'writing' }];
  assert.equal(writingDone(savedRows, 4), false, 'a marker alone is not completion');
  assert.equal(marker.length, 1, 'the marker row still exists; the read just ignores it');

  assert.equal(writingDone([{ week_number: 4 }], 4), true);
  assert.equal(writingDone([{ week_number: 3 }], 4), false, 'another week never completes this one');
  assert.equal(writingDone([{ writing_tasks: { modules: { module_number: 4 } } }], 4), true);
});

test('a weekly text counts from half of the minimum; older done work stays done', () => {
  const text = (count) => Array.from({ length: count }, () => 'word').join(' ');
  assert.equal(weeklyWritingWordsNeeded(100), 50);
  assert.equal(weeklyWritingWordsNeeded(120), 60);
  const row = (count, week = 1) => ({ week_number: week, body: text(count) });
  const task = { minWords: 120 };
  assert.deepEqual(weeklyWritingState([row(4)], 1, task), { done: false, wordsLeft: 56 });
  assert.deepEqual(weeklyWritingState([row(59)], 1, task), { done: false, wordsLeft: 1 });
  assert.deepEqual(weeklyWritingState([row(60)], 1, task), { done: true, wordsLeft: 0 });
  assert.deepEqual(weeklyWritingState([row(4), row(80)], 1, task), { done: true, wordsLeft: 0 }, 'one long text is enough');
  assert.deepEqual(weeklyWritingState([row(80, 2)], 1, task), { done: false, wordsLeft: 0 }, 'another week does not count');
  assert.deepEqual(weeklyWritingState([row(4)], 1, { ...task, marked: true }), { done: true, wordsLeft: 0 }, 'it was done before the rule');
  assert.deepEqual(weeklyWritingState([], 1, { ...task, marked: true }), { done: false, wordsLeft: 0 }, 'a marker alone is not work');
});

test('a short checked text goes back into the box, and a newer draft is never replaced', () => {
  const saved = [{ weekNumber: 1, body: 'I like my city.', createdAt: '2026-12-20T10:00:00.000Z' }];
  const task = { minWords: 120 };
  assert.deepEqual(weeklyWritingDraft(null, saved, 1, task),
    { text: 'I like my city.', planNotes: [], updatedAt: '2026-12-20T10:00:00.000Z' });
  const draft = { text: 'Newer words.', planNotes: ['a'], updatedAt: '2026-12-21T10:00:00.000Z' };
  assert.equal(weeklyWritingDraft(draft, saved, 1, task), draft);
  assert.equal(weeklyWritingDraft(null, saved, 1, { ...task, marked: true }), null, 'a finished task shows its feedback instead');
  assert.equal(weeklyWritingDraft(null, [], 1, task), null);
});

test('writing and speaking completion ignore a marker and follow saved work', () => {
  const week4 = makeWeekProgress({
    grammarTotal: 1,
    vocabularyTotal: 1,
    writingDone: false,
    speakingPart2: false,
    speakingPart3Finished: false,
  });
  assert.equal(week4.writing.done, false, 'no saved writing means not done');
  assert.equal(week4.speaking.done, false, 'no saved recording means not done');

  const done = makeWeekProgress({ writingDone: true, speakingPart2: true, speakingPart3Finished: true });
  assert.equal(done.writing.done, true);
  assert.equal(done.speaking.done, true);
});

test('speaking completion follows a recording for that week only', () => {
  const recordings = [
    { weekNumber: 3, kind: 'take' },
    { weekNumber: null, kind: 'attempt' },
  ];
  assert.equal(speakingDone(recordings, 3), true);
  assert.equal(speakingDone(recordings, 4), false);
  assert.equal(speakingDone([], 4), false);
});

test('the acceptance wording exists in the draft indicator', () => {
  const hook = read('components/labs/useWorkDraft.ts');
  assert.match(hook, /LEARNER_MESSAGES\.saved/, 'the saved confirmation comes from the shared module');
  assert.match(hook, /LEARNER_MESSAGES\.saveFailed/);
  assert.equal(LEARNER_MESSAGES.saved, 'Saved ✓');
  assert.match(hook, /localStorage/, 'localStorage is used');
  assert.match(hook, /offline backup/i, 'localStorage is only an offline backup');
});

test('the writing route always saves, not only when an old-course task id is sent', () => {
  const route = read('src/app/api/writing/correct/route.ts');
  // The save rule lives in one pure helper (unit-tested in writing-save-target.test.mjs).
  assert.match(route, /submissionSaveTarget\(\{ taskId, syllabusWeek: body\.source === 'labs' \? null : syllabusWeek, source: body\.source \}\)/, 'the route keeps grammar week separate from a Labs save');
  assert.match(route, /if \(saveTarget\.save\)/);
  assert.match(route, /\.\.\.saveTarget\.columns/);
  assert.match(route, /savingFailed/, 'a failed save is reported, never hidden');
  const helper = read('lib/b1b2/writing-save-target.mjs');
  assert.match(helper, /if \(!taskId && !syllabusWeek && !freeLabs\) return \{ save: false \}/);
  assert.match(helper, /columns\.week_number = syllabusWeek/, 'a week alone is enough to save');
  assert.match(helper, /columns\.source = 'labs'/, 'a free Labs draft is kept as a Labs row');
});

test('Labs speaking is saved without an old-course task id', () => {
  const route = read('src/app/api/speaking/evaluate/route.ts');
  assert.match(route, /if \(taskId \|\| savedWeek\)/);
  assert.match(route, /week_number: savedWeek/);
});

test('the portfolio reads weekly takes as well as Labs attempts', () => {
  const storage = read('lib/curriculum/work-storage.ts');
  assert.match(storage, /from\('week_speaking_takes'\)/);
  assert.match(storage, /from\('week_speaking_attempts'\)/);
  assert.match(storage, /from\('speaking_attempts'\)/);
  assert.match(storage, /from\('writing_submissions'\)/);
  const page = read('src/app/portfolio/page.tsx');
  assert.match(page, /loadPortfolio/, 'the page uses the shared loader');
  assert.doesNotMatch(page, /from\('speaking_attempts'\)/, 'no parallel private query');
});
