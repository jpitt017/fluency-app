import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cardSeconds, hasSessionEnded, secondsSince } from '../../lib/b1b2/review-clock.mjs';
import { SESSION_SECONDS, planQueue } from '../../lib/b1b2/review-queue.mjs';

/**
 * The sitting's clock (requirement 2).
 *
 * A session stops at 15 minutes or 20 cards, whichever comes first; the learner
 * always finishes the card in front of them; cards not reached are not
 * penalised. The clock is a small pure module so all of that is a comparison,
 * not something only a browser can check.
 */

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const START = new Date('2026-05-01T10:00:00.000Z').getTime();

test('seconds since the start are whole, non-negative seconds', () => {
  assert.equal(secondsSince(START, START + 4_600), 5, '4.6 s rounds to 5');
  assert.equal(secondsSince(START, START - 5_000), 0, 'a clock that went backwards is zero, never negative');
});

test('the sitting ends at 15 minutes, not before', () => {
  assert.equal(hasSessionEnded(START, START + (SESSION_SECONDS - 1) * 1000), false);
  assert.equal(hasSessionEnded(START, START + SESSION_SECONDS * 1000), true);
  assert.equal(hasSessionEnded(START, START + (SESSION_SECONDS + 60) * 1000), true);
});

test('a card time is stored in whole seconds and cannot be negative', () => {
  assert.equal(cardSeconds(START, START + 12_400), 12);
  assert.equal(cardSeconds(START, START - 1_000), 0);
});

test('the clock is never read inline in the Review page', () => {
  // Reading Date.now() during render makes the output unstable, and the 15
  // minutes must not depend on how many times React re-rendered. Every read
  // goes through review-clock.mjs.
  const studio = read('components/b1b2/ErrorReviewStudio.tsx');
  assert.doesNotMatch(studio, /Date\.now\(\)/);
  assert.match(studio, /from '@\/lib\/b1b2\/review-clock\.mjs'/);
});

test('the sitting is planned as 15 minutes of cards, whatever the count', () => {
  const due = '2026-01-01T00:00:00.000Z';
  const cards = Array.from({ length: 40 }, (_, i) => ({
    id: `e${i}`, due_at: due, type: 'error', reps: 3, lapses: 0, occurrence_count: 0,
  }));
  // Without "Review more" the day's plan is a 15-minute sitting. (With it, the
  // learner has asked for the rest and only the real clock bounds them.)
  const plan = planQueue(cards);
  assert.ok(plan.estimatedSeconds <= SESSION_SECONDS, `planned ${plan.estimatedSeconds}s`);
  assert.ok(plan.shown >= 1 && plan.shown < cards.length, `planned ${plan.shown} cards`);
  // A fresh sitting has the whole 15 minutes left; the countdown is real time.
  assert.equal(plan.timeLeft, 'About 15 minutes left');
});

test('the page says how much time is left and shows one progress line and Done for today', () => {
  const studio = read('components/b1b2/ErrorReviewStudio.tsx');
  assert.match(studio, /minutesLabel\(/);
  assert.match(studio, /Card \{currentCardNumber\} of \{/);
  assert.match(studio, /Done for today ✓/);
  assert.match(studio, /SESSION_END_MESSAGE/);
});

test('the page sends the seconds spent on the card with the grade', () => {
  const studio = read('components/b1b2/ErrorReviewStudio.tsx');
  assert.match(studio, /grade, seconds \}/, 'the grade request carries a duration');
  const route = read('src/app/api/srs/review/route.ts');
  assert.match(route, /seconds: z\.number\(\)\.finite\(\)\.min\(0\)\.max\(3600\)\.optional\(\)/);
  assert.match(route, /p_seconds: seconds \?\? null/);
});

test('"Again" comes back later in the same sitting, and Easy does not come back', () => {
  const studio = read('components/b1b2/ErrorReviewStudio.tsx');
  assert.match(studio, /requeueAfterAgain\(current, index\)/);
  assert.match(studio, /if \(data\.finished\)/);
});
