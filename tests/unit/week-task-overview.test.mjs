import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  WEEK_TASKS,
  WEEK_OVERVIEW_ANCHOR,
  nextWeekTask,
  weekTaskByKey,
  weekTaskHref,
  weekTaskHrefForHash,
  weekTaskNeededText,
  weekTaskStatus,
  weekUnlockLead,
  weekTaskMinutesText,
  ACTION_BUTTON_CLASS,
  SECONDARY_ACTION_BUTTON_CLASS,
} from '../../lib/curriculum/week-tasks.mjs';
import { nextTaskAfter } from '../../lib/curriculum/week-practice.mjs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

test('the overview lists the six tasks in tour order, with the dashboard anchors', () => {
  assert.deepEqual(WEEK_TASKS.map((task) => task.key), [
    'grammar', 'vocabulary', 'reading', 'listening', 'speaking', 'writing',
  ]);
  assert.deepEqual(WEEK_TASKS.map((task) => task.anchor), [
    'grammar-practice', 'vocabulary-practice', 'reading-practice',
    'listening-practice', 'speaking-practice', 'writing-practice',
  ]);
  // Rough time labels only: no content carries authored timing.
  for (const task of WEEK_TASKS) {
    assert.equal(typeof task.minutes, 'number');
    assert.ok(task.minutes > 0, `${task.key} needs minutes`);
  }
  assert.equal(weekTaskMinutesText(10), '10 min');
});

test('old one-page links open the right task page', () => {
  // MUST NOT BREAK (task 49): /week/1 and /week/1#speaking-practice.
  for (const task of WEEK_TASKS) {
    assert.equal(weekTaskHrefForHash(1, `#${task.anchor}`), `/week/1/${task.key}`);
    assert.equal(weekTaskHref(1, task.key), `/week/1/${task.key}`);
    assert.equal(weekTaskByKey(task.key), task);
  }
  // An anchor inside a task keeps its place on the new page.
  assert.equal(weekTaskHrefForHash(2, '#reading-questions'), '/week/2/reading#reading-questions');
  // Anything else leaves the week page open.
  for (const hash of ['', '#', `#${WEEK_OVERVIEW_ANCHOR}`, '#nothing', '#constructor', null]) {
    assert.equal(weekTaskHrefForHash(1, hash), null, String(hash));
  }
  assert.equal(weekTaskByKey('constructor'), null);
});

test('every task ends with "Next: … →", and the tour agrees with the finish buttons', () => {
  assert.deepEqual(nextWeekTask(WEEK_TASKS, 'grammar', 1), { label: 'Next: Vocabulary →', href: '/week/1/vocabulary' });
  assert.deepEqual(nextWeekTask(WEEK_TASKS, 'vocabulary', 1), { label: 'Next: Reading →', href: '/week/1/reading' });
  assert.deepEqual(nextWeekTask(WEEK_TASKS, 'reading', 1), { label: 'Next: Listening →', href: '/week/1/listening' });
  assert.deepEqual(nextWeekTask(WEEK_TASKS, 'listening', 1), { label: 'Next: Speaking →', href: '/week/1/speaking' });
  assert.deepEqual(nextWeekTask(WEEK_TASKS, 'speaking', 1), { label: 'Next: Writing →', href: '/week/1/writing' });
  assert.deepEqual(nextWeekTask(WEEK_TASKS, 'writing', 1), { label: 'Next: Week overview →', href: '/week/1' });

  // The finish summaries use nextTaskAfter; the task pages use
  // nextWeekTask. The two must never disagree about where a learner goes next.
  for (const key of ['grammar', 'vocabulary', 'reading', 'listening', 'speaking', 'writing']) {
    assert.deepEqual(nextTaskAfter(key, 1), nextWeekTask(WEEK_TASKS, key, 1));
  }
  assert.deepEqual(nextTaskAfter('grammar', 1, { hasVocabulary: true }), nextWeekTask(WEEK_TASKS, 'grammar', 1));
  assert.deepEqual(nextTaskAfter('grammar', 1, { hasVocabulary: false }).href, '/week/1/reading');
});

