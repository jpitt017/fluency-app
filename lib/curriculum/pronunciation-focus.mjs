/**
 * Each published week's pronunciation focus and key phrases. Browser code imports this, not
 * pronunciation-support.mjs, which holds the model sentences. The list is built by
 * scripts/build-browser-content.mjs.
 *
 * On the server, pronunciation-support.mjs adds the weeks in preparation, so staff
 * can preview them. The browser never gets those.
 */
import published from './pronunciation-focus.json' with { type: 'json' };

let focusByWeek = published;

/** Server only: use every week's focus and key phrases. */
export function setPronunciationFocus(everyWeek) {
  focusByWeek = everyWeek;
}

/** The week's focus and key phrases, or null. */
export function pronunciationFocusForWeek(weekNumber) {
  return focusByWeek[Number(weekNumber)] ?? null;
}

/** The week's key phrases as plain strings (for the mismatch signal). */
export function keyPhrasesForWeek(weekNumber) {
  return [...(pronunciationFocusForWeek(weekNumber)?.keyPhrases ?? [])];
}
