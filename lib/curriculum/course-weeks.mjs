/**
 * The weeks of the course: 1 to 32. Migration 0112 has the same limit for saved
 * weekly work and for recording addresses.
 *
 * This says only that a week exists. It opens no week: checkWeekOpen() and
 * canViewWeek() decide who may use one.
 *
 * Plain `.mjs`, with nothing imported, so the browser, the server, scripts and
 * tests can all use it.
 */
export const LAST_COURSE_WEEK = 32;

/** The week in an address, as 0112 has it: 1 to 32, never 0, 33 or 05. */
export const COURSE_WEEK_PATTERN = '[1-9]|[12][0-9]|3[0-2]';

/**
 * @param {unknown} week
 * @returns {week is number}
 */
export function isCourseWeek(week) {
  return typeof week === 'number' && Number.isInteger(week) && week >= 1 && week <= LAST_COURSE_WEEK;
}
