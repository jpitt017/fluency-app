/**
 * The spoken and written tasks, one step at a time.
 *
 * This module is the single source for the step order and the short labels that
 * the page and the tests share.
 *
 * It is plain `.mjs` so the unit tests and Playwright can import it with no
 * build step, like `week-tasks.mjs`. Nothing here decides what is saved or
 * counted: a step is finished from the learner's saved work, and the step
 * position is only a way to look at that work.
 */

/** Speaking steps in the order the learner meets them (task 27). */
export const SPEAKING_STEP_ORDER = Object.freeze([
  'part1',
  'plan',
  'try1',
  'feedback',
  'try2',
  'part3',
  'model',
  'finish',
]);

/** Writing steps in the order the learner meets them (task 27). */
export const WRITING_STEP_ORDER = Object.freeze([
  'plan',
  'draft1',
  'feedback',
  'compare',
  'selfCheck',
  'draft2',
  'finish',
]);

/** Short, B1 step labels: the stepper and the Next button both use them. */
export const SPEAKING_STEP_LABELS = Object.freeze({
  plan: 'Plan',
  part1: 'Part 1 warm-up',
  try1: 'Record try 1',
  feedback: 'Feedback',
  try2: 'Record try 2',
  part3: 'Part 3',
  model: 'Compare with the model',
  finish: 'Finish',
});

export const WRITING_STEP_LABELS = Object.freeze({
  plan: 'Plan',
  draft1: 'Draft 1',
  feedback: 'Feedback',
  compare: 'Compare with the model',
  selfCheck: 'Self-check',
  draft2: 'Draft 2',
  finish: 'Finish',
});

/**
 * The step a reload lands on: the first one that is still unfinished.
 *
 * Optional steps (the Part 1 warm-up, the second try) never hold the page
 * hostage, and when every step is finished the last one stays open so the
 * learner still sees the feedback rather than an empty flow.
 */
export function firstUnfinishedStep(steps) {
  const list = Array.isArray(steps) ? steps : [];
  if (!list.length) return null;
  const unfinished = list.find((step) => !step.done && !step.optional);
  return (unfinished ?? list[list.length - 1]).key;
}

/**
 * A saved submission can finish the step the learner is currently viewing and
 * add the next step at the same time. Record that transition in this browser's
 * history so the completed step stays collapsed after a reload while the saved
 * work is reloaded from the account.
 *
 * `wasDone` comes from the previous render: an initially-complete saved step
 * doesn't count as a transition, but false → true does.
 *
 * Only a step marked `opensNext` moves the learner on, because its result is in
 * the next step. For any other step `nextKey` is the open step itself: the new
 * feedback is right there, and it must not disappear while they read it.
 */
export function completedStepTransition(steps, openKey, wasDone, seenKeys = [], limit = 40) {
  if (wasDone !== false || !Array.isArray(steps)) return null;
  const index = steps.findIndex((step) => step.key === openKey);
  if (index < 0 || !steps[index].done) return null;
  const validSeen = Array.isArray(seenKeys) ? seenKeys.filter((key) => typeof key === 'string') : [];
  const seen = Array.from(new Set([...validSeen, openKey])).slice(-Math.max(0, limit));
  return { seen, nextKey: (steps[index].opensNext && steps[index + 1]?.key) || openKey };
}

/** The step before/after `key`, or null at either end. */
export function neighbouringStep(steps, key, direction) {
  const list = Array.isArray(steps) ? steps : [];
  const index = list.findIndex((step) => step.key === key);
  if (index < 0) return null;
  return list[index + direction] ?? null;
}
