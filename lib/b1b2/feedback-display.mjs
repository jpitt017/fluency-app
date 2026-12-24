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

import { DEFAULT_SPEAKING_TIP } from './spoken-display.mjs';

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

/** The sentence (punctuation included) that contains [at, at + length). */
function sentenceAround(source, at, length) {
  let start = at;
  while (start > 0 && !/[.!?\n]/.test(source[start - 1])) start -= 1;
  let end = at + length;
  while (end < source.length && !/[.!?\n]/.test(source[end])) end += 1;
  if (end < source.length && /[.!?]/.test(source[end])) end += 1;
  return { start, end };
}

/** The span's sentence with the correction applied, when the span occurs
 * exactly once in the transcript; otherwise the two texts themselves. */
function pairWithSentence(original, corrected, transcript) {
  const source = String(transcript ?? '');
  if (!source) return { before: original, after: corrected };
  const lowerSource = source.toLowerCase();
  const lowerOriginal = original.toLowerCase();
  const at = lowerSource.indexOf(lowerOriginal);
  if (at < 0 || lowerSource.indexOf(lowerOriginal, at + 1) >= 0) return { before: original, after: corrected };
  const { start, end } = sentenceAround(source, at, original.length);
  const prefix = source.slice(start, at);
  const suffix = source.slice(at + original.length, end);
  return { before: `${prefix}${original}${suffix}`, after: `${prefix}${corrected}${suffix}` };
}

/**
 * F4: show the changed span plus a few words of context, not the whole
 * sentence. "we would, eating, dinner → we would eat dinner" stays readable
 * without repeating "Every day, when I was a child, …". A short span ("go →
 * went") borrows the surrounding words of the learner's own sentence so the
 * fix is visible in its context instead of as a bare word.
 */
export function minimalFixDisplay(before, after, transcript = '') {
  const original = String(before ?? '').trim();
  const corrected = String(after ?? '').trim();
  if (!original || !corrected) return { before: original, after: corrected };
  const originalWords = words(original);
  // Two to eight words already read as a fix ("will travelled", "was cook").
  // Keep them exactly as the validator produced them: the same span feeds
  // try-2 credit and re-recording, so it must stay findable in the learner's
  // own words. A bare one-word edit ("go → went") takes its sentence for
  // context, and a long sentence is trimmed to the changed window.
  if (originalWords.length > 1 && originalWords.length <= MAX_SPAN_WORDS) {
    return { before: original, after: corrected };
  }
  const pair = originalWords.length === 1
    ? pairWithSentence(original, corrected, transcript)
    : { before: original, after: corrected };
  const pairBefore = words(pair.before);
  const pairAfter = words(pair.after);
  if (!pairBefore.length || !pairAfter.length) return { before: original, after: corrected };

  // Find the first and last word that changed, then trim to that window (plus
  // a little context on each side) in both versions.
  let first = 0;
  while (first < pairBefore.length && first < pairAfter.length
    && pairBefore[first].toLowerCase() === pairAfter[first].toLowerCase()) first += 1;
  let lastOld = pairBefore.length - 1;
  let lastNew = pairAfter.length - 1;
  while (lastOld >= first && lastNew >= first
    && pairBefore[lastOld].toLowerCase() === pairAfter[lastNew].toLowerCase()) {
    lastOld -= 1;
    lastNew -= 1;
  }
  if (lastOld < first) return { before: original, after: corrected };
  const start = Math.max(0, first - CONTEXT_WORDS);
  const endOld = Math.min(pairBefore.length - 1, lastOld + CONTEXT_WORDS);
  const endNew = Math.min(pairAfter.length - 1, lastNew + CONTEXT_WORDS);
  const trim = (list, from, to) => `${from > 0 ? '…' : ''}${list.slice(from, to + 1).join(' ')}${to < list.length - 1 ? '…' : ''}`;
  const trimmedBefore = trim(pairBefore, start, endOld);
  const trimmedAfter = trim(pairAfter, start, endNew);
  // Never hide the change behind a shorter version: the after text must still
  // contain the corrected words. A one-word span without usable sentence
  // context keeps its exact wording.
  if (normaliseFixText(trimmedAfter) === normaliseFixText(trimmedBefore)) return { before: original, after: corrected };
  if (originalWords.length === 1 && words(trimmedBefore).length < 2) return { before: original, after: corrected };
  return { before: trimmedBefore, after: trimmedAfter };
}

