import statusManifest from '../../supabase-b1-b2/content/curriculum/week-content-status.json' with { type: 'json' };

const statusByWeek = new Map(
  statusManifest.weeks.map(({ week, status }) => [week, status]),
);

/** Missing/unknown weeks are deliberately treated as drafts (fail closed). */
export function getWeekContentStatus(week) {
  return statusByWeek.get(week) ?? 'draft';
}

export function isReadyWeek(week) {
  return getWeekContentStatus(week) === 'ready';
}

export function isStaffRole(role) {
  return role === 'teacher' || role === 'admin';
}

/** Teachers and admins can inspect drafts; learners and unknown roles fail closed. */
export function canViewWeek(role, week) {
  return isStaffRole(role) || isReadyWeek(week);
}

export function firstReadyWeek() {
  return [...statusByWeek.entries()].filter(([, status]) => status === 'ready').map(([week]) => week).sort((a, b) => a - b)[0] ?? 1;
}

export function lastReadyWeek() {
  return [...statusByWeek.entries()].filter(([, status]) => status === 'ready').map(([week]) => week).sort((a, b) => b - a)[0] ?? firstReadyWeek();
}

/** Keep the learner on the latest published week at or before their progress. */
export function clampToReadyWeek(week) {
  const ready = [...statusByWeek.entries()].filter(([, status]) => status === 'ready').map(([number]) => number).sort((a, b) => a - b);
  if (!ready.length) return 1;
  const candidate = ready.filter((number) => number <= week).at(-1);
  return candidate ?? ready[0];
}
