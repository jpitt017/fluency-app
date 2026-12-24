/**
 * The daily review queue: how many cards to show, in what order, and what to
 * say about them.
 *
 * Pure, so the numbers on screen can be tested without a database or a browser.
 *
 * Three limits apply, and they answer different questions:
 *
 *   - `DAILY_CAP` (20 cards) and `NEW_CARDS_PER_DAY` (10 new cards) decide how
 *     much work a day may contain, so a backlog cannot arrive at once;
 *   - `SESSION_SECONDS` (15 minutes) is how long one sitting may last, worked
 *     out from what each card costs to answer.
 *
 * Whichever runs out first ends the session. Cards the learner never reached
 * keep their due date: nothing here writes to a card, so an unfinished session
 * cannot push anything further away (no penalty for cards not reached).
 */

/** Cards per day, across both card types. */
export const DAILY_CAP = 20;

/** Cards a learner has never reviewed that may enter Review in one day. */
export const NEW_CARDS_PER_DAY = 10;

/** How long one sitting may last. */
export const SESSION_MINUTES = 15;
export const SESSION_SECONDS = SESSION_MINUTES * 60;

/** Rough cost of one card, used for the "about N minutes" lines. */
export const SECONDS_PER_WORD_CARD = 20;
export const SECONDS_PER_SENTENCE_CARD = 45;

/**
 * What one card costs, in seconds.
 *
 * Word cards are read-and-recall. Sentence repair cards ask the learner to
 * rewrite a whole sentence and read the correction, so they take over twice as
 * long. "Rule" and "Practise this" are extra blocks inside a card: they are not
 * added to this estimate, but the session is also stopped by real elapsed time,
 * so the time they take still counts against the 15 minutes.
 */
export function secondsPerCard(card) {
  return card?.type === 'vocab' || card?.type === 'extra' ? SECONDS_PER_WORD_CARD : SECONDS_PER_SENTENCE_CARD;
}

/** Total estimated seconds for a list of cards. */
export function estimateSeconds(cards) {
  return cards.reduce((total, card) => total + secondsPerCard(card), 0);
}

/**
 * A card the learner has never reviewed.
 *
 * `first_reviewed_on` is the authoritative answer: it is stamped the first time
 * a card is graded. `reps` is the fallback for a row that predates it, and an
 * unknown count is treated as new — the limit then holds rather than leaks.
 */
export function isNewCard(card) {
  if (card?.first_reviewed_on) return false;
  const reps = card?.reps;
  if (reps === null || reps === undefined) return true;
  return Number(reps) <= 0;
}

/**
 * Order the queue: due mistake cards first (oldest first), then due word cards,
 * then new cards of each type (requirement 3c).
 *
 * New cards come last because due work is a promise already made to the
 * learner; new work only fills what is left (requirement 3a). Within a group
 * the oldest due date wins, then the card missed most often, so a slot is spent
 * where it helps most.
 *
 * Extra words (Words to know and saved words, task 49) always come after every
 * course card and mistake card, so they only use places nothing else needs.
 */
export function orderQueue(cards) {
  const rank = (card) => (card?.type === 'extra' ? 4 : card?.type === 'vocab' ? 1 : 0) + (isNewCard(card) ? 2 : 0);

  return [...cards].sort((a, b) => {
    const rankA = rank(a);
    const rankB = rank(b);
    if (rankA !== rankB) return rankA - rankB;

    const dueA = new Date(a.due_at ?? 0).getTime();
    const dueB = new Date(b.due_at ?? 0).getTime();
    if (dueA !== dueB) return dueA - dueB;

    // Most missed first: lapses is the FSRS count of times this card was
    // forgotten outright; occurrence_count is how often the mistake has shown up
    // in the learner's own work. Either makes a card a better use of a slot.
    const missedA = Number(a.lapses ?? 0) + Number(a.occurrence_count ?? 0);
    const missedB = Number(b.lapses ?? 0) + Number(b.occurrence_count ?? 0);
    if (missedA !== missedB) return missedB - missedA;
    return String(a.id).localeCompare(String(b.id));
  });
}

