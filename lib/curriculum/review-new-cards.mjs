/**
 * Which mistakes become *new* Review cards (requirement 3b).
 *
 * Two rules, both about the supply of cards rather than about a sitting:
 *
 *   1. At most 3 new mistake cards come from one writing or speaking task. A
 *      task that produced eight corrections is eight pieces of feedback, but
 *      only three pieces of homework.
 *   2. A mistake the learner has already made before does not make a second
 *      card: it raises that card's `occurrence_count` instead. The card already
 *      holds the rule and the correction, so a duplicate would only compete
 *      with it for a daily slot.
 *
 * Pure and database-free so the picking order can be tested: the week's grammar
 * first (the point being practised this week), then the biggest errors.
 */

/** Cards one task may add. */
export const NEW_CARDS_PER_TASK = 3;

const SEVERITY_RANK = { major: 3, moderate: 2, minor: 1 };

/**
 * Order a task's corrections so the first `limit` are the ones worth a card:
 * the week's grammar first, then the most serious error.
 *
 * Stable within equal ranks, so the AI's own order decides ties.
 */
export function orderCorrectionsForCards(corrections) {
  // The caller decides which corrections match this week's grammar (see
  // matchesWeekGrammar) and sets `weekGrammarMatch`; ordering them is all this
  // has to do, so the same helper works for writing, speaking and mediation.
  const isWeeklyGrammar = (correction) => Boolean(correction.weekGrammarMatch);
  return [...corrections]
    .map((correction, position) => ({ correction, position }))
    .sort((a, b) => {
      const grammar =
        Number(isWeeklyGrammar(b.correction)) - Number(isWeeklyGrammar(a.correction));
      if (grammar !== 0) return grammar;
      const severity =
        (SEVERITY_RANK[b.correction.severity] ?? 2) - (SEVERITY_RANK[a.correction.severity] ?? 2);
      if (severity !== 0) return severity;
      return a.position - b.position;
    })
    .map((entry) => entry.correction);
}

/**
 * Does `candidate` repeat a card the learner already has?
 *
 * The same rule the writing route already used to dedupe, kept in one place:
 * same category and a near-identical prompt, or an identical prompt *and*
 * correction across categories (so one sentence cannot spawn two cards).
 */
export function findDuplicateCard(candidate, existing, similarity = 0.85) {
  const normKey = candidate.normalized_key;
  const normCorrected = candidate.normalized_corrected;
  return (existing ?? []).find((card) => {
    const sameCategory =
      card.category === candidate.category &&
      (card.normalized_key === normKey ||
        tokenJaccard(card.prompt_sentence, candidate.prompt_sentence) >= similarity);
    const sameSentence =
      card.normalized_key === normKey &&
      normalizeCardText(card.corrected_sentence ?? '') === normCorrected;
    return Boolean(sameCategory || sameSentence);
  }) ?? null;
}

/** The same normalisation used for `normalized_key`: lowercase words only. */
export function normalizeCardText(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^a-z0-9'\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenJaccard(a, b) {
  const setA = new Set(normalizeCardText(a).split(' ').filter(Boolean));
  const setB = new Set(normalizeCardText(b).split(' ').filter(Boolean));
  if (!setA.size || !setB.size) return 0;
  let intersection = 0;
  for (const word of setA) if (setB.has(word)) intersection += 1;
  return intersection / (setA.size + setB.size - intersection);
}

/**
 * Whether a correction is about the grammar point this week is teaching.
 *
 * Only a signal for ordering, never a filter: a serious mistake from any
 * category still deserves a card, it just queues behind the week's grammar.
 */
export function matchesWeekGrammar(correction, weekGrammar) {
  if (!weekGrammar) return false;
  const haystack = [
    correction.rule,
    correction.other_label,
    correction.explanation,
    correction.error_category,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  const needles = String(weekGrammar)
    .toLowerCase()
    .split(/[^a-z0-9']+/)
    .filter((word) => word.length > 3);
  return needles.some((needle) => haystack.includes(needle));
}