test('a status is always in words, and the needed tasks match the unlock rule', () => {
  assert.deepEqual(weekTaskStatus({ done: false, itemsAnswered: 0 }), { key: 'not-started', label: 'Not started' });
  assert.deepEqual(weekTaskStatus({ done: false, itemsAnswered: 2 }), { key: 'in-progress', label: 'In progress' });
  assert.deepEqual(weekTaskStatus({ done: true, itemsAnswered: 0 }), { key: 'done', label: 'Done ✓' });
  // refresh_current_week(): speaking, writing, and reading or listening.
  assert.deepEqual(WEEK_TASKS.filter((task) => weekTaskNeededText(task.key)).map((task) => task.key), ['reading', 'listening', 'speaking', 'writing']);
  assert.equal(weekUnlockLead({ week: 1, currentWeek: 1, nextWeekVisible: true }), 'To open Week 2,');
  assert.equal(weekUnlockLead({ week: 4, currentWeek: 4, nextWeekVisible: false }), 'To finish Week 4,');
  assert.equal(weekUnlockLead({ week: 1, currentWeek: 2, nextWeekVisible: true }), null, 'Week 2 is already open');
  const did = { done: true };
  const needed = { speaking: did, writing: did, reading: did, listening: { done: false } };
  assert.equal(weekUnlockLead({ week: 4, currentWeek: 4, nextWeekVisible: false, progress: needed }), null, 'the page says it is done');
  assert.equal(weekUnlockLead({ week: 4, currentWeek: 4, nextWeekVisible: false, progress: { ...needed, writing: { done: false } } }), 'To finish Week 4,');
});

test('the week page is a short hub that reads the shared saved-progress loader', () => {
  const page = read('src/app/week/[n]/page.tsx');
  const progress = read('lib/curriculum/week-progress.ts');
  assert.match(page, /loadWeekProgress\(viewer\.user\?\.id \?\? null, number\)/);
  assert.match(page, /<WeekTaskCards/);
  assert.match(page, /<OpenWeekTaskFromHash week=\{number\} \/>/);
  assert.match(page, /id=\{WEEK_OVERVIEW_ANCHOR\}/);
  assert.doesNotMatch(page, /<GrammarPractice|<VocabularyPractice|<WritingLab/, 'no task runs on the hub');
  assert.match(read('src/app/dashboard/page.tsx'), /<WeekTaskCards/, 'the dashboard shows the same cards');
  assert.match(progress, /week_grammar_attempts/);
  assert.match(progress, /week_vocabulary_attempts/);
  assert.doesNotMatch(progress, /week_skill_completions/);
});

test('each task has its own page, and a missing task goes back to the week page', () => {
  const page = read('src/app/week/[n]/[task]/page.tsx');
  assert.match(page, /<GrammarPractice/);
  assert.match(page, /<VocabularyPractice/);
  assert.match(page, /skill="reading"/);
  assert.match(page, /skill="listening"/);
  assert.match(page, /id=\{task\.anchor\}/);
  assert.match(page, /if \(!canViewWeek\(viewer\.role, number\)\) notFound\(\)/);
  assert.match(page, /redirect\(`\/week\/\$\{number\}`\)/);
});

test('a disabled button is a readable outline, never a faded colour', () => {
  for (const style of [ACTION_BUTTON_CLASS, SECONDARY_ACTION_BUTTON_CLASS]) {
    assert.doesNotMatch(style, /disabled:opacity/);
    assert.match(style, /disabled:bg-white/);
    assert.match(style, /disabled:text-ink-soft/);
    assert.match(style, /disabled:border-line-strong/);
  }
});

test('the main action is one shared button style in every task', () => {
  assert.ok(ACTION_BUTTON_CLASS.includes('min-h-11'), 'a 44 px minimum touch target');
  assert.ok(ACTION_BUTTON_CLASS.includes('text-sm font-semibold'), 'readable label');
  for (const file of [
    'components/b1b2/GrammarPractice.tsx',
    'components/b1b2/VocabularyPractice.tsx',
    'components/b1b2/WeekInputTask.tsx',
    'components/b1b2/WeekSpeakingSupport.tsx',
    'components/b1b2/PracticeFeedback.tsx',
    'components/b1b2/SentenceBox.tsx',
    'components/b1b2/PersonalSentenceBox.tsx',
    'components/b1b2/GapText.tsx',
  ]) {
    assert.match(read(file), /ACTION_BUTTON_CLASS/, `${file} does not use the shared button`);
  }
  // The shapes that drifted: "Finish and save" was rounded-xl with no text
  // size, and Start recording was a green button of its own.
  const weekInput = read('components/b1b2/WeekInputTask.tsx');
  assert.doesNotMatch(weekInput, /rounded-xl bg-indigo-700/);
  const speaking = read('components/b1b2/WeekSpeakingSupport.tsx');
  assert.doesNotMatch(speaking, /bg-emerald-700/);
  // Stopping a recording is a live control, not the task's main action. With
  // the durable takes flow the recorder moved into RecordButton, so the live
  // Stop control is asserted on the component that owns it.
  const recorder = read('components/b1b2/SpeakingFeedbackDetails.tsx');
  assert.match(recorder, /Stop recording/);
  assert.match(recorder, /bg-rose-600/);
});

