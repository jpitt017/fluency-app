/**
 * Study pace choices (task 49 · 7.10, 7.19). Three paces only, until the
 * fastest pace is decided. An older saved value (4, 8 or 10 hours) is shown
 * as the nearest choice.
 */
export const RECOMMENDED_HOURS = 3.5;

export const PACE_OPTIONS = [
  { hours: 3, label: '3 hours a week', hint: 'Light' },
  { hours: 3.5, label: '3.5 hours a week', hint: 'Recommended' },
  { hours: 5, label: '5 hours a week', hint: 'Faster' },
];

/** @param {unknown} hours */
export function studyPaceHours(hours) {
  const value = Number(hours);
  if (!Number.isFinite(value) || value <= 0) return RECOMMENDED_HOURS;
  if (value <= 3) return 3;
  return value < 5 ? RECOMMENDED_HOURS : 5;
}

/** What the hours are for: more than the six tasks of the week. */
export const STUDY_PACE_INCLUDES = 'This includes Review, second tries and extra listening.';

/** "About 3–3.5 hours a week" for the recommended pace. @param {unknown} hours */
export function weeklyGoalText(hours) {
  const value = studyPaceHours(hours);
  return value === RECOMMENDED_HOURS ? 'About 3–3.5 hours a week' : `About ${value} hours a week`;
}
