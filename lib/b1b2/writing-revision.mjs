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
  { key: 'content', label: 'Did you answer the task?' },
  { key: 'communicative_achievement', label: 'Right style for the reader?' },
  { key: 'organisation', label: 'Easy to follow?' },
  { key: 'language', label: 'Grammar and words' },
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

/** The saved writings of one week's task, newest first. */
function weeklyRows(items, weekNumber) {
  return (Array.isArray(items) ? items : [])
    .filter((item) => item && item.weekNumber === weekNumber && item.source === 'week'
      && typeof item.id === 'string' && typeof item.body === 'string' && item.body.trim())
    .sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')));
}

/**
 * Restore only the latest weekly writing sequence. Two unrelated submissions
 * are not a pair: the second must explicitly point at the first, in this week.
 * Do not restore an orphan or a skipped first draft as an open revision.
 */
export function savedWeeklyDrafts(items = [], weekNumber) {
  const rows = weeklyRows(items, weekNumber);
  const latest = rows[0];
  if (!latest) return [];
  if (latest.revisedFrom) {
    const first = rows.find((item) => item.id === latest.revisedFrom && !item.revisedFrom);
    return first ? [first, latest] : [];
  }
  return revisionSkipReason(latest) ? [] : [latest];
}

/** A saved pair is complete even if the separate model-unlock read fails. An
 * open first draft still needs that marker before it can count as revision. */
export function restorableWeeklyDrafts(items = [], weekNumber, modelUnlocked = false) {
  const drafts = savedWeeklyDrafts(items, weekNumber);
  return modelUnlocked || drafts.length >= 2 ? drafts : [];
}

/**
 * The first draft whose second draft was skipped, when it is the newest work of
 * the week. The reason is saved on that row, so a reload and another device
 * both show Draft 2 as skipped.
 */
export function skippedWeeklyDraft(items = [], weekNumber) {
  const latest = weeklyRows(items, weekNumber)[0];
  return latest && !latest.revisedFrom && revisionSkipReason(latest) ? latest : null;
}

/** Why the learner skipped the second draft, or '' when they did not. */
export function revisionSkipReason(row) {
  const reason = row?.feedback?.revisionSkip?.reason;
  return typeof reason === 'string' ? reason.trim() : '';
}

/** A Draft 2 must differ from Draft 1; the same text is not a revision. */
export function isRevisedText(previousText, nextText) {
  return collapse(previousText) !== collapse(nextText);
}

/**
 * The marks of two drafts can be compared only when the same rules gave them.
 * Feedback from before the five bands has no `marksVersion`.
 * @param {unknown} before @param {unknown} after
 */
export function sameMarkingRules(before, after) {
  const version = (feedback) => (feedback && typeof feedback === 'object' ? feedback.marksVersion : null) ?? null;
  return version(before) === version(after);
}

/** Estimated band comparisons between two drafts, including unchanged areas. */
export function bandChanges(before, after) {
  if (!before || !after) return [];
  const changes = [];
  for (const { key, label } of AREA_LABELS) {
    const from = before[key]?.score;
    const to = after[key]?.score;
    if (typeof from !== 'number' || typeof to !== 'number' || !Number.isFinite(from) || !Number.isFinite(to)) continue;
    const delta = to - from;
    changes.push({
      key,
      label,
      from,
      to,
      delta,
      direction: delta > 0 ? 'Went up' : delta < 0 ? 'Went down' : 'Stayed the same',
      text: `${label}: ${from} → ${to}`,
    });
  }
  return changes;
}

/** Group only comparable areas under the label that matches their direction. */
export function bandChangeGroups(before, after) {
  const changes = bandChanges(before, after);
  return ['Went up', 'Went down', 'Stayed the same']
    .map((direction) => ({ direction, changes: changes.filter((change) => change.direction === direction) }))
    .filter((group) => group.changes.length > 0);
}

/** Short wording for a writing-feedback step: the change, then the reason. */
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
  return diffWords(before ?? '', after ?? '', { strict: true, preserveBreaks: true });
}

/** Every displayed flagged error must really have changed in Corrected. */
export function correctedTextCoversCorrections(corrected, corrections = /** @type {any[]} */ ([])) {
  const text = collapse(corrected).toLowerCase();
  return corrections.every((item) => {
    const original = collapse(item?.original).toLowerCase();
    const fixed = collapse(item?.corrected_sentence).toLowerCase();
    if (!original || !fixed) return false;
    if (!text.includes(fixed)) return false;
    return fixed.includes(original) || !text.includes(original);
  });
}

/** Display only sections for real changes, including old saved feedback. */
export function writingFeedbackDisplay({ draftText = '', corrected = '', correctedAvailable = true, corrections = /** @type {unknown[] | undefined} */ (undefined), upgrades = /** @type {unknown[] | undefined} */ (undefined), b2Text = '', possibleMistake = false } = {}) {
  const canShowCorrected = correctedAvailable !== false
    && correctedTextCoversCorrections(corrected, Array.isArray(corrections) ? corrections : []);
  const hasCorrected = canShowCorrected && typeof corrected === 'string' && Boolean(corrected.trim());
  const changes = hasCorrected ? highlightChanges(draftText, corrected) : [];
  const hasChange = changes.some((segment) => segment.type !== 'same');
  const hasHighlights = changes.some((segment) => segment.type === 'added');
  // Missing legacy arrays are not proof of an empty result. Capital-only fixes
  // are real changes, so they show Corrected. Task 48a: this is about language
  // only, so a content point or a B2 idea can stand beside it.
  const nothingToShow = Boolean(String(draftText).trim())
    && Array.isArray(corrections) && corrections.length === 0
    && Array.isArray(upgrades) && !hasChange;
  // Task 49: a fix was refused, but the words may still be wrong. Say so.
  const notSure = nothingToShow && possibleMistake === true;
  const noCorrections = nothingToShow && !notSure && correctedAvailable !== false;
  return {
    showCorrected: !noCorrections && hasCorrected && hasChange,
    showHighlightCaption: !noCorrections && hasCorrected && hasHighlights,
    showB2Text: canShowCorrected && Boolean(b2Text) && Array.isArray(upgrades) && upgrades.length > 0,
    showNoCorrections: noCorrections,
    showNotSure: notSure,
  };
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

/** Task 49: shown instead of "No corrections needed" when a refused fix may point at a mistake. */
export const NOT_SURE_MESSAGE = "We didn't find anything we're sure about. Read your text once more.";
