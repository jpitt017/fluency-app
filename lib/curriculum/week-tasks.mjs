/**
 * Pure, client-safe task map for the /week/[n] learner layout.
 *
 * /week/[n] is a short hub with six task cards, and each task has its own page
 * (/week/1/grammar). This module is the single source for the task order, the
 * page addresses, the old #anchors, rough time labels and the shared button
 * styles, so the cards, the pages and the "Next" links can never disagree. Unit
 * tests and Playwright specs import it with no build step, like
 * `week-input-ui.mjs`.
 *
 * The minutes are the syllabus times per task kind; they tell a learner roughly how long a task takes, nothing more.
 */

/** The order the tasks open in, the overview lists them and "Next" walks them. */
export const WEEK_TASKS = [
  { key: 'grammar', label: 'Grammar', anchor: 'grammar-practice', minutes: 20 },
  { key: 'vocabulary', label: 'Vocabulary', anchor: 'vocabulary-practice', minutes: 15 },
  { key: 'reading', label: 'Reading', anchor: 'reading-practice', minutes: 15 },
  { key: 'listening', label: 'Listening', anchor: 'listening-practice', minutes: 15 },
  { key: 'speaking', label: 'Speaking', anchor: 'speaking-practice', minutes: 15 },
  { key: 'writing', label: 'Writing', anchor: 'writing-practice', minutes: 30 },
];

/** The task list on the hub; old "#week-overview" links still land on it. */
export const WEEK_OVERVIEW_ANCHOR = 'week-overview';

/** "10 min" on the overview cards and task rows. */
export function weekTaskMinutesText(minutes) {
  return `${minutes} min`;
}

/** The page for one task: "/week/1/grammar". The task key is the last part. */
export function weekTaskHref(week, key) {
  return `/week/${week}/${key}`;
}

/** The task behind a page address, or null when the last part is not a task. */
export function weekTaskByKey(key) {
  return WEEK_TASKS.find((task) => task.key === key) ?? null;
}

/** Ids inside a task that old links and bookmarks may still point at. */
const INNER_ANCHORS = {
  'grammar-examples': 'grammar',
  'vocabulary-words': 'vocabulary',
  'reading-questions': 'reading',
  'listening-questions': 'listening',
};

/**
 * Where an old one-page link goes now. /week/1#speaking-practice opens
 * /week/1/speaking; an anchor inside a task keeps its place on the new page.
 * Null means the hash is not about a task, so the hub stays open.
 */
