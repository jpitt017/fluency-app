import statusManifest from '../../supabase-b1-b2/content/curriculum/week-content-status.json' with { type: 'json' };

const statusByWeek = new Map(statusManifest.weeks.map(({ week, status }) => [week, status]));

/** Missing/unknown weeks are deliberately treated as drafts (fail closed). */
export function getWeekContentStatus(week) {
  return statusByWeek.get(week) ?? 'draft';
}

export function isReadyWeek(week) {
  return getWeekContentStatus(week) === 'ready';
}

/** Highest week whose readiness status is explicitly ready; never infer from a pilot boundary. */
export function highestReadyWeek(weeks = statusManifest.weeks) {
  return weeks.reduce((highest, entry) =>
    entry?.status === 'ready' && Number.isInteger(entry.week) ? Math.max(highest, entry.week) : highest,
  0);
}

export function isLearnerVisibleWeek(week) {
  const status = getWeekContentStatus(week);
  return status === 'pilot' || status === 'ready';
}

export function isStaffRole(role) {
  return role === 'teacher' || role === 'admin';
}

/** Teachers/admins can inspect drafts; learners see pilot and ready weeks. */
export function canViewWeek(role, week) {
  return isStaffRole(role) || isLearnerVisibleWeek(week);
}

function learnerVisibleWeeks() {
  return [...statusByWeek.entries()]
    .filter(([, status]) => status === 'pilot' || status === 'ready')
    .map(([week]) => week)
    .sort((a, b) => a - b);
}

export function firstLearnerVisibleWeek() {
  return learnerVisibleWeeks()[0] ?? 1;
}

export function lastLearnerVisibleWeek() {
  const visible = learnerVisibleWeeks();
  return visible.at(-1) ?? firstLearnerVisibleWeek();
}

/** Clamp learner navigation to a pilot/ready week. */
export function clampToLearnerVisibleWeek(week) {
  const visible = learnerVisibleWeeks();
  if (!visible.length) return 1;
  return visible.filter((number) => number <= week).at(-1) ?? visible[0];
}

// Compatibility aliases for existing callers; these now mean published to learners.
export const firstReadyWeek = firstLearnerVisibleWeek;
export const lastReadyWeek = lastLearnerVisibleWeek;
export const clampToReadyWeek = clampToLearnerVisibleWeek;
