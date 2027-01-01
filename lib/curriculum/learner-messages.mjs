/**
 * The one set of short state messages a learner sees anywhere in the app.
 *
 * Every page used to carry its own wording for the same six states — "Correct!",
 * "Correct.", "Not quite. Try again.", "Nearly!", "Could not save your answer.",
 * "Save failed" — so the same event looked like a different event depending on
 * which task the learner was in. This module is the single source:
 *
 *   Correct / Nearly / Not quite / Try again / Saved ✓ /
 *   Sorry, we couldn't save — please try again.
 *
 * Pages compose sentences from these words and render them with the shared
 * verdict colours below. `tests/unit/learner-messages.test.mjs` fails if a
 * learner page writes its own variant instead.
 *
 * Plain `.mjs` so unit tests and Playwright specs can import it with no build
 * step, like `week-tasks.mjs`.
 */

/** The six messages, exactly as they must read on screen. */
export const LEARNER_MESSAGES = Object.freeze({
  correct: 'Correct',
  nearly: 'Nearly',
  notQuite: 'Not quite',
  tryAgain: 'Try again',
  answerNotChanged: "You haven't changed your answer yet. Change something, then check again.",
  saved: 'Saved ✓',
  saveFailed: "Sorry, we couldn't save — please try again.",
  // Not marks: nobody could check the answer, or it is good English that does
  // not do this exercise. Neither may ever look like a mistake.
  unchecked: "We couldn't check your answer.",
  sameAsQuestion: 'This is the same as the question. Use the words in brackets.',
  otherWords: 'This is correct English, but use the words in brackets.',
  otherForm: 'This is correct English, but we practise another form here.',
  otherOrder: 'This is correct English, but use the words in the question.',
  otherMeaning: 'This is correct English, but keep the meaning of the sentence above.',
  otherParticiple: 'This is correct English, but use the past participle here.',
  otherWordsOrMeaning: 'This is correct English, but use the words in brackets and keep the meaning.',
});

export const WRITING_OWN_WORDS = 'Try to write it in your own words.';
export const UPDATE_READY_MESSAGE = 'A new version is ready';

/** Collapsed section label for extra feedback (Task 37 A2). */
export const MORE_FEEDBACK_LABEL = 'More feedback';

/** Toggle label for IPA / sound symbols (Task 37 C1). */
export const SHOW_SOUND_SYMBOLS_LABEL = 'Show sound symbols';

/** Score section heading (Task 37 B). */
export const HOW_YOU_DID_ESTIMATE_LABEL = 'How you did (estimate)';

/**
 * Speaking feedback checks remaining (Task 37 B). The five checks are for the
 * whole week, so the message says "this week", not "today".
 * Hidden when more than 3 remain (not urgent) or when none remain (the
 * existing "all five checks used" message covers that case).
 */
export function checksRemainingMessage(remaining) {
  const n = Number(remaining);
  if (!Number.isFinite(n) || n > 3 || n <= 0) return null;
  return `You can get feedback ${n} more ${n === 1 ? 'time' : 'times'} this week.`;
}

/** Human-friendly speaking duration (Task 37 B). */
export function speakForMinutesLabel(seconds) {
  const minutes = Math.max(1, Math.round(Number(seconds) / 60));
  return `Speak for about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`;
}

/** The state a save is in; the same three words everywhere. */
export const LEARNER_SAVE_STATES = Object.freeze({
  saved: LEARNER_MESSAGES.saved,
  saving: 'Saving…',
  failed: LEARNER_MESSAGES.saveFailed,
});

/**
 * The verdict words a page may pass in: the marking modules use `correct`,
 * `nearly`, `wrong` and `retry`, so the mapping lives here once.
 */
export function verdictKey(verdict) {
  if (verdict === 'correct') return 'correct';
  if (verdict === 'nearly') return 'nearly';
  return 'notQuite';
}

/** The verdict on its own: "Correct", "Nearly" or "Not quite". */
export function verdictLabel(verdict) {
  const key = verdictKey(verdict);
  return key === 'correct'
    ? LEARNER_MESSAGES.correct
    : key === 'nearly'
      ? LEARNER_MESSAGES.nearly
      : LEARNER_MESSAGES.notQuite;
}

/**
 * The verdict as a sentence at the start of a feedback block.
 *
 * A typed first wrong try is the only case that adds "Try again.": choices are
 * final on the first Check, so they never show a retry line.
 */
export function verdictSentence(verdict, { retry = false, withHelp = false } = {}) {
  const key = verdictKey(verdict);
  if (key === 'correct') {
    return withHelp ? `${LEARNER_MESSAGES.correct} with help.` : `${LEARNER_MESSAGES.correct}.`;
  }
  if (retry) return `${verdictLabel(verdict)}. ${LEARNER_MESSAGES.tryAgain}.`;
  return `${verdictLabel(verdict)}.`;
}

/** "Correct" / "Correct with help" without sentence punctuation, for headings. */
export function correctLabel({ withHelp = false } = {}) {
  return withHelp ? `${LEARNER_MESSAGES.correct} with help` : LEARNER_MESSAGES.correct;
}

/**
 * The same three verdict colours on every page: emerald for Correct, amber for
 * Nearly, rose for Not quite. Two states never share a colour, so a learner can
 * tell "Nearly" from "Not quite" without reading.
 *
 * The hex values are the Tailwind v4 palette entries the classes name; the unit
 * test computes their contrast against the panel surface to prove WCAG AA
 * (4.5:1 for body text).
 */
export const VERDICT_STYLE = Object.freeze({
  correct: Object.freeze({
    text: '#064e3b',
    surface: '#ecfdf5',
    textClass: 'text-emerald-900',
    labelClass: 'font-semibold text-emerald-900',
    panelClass: 'rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-emerald-900',
  }),
  nearly: Object.freeze({
    text: '#78350f',
    surface: '#fffbeb',
    textClass: 'text-amber-900',
    labelClass: 'font-semibold text-amber-900',
    panelClass: 'rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-900',
  }),
  notQuite: Object.freeze({
    text: '#881337',
    surface: '#fff1f2',
    textClass: 'text-rose-900',
    labelClass: 'font-semibold text-rose-900',
    panelClass: 'rounded-lg border border-rose-300 bg-rose-50 p-3 text-rose-900',
  }),
});

/** The colour rule for a verdict (`wrong` and `retry` are both "Not quite"). */
export function verdictStyle(verdict) {
  return VERDICT_STYLE[verdictKey(verdict)];
}

/** The text/icon colour class for a verdict, e.g. `text-rose-900`. */
export function verdictTextClass(verdict) {
  return verdictStyle(verdict).textClass;
}

/** The bordered feedback panel for a verdict. */
export function verdictPanelClass(verdict) {
  return verdictStyle(verdict).panelClass;
}

/**
 * WCAG 2.x relative luminance and contrast ratio, used by the unit test. Kept
 * in the module so the colours above and their proof live in one place.
 */
function channel(value) {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex) {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrastRatio(foreground, background) {
  const a = relativeLuminance(foreground);
  const b = relativeLuminance(background);
  const [light, dark] = a > b ? [a, b] : [b, a];
  return (light + 0.05) / (dark + 0.05);
}
