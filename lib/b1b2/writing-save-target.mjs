/**
 * Which `writing_submissions` row a checked draft is saved as.
 *
 * - A week draft (a syllabus week number) is saved with `week_number` and
 *   `source` = 'week' (or 'lesson' when the lesson route sends it).
 * - A free Labs draft has no week and no task. Migration 0091 allows that row
 *   only with `source` = 'labs', so the row carries `source` and nothing else.
 * - A draft with an old-course `taskId` keeps the old behaviour: `task_id` only.
 * - Anything else (no week, no task, no Labs source) is not saved.
 *
 * Pure so the rule is unit-tested without the route or a database.
 *
 * @param {{ taskId?: string, syllabusWeek?: number | null, source?: unknown }} input
 * @returns {{ save: false } | { save: true, columns: Record<string, unknown>, draftSource: 'week' | 'labs' | 'lesson', draftWeekNumber: number | null }}
 */
export function submissionSaveTarget({ taskId = '', syllabusWeek = null, source } = {}) {
  const freeLabs = !taskId && !syllabusWeek && source === 'labs';
  if (!taskId && !syllabusWeek && !freeLabs) return { save: false };

  const insertSource = source === 'labs' || source === 'lesson' || source === 'week'
    ? source
    : syllabusWeek ? 'week' : null;

  /** @type {Record<string, unknown>} */
  const columns = {};
  if (taskId) columns.task_id = taskId;
  if (syllabusWeek) {
    columns.week_number = syllabusWeek;
    columns.source = insertSource;
  } else if (freeLabs) {
    columns.source = 'labs';
  }

  const draftSource = insertSource === 'labs' || insertSource === 'lesson' ? insertSource : 'week';
  return { save: true, columns, draftSource, draftWeekNumber: syllabusWeek || null };
}
