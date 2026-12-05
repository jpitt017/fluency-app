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

/**
 * Speaking is done for a week only when a kept recording exists for it. A
 * completion marker with nothing recorded is not completion either.
 */
export function speakingDone(recordings, weekNumber) {
  if (!Array.isArray(recordings)) return false;
  return recordings.some((item) => Number(item?.weekNumber ?? item?.week_number) === Number(weekNumber));
}