/** "about 4 minutes" for 240 seconds; never "1 minutes". */
export function minutesLabel(seconds) {
  const minutes = Math.max(1, Math.round(Math.max(0, seconds) / 60));
  return minutes === 1 ? 'about 1 minute' : `about ${minutes} minutes`;
}

/** How much of the sitting is left, from the seconds still available. */
export function timeLeftLabel(secondsLeft) {
  const left = Math.max(0, Math.round(Number(secondsLeft) || 0));
  if (left <= 0) return "That's the 15 minutes up.";
  const minutes = Math.round(left / 60);
  if (minutes <= 1) return 'About 1 minute left';
  return `About ${minutes} minutes left`;
}

/**
 * The waiting line at the top of the page (requirement 3c):
 * "You have 34 cards waiting. We'll show you about 15 minutes a day."
 */
export function waitingLabel(count, minutes = SESSION_MINUTES) {
  if (count <= 0) return "Today's review: nothing due";
  const cards = count === 1 ? '1 card' : `${count} cards`;
  return `You have ${cards} waiting. We'll show you about ${minutes} minutes a day.`;
}

/** Today's progress line (requirement 1f). */
export function finishedLabel(count) {
  return `Cards finished: ${Math.max(0, Number(count) || 0)}`;
}

/** How many cards "Practise anyway" brings forward when nothing is due (7.64). */
export const PRACTISE_ANYWAY_CARDS = 5;

/** "Tomorrow: 4 cards." / "Tomorrow: no cards." */
export function tomorrowLabel(count) {
  const cards = Math.max(0, Number(count) || 0);
  if (cards === 0) return 'Tomorrow: no cards.';
  return `Tomorrow: ${cards} ${cards === 1 ? 'card' : 'cards'}.`;
}

/** What the learner reads when the sitting ends (requirement 2b). */
export const SESSION_END_MESSAGE =
  "Good work! That's today's review. The other cards will come back tomorrow.";

/** The line at the top of a queue with nothing left. */
export function summaryLabel(count) {
  return waitingLabel(count);
}

/**
 * Decide what to show.
 *
 * `reviewedToday` comes from the server, so reloading the page does not reset
 * the cap. `newToday` is how many previously-unseen cards were first reviewed
 * today: the 10-a-day limit is on cards that *enter* review, not on cards shown.
 * `elapsedSeconds` is real time spent in this sitting, measured in the browser,
 * and ends the sitting at 15 minutes whatever the estimate said. `wantMore`
 * ("Review more") lifts the card cap for the rest of the sitting, but never the
 * time limit.
 */
