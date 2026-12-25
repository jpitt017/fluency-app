/** Shared rules for safe, quota-aware mediation practice. */

// Task 34c · E2: one request, one unit. Voice mediation still transcribes only
// (it never pays for a full speaking evaluation), and every endpoint costs the
// same single unit so a whole week of practice fits inside the daily allowance.
export const MEDIATION_TRANSCRIBE_UNITS = 1;
export const MEDIATION_FEEDBACK_UNITS = 1;
export const SPEAKING_EVALUATE_UNITS = 1;
export const MEDIATION_LOW_CONFIDENCE_THRESHOLD = 0.6;

export interface MediationReviewInput {
  confidence: number | null;
  disputed?: boolean;
  attemptNumber?: number;
}

export interface MediationReviewDecision {
  needsReview: boolean;
  reviewReason: string | null;
}

/**
 * Mediation answers are human-checked only via the three existing rules:
 * low AI confidence, a learner dispute, and the 1-in-10 spot check.
 */
export function decideMediationReview({
  confidence,
  disputed = false,
  attemptNumber = 1,
}: MediationReviewInput): MediationReviewDecision {
  if (disputed) return { needsReview: true, reviewReason: 'disputed' };
  if (
    typeof confidence === 'number' &&
    Number.isFinite(confidence) &&
    confidence < MEDIATION_LOW_CONFIDENCE_THRESHOLD
  ) {
    return { needsReview: true, reviewReason: 'low_ai_confidence' };
  }
  if (attemptNumber > 0 && attemptNumber % 10 === 0) {
    return { needsReview: true, reviewReason: 'spot_check' };
  }
  return { needsReview: false, reviewReason: null };
}

const MEDIATION_CRITERIA = ['Task fulfilment', 'Clarity for the reader', 'Language accuracy', 'Organisation'];

export interface MediationNotes {
  criteria: { label: string; note: string }[];
  readerNeed: string;
  feedback: string;
  suggestion: string;
}

/**
 * Only what the assessor really said. A missing part stays missing: a kind
 * sentence that nobody wrote about this answer is not feedback. Null when the
 * reply has no note on any of the four criteria.
 */
export function mediationNotes(reply: Record<string, unknown>): MediationNotes | null {
  const words = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
  const rows = Array.isArray(reply.criteria) ? reply.criteria : [];
  const criteria = MEDIATION_CRITERIA.flatMap((label, index) => {
    const row = rows[index] as { label?: unknown; note?: unknown } | null | undefined;
    const note = words(row?.note);
    return note ? [{ label: words(row?.label) || label, note }] : [];
  });
  if (!criteria.length) return null;
  return { criteria, readerNeed: words(reply.readerNeed), feedback: words(reply.feedback), suggestion: words(reply.suggestion) };
}

export interface MediationAttemptInput {
  userId: string;
  week: number;
  taskKey: string;
  transcript: string | null;
  responseText: string | null;
  feedback: Record<string, unknown>;
  confidence: number | null;
  disputed?: boolean;
  attemptNumber?: number;
}

export interface MediationAttemptRow {
  user_id: string;
  week: number;
  task_key: string;
  transcript: string | null;
  response_text: string | null;
  feedback: Record<string, unknown>;
  needs_review: boolean;
  review_reason: string | null;
  disputed: boolean;
}

export function buildMediationAttempt(input: MediationAttemptInput): MediationAttemptRow {
  const decision = decideMediationReview({
    confidence: input.confidence,
    disputed: input.disputed,
    attemptNumber: input.attemptNumber,
  });

  return {
    user_id: input.userId,
    week: input.week,
    task_key: input.taskKey,
    transcript: input.transcript,
    response_text: input.responseText,
    feedback: input.feedback,
    needs_review: decision.needsReview,
    review_reason: decision.reviewReason,
    disputed: Boolean(input.disputed),
  };
}
