/**
 * Revise-and-resubmit loop (Task 13): the pure rules the Lab, the skip route and
 * the portfolio share. No React and no database here, so every rule is tested
 * in tests/unit/writing-revision.test.mjs.
 *
 * The loop: Draft 1 is checked and shown with feedback; the learner edits the
 * same text and checks Draft 2; the task is then complete. "Skip" is allowed
 * after Draft 1 with a reason, and counts as "with help".
 */
import { changeHunks, diffWords, normaliseSpaces as collapse } from './writing-feedback-quality.mjs';

export const AREA_LABELS = [
  { key: 'content', label: 'Content' },
  { key: 'communicative_achievement', label: 'Communicative achievement' },
  { key: 'organisation', label: 'Organisation' },
  { key: 'language', label: 'Language' },
];

export const SKIP_REASON_MIN = 8;
export const SKIP_REASON_MAX = 200;
export const SKIP_COUNTED_AS = 'with help';

/**
 * Where the learner is in the loop.
 *  - 'first'     : nothing checked yet
 *  - 'revise'    : Draft 1 checked; Draft 2 (or skip) still open
 *  - 'complete'  : Draft 2 checked
 *  - 'skipped'   : Draft 2 skipped with a reason (counted as with help)
 */
export function revisionStage(drafts = [], skipped = false) {
  if (skipped) return 'skipped';
  if (drafts.length >= 2) return 'complete';
  if (drafts.length === 1) return 'revise';
  return 'first';
}

/** A Draft 2 must differ from Draft 1; the same text is not a revision. */
export function isRevisedText(previousText, nextText) {
  return collapse(previousText) !== collapse(nextText);
}

/**
 * Estimated band changes between two drafts, e.g. Organisation: 2 → 3.
 * Only areas whose score changed are returned.
 */
export function bandChanges(before, after) {
  if (!before || !after) return [];
  const changes = [];
  for (const { key, label } of AREA_LABELS) {
    const from = before[key]?.score;
    const to = after[key]?.score;
    if (typeof from !== 'number' || typeof to !== 'number' || from === to) continue;
    changes.push({
      key,
      label,
      from,
      to,
      delta: to - from,
      text: `${label}: ${from} → ${to}`,
    });
  }
  return changes;
}

/** Short wording for an "Improve your writing" step: the change, then the reason. */
export function improvementSteps(mainPoints = [], limit = 3) {
  return mainPoints.slice(0, Math.min(limit, 3)).map((point, index) => ({
    id: `fix-${index + 1}`,
    action: `Change "${point.original}" to "${point.corrected_sentence}"`,
    reason: point.explanation,
  }));
}

/**
 * Word-level highlight of how `after` differs from `before`. Case and
 * punctuation count, so a comma splice and a capital letter both show.
 * Returns segments { type: 'same' | 'added' | 'removed', text }.
 */
export function highlightChanges(before, after) {
  return diffWords(before ?? '', after ?? '', { strict: true });
}

/** Only the added words, for showing "what changed" on the newer draft. */
export function addedWords(before, after) {
  return highlightChanges(before, after).filter((t) => t.type === 'added').map((t) => t.text);
}

export function changedSpanCount(before, after) {
  return changeHunks(highlightChanges(before, after)).length;
}

/** Validate a skip reason from the learner. Returns an error message or null. */
export function skipReasonError(reason) {
  const text = collapse(reason);
  if (text.length < SKIP_REASON_MIN) return `Tell us why in a few words (at least ${SKIP_REASON_MIN} characters).`;
  if (text.length > SKIP_REASON_MAX) return `Keep the reason under ${SKIP_REASON_MAX} characters.`;
  return null;
}

/** The label for a saved draft in My work. */
export function portfolioDraftLabel(item, allItems = []) {
  if (item.revisedFrom) return 'Draft 2 · revised';
  if (allItems.some((other) => other.revisedFrom === item.id)) return 'Draft 1 · first draft';
  return null;
}

/** Tabs for the two drafts in the Lab. */
export function draftTabs(drafts = []) {
  return drafts.map((draft, index) => ({
    id: index + 1,
    label: `Draft ${index + 1}`,
    checked: Boolean(draft.result),
  }));
}