export function planQueue(
  cards,
  { reviewedToday = 0, newToday = 0, wantMore = false, elapsedSeconds = 0 } = {},
) {
  const ordered = orderQueue(cards);
  const used = Math.max(0, Math.min(DAILY_CAP, Number(reviewedToday) || 0));
  const elapsed = Math.max(0, Number(elapsedSeconds) || 0);
  const timeUp = elapsed >= SESSION_SECONDS;
  const secondsLeftInSitting = Math.max(0, SESSION_SECONDS - elapsed);

  const base = {
    reviewedToday: used,
    cap: DAILY_CAP,
    summary: summaryLabel(ordered.length),
    finished: finishedLabel(used),
    waiting: ordered.length,
  };

  // Nothing due at all: finished for the day and there is nothing to offer.
  if (ordered.length === 0) {
    return {
      ...base,
      cards: [],
      shown: 0,
      remaining: 0,
      capReached: used >= DAILY_CAP,
      done: true,
      canReviewMore: false,
      minutes: 0,
      estimatedSeconds: 0,
      newShown: 0,
      newWaiting: 0,
      timeLeft: "That's the 15 minutes up.",
      timeUp,
    };
  }

  // "Review more" is the learner choosing to continue: the day's card cap and
  // the estimate lift for the rest of the sitting, because they have said they
  // want the rest. The real 15 minutes still apply in the browser, so the
  // sitting cannot outlast them however many cards are handed over.
  const room = wantMore ? ordered.length : Math.max(0, DAILY_CAP - used);
  // Without a card cap there is nothing left to plan against: hand over
  // everything still due (the new-card limit below still applies).
  const budget = wantMore ? Number.POSITIVE_INFINITY : Math.min(SESSION_SECONDS, secondsLeftInSitting);
  const newAllowance = Math.max(0, NEW_CARDS_PER_DAY - Math.max(0, Number(newToday) || 0));

  // What stopped the session: the 15 minutes, or the day's 20 cards. Only the
  // card cap is ever worth a "Review more", and never once the time is up.
  let stoppedByTime = false;
  const visible = [];
  let seconds = 0;
  let newShown = 0;
  for (const card of ordered) {
    if (visible.length >= room) break;
    if (isNewCard(card) && newShown >= newAllowance) continue; // extra new cards wait
    const cost = secondsPerCard(card);
    // The first card is always offered, even if one card alone exceeds the
    // sitting: a session that shows nothing would be a dead end the first time
    // a learner has a long sentence repair and four minutes left.
    if (visible.length > 0 && seconds + cost > budget) {
      stoppedByTime = true;
      break;
    }
    visible.push(card);
    seconds += cost;
    if (isNewCard(card)) newShown += 1;
  }

  const remaining = ordered.length - visible.length;
  const newWaiting = Math.max(0, ordered.filter(isNewCard).length - newShown);
  const cappedByCards = !wantMore && used >= DAILY_CAP && remaining > 0;

  return {
    ...base,
    cards: visible,
    shown: visible.length,
    remaining,
    capReached: cappedByCards,
    done: visible.length === 0 || timeUp,
    // Only offered when the card limit is what stopped us. Once the 15 minutes
    // are up, more cards would contradict the promise just made.
    canReviewMore: cappedByCards && !timeUp && !stoppedByTime,
    minutes: Math.max(0, Math.round(seconds / 60)),
    estimatedSeconds: seconds,
    newShown,
    newWaiting,
    timeLeft: timeLeftLabel(Math.min(seconds, secondsLeftInSitting)),
    timeUp,
  };
}

/**
 * The grade a typed answer earns.
 *
 * Right is Good, wrong is Again. There is no Hard, and Easy is not automatic:
 * the learner opts into it after a correct answer (see `canUpgradeToEasy`).
 * `scheduleFsrsReview` gives both the date the card comes back.
 */
export function gradeForTypedAnswer(correct) {
  return correct ? 'good' : 'again';
}

/** Whether the Easy button may be offered after a mark. */
export function canUpgradeToEasy({ correct, selfRated = false }) {
  return selfRated || correct === true;
}

/**
 * Where "Again" puts a card: back into this sitting, a few cards later.
 *
 * It returns after `gap` other cards (or at the end, if there are fewer left),
 * so the learner is not asked the same sentence twice in a row.
 */
export function requeueAfterAgain(cards, index, gap = 3) {
  const card = cards[index];
  if (!card) return [...cards];
  const rest = cards.filter((_, position) => position !== index);
  const at = Math.min(rest.length, index + gap);
  return [...rest.slice(0, at), card, ...rest.slice(at)];
}

/**
 * "10 cards today · 64 more waiting": the one count line, the same on the
 * dashboard and in Review.
 */
export function reviewCountLine(today, waiting) {
  const cards = `${today} ${today === 1 ? 'card' : 'cards'} today`;
  if (waiting <= 0) return cards;
  return today > 0 ? `${cards} · ${waiting} more waiting` : `${waiting} more waiting`;
}
