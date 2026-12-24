/**
 * Pure, client-safe helpers for the /week/[n] reading and listening tasks.
 *
 * Kept in a .mjs module so unit tests and Playwright specs can import the exact
 * labels, score sentences and responsive class strings the components use, with
 * no build step and no browser. Nothing here reads content or answer keys.
 */

/** The two-option sets that get large, side-by-side buttons instead of radios. */
export const SHORT_OPTION_SETS = [
  ['true', 'false'],
  ['yes', 'no'],
];

export function isShortOptionSet(options) {
  if (!Array.isArray(options) || options.length !== 2) return false;
  const normalized = options.map((option) => typeof option === 'string' ? option.trim().toLowerCase() : '');
  return SHORT_OPTION_SETS.some((set) => set.every((value) => normalized.includes(value)));
}

/** Choice items are final on the first check; typed items keep their retry flow. */
export function isInputQuestionResolved(marked, typed) {
  if (!marked) return false;
  return !typed || marked.correct || !marked.retry;
}

export function questionPositionLabel(index, total) {
  return `Question ${index + 1} of ${total}`;
}

export function wordPositionLabel(index, total) {
  return `Word ${index + 1} of ${total}`;
}

/** The sentence shown after the last question, e.g. "You answered 10 of 10. 8 were right." */
export function inputSummary(answered, correct, total) {
  return `You answered ${answered} of ${total}. ${correct} ${correct === 1 ? 'was' : 'were'} right.`;
}

/** The short score at the end of "Check four words". */
export function glossCheckScore(correct, total) {
  return `You got ${correct} of ${total} right.`;
}

/** Shared by the full transport controls and the small replay player. */
export function formatClock(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** A rendered full player is past the viewport only when its bottom has left the top. */
export function isListeningPlayerPastViewport(rect, headerBottom = 0) {
  if (!(rect.height > 0)) return false;
  if (rect.bottom <= 0) return true;
  // A short page can stop scrolling with the player behind the sticky header.
  // Once the header covers half of it, its buttons cannot be used there.
  return headerBottom > 0 && rect.bottom - rect.height / 2 <= headerBottom;
}

/**
 * The listening player once it has been scrolled past: the same player, as one
 * short row on top of the task bar at the bottom of the screen, so it never
 * covers a question or the Back and Next buttons (task 49 · 7.46).
 */
export const DOCKED_PLAYER_CLASS = 'border-b border-line bg-info-soft px-4 py-2 sm:px-6';

/**
 * The reading passage, on every screen.
 *
 * It is never hidden and never moved into an overlay: on a phone it is an
 * ordinary card in the reading task, above the questions, so the text is always
 * on the page — there was a fixed "Show the text" button that only appeared
 * once the questions were on screen, and an arriving learner (who sees "Before
 * you read" and "Words to know" first) could not reach the text at all. On a
 * computer the same node is the sticky left column beside the questions.
 *
 * No max-height, overflow or display rule here can clip it on a phone.
 */
export const READING_TEXT_PANEL_CLASS = 'min-w-0';

export const READING_TEXT_INNER_CLASS = 'rounded-control border border-line bg-white p-4 lg:sticky lg:top-20 lg:max-h-[calc(100vh-11rem)] lg:overflow-y-auto';
