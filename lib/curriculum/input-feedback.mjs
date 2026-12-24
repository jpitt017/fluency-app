import { markInputAnswer } from './input-marking.mjs';
import { isFinalInputAttempt } from './input-attempts.mjs';

const ANNOTATED_KEY = /^(True|False)\s*\((.+)\)$/i;

/** The note in "False (she had visited twice)" as a sentence, for an item without a reason. */
function keyNoteSentence(key) {
  const note = ANNOTATED_KEY.exec(key)?.[2].trim();
  if (!note) return null;
  return `${note.charAt(0).toLocaleUpperCase('en-GB')}${note.slice(1)}${/[.!?]$/.test(note) ? '' : '.'}`;
}

/**
 * Construct the same feedback for a new check and for a saved answer.
 * @param {{item: {options: string[], key: string, hint?: string, whyNot?: Record<string, string>}, marked: {correct: boolean, nearly?: boolean, reason: string | null}, answer: string, tries: number, withHelp?: boolean, addedToReview?: boolean, authoredReason?: string | null, sourceLine?: string | null}} params
 */
export function inputFeedback({ item, marked, answer, tries, withHelp = false, addedToReview = false, authoredReason = null, sourceLine = null }) {
  const typed = item.options.length === 0;
  const reason = marked.reason ?? authoredReason ?? keyNoteSentence(item.key);
  const hint = item.hint ?? null;
  if (marked.correct) {
    return {
      correct: true,
      nearly: Boolean(marked.nearly),
      verdict: 'correct',
      retry: false,
      tries,
      maxTries: typed ? 2 : 1,
      withHelp,
      answer,
      ...(!typed ? { correctAnswer: /^(True|False)\s*\(/i.exec(item.key)?.[1] ?? item.key } : {}),
      reason,
      sourceLine,
      addedToReview,
    };
  }
  if (typed && tries === 1) {
    return {
      correct: false,
      nearly: false,
      verdict: 'retry',
      retry: true,
      tries: 1,
      maxTries: 2,
      withHelp: false,
      answer,
      reason: null,
      correctAnswer: null,
      correctSentence: null,
      sourceLine: null,
      hint,
      whyNot: null,
      addedToReview: false,
    };
  }
  const annotated = ANNOTATED_KEY.exec(item.key);
  return {
    correct: false,
    nearly: Boolean(marked.nearly),
    verdict: marked.nearly ? 'nearly' : 'wrong',
    retry: false,
    tries,
    maxTries: typed ? 2 : 1,
    withHelp: false,
    answer,
    correctAnswer: annotated ? annotated[1] : item.key,
    correctSentence: sourceLine,
    reason,
    sourceLine,
    hint,
    whyNot: item.whyNot?.[answer] ?? null,
    addedToReview,
  };
}

/**
 * Restore one checked row without sending keys for any unanswered item. A
 * first wrong typed answer stays editable and sees only its hint; choices are
 * final on their first check. Stored correctness is the learner's saved mark.
 * @param {{options: string[], key: string, hint?: string, whyNot?: Record<string, string>}} item
 * @param {{answer?: unknown, correct?: unknown, created_at?: string, updated_at?: string}} row
 * @param {{reason?: string, sourceLine?: string} | null} reviewed
 */
export function restoreInputAnswer(item, row, reviewed = null) {
  if (!item || !row || typeof row.answer !== 'string' || typeof row.correct !== 'boolean') return null;
  const typed = item.options.length === 0;
  const final = isFinalInputAttempt(row, typed);
  const created = row.created_at ? Date.parse(row.created_at) : NaN;
  const updated = row.updated_at ? Date.parse(row.updated_at) : NaN;
  const updatedAfterFirst = Number.isFinite(created) && Number.isFinite(updated) && updated > created;
  const tries = typed && final && (!row.correct || updatedAfterFirst) ? 2 : 1;
  let marked;
  try {
    marked = { ...markInputAnswer(item, row.answer), correct: row.correct };
  } catch {
    // Old answer options can change; retain the stored mark and feedback.
    marked = { correct: row.correct, reason: null };
  }
  return inputFeedback({
    item,
    marked,
    answer: row.answer,
    tries,
    withHelp: typed && row.correct && updatedAfterFirst,
    authoredReason: reviewed?.reason ?? null,
    sourceLine: reviewed?.sourceLine ?? null,
  });
}
