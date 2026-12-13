/** Only retrieve the selected saved edit; never copy the surrounding work. */
export function selectedFeedbackEdit(kind, row, index) {
  if (!Number.isInteger(index) || index < 0) return null;
  const entries = kind === 'writing' ? row?.corrections : row?.feedback?.wordsToBetter?.changes;
  const item = Array.isArray(entries) ? entries[index] : null;
  const before = kind === 'writing' ? item?.original : item?.before;
  const after = kind === 'writing' ? (item?.corrected_sentence ?? item?.alternative) : item?.after;
  if (typeof before !== 'string' || typeof after !== 'string' || !before.trim() || !after.trim() || before.length > 300 || after.length > 300) return null;
  return { before, after };
}

/** Same normalisation the Review queue uses to compare sentences. */
function normal(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^a-z0-9'\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Whole-word match, so a short fragment cannot hit unrelated cards. */
function containsPhrase(haystack, phrase) {
  if (!phrase) return false;
  return new RegExp(`(?:^| )${escapeRegExp(phrase)}(?: |$)`).test(haystack);
}

/**
 * The Review cards that belong to the reported feedback (task 37 · F5).
 *
 * Two signals, both about this learner only:
 *   1. the card was created from a learner error of this feedback — the exact
 *      link, when the error rows carry the feedback's id;
 *   2. the card's prompt holds the reported words *and* its correction holds
 *      the reported better words, so a card built before the link existed (or
 *      from an earlier occurrence of the same mistake) still matches.
 *
 * @param {Array<{id: string, learner_error_id?: string|null, prompt_sentence?: string,
 *   corrected_sentence?: string, suspended?: boolean}>} cards the learner's open cards
 * @param {{before: string, after: string}} edit the reported change
 * @param {Set<string>} relatedErrorIds learner_error ids of this feedback
 */
export function relatedReviewCards(cards, edit, relatedErrorIds = new Set()) {
  const before = normal(edit?.before);
  const after = normal(edit?.after);
  if (!before && !after) return [];
  return (Array.isArray(cards) ? cards : []).filter((card) => {
    if (card?.learner_error_id && relatedErrorIds.has(card.learner_error_id)) return true;
    return containsPhrase(normal(card?.prompt_sentence), before)
      && containsPhrase(normal(card?.corrected_sentence), after);
  });
}

/**
 * Hide the learner's Review cards that belong to a reported feedback edit.
 * Returns the ids this call actually hid (already-hidden cards are left alone,
 * so an Undo never unhides a card the learner hid some other way).
 *
 * @param {{from: Function}} admin service-role client
 * @param {{userId: string, feedbackId: string, edit: {before: string, after: string}}} params
 * @returns {Promise<string[]>}
 */
export async function hideRelatedReviewCards(admin, { userId, feedbackId, edit }) {
  if (!admin || !userId || !edit?.before) return [];
  const { data: errorRows, error: errorErr } = await admin
    .from('learner_errors')
    .select('id, source_id')
    .eq('user_id', userId)
    .eq('original', edit.before)
    .limit(100);
  if (errorErr) throw new Error('Could not read the learner errors for this feedback.');
  const rows = Array.isArray(errorRows) ? errorRows : [];
  const fromSource = rows.filter((row) => row.source_id === feedbackId);
  const relatedErrorIds = new Set((fromSource.length ? fromSource : rows).map((row) => row.id));

  const { data: cards, error: cardErr } = await admin
    .from('error_review_cards')
    .select('id, learner_error_id, prompt_sentence, corrected_sentence, suspended')
    .eq('user_id', userId)
    .eq('suspended', false)
    .limit(500);
  if (cardErr) throw new Error('Could not read the Review cards for this learner.');

  const related = relatedReviewCards(cards, edit, relatedErrorIds);
  const hidden = [];
  for (const card of related) {
    const { data: updated, error } = await admin
      .from('error_review_cards')
      .update({ suspended: true })
      .eq('id', card.id)
      .eq('user_id', userId)
      .eq('suspended', false)
      .select('id');
    if (!error && Array.isArray(updated) && updated.length === 1) hidden.push(card.id);
  }
  return hidden;
}
