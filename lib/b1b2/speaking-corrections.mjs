/**
 * Fully corrected speaking answers and the ranked "fix these in try 2" list.
 *
 * Three rules drive this module:
 *
 *   1. A fully corrected version, or none. `applyAllCorrections` either
 *      applies every verified correction to the transcript or returns
 *      `text: null` — a half-corrected answer is never shown.
 *   2. Minimal edits. Each correction replaces the learner's own words with
 *      the smallest fix; nothing else in the transcript changes.
 *   3. Honest try-2 credit. `detectUsedFixes` only reports a fix as used
 *      when the corrected words are in the retry transcript AND the original
 *      words are not. Anything it cannot verify comes back `used: null` and
 *      the UI says nothing.
 *
 * Plain `.mjs` so unit tests import it with no build step.
 */
import { matchesWeekGrammar } from '../curriculum/review-new-cards.mjs';
import { finalFixExplanation } from './feedback-display.mjs';
import { isSpellingOnlyChange, spokenDisplayText, spokenFixesOnly } from './spoken-display.mjs';

/** Errors that change what the sentence means (severity "major" is the model's
 *  own mark; these categories also count when the model under-marked). */
const MEANING_CHANGING_CATEGORIES = new Set([
  'word_order',
  'word_choice',
  'subject_verb',
  'modal_verb',
  'countable_uncountable',
]);

