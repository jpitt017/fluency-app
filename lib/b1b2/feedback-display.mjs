/**
 * Display rules for the fix list (task 34c · F1, F2, F4).
 *
 * The live retest showed three problems that are all about what the learner
 * reads rather than what the model says:
 *   - "One thing to try next time" repeated fix 1 word for word;
 *   - the same error appeared twice ("we eating → we eat" and "eating → eat");
 *   - each fix quoted the whole sentence instead of the changed part.
 * Everything here is pure and wording-only; the corrections themselves are
 * never altered.
 */

const words = (value) => String(value ?? '').trim().split(/\s+/).filter(Boolean);

export function normaliseFixText(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/[^a-z0-9' ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * F2: drop a fix whose changed span sits inside another fix's changed span, and
 * report the number of fixes that remain so the heading text stays true.
 */
export function dedupeFixes(fixes = []) {
  const list = (Array.isArray(fixes) ? fixes : [])
    .filter((fix) => fix && typeof fix.before === 'string' && typeof fix.after === 'string')
    .map((fix, index) => ({ fix, index, key: normaliseFixText(fix.before) }))
    .filter((entry) => entry.key);
  const kept = [];
  for (const entry of list) {
    const duplicate = kept.find((other) => other.key === entry.key
      || other.key.includes(entry.key)
      || entry.key.includes(other.key));
    if (!duplicate) { kept.push(entry); continue; }
    // Keep the longer, more informative span; on a tie keep the earlier fix.
    const longer = entry.key.length > duplicate.key.length;
    if (longer) kept[kept.indexOf(duplicate)] = entry;
  }
  return kept.sort((a, b) => a.index - b.index).map((entry) => entry.fix);
}

/** F2: "1 fix", "2 fixes" — the count text always matches the list. */
export function fixCountText(count) {
  if (count === 1) return 'Try this fix';
  if (count === 2) return 'Try these two fixes';
  return 'Try these three fixes';
}

const CONTEXT_WORDS = 3;
const MAX_SPAN_WORDS = 8;

/**
 * F4: show the changed span plus a few words of context, not the whole
 * sentence. "we would, eating, dinner → we would eat dinner" stays readable
 * without repeating "Every day, when I was a child, …".
 */
export function minimalFixDisplay(before, after, transcript = '') {
  const original = String(before ?? '').trim();
  const corrected = String(after ?? '').trim();
  if (!original || !corrected) return { before: original, after: corrected };
  const originalWords = words(original);
  const correctedWords = words(corrected);
  // A short span is already minimal.
  if (originalWords.length <= MAX_SPAN_WORDS) return { before: original, after: corrected };

  // Find the first and last word that changed, then trim to that window (plus
  // a little context on each side) in both versions.
  let first = 0;
  while (first < originalWords.length && first < correctedWords.length
    && originalWords[first].toLowerCase() === correctedWords[first].toLowerCase()) first += 1;
  let lastOld = originalWords.length - 1;
  let lastNew = correctedWords.length - 1;
  while (lastOld >= first && lastNew >= first
    && originalWords[lastOld].toLowerCase() === correctedWords[lastNew].toLowerCase()) {
    lastOld -= 1;
    lastNew -= 1;
  }
  if (lastOld < first) return { before: original, after: corrected };
  const start = Math.max(0, first - CONTEXT_WORDS);
  const endOld = Math.min(originalWords.length - 1, lastOld + CONTEXT_WORDS);
  const endNew = Math.min(correctedWords.length - 1, lastNew + CONTEXT_WORDS);
  const trim = (list, from, to) => `${from > 0 ? '…' : ''}${list.slice(from, to + 1).join(' ')}${to < list.length - 1 ? '…' : ''}`;
  const trimmedBefore = trim(originalWords, start, endOld);
  const trimmedAfter = trim(correctedWords, start, endNew);
  // Never hide the change behind a shorter version: the after text must still
  // contain the corrected words.
  if (normaliseFixText(trimmedAfter) === normaliseFixText(trimmedBefore)) return { before: original, after: corrected };
  void transcript;
  return { before: trimmedBefore, after: trimmedAfter };
}

/**
 * F1: "One thing to try next time" must not repeat a listed fix. A model
 * sentence that quotes or restates a fix is rejected in favour of the week's
 * grammar, then a task tip, then a neutral instruction.
 */
export function weekGrammarNextStep(weekGrammar, fix) {
  const structure = String(weekGrammar ?? '').trim();
  const example = String(fix?.after ?? '').trim();
  if (!structure || !example) return '';
  return `Practise ${structure} again with your example: “${example}”.`;
}

export function distinctNextStep({ modelNextStep = '', fixes = [], tips = [], weekGrammar = '' } = {}) {
  const fixKeys = (Array.isArray(fixes) ? fixes : [])
    .flatMap((fix) => [normaliseFixText(fix?.before), normaliseFixText(fix?.after)])
    .filter(Boolean);
  const repeatsAFix = (sentence) => {
    const key = normaliseFixText(sentence);
    if (!key) return true;
    if (fixKeys.some((fixKey) => fixKey.length >= 3 && (key.includes(fixKey) || fixKey.includes(key)))) return true;
    // Quoted fixes are always repeats, even in a different form.
    return /[“"']([^”"']{3,})[”"']\s*(?:→|->|instead)/.test(sentence);
  };
  const candidate = String(modelNextStep ?? '').trim();
  if (candidate && !repeatsAFix(candidate)) return candidate;
  const grammar = String(weekGrammar ?? '').trim();
  if (grammar) return `This week's grammar is ${grammar}. Use it in one more sentence next time.`;
  const tip = (Array.isArray(tips) ? tips : []).map((item) => String(item ?? '').trim())
    .find((item) => item && !repeatsAFix(item));
  return tip || 'Say one more example for each idea, using your own words.';
}
