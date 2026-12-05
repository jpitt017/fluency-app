/**
 * Helpers for the "Type the word" first-letter gap-fills:
 * - extracting the masked word sequence from an authored `sentence`
 * - revealing one additional letter for the "Show a letter" hint (c___ o___ -> co__ o___)
 * - filling the masked gap in `sentence` to display the full corrected sentence
 */

/** Find the masked first-letter pattern in an item's sentence or fallback hint. */
export function extractSentenceMask(item) {
  const sentence = typeof item?.sentence === 'string' ? item.sentence : '';
  const body = sentence.replace(/\s*\(=.*\)\s*$/, '').trim();
  const match = body.match(/\b[A-Za-z]+_+(?:\s+(?:[A-Za-z]+_+|[A-Za-z](?=\s+[A-Za-z]+_+)))*/);
  if (match) return match[0];
  return typeof item?.hint === 'string' ? item.hint : '';
}

/** Pick the accepted answer that best fits the masked word lengths in the sentence. */
export function matchingTargetForSentence(item) {
  const mask = extractSentenceMask(item);
  const maskWords = mask.trim().split(/\s+/).filter(Boolean);
  const candidates = [
    ...(Array.isArray(item?.accept) ? item.accept : []),
    ...(typeof item?.key === 'string' ? [item.key] : []),
  ].filter((entry) => typeof entry === 'string' && entry.trim());
  if (!candidates.length) return '';
  if (!maskWords.length) return candidates[0];
  const exactLengthMatch = candidates.find((candidate) => {
    const words = candidate.trim().split(/\s+/).filter(Boolean);
    return words.length === maskWords.length
      && words.every((word, idx) => word.length === maskWords[idx].length);
  });
  if (exactLengthMatch) return exactLengthMatch;
  const sameWordCount = candidates.find((candidate) =>
    candidate.trim().split(/\s+/).filter(Boolean).length === maskWords.length,
  );
  return sameWordCount ?? candidates[0];
}

/**
 * Reveal one more letter in the masked pattern for the 1st wrong try hint
 * (e.g. `c___ o___` -> `co__ o___`). Never reveals the whole word if more
 * letters can remain hidden, and never leaks beyond one letter.
 */
export function revealOneLetterHint(item) {
  const mask = extractSentenceMask(item);
  const target = matchingTargetForSentence(item);
  if (!mask || !target) return null;

  const maskWords = mask.trim().split(/\s+/);
  const targetWords = target.trim().split(/\s+/);
  if (!maskWords.length || maskWords.length !== targetWords.length) return null;

  // Prefer the first masked word that has at least 2 underscores so at least one
  // underscore stays hidden; otherwise reveal the first word with any underscore.
  let chosenIndex = maskWords.findIndex((word) => (word.match(/_/g) ?? []).length >= 2);
  if (chosenIndex < 0) chosenIndex = maskWords.findIndex((word) => word.includes('_'));
  if (chosenIndex < 0) return mask;

  const maskedWord = maskWords[chosenIndex];
  const targetWord = targetWords[chosenIndex];
  const underscoreAt = maskedWord.indexOf('_');
  if (underscoreAt < 0 || underscoreAt >= targetWord.length) return mask;

  const updated = `${maskedWord.slice(0, underscoreAt)}${targetWord[underscoreAt]}${maskedWord.slice(underscoreAt + 1)}`;
  return maskWords.map((word, idx) => (idx === chosenIndex ? updated : word)).join(' ');
}

/** Build the full sentence with the masked gap filled by the matching target. */
export function fillTypeWordSentence(item) {
  const sentence = typeof item?.sentence === 'string' ? item.sentence.trim() : '';
  if (!sentence) return null;
  const body = sentence.replace(/\s*\(=.*\)\s*$/, '').trim();
  const target = matchingTargetForSentence(item);
  if (!target) return null;
  const mask = extractSentenceMask(item);
  if (mask && body.includes(mask)) return body.replace(mask, target);
  return null;
}