export function weekTaskHrefForHash(week, hash) {
  const id = String(hash ?? '').replace(/^#/, '');
  const task = WEEK_TASKS.find((entry) => entry.anchor === id);
  if (task) return weekTaskHref(week, task.key);
  return Object.hasOwn(INNER_ANCHORS, id) ? `${weekTaskHref(week, INNER_ANCHORS[id])}#${id}` : null;
}

/**
 * The next task in the sequence after `key`, skipping tasks that are not in
 * this week. The last task returns the week page, so every task ends with a
 * "Next: … →" link.
 */
export function nextWeekTask(tasks, key, week) {
  const index = tasks.findIndex((task) => task.key === key);
  const next = index >= 0 ? tasks[index + 1] : undefined;
  if (next) return { label: `Next: ${next.label} →`, href: weekTaskHref(week, next.key) };
  return { label: 'Next: Week overview →', href: `/week/${week}` };
}

/**
 * The same link on the small bottom bar, where "Next: Listening →" does not fit
 * beside Back at 320 px: "Listening →". The full label stays its accessible name.
 * @param {string} label
 */
export function taskBarNextText(label) {
  return label.replace(/^Next: /, '').replace('Week overview', 'Overview');
}

/**
 * What a learner needs for the next week to open: speaking, writing, and
 * either reading or listening (`refresh_current_week()` decides). Null for the
 * tasks that are not needed.
 */
export function weekTaskNeededText(key) {
  if (key === 'speaking' || key === 'writing') return 'Needed';
  if (key === 'reading') return 'Needed: this or Listening';
  if (key === 'listening') return 'Needed: this or Reading';
  return null;
}

/**
 * How the line about the needed tasks starts, or null when the learner has
 * already moved past this week or has done the needed tasks: nothing is left to
 * do then, whether or not the next week exists.
 * @param {{ week: number, currentWeek: number, nextWeekVisible: boolean, progress?: Record<string, { done: boolean, itemsAnswered?: number }> | null }} state
 */
export function weekUnlockLead({ week, currentWeek, nextWeekVisible, progress = null }) {
  if (currentWeek > week || weekNeededTasksDone(progress)) return null;
  return nextWeekVisible ? `To open Week ${week + 1},` : `To finish Week ${week},`;
}

/**
 * The tasks a week needs are done: speaking, writing, and reading or listening.
 * The same rule the "To open Week 2" line gives the learner. The server opens
 * the next week after the long turn, before the Part 3 conversation, so once it
 * is open a started speaking task is enough.
 * @param {Record<string, { done: boolean, itemsAnswered?: number }> | null | undefined} progress
 * @param {{ nextOpened?: boolean }} [options]
 */
export function weekNeededTasksDone(progress, { nextOpened = false } = {}) {
  const speaking = progress?.speaking?.done || (nextOpened && (progress?.speaking?.itemsAnswered ?? 0) > 0);
  return Boolean(speaking && progress?.writing?.done && (progress.reading?.done || progress.listening?.done));
}

/**
 * What the top of a week page says at its end. "Finished" is only for all the
 * tasks; with just the needed ones done it says what is open instead. A saved
 * long turn opens the next week, so the Part 3 discussion can still be to do.
 * @param {{ week: number, tasksLeft: number, nextWeekOpen: boolean }} state
 */
export function weekEndTitle({ week, tasksLeft, nextWeekOpen }) {
  if (tasksLeft === 0) return `Week ${week} finished`;
  return nextWeekOpen ? `Week ${week + 1} is open` : `You've done what you need for Week ${week}`;
}

/** The status chip on a task card: always words, never colour alone. */
export function weekTaskStatus({ done, itemsAnswered = 0, wordsLeft = 0 } = {}) {
  if (done) return { key: 'done', label: 'Done ✓' };
  if (itemsAnswered > 0 || wordsLeft > 0) return { key: 'in-progress', label: 'In progress' };
  return { key: 'not-started', label: 'Not started' };
}

/**
 * How far an open task is, or what is left to do: "8 of 25 done", "Fix 5
 * mistakes to finish", "Write 56 more words to finish". Null before the start.
 */
export function weekTaskLeftText({ done, itemsAnswered = 0, total = 0, mistakesLeft = 0, wordsLeft = 0 } = {}) {
  if (done) return null;
  if (mistakesLeft > 0) return `Fix ${mistakesLeft} ${mistakesLeft === 1 ? 'mistake' : 'mistakes'} to finish`;
  if (wordsLeft > 0) return `Write ${moreWords(wordsLeft)} to finish`;
  return itemsAnswered > 0 && total > 0 ? `${itemsAnswered} of ${total} done` : null;
}

/** "56 more words", "1 more word" */
export function moreWords(count) {
  return `${count} more ${count === 1 ? 'word' : 'words'}`;
}

/**
 * A disabled button is a grey outline with dark grey text, never a faded
 * version of the main colour: that was too pale to read (task 49 · 7.50).
 */
export const DISABLED_BUTTON_CLASS = 'disabled:cursor-not-allowed disabled:border-line-strong disabled:bg-white disabled:text-ink-soft disabled:hover:bg-white';

/**
 * The one main action button style on the week pages: Check, Finish, Start
 * recording and the "Next: … →" link. A real button in the same shape
 * everywhere, at a 44 px minimum touch target.
 */
export const ACTION_BUTTON_CLASS = `inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-primary bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-strong ${DISABLED_BUTTON_CLASS}`;

export const SECONDARY_ACTION_BUTTON_CLASS = `inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-primary bg-white px-4 py-2 text-sm font-semibold text-primary hover:bg-primary-soft ${DISABLED_BUTTON_CLASS}`;

/** Beside a Check button that is waiting for an answer. */
export const CHOOSE_FIRST_HINT = 'Choose an answer first';
export const WRITE_FIRST_HINT = 'Write an answer first';

/**
 * One spacing rule for a row of buttons (Check + save line, Finish actions).
 * The rows used gap-2 and gap-3 interchangeably; 8 px is enough to separate
 * phone-sized buttons without pushing the second one off screen.
 */
export const ACTION_ROW_CLASS = 'flex flex-wrap items-center gap-2';
