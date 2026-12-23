/**
 * Which weeks the dashboard may show, as a pure function so it can be unit
 * tested without a build step.
 *
 * The week-advance rule is untouched: `refresh_current_week()` still decides
 * the current week from completed work. This module only answers "which weeks
 * can a learner look at from the dashboard?", and the answer is deliberately
 * one-directional: every week that is open to learners and at or before the
 * current week (a learner can always go back to work they have done), never a
 * week beyond it (that would be a week that has not opened yet).
 *
 * Draft weeks stay hidden even if they are numbered below the current week, so
 * a gap in the content manifest never becomes a link to a 404.
 */
import { clampToLearnerVisibleWeek, isLearnerVisibleWeek, isStaffRole } from './week-content-status.mjs';

/**
 * How many weeks the dashboard lists at once. Each listed week is one
 * progress read, so the list is bounded; the current week is always included
 * and an older week is still reachable through `/dashboard?week=<n>`.
 */
export const MAX_OPENED_WEEKS = 8;

/** Every week at or before `currentWeek` that learners can open, ascending. */
export function openedLearnerWeeks(currentWeek, limit = MAX_OPENED_WEEKS) {
  if (!Number.isInteger(currentWeek) || currentWeek < 1) return [];
  const weeks = [];
  for (let week = 1; week <= currentWeek; week += 1) {
    if (isLearnerVisibleWeek(week)) weeks.push(week);
  }
  return limit > 0 ? weeks.slice(-limit) : weeks;
}

/**
 * `?week=` as a number, or null when it is absent or not a week number.
 * `learnerWeekFromParam` cannot be used here: it falls back to Week 1, which
 * would silently send a learner to a week they never asked for.
 */
export function parseRequestedWeek(value) {
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) return null;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 32 ? parsed : null;
}

/**
 * The week `/dashboard` renders for this visitor.
 *
 * - Staff may inspect any week, drafts included, as before.
 * - A signed-in learner's `?week=` is honoured only for a week that is open to
 *   learners and at or before their current week. Anything else (a future
 *   week, a draft, a nonsense value) falls back to the current week rather than
 *   showing a week that has not opened yet.
 * - A signed-out visitor keeps the old rule: a requested week is clamped to a
 *   week learners can open, so a draft never leaks through a query string.
 * - No request at all means the current week.
 */
export function dashboardWeekFor({ role, signedIn, requestedWeek, currentWeek }) {
  const asked = Number.isInteger(requestedWeek) && requestedWeek > 0 ? requestedWeek : null;
  if (isStaffRole(role)) return asked ?? currentWeek;
  if (!signedIn) {
    if (asked === null) return currentWeek;
    return isLearnerVisibleWeek(asked) ? asked : clampToLearnerVisibleWeek(asked);
  }
  if (asked !== null && asked <= currentWeek && isLearnerVisibleWeek(asked)) return asked;
  return currentWeek;
}

/** "Week 5 opens after the pilot", or a plain line for a week that does not exist. */
export function weekNotOpenText(param) {
  return /^(?:[1-9]|[12][0-9]|3[0-2])$/.test(String(param ?? ''))
    ? `Week ${param} opens after the pilot`
    : 'We cannot find this week';
}