test('learner text is at least 14px; 12px is only for labels', () => {
  // `text-xs` is 12px. The only labels that keep it are the speaking
  // transcript markers (e.g. "Week N · speaking"); every readable line is
  // text-sm or larger. How many markers exist follows the speaking flow's
  // shape (three in the first version, one in the durable-takes version);
  // what stays true is that 12px is labels only, and labels stay few.
  const speaking = read('components/b1b2/WeekSpeakingSupport.tsx');
  const smallMarks = speaking.match(/text-xs/g) ?? [];
  assert.ok(smallMarks.length >= 1 && smallMarks.length <= 3, `12px labels stay few: ${smallMarks.length}`);
  for (const line of speaking.split('\n')) {
    if (line.includes('text-xs')) {
      assert.match(line, /uppercase/, `12px is for labels only: ${line.trim()}`);
    }
  }
  for (const file of [
    'src/app/week/[n]/page.tsx',
    'src/app/week/[n]/[task]/page.tsx',
    'components/b1b2/WeekTaskCards.tsx',
    'components/b1b2/TaskBar.tsx',
    'components/b1b2/TaskStepper.tsx',
    'components/b1b2/OptionCards.tsx',
    'components/b1b2/GrammarPractice.tsx',
    'components/b1b2/VocabularyPractice.tsx',
    'components/b1b2/WeekInputTask.tsx',
    'components/b1b2/ListeningSupport.tsx',
    'components/b1b2/ReadingSupport.tsx',
    'components/b1b2/SentenceBox.tsx',
    'components/b1b2/PersonalSentenceBox.tsx',
    'components/b1b2/PracticeItemPager.tsx',
    'components/b1b2/SpeakingRecording.tsx',
    'components/b1b2/WeekSpeakingRecordings.tsx',
    'components/b1b2/SpeakingModelPlayer.tsx',
    'components/b1b2/PracticeFeedback.tsx',
    'components/b1b2/GapText.tsx',
  ]) {
    assert.doesNotMatch(read(file), /text-xs/, `${file} still sets 12px learner text`);
    assert.doesNotMatch(read(file), /stone-400/, `${file} still uses the faded stone-400`);
  }
});

test('feedback colours: green for correct, amber for "not quite", red only for real errors', () => {
  // "Not quite" is amber wherever it is shown; it is not a failure.
  for (const file of [
    'components/b1b2/GrammarPractice.tsx',
    'components/b1b2/VocabularyPractice.tsx',
    'components/b1b2/SentenceBox.tsx',
    'components/b1b2/PersonalSentenceBox.tsx',
    'components/b1b2/GapText.tsx',
    'components/b1b2/PracticeFeedback.tsx',
  ]) {
    for (const line of read(file).split('\n')) {
      if (/Not quite/.test(line)) {
        assert.ok(!/text-red|text-rose/.test(line), `${file} shows "Not quite" in red: ${line.trim()}`);
      }
    }
  }
  // The speaking count failure ("Your first recording is saved but not
  // counted…") is a "not quite": amber, not the red error colour.
  const speaking = read('components/b1b2/WeekSpeakingSupport.tsx');
  assert.match(speaking, /text-amber-800">Your first recording is saved but not counted/);
  // Red/rose stays on real errors and the live Stop recording control only.
  for (const line of speaking.split('\n')) {
    if (/rose-/.test(line)) {
      assert.ok(/role="alert"|Stop recording/.test(line), `unexpected red: ${line.trim()}`);
    }
  }
});

test('the listening picture shows only when the week has one', () => {
  const support = read('components/b1b2/ListeningSupport.tsx');
  assert.match(support, /support\.intro\.pictureUrl \?/);
  // The empty "Picture coming soon" box is gone.
  assert.doesNotMatch(support, /listening-picture-placeholder/);
  assert.doesNotMatch(support, /Picture coming soon/);
  // The projection sends a real URL only; the authoring brief is not one.
  assert.match(read('lib/curriculum/listening-support.mjs'), /pictureUrl: source\.intro\?\.pictureUrl \?\? null/);
  assert.match(read('lib/curriculum/learner-week.ts'), /pictureUrl: string \| null/);
});
