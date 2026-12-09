/**
 * Deduplicate word highlights across a passage or transcript.
 *
 * Each highlighted word or phrase is marked only once — the first time it
 * appears. Later occurrences are rendered as plain text.
 *
 * Priority when a segment could match more than one highlight kind:
 *   known (Words to know, underline) > card (this week's vocabulary, green) >
 *   gloss (amber).
 *
 * Matching is exact on the segment's gloss/card key or, for `known`, on the
 * segment text itself. Word forms (decide / decided) are NOT automatically
 * treated as the same item; they count as the same only if the authored list
 * explicitly includes both forms as separate keys.
 *
 * @typedef {object} HighlightSegment
 * @property {string} text - the segment text
 * @property {string} [gloss] - gloss key, if this segment is a gloss highlight
 * @property {string} [card] - card key, if this segment is a card highlight
 * @property {boolean} [known] - whether this segment is a known word
 *
 * @param {HighlightSegment[]} segments - text segments, each with optional gloss / card / known
 * @returns {HighlightSegment[]} segments with highlight info stripped from duplicates
 */
export function dedupeHighlights(segments) {
  const highlighted = new Set();

  return segments.map((segment) => {
    // Determine priority: known > card > gloss
    let kind = null;
    let key = null;

    if (segment.known) {
      kind = 'known';
      key = segment.text.toLowerCase();
    } else if (segment.card) {
      kind = 'card';
      key = segment.card.toLowerCase();
    } else if (segment.gloss) {
      kind = 'gloss';
      key = segment.gloss.toLowerCase();
    }

    if (!kind || !key) {
      return segment;
    }

    const mark = `${kind}:${key}`;

    if (highlighted.has(mark)) {
      // Already highlighted earlier in the passage — render as plain text.
      return {
        ...segment,
        known: false,
        card: undefined,
        gloss: undefined,
      };
    }

    highlighted.add(mark);
    return segment;
  });
}
