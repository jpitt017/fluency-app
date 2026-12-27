/**
 * The one British IPA notation convention for authored pronunciation content.
 *
 * Extracted from `scripts/check-week-content.mjs` so the week-content gate
 * and the speaking-pronunciation tests validate the same rules:
 *
 *   - lexical nuclei carry the primary stress mark ˈ;
 *   - weak function-word forms (schwa /ʊ/ and unstressed light auxiliaries)
 *     are shown unstressed and must be pointed out in the tip when the whole
 *     said line is weak;
 *   - no rhotic or American-only symbols;
 *   - punctuation-only said/tip is rejected.
 *
 * Plain `.mjs` so unit tests import it with no build step.
 */

/** True for a non-empty string of text (same rule the content gate uses). */
export function hasText(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

// --- sayIt / IPA notation rules (British, single convention) ---
// Lexical nuclei carry the primary stress mark ˈ; weak function-word forms
// (schwa /ʊ/ and unstressed light auxiliaries) are shown unstressed and must
// be pointed out in the tip when the whole said line is weak.
// No rhotic or American-only symbols. Punctuation-only said/tip is rejected.
export const IPA_NUCLEUS = /(ɪə|eə|ʊə|eɪ|aɪ|ɔɪ|əʊ|aʊ|iː|uː|ɜː|ɑː|ɔː|æ|ʌ|ɒ|ɑ|e|i|u|ɪ|ʊ|ə|o|ɔ)/g;
export const REDUCED_NUCLEI = new Set(['ə', 'ʊ']);
export const WEAK_AUX_WORDS = new Set([
  'aɪ', 'aɪv', 'aɪm', 'aɪl', 'aɪd', 'aɪz',
  'iː', 'iːd', 'iːz', 'iːl',
  'wiːd', 'wiːl', 'wɪə', 'weə', 'wen',
  'jiː', 'jiːl', 'hiː', 'hiːz', 'hiːl',
  'ʃiː', 'ʃiːz', 'ʃiːl', 'ðeɪ', 'ðeɪd', 'ðeɪl',
  'ɪts', 'ɪtl', 'ɪz',
  // Task 49 (7.43): unstressed function words in the new Say it lines:
  // been ("I've been studying"), in, if, it and you.
  'bɪn', 'ɪn', 'ɪf', 'ɪt', 'juː',
  // Week 5: be after a modal ("must be") and me after told, both short and weak.
  // Only /bi/ and /mi/: a long, strong /biː/ or /miː/ still needs its mark.
  'bi', 'mi',
]);
export const STRESS_MARKS = /[ˈˌ]/;
export const RHOTIC_OR_AME = /[ɹɚɝɾ]/;

export function sayItWords(value) {
  if (typeof value !== 'string') return [];
  return value
    .replace(/[/·|()“”"]/g, ' ')
    .split(/\s+/)
    .map((word) => word.trim())
    .filter(Boolean);
}

/** True when the word carries at least one non-reduced (strong) nucleus. */
export function wordIsStrong(word) {
  const plain = word.replace(STRESS_MARKS, '');
  if (WEAK_AUX_WORDS.has(plain)) return false;
  const nuclei = plain.match(IPA_NUCLEUS) ?? [];
  if (!nuclei.length) return false;
  return nuclei.some((nucleus) => !REDUCED_NUCLEI.has(nucleus));
}

export const hasLetters = (value) => typeof value === 'string' && /[A-Za-zÀ-ɏ]/.test(value);

/** Notation issues for an IPA-bearing field (said / formBox.sayIt.ipa). */
export function ipaNotationIssues(value, label) {
  const prefix = label ? `${label}: ` : '';
  if (RHOTIC_OR_AME.test(value ?? '')) return [`${prefix}uses rhotic or American-only symbols`];
  const issues = [];
  for (const word of sayItWords(value)) {
    if (wordIsStrong(word) && !STRESS_MARKS.test(word)) {
      issues.push(`${prefix}"${word}" has a strong vowel but no stress mark (ˈ)`);
    }
  }
  return issues;
}

/** Full issue list for one Say-it entry: trivial fields, stress, weak-form notes. */
export function sayItIssues(entry) {
  const issues = [];
  if (!hasText(entry?.written) || !hasText(entry?.tip)) issues.push('written form and tip are required');
  if (entry?.said !== undefined && !hasLetters(entry.said)) issues.push('said carries no spoken form (dash-only is not allowed)');
  if (hasText(entry?.tip) && !hasLetters(entry.tip)) issues.push('tip carries no text (dash-only is not allowed)');
  if (typeof entry?.said === 'string' && hasText(entry.said)) {
    issues.push(...ipaNotationIssues(entry.said, 'said'));
    const spokenWords = sayItWords(entry.said);
    if (spokenWords.length && spokenWords.every((word) => !wordIsStrong(word))) {
      const plainTip = entry.tip ?? '';
      const mentionsWeakForm = /weak|short/i.test(plainTip)
        || spokenWords.some((word) => plainTip.includes(word.replace(STRESS_MARKS, '')));
      if (!mentionsWeakForm) {
        issues.push('said shows a weak form but the tip never points it out');
      }
    }
  }
  if (typeof entry?.tip === 'string' && RHOTIC_OR_AME.test(entry.tip)) {
    issues.push('tip uses rhotic or American-only symbols');
  }
  return issues;
}

/** Task 49 (7.45): a Say it line without its recorded clip has no Listen. */
export function sayItAudioIssues(entry) {
  return hasText(entry?.audioUrl) ? [] : ['no recorded audio, so the line has no Listen button'];
}

const RESPELLED = /\b(was|than|can't|can|used to|have to|has to|I'd|should|could)\b[^"]*?"([^"]{3,})"/g;

/** Every note respells the same word in the same way (task 49 · 7.42). */
export function respellingIssues(entries) {
  const seen = new Map();
  const issues = [];
  for (const { tip } of entries) {
    // Symbols stay behind "Show sound symbols", never in the note.
    if (/\/[^/\s]+\/|[ˈˌəɪʊæʌɒɔɜɑθðʃʒŋː]/.test(String(tip ?? ''))) issues.push(`a note shows a sound symbol: ${tip}`);
    for (const [, word, spelling] of String(tip ?? '').matchAll(RESPELLED)) {
      if (seen.has(word) && seen.get(word) !== spelling) issues.push(`"${word}" is respelled "${seen.get(word)}" and "${spelling}"`);
      else seen.set(word, spelling);
    }
  }
  return issues;
}
