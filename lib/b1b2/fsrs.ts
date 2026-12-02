import { createEmptyCard, fsrs, generatorParameters, Rating, State, type Card } from 'ts-fsrs';

/**
 * Review scheduling on top of FSRS.
 *
 * FSRS decides *memory*: stability, difficulty and when a card would naturally
 * come back. This module adds the four plain-English outcomes the learner sees,
 * because "Good" in this app is not "FSRS's next interval" — it is "one more
 * check, in a week":
 *
 * | Grade | What the learner is told        | What happens                                                              |
 * |-------|---------------------------------|---------------------------------------------------------------------------|
 * | Again | Again · later today             | Repeats later in this session, then tomorrow. FSRS keeps learning.        |
 * | Hard  | Hard · tomorrow                 | Back tomorrow. FSRS keeps learning.                                       |
 * | Good  | Good · one more check in a week | Comes back once in about 7 days; right then, it is finished.              |
 * | Easy  | Easy · finished                 | Done. It does not come back.                                              |
 *
 * A card whose *next* appearance is that one-more check marks the second
 * outcome: `check_due_at` is set. Grading Good (or Easy) at the check finishes
 * the card; grading Again or Hard drops it back to normal FSRS spacing.
 *
 * The rules apply from a card's next review onwards, so no learner data needs
 * rewriting: a card graded under the old rules simply behaves the new way the
 * next time it is shown (requirement 1g).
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
  /** Set while the card's next appearance is its one-more check. */
  check_due_at?: string | null;
  /** Set once the card is finished (Easy, or a passed check). */
  finished_at?: string | null;
}

/** The one-more check after a Good: "about 7 days". */
export const CHECK_INTERVAL_DAYS = 7;

/** "later today" / "tomorrow" are whole days from now, not calendar tricks. */
const DAY_MS = 86_400_000;

const scheduler = fsrs(
  generatorParameters({
    request_retention: 0.9,
    maximum_interval: 180,
    enable_fuzz: false,
    enable_short_term: true,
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

/**
 * True when the card is sitting on its one-more check: it has been given a
 * check date, and it has not been finished. Grading it Good now finishes it.
 */
export function isOneMoreCheck(stored: StoredFsrsState): boolean {
  return Boolean(stored.check_due_at) && !stored.finished_at;
}

/** True once the card is finished and must not come back. */
export function isFinished(stored: StoredFsrsState): boolean {
  return Boolean(stored.finished_at);
}

function tomorrow(now: Date) {
  return new Date(now.getTime() + DAY_MS);
}

function checkDue(now: Date) {
  return new Date(now.getTime() + CHECK_INTERVAL_DAYS * DAY_MS);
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
  /** The date of the one-more check, or null when the card is on normal spacing. */
  check_due_at: string | null;
  /** True when this grade finishes the card: it does not come back. */
  finished: boolean;
  /** True when the card must be shown again later in this session (Again). */
  repeat_in_session: boolean;
}

/**
 * Schedule a card after a grade.
 *
 * The FSRS memory state is always advanced by the grade, so a card that keeps
 * coming back still learns something. What changes per grade is the date the
 * learner sees next, and whether there is a next time at all.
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

  if (grade === 'easy') {
    return {
      ...base,
      due_at: nextCard.due.toISOString(),
      interval_days: Math.max(1, Math.round(nextCard.scheduled_days)),
      fsrs_state: Number(nextCard.state),
      learning_steps: 0,
      check_due_at: null,
      finished: true,
      repeat_in_session: false,
    };
  }

  if (grade === 'good') {
    // Good at the check is the second right answer: the card is done.
    if (isOneMoreCheck(stored)) {
      return {
        ...base,
        due_at: now.toISOString(),
        interval_days: 0,
        fsrs_state: Number(State.Review),
        learning_steps: 0,
        check_due_at: null,
        finished: true,
        repeat_in_session: false,
      };
    }

    // Otherwise: one more check in about a week, and *no* ten-minute return.
    // Good therefore cannot use FSRS's own due date (a new card's Good is
    // minutes away); the memory state still comes from FSRS.
    const due = checkDue(now);
    return {
      ...base,
      due_at: due.toISOString(),
      interval_days: CHECK_INTERVAL_DAYS,
      fsrs_state: Number(State.Review),
      learning_steps: 0,
      check_due_at: due.toISOString(),
      finished: false,
      repeat_in_session: false,
    };
  }

  // Again and Hard: normal spacing resumes, and the card is back tomorrow. A
  // pending check is cleared, because the learner has shown they do not know it
  // yet — the "one more check" only counts after a Good.
  return {
    ...base,
    due_at: tomorrow(now).toISOString(),
    interval_days: 1,
    fsrs_state: Number(nextCard.state),
    learning_steps: 0,
    check_due_at: null,
    finished: false,
    repeat_in_session: grade === 'again',
  };
}

/** The plain words on the grade buttons (requirement 1e). */
export const GRADE_LABELS: Record<ReviewGrade, string> = {
  again: 'Again · later today',
  hard: 'Hard · tomorrow',
  good: 'Good · one more check in a week',
  easy: 'Easy · finished',
};

/**
 * The label for one grade on one card.
 *
 * At the one-more check, Good is the answer that finishes the card, so the
 * button says so instead of promising another week.
 */
export function gradeLabel(grade: ReviewGrade, { atCheck = false } = {}): string {
  if (atCheck && grade === 'good') return 'Good · finished';
  return GRADE_LABELS[grade];
}
