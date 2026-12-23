import { createEmptyCard, fsrs, generatorParameters, Rating, State, type Card } from 'ts-fsrs';

/**
 * Review scheduling with FSRS (task 49 · 7.14b).
 *
 * FSRS decides both the memory state and when a card comes back. The four
 * grades carry B1 labels, and each button shows the real next interval:
 *
 * | Grade | What the learner is told              | What happens                         |
 * |-------|---------------------------------------|--------------------------------------|
 * | Again | Again · I forgot (later today)        | Repeats in this sitting, then tomorrow |
 * | Hard  | Hard · tomorrow                       | FSRS's own interval (1 day at first) |
 * | Good  | Good · in 3 days                      | FSRS's own interval                  |
 * | Easy  | Easy · I knew it at once (in 9 days)  | FSRS's own interval                  |
 *
 * No grade finishes a card: a card always comes back, further and further away.
 * A card finished under the old rules (`finished_at`) stays out of Review, and
 * the old "one more check" date is cleared the next time a card is graded.
 */

export type ReviewGrade = 'again' | 'hard' | 'good' | 'easy';

export interface StoredFsrsState {
  due_at?: string | null;
  interval_days?: number | null;
  stability?: number | null;
  difficulty?: number | null;
  fsrs_state?: number | null;
  learning_steps?: number | null;
  reps?: number | null;
  lapses?: number | null;
  last_review_at?: string | null;
  /** A pending check from the old rules; cleared by the next grade. */
  check_due_at?: string | null;
  /** Set on a card finished under the old rules. New grades never set it. */
  finished_at?: string | null;
}

/** "later today" / "tomorrow" are whole days from now, not calendar tricks. */
const DAY_MS = 86_400_000;

const scheduler = fsrs(
  generatorParameters({
    request_retention: 0.9,
    maximum_interval: 180,
    enable_fuzz: false,
    // Whole days only: there is no ten-minute step to come back to.
    enable_short_term: false,
  }),
);

export function gradeToRating(grade: ReviewGrade) {
  switch (grade) {
    case 'again':
      return Rating.Again;
    case 'hard':
      return Rating.Hard;
    case 'good':
      return Rating.Good;
    case 'easy':
      return Rating.Easy;
  }
}

export function toFsrsCard(stored: StoredFsrsState, now = new Date()): Card {
  const reps = Number(stored.reps ?? 0);
  const stability = Number(stored.stability ?? 0);
  if (reps === 0 && stability === 0) {
    return createEmptyCard(now);
  }

  const stateNum = Number(stored.fsrs_state ?? State.Review);
  const validState =
    stateNum === State.New ||
    stateNum === State.Learning ||
    stateNum === State.Review ||
    stateNum === State.Relearning
      ? (stateNum as State)
      : State.Review;

  return {
    due: stored.due_at ? new Date(stored.due_at) : now,
    stability: Math.max(0.01, stability),
    difficulty: Math.min(10, Math.max(1, Number(stored.difficulty ?? 5))),
    elapsed_days: 0,
    scheduled_days: Math.max(0, Number(stored.interval_days ?? 0)),
    learning_steps: Math.max(0, Number(stored.learning_steps ?? 0)),
    reps,
    lapses: Math.max(0, Number(stored.lapses ?? 0)),
    state: validState,
    last_review: stored.last_review_at ? new Date(stored.last_review_at) : undefined,
  };
}

/** True once the card is finished and must not come back. */
export function isFinished(stored: StoredFsrsState): boolean {
  return Boolean(stored.finished_at);
}

function tomorrow(now: Date) {
  return new Date(now.getTime() + DAY_MS);
}

export interface ScheduledReview {
  due_at: string;
  interval_days: number;
  stability: number;
  difficulty: number;
  fsrs_state: number;
  learning_steps: number;
  reps: number;
  lapses: number;
  /** Always null now: the database column is kept for the old rules. */
  check_due_at: null;
  /** True only for a card finished under the old rules. */
  finished: boolean;
  /** True when the card must be shown again later in this session (Again). */
  repeat_in_session: boolean;
}

/**
 * Schedule a card after a grade.
 *
 * Again also repeats the card in this sitting; its saved date is tomorrow.
 * Hard, Good and Easy take the date FSRS gives them.
 */
export function scheduleFsrsReview(
  stored: StoredFsrsState,
  grade: ReviewGrade,
  now = new Date(),
): ScheduledReview {
  const card = toFsrsCard(stored, now);
  const rating = gradeToRating(grade);
  const nextCard = scheduler.next(card, now, rating).card;

  const base = {
    stability: Number(nextCard.stability.toFixed(4)),
    difficulty: Number(nextCard.difficulty.toFixed(4)),
    reps: Number(nextCard.reps),
    lapses: Number(nextCard.lapses),
  };

  // Already finished: nothing a later grade can do. Keeps a double submit or a
  // stale browser tab from resurrecting a finished card.
  if (isFinished(stored)) {
    return {
      ...base,
      due_at: stored.due_at ?? now.toISOString(),
      interval_days: Math.max(0, Number(stored.interval_days ?? 0)),
      fsrs_state: Number(stored.fsrs_state ?? State.Review),
      learning_steps: Number(stored.learning_steps ?? 0),
      check_due_at: null,
      finished: true,
      repeat_in_session: false,
    };
  }

  // FSRS keeps Hard one day after Again, so a card the learner hardly knows
  // would come back in 2 days: Hard on such a card is tomorrow, as Again is.
  const scheduled = Math.max(1, Math.round(nextCard.scheduled_days));
  const interval = grade === 'again' || (grade === 'hard' && scheduled <= 2) ? 1 : scheduled;
  return {
    ...base,
    due_at: grade === 'again' ? tomorrow(now).toISOString() : new Date(now.getTime() + interval * DAY_MS).toISOString(),
    interval_days: interval,
    fsrs_state: Number(nextCard.state),
    learning_steps: 0,
    check_due_at: null,
    finished: false,
    repeat_in_session: grade === 'again',
  };
}

/** "tomorrow", "in 3 days", "in about 3 weeks", "in about 2 months". */
export function nextReviewText(days: number): string {
  const whole = Math.max(1, Math.round(days));
  if (whole === 1) return 'tomorrow';
  if (whole < 14) return `in ${whole} days`;
  if (whole < 60) return `in about ${Math.round(whole / 7)} weeks`;
  return `in about ${Math.round(whole / 30)} months`;
}

/** The label for one grade on one card, with the date FSRS gives that card. */
export function gradeLabel(grade: ReviewGrade, stored: StoredFsrsState = {}, now = new Date()): string {
  if (grade === 'again') return 'Again · I forgot (later today)';
  const when = nextReviewText(scheduleFsrsReview(stored, grade, now).interval_days);
  if (grade === 'hard') return `Hard · ${when}`;
  if (grade === 'good') return `Good · ${when}`;
  return `Easy · I knew it at once (${when})`;
}
