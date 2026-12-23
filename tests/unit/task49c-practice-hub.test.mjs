import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PRACTICE_TOOLS, practiceToolByKey, practiceToolHref, practiceToolHrefForHash } from '../../lib/curriculum/practice-tools.mjs';
import { taskBarNextText, weekEndTitle, weekNeededTasksDone } from '../../lib/curriculum/week-tasks.mjs';
import { normalizeErrorPage } from '../../lib/observability/error-labels.mjs';

const read = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');

test('Practice has five tools, each with its own page that keeps the week', () => {
  assert.deepEqual(PRACTICE_TOOLS.map((tool) => tool.key), ['writing', 'speaking', 'pronunciation', 'verb-forms', 'discuss']);
  assert.equal(practiceToolHref('writing'), '/labs/writing');
  assert.equal(practiceToolHref('writing', 3), '/labs/writing?week=3');
  assert.equal(practiceToolByKey('toString'), null);
  assert.equal(practiceToolByKey('unknown'), null);
});

test('old Practice links open the page the section moved to', () => {
  assert.equal(practiceToolHrefForHash('#writing', 1), '/labs/writing?week=1');
  assert.equal(practiceToolHrefForHash('#speaking', 2), '/labs/speaking?week=2');
  assert.equal(practiceToolHrefForHash('#verb-forms'), '/labs/verb-forms');
  assert.equal(practiceToolHrefForHash('#other', 1), null);
  assert.equal(practiceToolHrefForHash('', 1), null);
});

test('the hub loads no tool, and each tool page draws only its own', () => {
  const hub = read('src/app/labs/page.tsx');
  assert.match(hub, /<OpenPracticeToolFromHash week=\{week\} \/>/);
  assert.doesNotMatch(hub, /WritingLab|SpeakingLab|ShadowingLab|ParticipleLabs|loadDraft/);
  const page = read('src/app/labs/[tool]/page.tsx');
  assert.match(page, /if \(!tool\) notFound\(\);/);
  assert.match(page, /<section id=\{tool\.anchor\}/);
});

test('both pages use the same rule for which week a viewer may open', () => {
  for (const file of ['src/app/labs/page.tsx', 'src/app/labs/[tool]/page.tsx']) {
    assert.match(read(file), /loadPracticeWeek\(\(await searchParams\)\.week\)/, file);
  }
  const rule = read('lib/curriculum/practice-week.ts');
  assert.match(rule, /if \(weekParam && !canViewWeek\(viewer\.role, requestedWeek\)\) notFound\(\);/);
  assert.match(rule, /clampToLearnerVisibleWeek\(requestedWeek\)/);
});

test('errors on a Practice tool page are counted under Practice', () => {
  assert.equal(normalizeErrorPage('/labs/verb-forms?week=1'), '/labs');
  assert.equal(normalizeErrorPage('/labs'), '/labs');
  assert.equal(normalizeErrorPage('/labs/a/b'), '/other');
});

test('the end screen shows once speaking, writing, and reading or listening are done', () => {
  const done = { done: true };
  const not = { done: false };
  assert.equal(weekNeededTasksDone({ speaking: done, writing: done, reading: not, listening: done }), true);
  assert.equal(weekNeededTasksDone({ speaking: done, writing: done, reading: done, listening: not }), true);
  assert.equal(weekNeededTasksDone({ speaking: done, writing: done, reading: not, listening: not }), false);
  assert.equal(weekNeededTasksDone({ speaking: not, writing: done, reading: done, listening: done }), false);
  assert.equal(weekNeededTasksDone(null), false);
  // Week 2 opens after the long turn, while Part 3 is still to do.
  const started = { done: false, itemsAnswered: 1 };
  assert.equal(weekNeededTasksDone({ speaking: started, writing: done, reading: done }, { nextOpened: true }), true);
  assert.equal(weekNeededTasksDone({ speaking: started, writing: done, reading: done }), false);
  // A learner who was placed in a later week has not finished this one.
  const none = { done: false, itemsAnswered: 0 };
  assert.equal(weekNeededTasksDone({ speaking: none, writing: none, reading: none, listening: none }, { nextOpened: true }), false);
});

test('the week end screen says a week is open only when the server opened it', () => {
  const page = read('src/app/week/[n]/page.tsx');
  assert.match(page, /nextWeekOpen=\{nextWeekVisible && currentWeek > number\}/);
  assert.match(read('components/b1b2/WeekComplete.tsx'), /nextWeekOpen && tasksLeft === 0 && <p role="status"/);
});

test('"finished" is only for all the tasks; otherwise the title says what is open', () => {
  assert.equal(weekEndTitle({ week: 1, tasksLeft: 0, nextWeekOpen: true }), 'Week 1 finished');
  assert.equal(weekEndTitle({ week: 1, tasksLeft: 1, nextWeekOpen: true }), 'Week 2 is open');
  // Week 4 today: nothing opens after it yet, so it must not say so.
  assert.equal(weekEndTitle({ week: 4, tasksLeft: 2, nextWeekOpen: false }), "You've done what you need for Week 4");
  assert.equal(weekEndTitle({ week: 2, tasksLeft: 1, nextWeekOpen: false }), "You've done what you need for Week 2");
});

test('the last bottom button names the next task', () => {
  assert.equal(taskBarNextText('Next: Listening →'), 'Listening →');
  assert.equal(taskBarNextText('Next: Week overview →'), 'Overview →');
});
