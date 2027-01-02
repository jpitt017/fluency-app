/**
 * Task 49: a refused fix is not always an optional one. When the model named a
 * real rule for words it called wrong, and only its fix was refused, the text
 * may still hold a mistake, so the page must not say "No corrections needed".
 */
import { hasSpecificB1Rule } from './ai-review-card-filter.mjs';
import { isFormatOnlyChange } from './format-only-change.mjs';
import { isSentenceBoundaryChange, hasStructureRule } from './writing-feedback-quality.mjs';

/** The guard decided the learner's own words are right, or nothing was refused. */
const LEARNER_IS_RIGHT = new Set(['capitals_only', 'no_change', 'task_tip_only', 'not_error', 'time_phrase_no_preposition',
  'group_noun_verb', 'already_fixed', 'not_in_text', 'missing_field', 'overlap', 'stranded_preposition',
  'layout', 'week_structure_correct', 'fixed_linking_frame_split', 'shared_be_adjective', 'place_without_article', 'inverted_conditional']);
const CALLED_WRONG = /\b(?:wrong|incorrect|not correct|mistakes?|errors?)\b/i;

/** @param {{ reason: string, original?: string, corrected?: string, explanation?: string, severity?: string }} refusal */
export function isPossibleMistake({ reason, original = '', corrected = '', explanation = '', severity = '' }) {
  // "a camping" → "a camp": the fix is wrong, and so are the learner's words.
  if (reason === 'false_friend_wrong_fix') return true;
  if (LEARNER_IS_RIGHT.has(reason)) return false;
  if (isSentenceBoundaryChange(original, corrected)) return hasStructureRule(explanation);
  // An optional comma, a capital, or another way to write a number.
  if (isFormatOnlyChange(original, corrected)) return false;
  return severity === 'major' || CALLED_WRONG.test(explanation) || hasSpecificB1Rule(explanation);
}

/** Nobody judged these words: another change was there, or the reply was not complete. */
const NOT_JUDGED = new Set(['overlap', 'missing_field']);

/**
 * For the Language mark: may a refused correction still point at a mistake? This
 * is stricter than `isPossibleMistake`: a refusal counts unless the guard
 * decided that the learner's words are right, or the correction changed nothing.
 * @param {{ reason: string, original?: string, corrected?: string }} refusal
 */
export function leavesDoubt({ reason, original = '', corrected = '' }) {
  if (LEARNER_IS_RIGHT.has(reason) && !NOT_JUDGED.has(reason)) return false;
  if (!original.trim() || original.trim() === corrected.trim()) return false;
  return !isFormatOnlyChange(original, corrected);
}
