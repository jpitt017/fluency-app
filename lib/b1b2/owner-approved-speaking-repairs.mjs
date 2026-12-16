/**
 * Narrow owner-approved speaking repair used by the Task 39 fixture. This is
 * intentionally an exact source → target pair: it completes the two recorded
 * fragments while retaining the learner's conditional "if you wear" clause.
 * It is not a general fragment-completion rule.
 */
export const T2_PROTECTIVE_CLOTHING_FRAGMENT = Object.freeze({
  original: 'And for instance, safety and hygiene. If you wear protective clothing.',
  corrected_sentence: 'For instance, safety and hygiene matter if you wear protective clothing.',
  explanation: 'Complete the fragment while retaining the learner’s conditional meaning.',
  error_category: 'other',
  severity: 'moderate',
});

const normalise = value => String(value ?? '').trim().toLowerCase()
  .replace(/[’]/g, "'")
  .replace(/\s+/g, ' ');

/** Exact-pair trust for a deterministic owner-labelled correction only. */
export function isOwnerApprovedSpeakingRepair(item) {
  return normalise(item?.original) === normalise(T2_PROTECTIVE_CLOTHING_FRAGMENT.original)
    && normalise(item?.corrected_sentence) === normalise(T2_PROTECTIVE_CLOTHING_FRAGMENT.corrected_sentence);
}
