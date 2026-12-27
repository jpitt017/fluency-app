import { countWords } from '../b1b2/text-utils.mjs';

/**
 * Pure rules for "is this weeks's work done?" and "which week is this row?".
 *
 * A `week_output_submissions` row is a completion *marker*. Before 0090 the
 * writing route wrote that marker without saving any work, so a finished Week 4
 * could show a green ✓ with no submission behind it. The fix is to stop
 * believing the marker on its own: completion counts only when the learner's
 * actual saved row exists. Nothing is deleted — the stale marker simply stops
 * being read as completion.
 */

const MAX_WEEK = 32;

export function isSyllabusWeek(value) {
  return Number.isInteger(value) && value >= 1 && value <= MAX_WEEK;
}

/**
 * The syllabus week a saved row belongs to.
 *
 * 0090 rows carry `week_number` directly. Older rows do not, so fall back to the
 * old course link: `writing_tasks.module_id` → `modules.module_number`, which is
 * how the pre-0090 course numbered its weeks. (Live `modules.week_number` is
 * null on every row, which is why the old join-based read always came back
 * empty; `module_number` is the column that is actually populated.)
 */
export function weekNumberOfRow(row) {
  if (!row || typeof row !== 'object') return null;
  const direct = row.week_number ?? row.weekNumber;
  if (isSyllabusWeek(Number(direct))) return Number(direct);
  const task = row.writing_tasks ?? row.writingTasks;
  const moduleRow = Array.isArray(task) ? task[0]?.modules : task?.modules;
  const candidate = Array.isArray(moduleRow) ? moduleRow[0] : moduleRow;
  const fromModule = candidate?.week_number ?? candidate?.module_number ?? candidate?.moduleNumber;
  if (isSyllabusWeek(Number(fromModule))) return Number(fromModule);
  return null;
}

/** A saved submission belongs to the week if the week matches. */
export function writingBelongsToWeek(row, weekNumber) {
  return weekNumberOfRow(row) === Number(weekNumber);
}

/**
 * Writing is done for a week only when a submitted writing row exists for it.
 * `markerOnly` is deliberately ignored: that is the false ✓ this fixes.
 */
export function writingDone(rows, weekNumber) {
  if (!Array.isArray(rows)) return false;
  return rows.some((row) => writingBelongsToWeek(row, weekNumber));
}

/** The words a weekly text needs before it counts: half of the task's minimum. */
export function weeklyWritingWordsNeeded(minWords) {
  return Math.ceil(Math.max(0, Number(minWords) || 0) / 2);
}

/** How many more words this text needs before it counts; 0 when it does. */
export function weeklyWritingWordsLeft(text, minWords) {
  return Math.max(0, weeklyWritingWordsNeeded(minWords) - countWords(text));
}

/**
 * The writing task of one week, from its saved texts, newest first. A text
 * counts from half of the minimum. The marker is written only for a text that
 * counts, and it was written for every saved text before this rule: with a
 * saved text behind it, work that was already done stays done.
 * @param {{ body?: string }[]} rows
 * @param {number} weekNumber
 * @param {{ minWords: number, marked?: boolean }} task
 */
export function weeklyWritingState(rows, weekNumber, { minWords, marked = false }) {
  const own = (Array.isArray(rows) ? rows : []).filter((row) => writingBelongsToWeek(row, weekNumber));
  const done = own.length > 0 && (marked || own.some((row) => weeklyWritingWordsLeft(row.body, minWords) === 0));
  return { done, wordsLeft: done || !own.length ? 0 : weeklyWritingWordsLeft(own[0].body, minWords) };
}

/**
 * The draft for the writing box. A checked text that does not count yet was
 * saved, and its working draft was cleared: put it back, so the learner can add
 * the missing words.
 */
export function weeklyWritingDraft(draft, rows, weekNumber, task) {
  if (draft?.text?.trim() || !weeklyWritingState(rows, weekNumber, task).wordsLeft) return draft ?? null;
  const row = rows.find((entry) => writingBelongsToWeek(entry, weekNumber));
  return { text: row.body, planNotes: draft?.planNotes ?? [], updatedAt: row.createdAt };
}

/**
 * Speaking is done for a week only when a kept recording exists for it. A
 * completion marker with nothing recorded is not completion either.
 */
export function speakingDone(recordings, weekNumber) {
  if (!Array.isArray(recordings)) return false;
  return recordings.some((item) => Number(item?.weekNumber ?? item?.week_number) === Number(weekNumber));
}