const INTERNAL_CODE_RE = /\b[a-z]+(?:_[a-z]+){1,}\b/g;
const LEADING_VERB_RE = /^(?:Use|Add|Remove|Check|Say|Write|Do|Make|Put|Change|Keep|Start|Try|Remember|After|When|In|For|With|If|A |An |The |This |These |That |There |Do not|Don't|Never|Avoid|Match|Give|Link|Compare|Describe|Tell|End|Begin|Come|Go|See|Hear|Look|Listen|Read|Spell|Move|Take|Choose)\b/;
const VERB_RE = /\b(?:use|add|remove|check|say|write|do|make|put|change|keep|start|try|remember|need|needs|is|are|was|were|have|has|had|go|goes|went|match|matches|take|takes|took|choose|chose|mean|means|shows|show|gives|give|gave|link|links|compare|compares|describes|describe|tells|tell|told|ends|end|begin|begins|began|comes?|came|sounds?|seems?|helps?|works?|fits?|moves?|moved|leave|left|follow|follows|missing|repeat|repeats|agree|agrees|answers?|answered|asks?|asked|explains?|explained|includes?|included)\b/i;
const GRAMMAR_TERM_START_RE = /^(?:Past|Present|Future|Passive|Comparative|Superlative|Conditional|Modal|Article|Preposition|Subject|Verb|Linking|Word|Countable|Singular|Plural|Narrative)\b/;

// "…the verb must be…" is a whole sentence too. The modal needs a word before it
// and a verb after it: "will for quick decisions" is still only a label.
const MODAL_CLAUSE_RE = /\S\s+(?:must|should|cannot|can't|can|could|will|would|may|might|mustn't|shouldn't|won't)\s+(?!(?:for|to|in|with|at|on|of|or|and|as|when|if|after|before|instead|here|the|an?)\b)[a-z]/i;
const hasVerb = (text) => VERB_RE.test(text) || MODAL_CLAUSE_RE.test(text);
// "Use in past narrative the verb must be…": a clause cannot follow "Use in".
const USE_PREPOSITION_CLAUSE = /^Use (?=(?:in|for|after|before|with|when|if|at|on|because|since)\b)/i;
// "past narrative" is a teacher's word: before a clause, say it in plain words.
const PAST_NARRATIVE_CLAUSE = /^In (?:a |the )?past narratives?,?\s+(?=(?:the|a|an|your|we|you|all|every|verbs?)\b)/i;
const usesPrepositionClause = (text) => USE_PREPOSITION_CLAUSE.test(text)
  && (MODAL_CLAUSE_RE.test(text) || /\b(?:is|are|was|were|needs?|has|have)\b/i.test(text));

/** True when an explanation follows the learner-facing form rules (B2). */
export function isGoodExplanation(text) {
  const s = String(text ?? '').trim();
  if (!s) return false;
  if (!/^[A-Z"']/.test(s)) return false;
  if (!/\.$/.test(s)) return false;
  if (!hasVerb(s)) return false;
  if (INTERNAL_CODE_RE.test(s)) return false;
  return true;
}

/**
 * B2: normalise a fix explanation into a full, short B1 sentence.
 * - no internal codes
 * - starts with a capital letter
 * - ends with a full stop
 * - has a verb (fragments like "past simple for past narrative events." become
 *   a full sentence)
 */
/**
 * If an explanation opens a quoted example and never closes it ("…: 'If I had
 * known." — the closing quote was cut off), close it so the learner never
 * reads a dangling quote. An apostrophe inside a word ("don't") is not a quote.
 */
export function closeOpenQuote(text) {
  let single = false;
  let double = false;
  const isWordChar = (ch) => /[\p{L}\p{N}]/u.test(ch ?? '');
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === "'" && !(isWordChar(text[i - 1]) && isWordChar(text[i + 1]))) single = !single;
    else if (ch === '"') double = !double;
  }
  return `${text}${single ? "'" : ''}${double ? '"' : ''}`;
}

export function normaliseExplanation(text) {
  let out = String(text ?? '').trim().replace(/\s+/g, ' ');
  if (!out) return '';
  out = out.replace(INTERNAL_CODE_RE, ' ').replace(/\s+/g, ' ').trim();
  // Clean up punctuation left behind by code removal.
  out = out.replace(/\s+([.,;:!?])/g, '$1').replace(/\(\s*\)/g, '').replace(/\s{2,}/g, ' ').trim();
  if (!out) return '';
  // Capitalise the first letter.
  out = out.charAt(0).toUpperCase() + out.slice(1);
  // Turn a noun-phrase fragment into a full sentence.
  const formulaLike = /[\/+→=]/.test(out) && out.split(/\s+/).length <= 12 && !LEADING_VERB_RE.test(out);
  if (!hasVerb(out) || formulaLike) {
    if (GRAMMAR_TERM_START_RE.test(out)) {
      out = `Use the ${out.charAt(0).toLowerCase()}${out.slice(1)}`;
    } else {
      out = `Use ${out.charAt(0).toLowerCase()}${out.slice(1)}`;
    }
  }
  // Task 42 · 29: never "Use 'recommend' is followed by …" — a "Use"
  // in front of a whole clause is dropped; "X → Y" becomes "Say Y, not X".
  out = repairExplanationGrammar(out);
  // End with a full stop (never double up), and close any open quote first.
  out = out.replace(/[.?!]+$/g, '').trim();
  if (!out) return '';
  out = closeOpenQuote(out);
  out += '.';
  return out;
}

/**
 * F1: "One thing to try next time" must not repeat a listed fix. A model
 * sentence that quotes or restates a fix is rejected in favour of another
 * concrete point or a task tip — never an internal syllabus label.
 */
export function distinctNextStep({ modelNextStep = '', fixes = [], tips = [], weekGrammar = '', alternativeAfter = '' } = {}) {
  // Task 48a: the corrected sentence is not a tip, so it is never offered.
  void weekGrammar;
  void alternativeAfter;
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
  const tip = (Array.isArray(tips) ? tips : []).map((item) => String(item ?? '').trim())
    .find((item) => item && !repeatsAFix(item));
  return tip || DEFAULT_SPEAKING_TIP;
}

const fixTokens = (value) => String(value ?? '').toLowerCase().replace(/[’]/g, "'").match(/[a-z0-9']+/g) ?? [];

/**
 * Task 42 · 14: an explanation must be about its own fix. Every word it
 * quotes must be in the learner's words or the correction; otherwise the
 * explanation belongs to another fix, and a plain one is written from the
 * change itself.
 */
export function explanationMatchesFix(explanation, before, after) {
  const text = String(explanation ?? '');
  const quotes = [
    ...[...text.matchAll(/[“"]([^”"]+)[”"]/g)].map((m) => m[1]),
    ...[...text.matchAll(/(?<![a-z])[‘']([^’']{2,}?)[’'](?![a-z])/gi)].map((m) => m[1]),
  ].map((quote) => fixTokens(quote).join(' ')).filter(Boolean);
  const pool = ` ${fixTokens(before).join(' ')} | ${fixTokens(after).join(' ')} `;
  return quotes.every((quote) => pool.includes(` ${quote} `));
}

export function plainFixExplanation(before, after) {
  const raw = (value) => String(value ?? '').replace(/[’]/g, "'").match(/[A-Za-z0-9']+/g) ?? [];
  const shown = (value) => raw(value).map((token) => (token === 'I' || /^I'/.test(token) ? token : token.toLowerCase()));
  const a = fixTokens(before), b = fixTokens(after);
  const shownA = shown(before), shownB = shown(after);
  let first = 0;
  while (first < a.length && first < b.length && a[first] === b[first]) first += 1;
  let endA = a.length, endB = b.length;
  while (endA > first && endB > first && a[endA - 1] === b[endB - 1]) { endA -= 1; endB -= 1; }
  const removed = shownA.slice(first, endA).join(' ');
  const added = shownB.slice(first, endB).join(' ');
  if (removed && added) return `Say "${added}" instead of "${removed}" here.`;
  if (added) return `Add "${added}" here.`;
  if (removed) return `Leave out "${removed}" here.`;
  return 'Use this clearer B1 form here.';
}

export function explanationForFix(explanation, before, after) {
  const text = String(explanation ?? '').trim();
  return text && explanationMatchesFix(text, before, after) ? text : plainFixExplanation(before, after);
}

/** Task 42 · 28: the word next to an area score; 5/5 is "excellent". */
export function scoreWord(score) {
  if (score >= 5) return 'excellent';
  if (score === 4) return 'good';
  if (score === 3) return 'okay';
  return 'needs work';
}

const QUOTED_OR_WORDS = String.raw`(?:['"‘“][^'"’”]{1,40}['"’”]|[A-Za-z-]+(?: [A-Za-z-]+){0,3})`;
const USE_PLUS_CLAUSE = new RegExp(String.raw`^Use (?:the )?(${QUOTED_OR_WORDS}) (is|are|was|were|has|have|needs?|takes?|goes|comes|means)\b`, 'i');
// Only a quoted pair is a word swap; "plural subject → plural verb" is not.
const ARROW_FRAGMENT = /^(?:Use (?:the )?)?(['"‘“][^'"’”]+['"’”])\s*(?:→|->|=>)\s*(['"‘“][^'"’”]+['"’”])[.!]?$/;

/**
 * Task 42 · 29: the grammar problems an explanation must never show.
 * Returns a reason code, or null for a well-formed sentence.
 */
export function explanationGrammarProblem(text) {
  const s = String(text ?? '').trim();
  if (!s) return 'empty';
  if (USE_PLUS_CLAUSE.test(s)) return 'use-before-clause';
  if (usesPrepositionClause(s)) return 'use-before-preposition';
  if (/→|->|=>/.test(s)) return 'arrow';
  // "Use the comparative: no 'more' …" — a bare label, not "Use X for a plan: …".
  if (/^Use (?:the )?[\w-]+(?: [\w-]+){0,2}:/i.test(s)) return 'use-before-label';
  if (/\b(\w{2,})\s+\1\b/i.test(s.replace(/\bthat that\b/gi, ''))) return 'doubled-word';
  if (/^Use (?:the )?(?:use|using)\b/i.test(s)) return 'use-use';
  if (!/^[A-Z'"‘“]/.test(s) || !/[.!?]["'’”]?$/.test(s)) return 'not-a-sentence';
  return null;
}

/** Mend the problems above where the words allow it; otherwise unchanged. */
export function repairExplanationGrammar(text) {
  let out = String(text ?? '').trim();
  const clause = USE_PLUS_CLAUSE.exec(out);
  if (clause) {
    out = out.replace(/^Use (?:the )?/i, '');
    out = out.replace(/^(['"‘“]?)([a-z])/, (_, q, first) => `${q}${first.toUpperCase()}`);
  }
  if (usesPrepositionClause(out)) {
    out = out.replace(USE_PREPOSITION_CLAUSE, '');
    out = out.charAt(0).toUpperCase() + out.slice(1);
  }
  out = out.replace(PAST_NARRATIVE_CLAUSE, 'In a story about the past, ');
  const arrow = ARROW_FRAGMENT.exec(out.replace(/[.!]+$/, ''));
  if (arrow) {
    out = `Say ${arrow[2].trim()}, not ${arrow[1].trim()}`;
  }
  out = out.replace(/\b(\w{2,})\s+\1\b/gi, (match, word) => (/^that$/i.test(word) ? match : word));
  return out;
}

/** An explanation that is about its fix and reads as a grammatical sentence. */
export function finalFixExplanation(explanation, before, after) {
  const matched = explanationForFix(explanation, before, after);
  const normal = normaliseExplanation(matched);
  return normal && !explanationGrammarProblem(normal) ? normal : plainFixExplanation(before, after);
}
