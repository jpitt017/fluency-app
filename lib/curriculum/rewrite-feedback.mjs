/**
 * Deterministic Rewrite-item equivalence and correction guards.
 *
 * A learner's own correct wording is accepted before any AI call. The same
 * equivalence check also decides whether a model correction is trustworthy:
 * a correction must stay on the authored key or one of its accepted answers,
 * so it cannot teach a different grammar form from the one the item practises.
 */
import { matchesGrammarAnswer } from './grammar-marking.mjs';
import { equivalentWithPhraseReorder, fullSentenceFor } from './answer-feedback.mjs';

export function matchesRewriteAnswer(candidates, answer) {
  return (candidates ?? []).some((candidate) =>
    typeof candidate === 'string'
    && (matchesGrammarAnswer(candidate, answer, true) || equivalentWithPhraseReorder(candidate, answer)),
  );
}

/** True when the model's correction stays on the key or an accepted answer. */
export function correctionMatchesKey(item, corrected) {
  const candidates = [item?.key, ...(item?.accepted ?? [])]
    .filter((value) => typeof value === 'string' && Boolean(value));
  if (!candidates.length || typeof corrected !== 'string' || !corrected.trim()) return false;
  return matchesRewriteAnswer(candidates, corrected);
}

/** The authored full sentence used when the model's correction is off-key. */
export function correctSentenceFor(item) {
  if (item?.key) return fullSentenceFor(item.context.prompt, item.key);
  return item?.accepted?.[0] ?? '';
}