function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeForMatch(text) {
  return String(text ?? '')
    .replace(/[’]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/** One space where words went; a new line between two sentences stays. */
function withoutExtraSpaces(text) {
  return text.replace(/\s{2,}/g, (gap) => (gap.includes('\n') ? gap : ' ')).trim();
}

/**
 * Find `needle` in `haystack`: exact first, then case-insensitive, then with
 * flexible whitespace between the words. Returns `{ start, end }` or null.
 */
function findMatch(haystack, needle) {
  return findAllMatches(haystack, needle)[0] ?? null;
}

// A word-sized correction must never replace letters inside another word:
// for example, "is" in "visit" or "tourists".
function hasWordBoundaries(text, start, end) {
  const word = (char) => Boolean(char && /[\p{L}\p{N}'’]/u.test(char));
  return !(word(text[start]) && word(text[start - 1]))
    && !(word(text[end - 1]) && word(text[end]));
}

/** All non-overlapping matches of `needle` in `text`, left to right. */
function findAllMatches(text, needle) {
  const matches = [];
  let from = 0;
  const lowerText = text.toLowerCase();
  const lowerNeedle = String(needle).toLowerCase();
  while (from <= text.length) {
    const index = lowerText.indexOf(lowerNeedle, from);
    if (index < 0) break;
    if (hasWordBoundaries(text, index, index + needle.length)) {
      matches.push({ start: index, end: index + needle.length });
      from = index + needle.length;
    } else from = index + 1;
  }
  if (matches.length) return matches;
  const tokens = normalizeForMatch(needle).split(' ').filter(Boolean).map(escapeRegExp);
  if (!tokens.length) return [];
  const flexible = new RegExp(tokens.join('\\s+'), 'gi');
  let match;
  while ((match = flexible.exec(text)) !== null) {
    if (hasWordBoundaries(text, match.index, match.index + match[0].length)) {
      matches.push({ start: match.index, end: match.index + match[0].length });
    }
    if (match.index === flexible.lastIndex) flexible.lastIndex += 1;
  }
  return matches;
}

export function correctionSpanCount(text, span) {
  return span ? findAllMatches(String(text ?? ''), String(span)).length : 0;
}

/** Merge compatible overlapping replacements into a single source span. */
function applyOverlappingCorrections(source, located) {
  const ordered = [...located].sort((a, b) => a.start - b.start || b.end - a.end);
  const groups = [];
  for (const entry of ordered) {
    const last = groups.at(-1);
    if (last && entry.start < last.end) {
      last.end = Math.max(last.end, entry.end);
      last.entries.push(entry);
    } else groups.push({ start: entry.start, end: entry.end, entries: [entry] });
  }
  const changes = [], missing = [];
  for (const group of groups) {
    const patches = [];
    const coveringEntries = [];
    // Prefer the longest source span when the proposed edits genuinely conflict.
    for (const entry of [...group.entries].sort((a, b) => (b.end - b.start) - (a.end - a.start))) {
      const cover = coveringEntries.find((parent) => parent.start <= entry.start && parent.end >= entry.end);
      if (cover) {
        // Never splice a shorter replacement into an already accepted broader
        // rewrite. If the broader correction already contains the smaller fix,
        // it's a duplicate overlap (G) — skip it, don't mark it missing.
        const coverNorm = normalizeForMatch(cover.item.corrected_sentence).toLowerCase();
        const entryNorm = normalizeForMatch(entry.item.corrected_sentence).toLowerCase();
        if (coverNorm.includes(entryNorm) || entryNorm.includes(coverNorm)) {
          continue; // compatible duplicate
        }
        missing.push(entry.item.original);
        continue;
      }
      const before = source.slice(entry.start, entry.end);
      const after = entry.item.corrected_sentence;
      let prefix = 0, suffix = 0;
      while (prefix < before.length && prefix < after.length && before[prefix] === after[prefix]) prefix++;
      while (suffix < before.length - prefix && suffix < after.length - prefix && before[before.length - 1 - suffix] === after[after.length - 1 - suffix]) suffix++;
      const patch = { start: entry.start + prefix, end: entry.end - suffix, text: after.slice(prefix, after.length - suffix) };
      // Equivalent insertions can be anchored on opposite sides of the same
      // whitespace ("because" / "social"). Apply that insertion just once.
      const insertionAt = (p) => {
        let pos = p.start;
        if (p.start === p.end) while (pos < source.length && /\s/.test(source[pos])) pos++;
        return pos;
      };
      const duplicate = patches.some((p) => p.start === patch.start && p.end === patch.end && p.text === patch.text
        || p.start === p.end && patch.start === patch.end && insertionAt(p) === insertionAt(patch)
          && p.text.trim().toLowerCase() === patch.text.trim().toLowerCase());
      if (duplicate) continue;
      const conflict = patches.some((p) => p.start < patch.end && patch.start < p.end
        || (p.start === p.end && patch.start === patch.end && p.start === patch.start)
        || (p.start === p.end && p.start > patch.start && p.start < patch.end)
        || (patch.start === patch.end && patch.start > p.start && patch.start < p.end));
      if (conflict) { missing.push(entry.item.original); continue; }
      patches.push(patch);
      coveringEntries.push(entry);
    }
    let after = source.slice(group.start, group.end);
    for (const patch of patches.sort((a, b) => b.start - a.start || b.end - a.end)) {
      after = after.slice(0, patch.start - group.start) + patch.text + after.slice(patch.end - group.start);
    }
    if (after !== source.slice(group.start, group.end)) changes.push({
      before: source.slice(group.start, group.end), after,
      reason: group.entries[0].item.explanation ?? '',
      ...(group.entries[0].item.error_category ? { category: group.entries[0].item.error_category } : {}),
      start: group.start, end: group.end,
    });
  }
  // A proposal may match several places. If any occurrence conflicts, omit
  // that proposal everywhere so feedback never claims a partially applied fix.
  if (missing.length) {
    const omitted = new Set(missing.map((value) => value.toLowerCase()));
    const remaining = [...new Set(located.map((entry) => entry.item))].filter((item) => !omitted.has(item.original.toLowerCase()));
    const retried = applyAllCorrections(source, remaining);
    return { ...retried, missing: [...new Set([...missing, ...retried.missing])] };
  }
  let text = source;
  for (const change of [...changes].reverse()) text = text.slice(0, change.start) + change.after + text.slice(change.end);
  return { text: withoutExtraSpaces(text), changes: changes.map((change) => ({ before: change.before, after: change.after, reason: change.reason, ...(change.category ? { category: change.category } : {}) })), missing: [...new Set(missing)] };
}

/**
 * Apply EVERY correction to the transcript, or return none.
 *
 * Corrections are applied longest-original-first so a clause-level fix
 * subsumes the smaller fix nested inside it. A correction whose original is
 * gone because an outer fix already covered it counts as applied; a
 * correction that cannot be found at all fails the whole result.
 *
 * @param {string} transcript
 * @param {Array<{ original: string, corrected_sentence: string, explanation?: string, error_category?: string }>} corrections
 * @returns {{ text: string | null, changes: Array<{ before: string, after: string, reason: string, category?: string }>, missing: string[] }}
 */
export function applyAllCorrections(transcript, corrections) {
  const source = String(transcript ?? '');
  const items = (Array.isArray(corrections) ? corrections : [])
    .filter((item) => item
      && typeof item.original === 'string' && item.original.trim()
      && typeof item.corrected_sentence === 'string' && item.corrected_sentence.trim()
      && normalizeForMatch(item.original) !== normalizeForMatch(item.corrected_sentence));
  if (!source.trim()) return { text: null, changes: [], missing: [] };
  if (!items.length) {
    return { text: source.trim(), changes: [], missing: [] };
  }
  // A model may identify a short span that appears in several different
  // contexts. Applying it everywhere would silently change correct English.
  const ambiguous = items.filter((item) => correctionSpanCount(source, item.original) > 1);
  if (ambiguous.length) return { text: null, changes: [], missing: ambiguous.map((item) => item.original) };

  // If source spans overlap, combine compatible minimal edits against the
  // original text. Applying one whole span first can erase the next match.
  const located = items.flatMap((item) => findAllMatches(source, item.original).map((match) => ({ ...match, item })));
  const hasOverlap = located.some((a, i) => located.slice(i + 1).some((b) => a.item !== b.item && a.start < b.end && b.start < a.end));
  if (hasOverlap && items.every((item) => located.some((entry) => entry.item === item))) {
    return applyOverlappingCorrections(source, located);
  }

  const ordered = [...items].sort((a, b) => b.original.length - a.original.length);
  let text = source;
  const changes = [];
  const covered = [];
  const missing = [];

  for (const item of ordered) {
    const matches = findAllMatches(text, item.original);
    if (matches.length) {
      // Replace right-to-left so earlier positions stay valid.
      for (let i = matches.length - 1; i >= 0; i -= 1) {
        const { start, end } = matches[i];
        const before = text.slice(start, end);
        const after = item.corrected_sentence;
        text = text.slice(0, start) + after + text.slice(end);
        changes.push({
          before,
          after,
          reason: typeof item.explanation === 'string' ? item.explanation : '',
          ...(item.error_category ? { category: item.error_category } : {}),
        });
      }
      covered.push(item.original);
      continue;
    }
    // Already fixed by an outer correction that contained these words?
    const normalized = normalizeForMatch(item.original);
    const subsumed = covered.some((applied) => {
      const appliedNorm = normalizeForMatch(applied);
      return appliedNorm.includes(normalized) || normalized.includes(appliedNorm);
    });
    if (subsumed) continue;
    missing.push(item.original);
  }

  if (missing.length) return { text: null, changes: [], missing };
  // Order the changes by where they sit in the learner's original words, not
  // by the order the fixes were applied.
  const positionInSource = (before) => {
    const match = findMatch(source, before);
    return match ? match.start : Number.MAX_SAFE_INTEGER;
  };
  changes.sort((a, b) => positionInSource(a.before) - positionInSource(b.before));
  return { text: withoutExtraSpaces(text), changes, missing: [] };
}

function isMeaningChanging(item) {
  return item.severity === 'major' || MEANING_CHANGING_CATEGORIES.has(item.error_category);
}

/**
 * The top 3 fixes to use in try 2, in order:
 *   1. errors that change meaning,
 *   2. this week's grammar,
 *   3. everything else.
 *
 * Each fix is the learner's words → the corrected words, with the one-sentence
 * B1 reason the model gave.
 *
 * @param {Array} corrections
 * @param {{ weekGrammar?: string | null, weekGrammarCandidates?: string[], limit?: number }} [options]
 */
export function rankTryTwoFixes(corrections, options = {}) {
  const limit = Number.isInteger(options.limit) ? options.limit : 3;
  const weekGrammar = typeof options.weekGrammar === 'string' ? options.weekGrammar : '';
  const candidateSpans = (Array.isArray(options.weekGrammarCandidates) ? options.weekGrammarCandidates : [])
    .map((span) => normalizeForMatch(span).toLowerCase()).filter(Boolean);
  const items = spokenFixesOnly(corrections)
    .filter((item) => item
      && typeof item.original === 'string' && item.original.trim()
      && typeof item.corrected_sentence === 'string' && item.corrected_sentence.trim()
      && !/\b(?:remove fillers?|tidy|self.correction)\b/i.test(item.explanation ?? ''));
  const tiered = items.map((item, position) => {
    const originalKey = normalizeForMatch(item.original).toLowerCase();
    const finderMatch = candidateSpans.some((span) => span.includes(originalKey) || originalKey.includes(span));
    const weekMatch = finderMatch
      || (item.error_category === 'modal_verb' && /modal|have to|must|should|can|could/i.test(weekGrammar)) || matchesWeekGrammar(
      {
        rule: item.error_category,
        other_label: item.other_label,
        explanation: item.explanation,
      },
      weekGrammar,
    );
    // A2: errors that change the meaning come first, then this week's target
    // grammar, then everything else. (A major error that is also this week's
    // grammar stays in the meaning tier — meaning is never pushed down.)
    const tier = isMeaningChanging(item) ? 0 : weekMatch ? 1 : 2;
    // Within the meaning tier, a "Did you mean…?" question comes first: the
    // learner has to confirm the meaning before the other fixes make sense.
    const uncertain = /^\s*did you mean/i.test(item.explanation ?? '') ? 0 : 1;
    return { item, tier, uncertain, position };
  });
  tiered.sort((a, b) => a.tier - b.tier || a.uncertain - b.uncertain || a.position - b.position);
  // A2: the week's grammar is shown even when meaning errors fill the list —
  // it goes straight after them, and the meaning errors keep their order.
  const ordered = tiered.slice();
  if (limit >= 2) {
    const weekIndex = ordered.findIndex((entry) => entry.tier === 1);
    if (weekIndex >= limit) {
      const [weekEntry] = ordered.splice(weekIndex, 1);
      ordered.splice(Math.min(limit - 1, ordered.length), 0, weekEntry);
    }
  }
  // Task 42 · 13: the same change can arrive twice with different context
  // ("help she → help her" and "to help she → to help her"). Keep one entry
  // per change — the one with the shortest context — in its ranked place.
  const unique = [];
  for (const entry of ordered) {
    const key = fixChangeKey(entry.item.original, entry.item.corrected_sentence);
    const at = unique.findIndex((other) => other.key === key && sameFixSpan(other.entry.item.original, entry.item.original));
    if (at < 0) { unique.push({ key, entry }); continue; }
    if (fixWords(entry.item.original).length < fixWords(unique[at].entry.item.original).length) unique[at] = { key, entry };
  }
  return unique.map(({ entry }) => entry).slice(0, limit).map(({ item }) => ({
    before: item.original.trim(),
    after: item.corrected_sentence.trim(),
    reason: finalFixExplanation(item.explanation, item.original, item.corrected_sentence),
  }));
}

function fixWords(value) {
  return normalizeForMatch(value).toLowerCase().replace(/[’]/g, "'").match(/[a-z0-9']+/g) ?? [];
}

/** The removed and added words of a fix, ignoring the shared context. */
export function fixChangeKey(before, after) {
  const a = fixWords(before), b = fixWords(after);
  let first = 0;
  while (first < a.length && first < b.length && a[first] === b[first]) first += 1;
  let endA = a.length, endB = b.length;
  while (endA > first && endB > first && a[endA - 1] === b[endB - 1]) { endA -= 1; endB -= 1; }
  return `${a.slice(first, endA).join(' ')}\u2192${b.slice(first, endB).join(' ')}`;
}

/**
 * Whether two fix spans cover the same words: equal, one inside the other, or
 * overlapping ("everybody feel" and "feel angry" share "feel"). Used with an
 * equal `fixChangeKey`, so the shared words are the changed ones.
 */
export function sameFixSpan(left, right) {
  const a = fixWords(left), b = fixWords(right);
  const joinedA = a.join(' '), joinedB = b.join(' ');
  if (joinedA === joinedB || joinedA.includes(joinedB) || joinedB.includes(joinedA)) return true;
  const tailMeetsHead = (x, y) => {
    for (let k = Math.min(x.length, y.length) - 1; k >= 1; k -= 1) {
      if (x.slice(-k).join(' ') === y.slice(0, k).join(' ')) return true;
    }
    return false;
  };
  return tailMeetsHead(a, b) || tailMeetsHead(b, a);
}

/**
 * Which of the ranked fixes the learner really used in try 2.
 *
 *   used: true  — the corrected words are in the retry transcript and the
 *                 original words are not;
 *   used: false — the original words are still there;
 *   used: null  — neither appears, so nothing can be claimed.
 *
 * The UI only prints a ✓ line for `used === true`, so a fix is never credited
 * that the transcript does not support.
 */
export function detectUsedFixes(retryTranscript, fixes) {
  const transcript = normalizeForMatch(retryTranscript);
  // Whole-phrase matching: "friend say" must not count as present inside
  // "friend says", or a real fix would be reported as "not fixed yet".
  const hasPhrase = (phrase) => {
    if (!phrase) return false;
    const tokens = normalizeForMatch(phrase).split(' ').filter(Boolean).map(escapeRegExp);
    if (!tokens.length) return false;
    const boundary = new RegExp(
      `(^|[^a-z0-9'])${tokens.join('\\s+')}([^a-z0-9']|$)`,
      'i',
    );
    return boundary.test(transcript);
  };
  return (Array.isArray(fixes) ? fixes : []).map((fix) => {
    const before = normalizeForMatch(fix?.before).toLowerCase();
    const after = normalizeForMatch(fix?.after).toLowerCase();
    let used = null;
    if (before && after && before !== after && transcript) {
      const beforePresent = hasPhrase(before);
      const afterPresent = hasPhrase(after);
      if (afterPresent && !beforePresent) used = true;
      else if (beforePresent) used = false;
    }
    return {
      before: String(fix?.before ?? ''),
      after: String(fix?.after ?? ''),
      reason: String(fix?.reason ?? ''),
      used,
    };
  });
}

/** Sentences of a transcript, keeping their own punctuation. */
export function transcriptSentences(text) {
  return String(text ?? '')
    .trim()
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.split(/\s+/).filter(Boolean).length >= 3);
}

/**
 * The one sentence to re-record: the sentence carrying the first try-2 fix
 * when it is there, otherwise the longest usable sentence. Null when the
 * transcript has none.
 */
export function pickRerecordSentence(transcript, fixes = []) {
  const sentences = transcriptSentences(transcript);
  if (!sentences.length) return null;
  for (const fix of Array.isArray(fixes) ? fixes : []) {
    const needle = normalizeForMatch(fix?.before).toLowerCase();
    if (!needle || isSpellingOnlyChange(fix?.before, fix?.after)) continue;
    const hit = sentences.find((sentence) =>
      normalizeForMatch(sentence).toLowerCase().includes(needle));
    if (hit) return hit;
  }
  return [...sentences].sort((a, b) => b.length - a.length)[0] ?? null;
}

/**
 * The sentence to practise for "Record this sentence again" (task 34c · B1).
 *
 * Only a sentence whose corrected version is really in the verified Better
 * text and carries no remaining error is offered. The live retest showed
 * "Every day, we would, eating, dinner together and ride my bike to school."
 * being chosen: the fix was applied, but the rest of that sentence was still
 * broken. Such a sentence is skipped; if no sentence qualifies the card is
 * hidden rather than showing a broken model.
 *
 * @param {string} transcript the learner's own words
 * @param {string} correctedText the verified fully corrected version
 * @param {Array<{before: string, after: string}>} changes the applied changes
 * @param {{ isClean?: (text: string) => boolean }} [options]
 * @returns {{ original: string, corrected: string } | null}
 */
export function pickPracticeSentence(transcript, correctedText, changes = [], options = {}) {
  const source = String(transcript ?? '');
  const corrected = String(correctedText ?? '');
  const isClean = typeof options.isClean === 'function' ? options.isClean : () => true;
  if (!source.trim() || !corrected.trim()) return null;
  const sentences = transcriptSentences(source);
  if (!sentences.length) return null;
  const candidates = [];
  for (const change of Array.isArray(changes) ? changes : []) {
    const needle = normalizeForMatch(change?.before).toLowerCase();
    // Task 42 · 30: a sentence whose only change is Whisper's capital or a
    // comma is never offered for "Record this sentence again", nor (Task 48a) one
    // where only the spelling changes ("everyday" / "every day").
    if (!needle || isSpellingOnlyChange(change?.before, change?.after)) continue;
    for (const sentence of sentences) {
      if (!normalizeForMatch(sentence).toLowerCase().includes(needle)) continue;
      // Apply exactly this verified change to the learner's sentence, keeping
      // their punctuation and word order.
      const applied = sentence.replace(new RegExp(escapeRegExp(String(change.before).replace(/[’]/g, "'")), 'i'), String(change.after));
      if (applied === sentence) continue;
      // The practice sentence must be the same text the learner can see in
      // Better: a correction that the verifier rejected never gets here, and a
      // change the server could not apply consistently is not offered either.
      // Better has no fillers and British spelling, so compare them that way.
      const shown = (value) => normalizeForMatch(spokenDisplayText(value)).toLowerCase();
      if (!shown(corrected).includes(shown(applied))) continue;
      if (!isClean(applied)) continue;
      candidates.push({ original: sentence, corrected: applied, length: sentence.length });
    }
  }
  if (!candidates.length) return null;
  // Prefer the shortest sentence that carries a real change: it is the easiest
  // to say once more.
  candidates.sort((a, b) => a.length - b.length);
  return { original: candidates[0].original, corrected: candidates[0].corrected };
}
