/**
 * The clock behind one Review sitting.
 *
 * Kept out of the component so the "did the 15 minutes run out?" decision is a
 * plain number comparison that can be tested without a browser, and so nothing
 * in the render path has to read the wall clock itself.
 */

import { SESSION_SECONDS } from './review-queue.mjs';

/** Milliseconds now. The only place the page asks for the time. */
export function nowMs() {
  return Date.now();
}

/** Whole seconds since `start`, never negative. */
export function secondsSince(start, end = nowMs()) {
  return Math.max(0, Math.round((Number(end) - Number(start)) / 1000));
}

/**
 * True when the sitting is over.
 *
 * The learner always finishes the card in front of them, so this is only asked
 * *after* a card is done: it decides whether another card may be shown.
 */
export function hasSessionEnded(start, end = nowMs(), limit = SESSION_SECONDS) {
  return secondsSince(start, end) >= limit;
}

/** How the seconds a card took are stored: whole seconds, never negative. */
export function cardSeconds(start, end = nowMs()) {
  return secondsSince(start, end);
}
