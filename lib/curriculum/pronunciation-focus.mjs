/**
 * Each week's pronunciation focus and key phrases. Browser code imports this, not
 * pronunciation-support.mjs, which holds the model sentences. The list is built by
 * scripts/build-browser-content.mjs.
 */
import focusByWeek from './pronunciation-focus.json' with { type: 'json' };

/** The week's focus and key phrases, or null. */
export function pronunciationFocusForWeek(weekNumber) {
  return focusByWeek[Number(weekNumber)] ?? null;
}

/** The week's key phrases as plain strings (for the mismatch signal). */
export function keyPhrasesForWeek(weekNumber) {
  return [...(pronunciationFocusForWeek(weekNumber)?.keyPhrases ?? [])];
}
